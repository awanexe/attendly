const ALLOWED_METHODS = new Set(['POST', 'GET']);
const ALLOWED_FUNCTIONS = new Set([
  'loginUser',
  'logoutSession',
  'getAppData',
  'saveEmployee',
  'deleteEmployee',
  'saveUserAccount',
  'deleteUserAccount',
  'recordAttendance',
  'submitDailyPerformance',
  'savePayroll',
  'deletePayroll',
  'generateInvoice',
  'sendInvoiceEmail',
  'saveConfiguration'
]);
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 25000;

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function getConfig() {
  const gasUrl = String(process.env.GAS_WEB_APP_URL || '').trim();
  const proxySecret = String(process.env.ATTENDLY_PROXY_SECRET || '');
  let parsed;
  try {
    parsed = new URL(gasUrl);
  } catch {
    throw new Error('Konfigurasi GAS_WEB_APP_URL belum valid.');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(parsed.pathname) || parsed.search || parsed.hash) {
    throw new Error('GAS_WEB_APP_URL harus berupa URL Google Apps Script Web App /exec yang valid.');
  }
  if (proxySecret.length < 32) {
    throw new Error('ATTENDLY_PROXY_SECRET wajib diisi dengan secret acak minimal 32 karakter.');
  }
  return { gasUrl: parsed.toString(), proxySecret };
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, redirect: 'follow', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (!ALLOWED_METHODS.has(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { success: false, message: 'Metode HTTP tidak diizinkan.' });
  }

  let config;
  try {
    config = getConfig();
  } catch (error) {
    return sendJson(res, 503, { success: false, message: error.message });
  }

  if (req.method === 'GET') {
    try {
      const upstream = await fetchWithTimeout(config.gasUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });
      const text = await upstream.text();
      let data;
      try { data = JSON.parse(text); } catch {
        return sendJson(res, 502, { success: false, message: 'Backend GAS tidak mengembalikan JSON yang valid.' });
      }
      if (!upstream.ok || data.success !== true) {
        return sendJson(res, 502, { success: false, message: 'Health check backend GAS gagal.' });
      }
      return sendJson(res, 200, {
        success: true,
        service: 'ATTENDLY Vercel API Proxy',
        backend: data.service || 'Google Apps Script',
        backendStatus: data.status || 'unknown',
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const timedOut = error && error.name === 'AbortError';
      return sendJson(res, 502, {
        success: false,
        message: timedOut ? 'Health check GAS melewati batas waktu.' : 'Tidak dapat menghubungi backend GAS.'
      });
    }
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return sendJson(res, 415, { success: false, message: 'Content-Type harus application/json.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
      return sendJson(res, 413, { success: false, message: 'Ukuran request terlalu besar.' });
    }
    try { body = JSON.parse(body); } catch {
      return sendJson(res, 400, { success: false, message: 'JSON request tidak valid.' });
    }
  } else if (body && typeof body === 'object') {
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) {
      return sendJson(res, 413, { success: false, message: 'Ukuran request terlalu besar.' });
    }
  }

  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.fn !== 'string' || !ALLOWED_FUNCTIONS.has(body.fn) || !Array.isArray(body.args)) {
    return sendJson(res, 400, { success: false, message: 'Operasi API atau format request tidak diizinkan.' });
  }

  // The secret is added server-side and is never sent to the browser.
  const upstreamPayload = {
    fn: body.fn,
    args: body.args,
    proxyKey: config.proxySecret
  };

  try {
    const upstream = await fetchWithTimeout(config.gasUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
        Accept: 'application/json'
      },
      body: JSON.stringify(upstreamPayload)
    });
    const responseText = await upstream.text();
    let result;
    try { result = JSON.parse(responseText); } catch {
      return sendJson(res, 502, { success: false, message: 'Respons backend GAS bukan JSON. Periksa deployment Web App dan aksesnya.' });
    }
    if (!upstream.ok) {
      return sendJson(res, 502, { success: false, message: 'Backend GAS mengembalikan HTTP ' + upstream.status + '.' });
    }
    return sendJson(res, 200, result);
  } catch (error) {
    const timedOut = error && error.name === 'AbortError';
    return sendJson(res, 502, {
      success: false,
      message: timedOut ? 'Backend GAS melewati batas waktu 25 detik.' : 'Gagal menghubungi backend GAS. Periksa URL dan deployment Web App.'
    });
  }
}

export const config = { maxDuration: 30 };
