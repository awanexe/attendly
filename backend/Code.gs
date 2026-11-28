/**
 * ATTENDLY – Smart Attendance, Performance & Payroll Management
 * Backend Google Apps Script (V8 Runtime)
 * File: Code.gs
 */

// ============================================================================
// KONFIGURASI UTAMA & KREDENSIAL AWAL (DAPAT DIUBAH DI SHEET "Users")
// ============================================================================
const SPREADSHEET_ID = ''; // Opsional: gunakan Script Property ATTENDLY_SPREADSHEET_ID untuk deployment standalone

// Kredensial tidak disimpan di source code. Akun dibaca dari sheet Users yang sudah ada.

const SHEETS = {
  USERS: 'Users',
  KARYAWAN: 'Karyawan',
  ABSENSI: 'Absensi',
  KINERJA: 'Laporan_Kinerja',
  PENGGAJIAN: 'Penggajian',
  INVOICE: 'Invoice',
  KONFIGURASI: 'Konfigurasi'
};

const HEADERS = {
  [SHEETS.USERS]: [
    'ID_User', 'Username', 'Password', 'Role', 'ID_Karyawan',
    'Nama_Lengkap', 'Jenjang_Jabatan', 'Status_Aktif'
  ],
  [SHEETS.KARYAWAN]: [
    'ID_Karyawan', 'NIK', 'Nama_Lengkap', 'Email', 'Jenjang_Jabatan',
    'Jabatan', 'Divisi', 'Status_Kepegawaian', 'Gaji_Pokok_Default',
    'Tunjangan_Default', 'Status_Aktif', 'Created_At'
  ],
  [SHEETS.ABSENSI]: [
    'ID_Absensi', 'Tanggal', 'Hari', 'ID_Karyawan', 'Nama_Karyawan',
    'Jenjang_Jabatan', 'Jam_Masuk', 'Jam_Pulang', 'Target_Pulang',
    'Durasi_Menit', 'Menit_Terlambat', 'Status_Kehadiran',
    'Koordinat_GPS', 'Perangkat_Kamera', 'Status_Foto', 'Catatan'
  ],
  [SHEETS.KINERJA]: [
    'ID_Laporan', 'Tanggal', 'ID_Karyawan', 'Nama_Karyawan',
    'Jenjang_Jabatan', 'Judul_Aktivitas', 'Deskripsi_Progres',
    'Persentase_Progres', 'Status_Tugas', 'Skor_Kehadiran',
    'Skor_Kelengkapan', 'Skor_Total', 'Created_At'
  ],
  [SHEETS.PENGGAJIAN]: [
    'ID_Payroll', 'Periode_Bulan', 'ID_Karyawan', 'Nama_Karyawan',
    'Email_Karyawan', 'Jenjang_Jabatan', 'Divisi_Jabatan', 'Total_Hadir',
    'Total_Terlambat', 'Rata_Skor_Kinerja', 'Gaji_Pokok',
    'Tunjangan_Kinerja', 'Lembur_Bonus', 'Detail_Potongan',
    'Total_Potongan', 'Gaji_Bersih', 'Status_Payroll', 'Updated_At'
  ],
  [SHEETS.INVOICE]: [
    'ID_Invoice', 'Nomor_Invoice', 'ID_Payroll', 'Periode_Bulan',
    'ID_Karyawan', 'Nama_Karyawan', 'Email_Karyawan', 'Jenjang_Jabatan',
    'Divisi_Jabatan', 'Total_Nominal', 'Status_Invoice', 'Status_Email',
    'Tanggal_Terbit', 'Keterangan'
  ],
  [SHEETS.KONFIGURASI]: [
    'Key_Config', 'Value_Config', 'Kategori', 'Deskripsi'
  ]
};

// ============================================================================
// ENTRY POINT & HTML TEMPLATING
// ============================================================================
function jsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

// Health check untuk deployment backend. Frontend statis dilayani oleh Vercel.
function doGet(e) {
  return jsonOutput_({
    success: true,
    service: 'ATTENDLY API',
    status: 'ready',
    timestamp: new Date().toISOString()
  });
}

// Dispatcher allowlist: hanya fungsi API yang terdaftar dapat dipanggil dari luar.
function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const request = JSON.parse(raw);
    if (!request || typeof request.fn !== 'string' || !Array.isArray(request.args)) {
      return jsonOutput_({ success: false, message: 'Format request API tidak valid.' });
    }

    // Shared secret is injected only by the Vercel serverless proxy.
    // Configure the same random value in GAS Script Properties and Vercel.
    const expectedProxySecret = PropertiesService.getScriptProperties()
      .getProperty('ATTENDLY_PROXY_SECRET') || '';
    const suppliedProxySecret = typeof request.proxyKey === 'string' ? request.proxyKey : '';
    if (expectedProxySecret.length < 32 || suppliedProxySecret.length !== expectedProxySecret.length ||
        suppliedProxySecret !== expectedProxySecret) {
      return jsonOutput_({ success: false, message: 'Permintaan tidak diizinkan.' });
    }

    const routes = {
      loginUser: loginUser,
      logoutSession: logoutSession,
      getAppData: getAppData,
      saveEmployee: saveEmployee,
      deleteEmployee: deleteEmployee,
      saveUserAccount: saveUserAccount,
      deleteUserAccount: deleteUserAccount,
      recordAttendance: recordAttendance,
      submitDailyPerformance: submitDailyPerformance,
      savePayroll: savePayroll,
      deletePayroll: deletePayroll,
      generateInvoice: generateInvoice,
      sendInvoiceEmail: sendInvoiceEmail,
      saveConfiguration: saveConfiguration
    };
    const handler = routes[request.fn];
    if (!handler) {
      return jsonOutput_({ success: false, message: 'Operasi API tidak diizinkan.' });
    }
    const result = handler.apply(null, request.args);
    return jsonOutput_(result === undefined ? { success: false, message: 'Backend tidak mengembalikan hasil.' } : result);
  } catch (err) {
    return jsonOutput_({ success: false, message: 'Request API gagal diproses.' });
  }
}

// Tetap tersedia untuk kompatibilitas template GAS lama; frontend hybrid tidak memakainya.
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ============================================================================
// DATABASE HELPER & AUTOMATIC SETUP
// ============================================================================
function getSpreadsheet_() {
  const configuredId = SPREADSHEET_ID || PropertiesService.getScriptProperties().getProperty('ATTENDLY_SPREADSHEET_ID') || '';
  if (configuredId && configuredId.trim() !== '') {
    return SpreadsheetApp.openById(configuredId.trim());
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('Spreadsheet tidak ditemukan. Pastikan SPREADSHEET_ID diisi atau script terikat ke Google Sheets.');
  }
  return active;
}

function sanitizeInput_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  let str = String(val).trim();
  if (/^[=+\-@]/.test(str)) {
    str = "'" + str;
  }
  return str;
}

function formatDateYMD_(dateObj) {
  const tz = Session.getScriptTimeZone() || 'Asia/Makassar';
  return Utilities.formatDate(dateObj, tz, 'yyyy-MM-dd');
}

function formatTimeHM_(dateObj) {
  const tz = Session.getScriptTimeZone() || 'Asia/Makassar';
  return Utilities.formatDate(dateObj, tz, 'HH:mm');
}

function formatTimestamp_(dateObj) {
  const tz = Session.getScriptTimeZone() || 'Asia/Makassar';
  return Utilities.formatDate(dateObj, tz, 'yyyy-MM-dd HH:mm:ss');
}

function getIndonesianDayName_(dateObj) {
  const tz = Session.getScriptTimeZone() || 'Asia/Makassar';
  const dayNum = parseInt(Utilities.formatDate(dateObj, tz, 'u'), 10); // 1=Senin ... 5=Jumat ... 7=Minggu
  const names = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  return names[dayNum] || 'Senin';
}

function setupDatabase() {
  return {
    success: false,
    message: 'Setup otomatis dinonaktifkan untuk melindungi Google Sheets existing. Tidak ada sheet atau data yang diubah.'
  };
}

function assertExistingDatabase_() {
  const ss = getSpreadsheet_();
  const missing = Object.keys(SHEETS).map(function(key) { return SHEETS[key]; })
    .filter(function(name) { return !ss.getSheetByName(name); });
  if (missing.length) {
    throw new Error('Sheet wajib tidak ditemukan: ' + missing.join(', ') + '. Setup tidak dijalankan otomatis demi melindungi data existing.');
  }
  return ss;
}

function readSheetObjects_(sheetName) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const obj = { _rowIndex: i + 1 };
    for (let j = 0; j < headers.length; j++) {
      let cellVal = values[i][j];
      if (cellVal instanceof Date) {
        if (headers[j] === 'Tanggal' || headers[j] === 'Tanggal_Terbit') {
          cellVal = formatDateYMD_(cellVal);
        } else if (headers[j] === 'Jam_Masuk' || headers[j] === 'Jam_Pulang' || headers[j] === 'Target_Pulang') {
          cellVal = formatTimeHM_(cellVal);
        } else {
          cellVal = formatTimestamp_(cellVal);
        }
      }
      obj[headers[j]] = cellVal;
    }
    rows.push(obj);
  }
  return rows;
}

function getConfigMap_() {
  const rows = readSheetObjects_(SHEETS.KONFIGURASI);
  const map = {};
  rows.forEach(function(r) {
    map[String(r.Key_Config)] = String(r.Value_Config);
  });
  return map;
}

// ============================================================================
// AUTENTIKASI & OTORISASI RBAC (2 ROLE: Admin HRD & Karyawan)
// ============================================================================

function hashPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, '');
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + String(password),
    Utilities.Charset.UTF_8
  );
  return 'sha256$' + salt + '$' + Utilities.base64Encode(digest);
}

function verifyPassword_(storedPassword, suppliedPassword) {
  const stored = String(storedPassword || '');
  const supplied = String(suppliedPassword || '');
  if (stored.indexOf('sha256$') === 0) {
    const parts = stored.split('$');
    if (parts.length !== 3 || !parts[1] || !parts[2]) return false;
    const digest = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      parts[1] + ':' + supplied,
      Utilities.Charset.UTF_8
    );
    return parts[2] === Utilities.base64Encode(digest);
  }
  // Kompatibilitas sementara: akun existing plaintext tetap dapat login tanpa ditulis ulang.
  return stored === supplied;
}

function createSessionToken_(userId) {
  const token = Utilities.getUuid() + '.' + Utilities.getUuid();
  const cacheKey = 'attendly_session_' + token;
  CacheService.getScriptCache().put(cacheKey, String(userId), 21600); // 6 jam
  return token;
}

function verifySession_(session) {
  const token = session && typeof session.token === 'string' ? session.token : '';
  if (!token || token.length > 120) throw new Error('Sesi tidak valid atau telah berakhir. Silakan login kembali.');

  const userId = CacheService.getScriptCache().get('attendly_session_' + token);
  if (!userId) throw new Error('Sesi tidak valid atau telah berakhir. Silakan login kembali.');

  const users = readSheetObjects_(SHEETS.USERS);
  const user = users.find(function(row) {
    return String(row.ID_User) === String(userId) && String(row.Status_Aktif).trim().toLowerCase() === 'aktif';
  });
  if (!user) {
    CacheService.getScriptCache().remove('attendly_session_' + token);
    throw new Error('Akun tidak aktif atau tidak ditemukan. Silakan login kembali.');
  }
  if (user.Role !== 'Admin HRD' && user.Role !== 'Karyawan') {
    throw new Error('Role akun tidak dikenali.');
  }

  return {
    idUser: String(user.ID_User),
    username: String(user.Username),
    role: String(user.Role),
    idKaryawan: String(user.ID_Karyawan || ''),
    namaLengkap: String(user.Nama_Lengkap || user.Username),
    jenjangJabatan: String(user.Jenjang_Jabatan || 'Staf'),
    token: token
  };
}

function loginUser(username, password) {
  try {
    const uname = String(username || '').trim();
    const pass = String(password || '').trim();
    if (!uname || !pass) return { success: false, message: 'Username dan password wajib diisi.' };

    assertExistingDatabase_();
    const users = readSheetObjects_(SHEETS.USERS);
    const matched = users.find(function(u) {
      return String(u.Username).trim().toLowerCase() === uname.toLowerCase() &&
             verifyPassword_(u.Password, pass) &&
             String(u.Status_Aktif).trim().toLowerCase() === 'aktif';
    });
    if (!matched) return { success: false, message: 'Username atau password salah, atau akun tidak aktif.' };

    const user = {
      idUser: String(matched.ID_User),
      username: String(matched.Username),
      role: String(matched.Role),
      idKaryawan: String(matched.ID_Karyawan || ''),
      namaLengkap: String(matched.Nama_Lengkap || matched.Username),
      jenjangJabatan: String(matched.Jenjang_Jabatan || 'Staf')
    };
    user.token = createSessionToken_(user.idUser);
    return { success: true, message: 'Login berhasil sebagai ' + matched.Role, user: user };
  } catch (err) {
    return { success: false, message: 'Kesalahan autentikasi: ' + err.message };
  }
}

function logoutSession(session) {
  try {
    const token = session && typeof session.token === 'string' ? session.token : '';
    if (token) CacheService.getScriptCache().remove('attendly_session_' + token);
    return { success: true, message: 'Sesi berhasil diakhiri.' };
  } catch (err) {
    return { success: false, message: 'Gagal mengakhiri sesi.' };
  }
}

function verifyAdmin_(session) {
  const authenticatedUser = verifySession_(session);
  if (authenticatedUser.role !== 'Admin HRD') {
    throw new Error('Akses ditolak. Fitur ini hanya tersedia untuk Admin HRD.');
  }
  return authenticatedUser;
}

// ============================================================================
// PENGAMBILAN DATA TERFILTER BERDASARKAN ROLE (RBAC SERVER-SIDE)
// ============================================================================
function getAppData(session) {
  try {
    session = verifySession_(session);
    assertExistingDatabase_();

    const isAdmin = session.role === 'Admin HRD';
    const empId = String(session.idKaryawan || '').trim();

    const config = getConfigMap_();
    let employees = readSheetObjects_(SHEETS.KARYAWAN);
    let attendance = readSheetObjects_(SHEETS.ABSENSI);
    let performance = readSheetObjects_(SHEETS.KINERJA);
    let payroll = readSheetObjects_(SHEETS.PENGGAJIAN);
    let invoices = readSheetObjects_(SHEETS.INVOICE);
    let users = isAdmin ? readSheetObjects_(SHEETS.USERS).map(function(user) {
      const safeUser = Object.assign({}, user);
      delete safeUser.Password;
      return safeUser;
    }) : [];

    // Filter ketat di sisi server jika role adalah Karyawan
    if (!isAdmin) {
      employees = employees.filter(function(e) { return String(e.ID_Karyawan) === empId; });
      attendance = attendance.filter(function(a) { return String(a.ID_Karyawan) === empId; });
      performance = performance.filter(function(p) { return String(p.ID_Karyawan) === empId; });
      payroll = payroll.filter(function(p) { return String(p.ID_Karyawan) === empId; });
      invoices = invoices.filter(function(inv) { return String(inv.ID_Karyawan) === empId; });
    }

    // Urutkan karyawan berdasarkan jenjang jabatan berjenjang
    const tierOrder = {
      'Pimpinan': 1,
      'Manajer': 2,
      'Supervisor': 3,
      'Staf': 4,
      'Magang/Kontrak': 5
    };
    employees.sort(function(a, b) {
      const rankA = tierOrder[a.Jenjang_Jabatan] || 99;
      const rankB = tierOrder[b.Jenjang_Jabatan] || 99;
      if (rankA !== rankB) return rankA - rankB;
      return String(a.Nama_Lengkap).localeCompare(String(b.Nama_Lengkap));
    });

    const now = new Date();
    const todayStr = formatDateYMD_(now);
    const dayName = getIndonesianDayName_(now);
    const isFriday = dayName === 'Jumat';
    const targetPulangHariIni = isFriday
      ? (config.jam_pulang_jumat || '16:30')
      : (config.jam_pulang_senin_kamis || '16:00');

    return {
      success: true,
      serverContext: {
        today: todayStr,
        dayName: dayName,
        isFriday: isFriday,
        jamMasuk: config.jam_masuk || '08:00',
        targetPulangHariIni: targetPulangHariIni
      },
      config: config,
      employees: employees,
      attendance: attendance.reverse(),
      performance: performance.reverse(),
      payroll: payroll.reverse(),
      invoices: invoices.reverse(),
      users: users
    };
  } catch (err) {
    return { success: false, message: 'Gagal memuat data aplikasi: ' + err.message };
  }
}

// ============================================================================
// CRUD KARYAWAN & AKUN USER (KHUSUS ADMIN HRD)
// ============================================================================
function saveEmployee(session, data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    if (!data.Nama_Lengkap || !data.Jabatan || !data.Divisi) {
      return { success: false, message: 'Nama lengkap, jabatan, dan divisi wajib diisi.' };
    }

    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(SHEETS.KARYAWAN);
    const allRows = readSheetObjects_(SHEETS.KARYAWAN);
    const nowStr = formatTimestamp_(new Date());

    if (!data.ID_Karyawan && data.createLoginAccount) {
      if (!data.loginUsername || !data.loginPassword || String(data.loginPassword).length < 10) {
        return { success: false, message: 'Untuk membuat akun login, username wajib diisi dan password minimal 10 karakter.' };
      }
      const existingUsers = readSheetObjects_(SHEETS.USERS);
      const duplicateUsername = existingUsers.some(function(user) {
        return String(user.Username).trim().toLowerCase() === String(data.loginUsername).trim().toLowerCase();
      });
      if (duplicateUsername) return { success: false, message: 'Username akun karyawan sudah digunakan.' };
    }

    const gajiDefault = data.Gaji_Pokok_Default !== '' && data.Gaji_Pokok_Default !== null
      ? Number(data.Gaji_Pokok_Default) || 0 : 0;
    const tunjDefault = data.Tunjangan_Default !== '' && data.Tunjangan_Default !== null
      ? Number(data.Tunjangan_Default) || 0 : 0;

    if (data.ID_Karyawan) {
      const existing = allRows.find(function(r) { return String(r.ID_Karyawan) === String(data.ID_Karyawan); });
      if (!existing) {
        return { success: false, message: 'Data karyawan tidak ditemukan.' };
      }
      const updatedRow = [
        existing.ID_Karyawan,
        sanitizeInput_(data.NIK || existing.NIK),
        sanitizeInput_(data.Nama_Lengkap),
        sanitizeInput_(data.Email || ''),
        sanitizeInput_(data.Jenjang_Jabatan || 'Staf'),
        sanitizeInput_(data.Jabatan),
        sanitizeInput_(data.Divisi),
        sanitizeInput_(data.Status_Kepegawaian || 'Tetap'),
        gajiDefault,
        tunjDefault,
        sanitizeInput_(data.Status_Aktif || 'Aktif'),
        existing.Created_At || nowStr
      ];
      sheet.getRange(existing._rowIndex, 1, 1, updatedRow.length).setValues([updatedRow]);
      return { success: true, message: 'Data karyawan berhasil diperbarui.' };
    } else {
      const nextNum = allRows.length + 1;
      const newId = 'EMP-' + String(nextNum).padStart(4, '0') + '-' + String(Math.floor(10 + Math.random() * 89));
      const newRow = [
        newId,
        sanitizeInput_(data.NIK || ('NIK-' + Date.now().toString().slice(-6))),
        sanitizeInput_(data.Nama_Lengkap),
        sanitizeInput_(data.Email || ''),
        sanitizeInput_(data.Jenjang_Jabatan || 'Staf'),
        sanitizeInput_(data.Jabatan),
        sanitizeInput_(data.Divisi),
        sanitizeInput_(data.Status_Kepegawaian || 'Tetap'),
        gajiDefault,
        tunjDefault,
        sanitizeInput_(data.Status_Aktif || 'Aktif'),
        nowStr
      ];
      sheet.appendRow(newRow);

      // Opsional: otomatis buatkan akun login karyawan jika diminta. Tidak ada password default.
      if (data.createLoginAccount && data.loginUsername) {
        if (!data.loginPassword || String(data.loginPassword).length < 10) {
          return { success: false, message: 'Karyawan tersimpan, tetapi akun login belum dibuat. Password harus minimal 10 karakter.' };
        }
        const userSheet = ss.getSheetByName(SHEETS.USERS);
        const existingUsers = readSheetObjects_(SHEETS.USERS);
        const dup = existingUsers.some(function(u) {
          return String(u.Username).toLowerCase() === String(data.loginUsername).trim().toLowerCase();
        });
        if (!dup) {
          const usrId = 'USR-' + String(existingUsers.length + 1).padStart(3, '0');
          userSheet.appendRow([
            usrId,
            sanitizeInput_(data.loginUsername),
            hashPassword_(data.loginPassword),
            'Karyawan',
            newId,
            sanitizeInput_(data.Nama_Lengkap),
            sanitizeInput_(data.Jenjang_Jabatan || 'Staf'),
            'Aktif'
          ]);
        }
      }
      return { success: true, message: 'Karyawan baru berhasil ditambahkan (' + newId + ').' };
    }
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteEmployee(session, idKaryawan) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(SHEETS.KARYAWAN);
    const rows = readSheetObjects_(SHEETS.KARYAWAN);
    const target = rows.find(function(r) { return String(r.ID_Karyawan) === String(idKaryawan); });
    if (!target) return { success: false, message: 'Karyawan tidak ditemukan.' };
    sheet.deleteRow(target._rowIndex);
    return { success: true, message: 'Data karyawan berhasil dihapus.' };
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

function saveUserAccount(session, data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    data = data || {};
    if (!data.Username || !data.Role) {
      return { success: false, message: 'Username dan Role wajib diisi.' };
    }
    if (data.Role !== 'Admin HRD' && data.Role !== 'Karyawan') {
      return { success: false, message: 'Role akun tidak valid.' };
    }
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(SHEETS.USERS);
    const users = readSheetObjects_(SHEETS.USERS);

    if (data.ID_User) {
      const target = users.find(function(u) { return String(u.ID_User) === String(data.ID_User); });
      if (!target) return { success: false, message: 'Akun user tidak ditemukan.' };
      if (data.Password && String(data.Password).length < 10) {
        return { success: false, message: 'Password baru minimal 10 karakter.' };
      }
      const row = [
        target.ID_User,
        sanitizeInput_(data.Username),
        data.Password ? hashPassword_(data.Password) : target.Password,
        sanitizeInput_(data.Role),
        sanitizeInput_(data.ID_Karyawan || ''),
        sanitizeInput_(data.Nama_Lengkap || data.Username),
        sanitizeInput_(data.Jenjang_Jabatan || 'Staf'),
        sanitizeInput_(data.Status_Aktif || 'Aktif')
      ];
      sheet.getRange(target._rowIndex, 1, 1, row.length).setValues([row]);
      return { success: true, message: 'Akun pengguna berhasil diperbarui.' };
    } else {
      const dup = users.some(function(u) {
        return String(u.Username).toLowerCase() === String(data.Username).trim().toLowerCase();
      });
      if (dup) return { success: false, message: 'Username sudah digunakan.' };
      if (!data.Password || String(data.Password).length < 10) {
        return { success: false, message: 'Password akun baru minimal 10 karakter.' };
      }
      const newId = 'USR-' + String(users.length + 1).padStart(3, '0') + '-' + Math.floor(10 + Math.random() * 89);
      sheet.appendRow([
        newId,
        sanitizeInput_(data.Username),
        hashPassword_(data.Password),
        sanitizeInput_(data.Role),
        sanitizeInput_(data.ID_Karyawan || ''),
        sanitizeInput_(data.Nama_Lengkap || data.Username),
        sanitizeInput_(data.Jenjang_Jabatan || 'Staf'),
        sanitizeInput_(data.Status_Aktif || 'Aktif')
      ]);
      return { success: true, message: 'Akun pengguna baru berhasil dibuat.' };
    }
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

function deleteUserAccount(session, idUser) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(SHEETS.USERS);
    const users = readSheetObjects_(SHEETS.USERS);
    const target = users.find(function(u) { return String(u.ID_User) === String(idUser); });
    if (!target) return { success: false, message: 'Akun tidak ditemukan.' };
    const adminCount = users.filter(function(u) { return u.Role === 'Admin HRD'; }).length;
    if (target.Role === 'Admin HRD' && adminCount <= 1) {
      return { success: false, message: 'Minimal harus tersisa satu akun Admin HRD.' };
    }
    sheet.deleteRow(target._rowIndex);
    return { success: true, message: 'Akun pengguna dihapus.' };
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// ABSENSI DIGITAL (JADWAL KHUSUS JUMAT 16:30, GPS & KAMERA DEPAN/INTERNAL)
// ============================================================================
function timeToMinutes_(hhmm) {
  const parts = String(hhmm || '00:00').split(':');
  return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
}

function calculateDistanceMeters_(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function recordAttendance(session, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    session = verifySession_(session);
    payload = payload || {};
    const isAdmin = session.role === 'Admin HRD';
    const targetEmpId = isAdmin && payload.idKaryawan ? String(payload.idKaryawan) : String(session.idKaryawan);
    if (!targetEmpId) {
      return { success: false, message: 'ID Karyawan tidak teridentifikasi pada akun ini.' };
    }

    const employees = readSheetObjects_(SHEETS.KARYAWAN);
    const emp = employees.find(function(e) { return String(e.ID_Karyawan) === targetEmpId; });
    if (!emp) {
      return { success: false, message: 'Data karyawan (' + targetEmpId + ') tidak ditemukan.' };
    }

    if (!payload.hasPhoto) {
      return { success: false, message: 'Foto bukti wajah dari kamera depan/internal wajib diambil sebelum absensi.' };
    }

    const config = getConfigMap_();
    // Validasi GPS jika diaktifkan
    if (payload.lat && payload.lng) {
      const officeLat = parseFloat(config.lat_kantor || '-0.8917');
      const officeLng = parseFloat(config.lng_kantor || '119.8707');
      const maxRadius = parseFloat(config.radius_gps_meter || '250');
      const dist = calculateDistanceMeters_(parseFloat(payload.lat), parseFloat(payload.lng), officeLat, officeLng);
      if (String(config.validasi_gps_ketat).toLowerCase() === 'ya' && dist > maxRadius) {
        return {
          success: false,
          message: 'Lokasi GPS berada ' + dist + 'm dari kantor (maksimal ' + maxRadius + 'm).'
        };
      }
    }

    const now = new Date();
    const todayStr = formatDateYMD_(now);
    const currentTimeStr = formatTimeHM_(now);
    const dayName = getIndonesianDayName_(now);
    const isFriday = (dayName === 'Jumat');

    const jamMasukCfg = config.jam_masuk || '08:00';
    // Aturan khusus hari Jumat pulang jam 16:30, Senin-Kamis jam 16:00
    const targetPulangCfg = isFriday
      ? (config.jam_pulang_jumat || '16:30')
      : (config.jam_pulang_senin_kamis || '16:00');
    const toleransiMenit = parseInt(config.toleransi_terlambat_menit || '10', 10);

    const ss = getSpreadsheet_();
    const attSheet = ss.getSheetByName(SHEETS.ABSENSI);
    const allAtt = readSheetObjects_(SHEETS.ABSENSI);
    const existingToday = allAtt.find(function(a) {
      return String(a.Tanggal) === todayStr && String(a.ID_Karyawan) === targetEmpId;
    });

    const tipe = payload.tipe === 'Pulang' ? 'Pulang' : 'Masuk';
    const gpsString = (payload.lat && payload.lng)
      ? (Number(payload.lat).toFixed(6) + ', ' + Number(payload.lng).toFixed(6))
      : 'Tidak terdeteksi';
    const cameraInfo = sanitizeInput_(payload.cameraLabel || 'Kamera Depan/Internal');

    if (tipe === 'Masuk') {
      if (existingToday) {
        return { success: false, message: 'Anda sudah melakukan absensi masuk hari ini pada pukul ' + existingToday.Jam_Masuk + '.' };
      }

      const masukMin = timeToMinutes_(currentTimeStr);
      const targetMasukMin = timeToMinutes_(jamMasukCfg);
      const diffLate = masukMin - targetMasukMin;
      const menitTerlambat = diffLate > toleransiMenit ? diffLate : 0;
      const statusHadir = menitTerlambat > 0 ? 'Terlambat' : 'Tepat Waktu';

      const newId = 'ATT-' + todayStr.replace(/-/g, '') + '-' + String(allAtt.length + 1).padStart(3, '0');
      const newRow = [
        newId,
        todayStr,
        dayName,
        emp.ID_Karyawan,
        emp.Nama_Lengkap,
        emp.Jenjang_Jabatan,
        currentTimeStr,
        '',
        targetPulangCfg,
        0,
        menitTerlambat,
        statusHadir,
        gpsString,
        cameraInfo,
        'Terverifikasi Kamera',
        sanitizeInput_(payload.catatan || '')
      ];
      attSheet.appendRow(newRow);
      return {
        success: true,
        message: 'Absensi MASUK berhasil pukul ' + currentTimeStr + ' (' + statusHadir + '). Target pulang hari ini (' + dayName + '): ' + targetPulangCfg + '.'
      };
    } else {
      // Absensi Pulang
      if (!existingToday) {
        return { success: false, message: 'Belum ada data absensi masuk hari ini. Silakan lakukan absensi masuk terlebih dahulu.' };
      }
      if (existingToday.Jam_Pulang && String(existingToday.Jam_Pulang).trim() !== '') {
        return { success: false, message: 'Anda sudah melakukan absensi pulang hari ini pada pukul ' + existingToday.Jam_Pulang + '.' };
      }

      const masukMin = timeToMinutes_(existingToday.Jam_Masuk);
      const pulangMin = timeToMinutes_(currentTimeStr);
      const targetPulangMin = timeToMinutes_(targetPulangCfg);
      const durasiMenit = Math.max(0, pulangMin - masukMin);

      let finalStatus = existingToday.Status_Kehadiran;
      if (pulangMin < targetPulangMin) {
        finalStatus = finalStatus + ' & Pulang Awal (<' + targetPulangCfg + ')';
      } else {
        finalStatus = (Number(existingToday.Menit_Terlambat) > 0) ? 'Hadir (Terlambat)' : 'Hadir Lengkap';
      }

      const updatedRow = [
        existingToday.ID_Absensi,
        existingToday.Tanggal,
        existingToday.Hari || dayName,
        existingToday.ID_Karyawan,
        existingToday.Nama_Karyawan,
        existingToday.Jenjang_Jabatan,
        existingToday.Jam_Masuk,
        currentTimeStr,
        targetPulangCfg,
        durasiMenit,
        existingToday.Menit_Terlambat,
        finalStatus,
        existingToday.Koordinat_GPS + ' | Out: ' + gpsString,
        cameraInfo,
        'Terverifikasi Kamera',
        sanitizeInput_(payload.catatan || existingToday.Catatan || '')
      ];
      attSheet.getRange(existingToday._rowIndex, 1, 1, updatedRow.length).setValues([updatedRow]);
      return {
        success: true,
        message: 'Absensi PULANG berhasil pukul ' + currentTimeStr + ' (Durasi kerja: ' + durasiMenit + ' menit, Target ' + dayName + ': ' + targetPulangCfg + ').'
      };
    }
  } catch (err) {
    return { success: false, message: 'Gagal menyimpan absensi: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// LAPORAN KINERJA HARIAN & AUTOMATIC SCORING
// ============================================================================
function submitDailyPerformance(session, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    session = verifySession_(session);
    payload = payload || {};
    if (!payload.judulAktivitas || !payload.deskripsiProgres) {
      return { success: false, message: 'Judul aktivitas dan deskripsi progres wajib diisi.' };
    }

    const isAdmin = session.role === 'Admin HRD';
    const targetEmpId = isAdmin && payload.idKaryawan ? String(payload.idKaryawan) : String(session.idKaryawan);
    const employees = readSheetObjects_(SHEETS.KARYAWAN);
    const emp = employees.find(function(e) { return String(e.ID_Karyawan) === targetEmpId; });
    if (!emp) {
      return { success: false, message: 'Data karyawan tidak ditemukan.' };
    }

    const config = getConfigMap_();
    const bobotHadir = parseFloat(config.bobot_skor_kehadiran || '40');
    const bobotDurasi = parseFloat(config.bobot_skor_durasi || '30');
    const bobotLaporan = parseFloat(config.bobot_skor_laporan || '30');

    const now = new Date();
    const tanggalStr = payload.tanggal || formatDateYMD_(now);
    const allAtt = readSheetObjects_(SHEETS.ABSENSI);
    const attToday = allAtt.find(function(a) {
      return String(a.Tanggal) === tanggalStr && String(a.ID_Karyawan) === targetEmpId;
    });

    // 1. Komponen Skor Ketepatan Kehadiran (0 - 100)
    let rawHadirScore = 0;
    let rawDurasiScore = 0;
    if (attToday) {
      const telat = Number(attToday.Menit_Terlambat) || 0;
      rawHadirScore = Math.max(40, 100 - (telat * 2));

      const isFri = String(attToday.Hari) === 'Jumat';
      const targetDurasi = isFri ? 510 : 480; // 08.00-16.30 (510m) vs 08.00-16.00 (480m)
      const actualDurasi = Number(attToday.Durasi_Menit) || 0;
      if (actualDurasi > 0) {
        rawDurasiScore = Math.min(100, Math.round((actualDurasi / targetDurasi) * 100));
      } else {
        // Belum pulang namun sudah absen masuk
        rawDurasiScore = 75;
      }
    } else {
      rawHadirScore = 0;
      rawDurasiScore = 0;
    }

    // 2. Komponen Skor Kelengkapan Laporan & Progres (0 - 100)
    const progresPct = Math.min(100, Math.max(0, Number(payload.persentaseProgres) || 0));
    const descLenBonus = String(payload.deskripsiProgres).trim().length >= 30 ? 100 : 80;
    const rawLaporanScore = Math.round((progresPct * 0.7) + (descLenBonus * 0.3));

    const skorKehadiranWeighted = Math.round(((rawHadirScore * bobotHadir) + (rawDurasiScore * bobotDurasi)) / 100);
    const skorKelengkapanWeighted = Math.round((rawLaporanScore * bobotLaporan) / 100);
    const skorTotal = Math.min(100, skorKehadiranWeighted + skorKelengkapanWeighted);

    const ss = getSpreadsheet_();
    const perfSheet = ss.getSheetByName(SHEETS.KINERJA);
    const allPerf = readSheetObjects_(SHEETS.KINERJA);
    const newId = 'PRF-' + tanggalStr.replace(/-/g, '') + '-' + String(allPerf.length + 1).padStart(3, '0');

    perfSheet.appendRow([
      newId,
      tanggalStr,
      emp.ID_Karyawan,
      emp.Nama_Lengkap,
      emp.Jenjang_Jabatan,
      sanitizeInput_(payload.judulAktivitas),
      sanitizeInput_(payload.deskripsiProgres),
      progresPct,
      sanitizeInput_(payload.statusTugas || (progresPct >= 100 ? 'Selesai' : 'Berjalan')),
      skorKehadiranWeighted,
      skorKelengkapanWeighted,
      skorTotal,
      formatTimestamp_(now)
    ]);

    return {
      success: true,
      message: 'Laporan kinerja tersimpan. Skor kinerja otomatis hari ini: ' + skorTotal + '/100.'
    };
  } catch (err) {
    return { success: false, message: 'Gagal menyimpan laporan kinerja: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// PAYROLL MANAGEMENT (GAJI POKOK & TUNJANGAN OPSIONAL + KOMPONEN POTONGAN)
// ============================================================================
function savePayroll(session, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    if (!payload.periodeBulan || !payload.idKaryawan) {
      return { success: false, message: 'Periode bulan dan karyawan wajib dipilih.' };
    }

    const employees = readSheetObjects_(SHEETS.KARYAWAN);
    const emp = employees.find(function(e) { return String(e.ID_Karyawan) === String(payload.idKaryawan); });
    if (!emp) return { success: false, message: 'Karyawan tidak ditemukan.' };

    const periode = String(payload.periodeBulan).trim(); // YYYY-MM
    const allAtt = readSheetObjects_(SHEETS.ABSENSI).filter(function(a) {
      return String(a.ID_Karyawan) === emp.ID_Karyawan && String(a.Tanggal).startsWith(periode);
    });
    const allPerf = readSheetObjects_(SHEETS.KINERJA).filter(function(p) {
      return String(p.ID_Karyawan) === emp.ID_Karyawan && String(p.Tanggal).startsWith(periode);
    });

    const totalHadir = allAtt.length;
    const totalTerlambat = allAtt.reduce(function(acc, cur) { return acc + (Number(cur.Menit_Terlambat) || 0); }, 0);
    const rataSkor = allPerf.length > 0
      ? Math.round(allPerf.reduce(function(acc, cur) { return acc + (Number(cur.Skor_Total) || 0); }, 0) / allPerf.length)
      : 0;

    // Dua komponen gaji opsional (boleh kosong / 0 sesuai jenjang jabatan)
    const gajiPokok = (payload.gajiPokok !== '' && payload.gajiPokok !== null && payload.gajiPokok !== undefined)
      ? Math.max(0, Number(payload.gajiPokok) || 0) : 0;
    const tunjanganKinerja = (payload.tunjanganKinerja !== '' && payload.tunjanganKinerja !== null && payload.tunjanganKinerja !== undefined)
      ? Math.max(0, Number(payload.tunjanganKinerja) || 0) : 0;
    const lemburBonus = (payload.lemburBonus !== '' && payload.lemburBonus !== null && payload.lemburBonus !== undefined)
      ? Math.max(0, Number(payload.lemburBonus) || 0) : 0;

    // Komponen potongan dinamis
    const potonganArr = Array.isArray(payload.potonganList) ? payload.potonganList : [];
    const cleanPotongan = potonganArr
      .filter(function(item) { return item && String(item.nama || '').trim() !== '' && (Number(item.nominal) || 0) > 0; })
      .map(function(item) {
        return {
          nama: sanitizeInput_(item.nama),
          nominal: Math.max(0, Number(item.nominal) || 0)
        };
      });

    const totalPotongan = cleanPotongan.reduce(function(acc, cur) { return acc + cur.nominal; }, 0);
    const totalBruto = gajiPokok + tunjanganKinerja + lemburBonus;
    const gajiBersih = Math.max(0, totalBruto - totalPotongan);

    const ss = getSpreadsheet_();
    const paySheet = ss.getSheetByName(SHEETS.PENGGAJIAN);
    const allPay = readSheetObjects_(SHEETS.PENGGAJIAN);
    const nowStr = formatTimestamp_(new Date());

    const existing = payload.idPayroll
      ? allPay.find(function(r) { return String(r.ID_Payroll) === String(payload.idPayroll); })
      : allPay.find(function(r) {
          return String(r.Periode_Bulan) === periode && String(r.ID_Karyawan) === emp.ID_Karyawan;
        });

    const payId = existing
      ? existing.ID_Payroll
      : ('PAY-' + periode.replace(/-/g, '') + '-' + String(allPay.length + 1).padStart(3, '0'));

    const rowData = [
      payId,
      periode,
      emp.ID_Karyawan,
      emp.Nama_Lengkap,
      emp.Email || '',
      emp.Jenjang_Jabatan,
      emp.Divisi + ' - ' + emp.Jabatan,
      totalHadir,
      totalTerlambat,
      rataSkor,
      gajiPokok,
      tunjanganKinerja,
      lemburBonus,
      JSON.stringify(cleanPotongan),
      totalPotongan,
      gajiBersih,
      sanitizeInput_(payload.statusPayroll || 'Final'),
      nowStr
    ];

    if (existing) {
      paySheet.getRange(existing._rowIndex, 1, 1, rowData.length).setValues([rowData]);
      return { success: true, message: 'Data payroll ' + emp.Nama_Lengkap + ' periode ' + periode + ' berhasil diperbarui.' };
    } else {
      paySheet.appendRow(rowData);
      return { success: true, message: 'Data payroll ' + emp.Nama_Lengkap + ' periode ' + periode + ' berhasil disimpan.' };
    }
  } catch (err) {
    return { success: false, message: 'Gagal memproses payroll: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

function deletePayroll(session, idPayroll) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(SHEETS.PENGGAJIAN);
    const rows = readSheetObjects_(SHEETS.PENGGAJIAN);
    const target = rows.find(function(r) { return String(r.ID_Payroll) === String(idPayroll); });
    if (!target) return { success: false, message: 'Data payroll tidak ditemukan.' };
    sheet.deleteRow(target._rowIndex);
    return { success: true, message: 'Data payroll berhasil dihapus.' };
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// INVOICE GENERATOR & KIRIM EMAIL SLIP GAJI (MailApp)
// ============================================================================
function generateInvoice(session, idPayroll, keterangan) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    const allPay = readSheetObjects_(SHEETS.PENGGAJIAN);
    const pay = allPay.find(function(p) { return String(p.ID_Payroll) === String(idPayroll); });
    if (!pay) return { success: false, message: 'Data payroll tidak ditemukan.' };

    const ss = getSpreadsheet_();
    const invSheet = ss.getSheetByName(SHEETS.INVOICE);
    const allInv = readSheetObjects_(SHEETS.INVOICE);

    const existingInv = allInv.find(function(i) { return String(i.ID_Payroll) === String(idPayroll); });
    if (existingInv) {
      return { success: true, message: 'Invoice untuk payroll ini sudah tersedia (' + existingInv.Nomor_Invoice + ').', invoice: existingInv };
    }

    const todayStr = formatDateYMD_(new Date());
    const seq = String(allInv.length + 1).padStart(4, '0');
    const idInv = 'INV-' + String(pay.Periode_Bulan).replace(/-/g, '') + '-' + seq;
    const nomorInv = 'INV/ATT/' + String(pay.Periode_Bulan).replace(/-/g, '') + '/' + seq;

    const newRow = [
      idInv,
      nomorInv,
      pay.ID_Payroll,
      pay.Periode_Bulan,
      pay.ID_Karyawan,
      pay.Nama_Karyawan,
      pay.Email_Karyawan || '',
      pay.Jenjang_Jabatan,
      pay.Divisi_Jabatan,
      Number(pay.Gaji_Bersih) || 0,
      'Terbit',
      'Belum Dikirim',
      todayStr,
      sanitizeInput_(keterangan || 'Pembayaran Kompensasi & Kinerja Periode ' + pay.Periode_Bulan)
    ];

    invSheet.appendRow(newRow);
    return { success: true, message: 'Invoice resmi berhasil diterbitkan: ' + nomorInv };
  } catch (err) {
    return { success: false, message: 'Gagal menerbitkan invoice: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

function sendInvoiceEmail(session, idInvoice) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    const ss = getSpreadsheet_();
    const invSheet = ss.getSheetByName(SHEETS.INVOICE);
    const allInv = readSheetObjects_(SHEETS.INVOICE);
    const inv = allInv.find(function(i) { return String(i.ID_Invoice) === String(idInvoice); });
    if (!inv) return { success: false, message: 'Invoice tidak ditemukan.' };

    const allPay = readSheetObjects_(SHEETS.PENGGAJIAN);
    const pay = allPay.find(function(p) { return String(p.ID_Payroll) === String(inv.ID_Payroll); }) || {};
    const config = getConfigMap_();

    const recipientEmail = String(inv.Email_Karyawan || pay.Email_Karyawan || '').trim();
    if (!recipientEmail || !recipientEmail.includes('@')) {
      return { success: false, message: 'Alamat email karyawan belum terdaftar atau tidak valid pada master karyawan.' };
    }

    const formatRp = function(num) {
      return 'Rp ' + (Number(num) || 0).toLocaleString('id-ID');
    };

    let potonganHtml = '<tr><td style="padding:6px 0;color:#64748b;">Tidak ada potongan</td><td style="text-align:right;">Rp 0</td></tr>';
    try {
      const potList = JSON.parse(pay.Detail_Potongan || '[]');
      if (Array.isArray(potList) && potList.length > 0) {
        potonganHtml = potList.map(function(pt) {
          return '<tr><td style="padding:6px 0;color:#dc2626;">Potongan: ' + pt.nama + '</td>' +
                 '<td style="text-align:right;color:#dc2626;">- ' + formatRp(pt.nominal) + '</td></tr>';
        }).join('');
      }
    } catch (e) {}

    const subject = '[' + (config.nama_perusahaan || 'Attendly') + '] Invoice Penggajian ' + inv.Nomor_Invoice + ' (' + inv.Periode_Bulan + ')';
    const htmlBody =
      '<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">' +
        '<div style="background:#0B1120;color:#ffffff;padding:24px;">' +
          '<h2 style="margin:0;font-size:20px;">' + (config.nama_perusahaan || 'Attendly HR') + '</h2>' +
          '<p style="margin:4px 0 0;color:#94a3b8;font-size:13px;">' + (config.alamat_perusahaan || '') + '</p>' +
        '</div>' +
        '<div style="padding:24px;background:#ffffff;">' +
          '<p style="margin-top:0;">Halo <strong>' + inv.Nama_Karyawan + '</strong>,</p>' +
          '<p style="color:#475569;font-size:14px;">Berikut adalah rincian Invoice Penggajian Anda untuk periode <strong>' + inv.Periode_Bulan + '</strong>:</p>' +
          '<table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">' +
            '<tr><td style="padding:6px 0;color:#64748b;">Nomor Invoice</td><td style="text-align:right;font-weight:bold;">' + inv.Nomor_Invoice + '</td></tr>' +
            '<tr><td style="padding:6px 0;color:#64748b;">Jenjang / Divisi</td><td style="text-align:right;">' + inv.Jenjang_Jabatan + ' (' + inv.Divisi_Jabatan + ')</td></tr>' +
            '<tr><td style="padding:6px 0;color:#64748b;">Total Kehadiran / Skor Kinerja</td><td style="text-align:right;">' + (pay.Total_Hadir || 0) + ' Hari / ' + (pay.Rata_Skor_Kinerja || 0) + ' Poin</td></tr>' +
            '<tr><td colspan="2" style="border-top:1px solid #e2e8f0;padding-top:8px;"></td></tr>' +
            '<tr><td style="padding:6px 0;">Gaji Pokok</td><td style="text-align:right;">' + formatRp(pay.Gaji_Pokok) + '</td></tr>' +
            '<tr><td style="padding:6px 0;">Tunjangan Kinerja</td><td style="text-align:right;">' + formatRp(pay.Tunjangan_Kinerja) + '</td></tr>' +
            '<tr><td style="padding:6px 0;">Lembur / Bonus</td><td style="text-align:right;">' + formatRp(pay.Lembur_Bonus) + '</td></tr>' +
            potonganHtml +
            '<tr><td colspan="2" style="border-top:2px solid #0B1120;padding-top:10px;"></td></tr>' +
            '<tr><td style="padding:8px 0;font-size:16px;font-weight:bold;color:#0B1120;">Total Diterima (Gaji Bersih)</td>' +
            '<td style="text-align:right;font-size:16px;font-weight:bold;color:#10B981;">' + formatRp(inv.Total_Nominal) + '</td></tr>' +
          '</table>' +
          '<p style="font-size:12px;color:#94a3b8;margin-bottom:0;">Dokumen ini diterbitkan secara otomatis oleh sistem Attendly HR.</p>' +
        '</div>' +
      '</div>';

    MailApp.sendEmail({
      to: recipientEmail,
      subject: subject,
      htmlBody: htmlBody
    });

    const sentStatus = 'Terkirim (' + formatTimestamp_(new Date()) + ')';
    invSheet.getRange(inv._rowIndex, 12).setValue(sentStatus);

    return { success: true, message: 'Invoice berhasil dikirim ke email ' + recipientEmail };
  } catch (err) {
    return { success: false, message: 'Gagal mengirim email invoice: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// KONFIGURASI SISTEM (KHUSUS ADMIN HRD)
// ============================================================================
function saveConfiguration(session, configUpdates) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    verifyAdmin_(session);
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(SHEETS.KONFIGURASI);
    const rows = readSheetObjects_(SHEETS.KONFIGURASI);

    Object.keys(configUpdates).forEach(function(key) {
      const found = rows.find(function(r) { return String(r.Key_Config) === String(key); });
      if (found) {
        sheet.getRange(found._rowIndex, 2).setValue(sanitizeInput_(configUpdates[key]));
      }
    });

    return { success: true, message: 'Konfigurasi operasional berhasil diperbarui.' };
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}