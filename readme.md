# ATTENDLY — Hybrid Web App

Smart Attendance, Performance & Payroll Management.

Proyek ini memisahkan frontend statis (Vercel), API proxy (Vercel Serverless Function), backend (Google Apps Script), dan penyimpanan (Google Sheets existing).

> **Status:** source project sudah dirakit dan pemeriksaan statis lokal dilakukan. Deployment Vercel/GAS dan koneksi ke spreadsheet produksi belum dilakukan atau diverifikasi dari paket ini.

## 1. Arsitektur

```text
Browser
  |
  | HTTPS /api/proxy
  v
Vercel frontend + Serverless Function
  |
  | HTTPS POST + shared secret (server-side)
  v
Google Apps Script Web App (/exec)
  |
  | SpreadsheetApp
  v
Google Sheets existing
```

Frontend tidak mengakses Google Sheets secara langsung. Business logic dan validasi akses berada di `backend/Code.gs`. Proxy hanya meneruskan operasi yang diizinkan.

## 2. Struktur direktori

```text
ATTENDLY-Hybrid-Web-App/
├── frontend/
│   ├── index.html
│   ├── css/
│   │   └── style.css
│   ├── js/
│   │   └── main.js
│   └── icons/
│       └── .gitkeep
├── backend/
│   ├── Code.gs
│   └── appsscript.json
├── api/
│   └── proxy.mjs
├── vercel.json
└── README.md
```

## 3. Kebutuhan

- Akun Google dengan akses editor ke spreadsheet existing.
- Google Apps Script project.
- Akun Vercel.
- Browser modern dengan HTTPS untuk kamera/GPS (fitur browser tersebut memerlukan secure context dan izin pengguna).
- GitHub opsional untuk version control dan import project ke Vercel.

Frontend memakai library CDN yang sudah digunakan aplikasi sumber: Tailwind CSS, Google Fonts, Font Awesome, Chart.js, QRCode.js, dan jsQR. Pastikan koneksi internet tersedia untuk memuat library tersebut.

## 4. Persiapan Google Sheets existing

Backend mengharapkan tujuh sheet berikut:

| Sheet | Identifier utama yang digunakan |
|---|---|
| `Users` | `ID_User` |
| `Karyawan` | `ID_Karyawan` |
| `Absensi` | `ID_Absensi` |
| `Laporan_Kinerja` | `ID_Laporan` |
| `Penggajian` | `ID_Payroll` |
| `Invoice` | `ID_Invoice` |
| `Konfigurasi` | `Key_Config` |

Gunakan spreadsheet existing dan pastikan nama sheet serta header kolom sesuai dengan skema yang sudah dipakai aplikasi lama.

**Perlindungan data:** `setupDatabase()` pada versi ini sengaja dinonaktifkan. Jangan menjalankan fungsi setup/migrasi lain yang membuat ulang sheet. Jangan menghapus, mengosongkan, mengganti nama, atau mengubah header sheet produksi sebagai bagian dari deployment ini. Lakukan backup spreadsheet secara terpisah sebelum perubahan operasional apa pun.

### Mendapatkan Spreadsheet ID

Dari URL Google Sheets:

`https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit`

Salin bagian `SPREADSHEET_ID` saja. Jangan menaruh ID atau credential pada source frontend atau repository publik.

## 5. Konfigurasi Google Apps Script

1. Buat/buka project Google Apps Script.
2. Ganti isi `Code.gs` dengan file `backend/Code.gs` dari paket ini.
3. Buka **Project Settings → Show "appsscript.json" manifest file**.
4. Ganti manifest dengan `backend/appsscript.json`.
5. Pada **Project Settings → Script Properties**, tambahkan dua property:

| Property | Value |
|---|---|
| `ATTENDLY_SPREADSHEET_ID` | Spreadsheet ID existing |
| `ATTENDLY_PROXY_SECRET` | Secret acak rahasia, minimal 32 karakter |

Buat secret acak yang kuat. Contoh membuatnya secara lokal dengan Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Jangan menggunakan contoh secret publik, jangan commit secret, dan jangan mengirimkannya di chat. Nilai `ATTENDLY_PROXY_SECRET` harus sama persis di Script Properties GAS dan Environment Variables Vercel.

### Deploy GAS Web App

1. Klik **Deploy → New deployment**.
2. Pilih type **Web app**.
3. Execute as: **Me** (akun pemilik/deployer yang memiliki akses ke spreadsheet).
4. Who has access: **Anyone** agar Vercel dapat mencapai endpoint publik. Akses aplikasi tetap dibatasi oleh shared secret yang diperiksa `doPost(e)` dan autentikasi pengguna di backend.
5. Deploy dan selesaikan otorisasi OAuth yang diminta Google.
6. Salin URL Web App yang berakhiran `/exec`.
7. Setelah setiap perubahan `Code.gs` atau manifest yang relevan, buat deployment version baru dan pastikan deployment aktif menggunakan versi terbaru.

`doGet(e)` hanya memberikan health status minimal. Operasi aplikasi menggunakan `doPost(e)` dengan shared secret.

## 6. Konfigurasi Vercel

Import repository/folder proyek ini ke Vercel. Root Directory harus berada di root `ATTENDLY-Hybrid-Web-App` (folder yang berisi `vercel.json`, `api/`, dan `frontend/`). Tidak diperlukan build command untuk frontend statis.

Tambahkan Environment Variables berikut pada Vercel (Production, dan Preview/Development bila lingkungan tersebut akan digunakan):

| Variable | Value |
|---|---|
| `GAS_WEB_APP_URL` | URL GAS Web App lengkap yang berakhiran `/exec` |
| `ATTENDLY_PROXY_SECRET` | Nilai yang sama dengan Script Property GAS |

Setelah menyimpan Environment Variables, lakukan redeploy agar fungsi serverless membaca nilai terbaru.

Jangan membuat variable dengan prefix `NEXT_PUBLIC_` atau memasukkan secret ke HTML/JS/CSS. Jangan pernah menyimpan `ATTENDLY_PROXY_SECRET` pada `frontend/js/main.js`.

## 7. Routing dan endpoint

- Frontend: `/`
- API: `/api/proxy`
- Health check proxy: `GET /api/proxy`
- Operasi aplikasi: `POST /api/proxy`

Request POST frontend menggunakan bentuk:

```json
{
  "fn": "getAppData",
  "args": [{ "token": "session-token" }]
}
```

Proxy menambahkan `proxyKey` dari environment variable di sisi server sebelum meneruskan request ke GAS. Browser tidak menerima nilai shared secret.

### Allowlist fungsi

1. `loginUser`
2. `logoutSession`
3. `getAppData`
4. `saveEmployee`
5. `deleteEmployee`
6. `saveUserAccount`
7. `deleteUserAccount`
8. `recordAttendance`
9. `submitDailyPerformance`
10. `savePayroll`
11. `deletePayroll`
12. `generateInvoice`
13. `sendInvoiceEmail`
14. `saveConfiguration`

Fungsi di luar allowlist ditolak oleh proxy dan dispatcher GAS.

## 8. Authentication dan session

- Login memeriksa akun aktif pada sheet `Users`.
- Backend menerbitkan token session dan menyimpan keterkaitannya di Script Cache dengan TTL enam jam.
- Setiap operasi terlindungi memverifikasi token serta membaca role/status akun dari backend.
- Logout mencabut token dari Script Cache.
- Password existing dalam format plaintext tetap didukung untuk kompatibilitas sementara dan tidak otomatis ditulis ulang ke spreadsheet.
- Password yang dibuat/diperbarui melalui mekanisme hash pada source ini menggunakan salted SHA-256. Ini merupakan langkah transisi, bukan pengganti password hashing adaptif khusus seperti Argon2id/bcrypt untuk sistem berisiko tinggi. Rencanakan migrasi password yang lebih kuat sebelum penggunaan sensitif/berskala besar.

Jangan mengaktifkan kembali akun demo atau menambahkan kredensial bawaan ke frontend. Pastikan akun pengguna yang valid tersedia di sheet `Users` dan statusnya aktif.

## 9. Data migration

Paket ini **tidak menyalin atau memindahkan record**. Database tetap Google Sheets existing. Backend memeriksa keberadaan tujuh sheet dan menolak melanjutkan jika ada sheet yang hilang; ia tidak membuat sheet secara otomatis.

Sebelum deployment produksi:

1. Buat backup spreadsheet melalui fasilitas Google Sheets/Drive.
2. Periksa nama sheet dan header tanpa mengubah data.
3. Verifikasi Script Property `ATTENDLY_SPREADSHEET_ID`.
4. Jalankan health check dan uji login menggunakan akun uji yang sah.
5. Uji CRUD secara terbatas dengan data uji yang telah disetujui, bukan data produksi.
6. Rekonsiliasi hasil sebelum penggunaan operasional.

## 10. Backup dan restore

- Buat salinan spreadsheet melalui Google Drive sebelum deployment atau perubahan skema.
- Simpan salinan source code dan tag/commit Git sebelum rilis.
- Untuk rollback frontend/proxy, redeploy commit Vercel sebelumnya.
- Untuk rollback GAS, pilih deployment version sebelumnya melalui **Deploy → Manage deployments**.
- Untuk pemulihan data, gunakan salinan spreadsheet yang dibuat sebelum perubahan. Jangan melakukan restore dengan menimpa spreadsheet produksi tanpa pemeriksaan dan persetujuan pemilik data.

## 11. Testing dan checklist deployment

### Pemeriksaan lokal yang sudah dilakukan pada paket

- Syntax check JavaScript frontend.
- Syntax check proxy Node.js.
- Syntax check `Code.gs` setelah diperlakukan sebagai source JavaScript.
- Validasi JSON `vercel.json` dan `appsscript.json`.
- Simulasi proxy untuk health response, POST forwarding, server-side secret injection, allowlist, metode, dan Content-Type.
- Pencocokan 14 fungsi frontend, allowlist proxy, dan dispatcher GAS.

Pemeriksaan tersebut bukan pengganti uji live terhadap akun Google, deployment GAS, spreadsheet, atau project Vercel.

### Checklist live

- [ ] `ATTENDLY_SPREADSHEET_ID` benar di Script Properties.
- [ ] `ATTENDLY_PROXY_SECRET` sama di GAS dan Vercel.
- [ ] GAS Web App deployment aktif menggunakan source terbaru.
- [ ] URL `GAS_WEB_APP_URL` valid dan berakhiran `/exec`.
- [ ] Vercel Environment Variables telah disimpan dan redeploy.
- [ ] `GET https://DOMAIN-VERCEL/api/proxy` mengembalikan `success: true`.
- [ ] Login dengan akun valid berhasil.
- [ ] Role Admin HRD dan Karyawan diuji terpisah.
- [ ] Dashboard dan seluruh modul memuat data sesuai role.
- [ ] Kamera, GPS, QR scanner diuji melalui HTTPS dan izin browser.
- [ ] CRUD karyawan, absensi, kinerja, payroll, invoice, konfigurasi diuji pada data uji.
- [ ] Cetak invoice dan email diuji dengan persetujuan penerima.
- [ ] Tidak ada credential atau shared secret pada DevTools/source frontend.
- [ ] Tidak ada error kritis di Vercel Function Logs dan Apps Script Executions.

## 12. Troubleshooting

| Gejala | Pemeriksaan |
|---|---|
| Proxy mengembalikan 503 | Pastikan `GAS_WEB_APP_URL` valid dan secret Vercel minimal 32 karakter. |
| Health check 502 | Periksa deployment GAS, akses Web App, URL `/exec`, dan log Apps Script. |
| Request ditolak | Pastikan secret pada GAS dan Vercel sama persis; periksa apakah deployment GAS sudah diperbarui. |
| Login gagal | Periksa username, password, `Status_Aktif`, sheet `Users`, dan header kolom. |
| Session kedaluwarsa | Login kembali; token memiliki TTL enam jam dan dapat hilang saat cache GAS dibersihkan. |
| Sheet tidak ditemukan | Periksa nama tujuh sheet wajib; backend tidak akan membuatnya otomatis. |
| Email invoice gagal | Periksa otorisasi scope mail, kuota Gmail/Apps Script, alamat email penerima, dan execution logs. |
| Kamera/GPS tidak berjalan | Gunakan domain HTTPS, izinkan akses browser, dan periksa dukungan perangkat. |
| Asset CSS/JS 404 | Pastikan root project Vercel berisi `vercel.json` dan folder `frontend` sesuai struktur paket. |

## 13. Konfigurasi yang harus diisi pemilik aplikasi

| Lokasi | Konfigurasi |
|---|---|
| GAS Script Properties | `ATTENDLY_SPREADSHEET_ID` |
| GAS Script Properties | `ATTENDLY_PROXY_SECRET` |
| Vercel Environment Variables | `GAS_WEB_APP_URL` |
| Vercel Environment Variables | `ATTENDLY_PROXY_SECRET` |
| GAS deployment | Execute as Me; access Anyone |
| Vercel project | Root Directory = root paket |

Tidak ada Spreadsheet ID, URL deployment, token, atau secret asli yang ditanam ke paket ini.

## 14. Catatan kompatibilitas dan batasan

- Tampilan ATTENDLY dan modul frontend sumber dipertahankan sebagai dasar migrasi.
- Frontend menggunakan `/api/proxy` dan tidak lagi memanggil `google.script.run`.
- Integrasi produksi belum dapat dinyatakan berhasil sampai konfigurasi milik pengguna diterapkan dan checklist live selesai.
- Browser camera/GPS memerlukan HTTPS, permission pengguna, dan perangkat yang kompatibel.
- Pengiriman email dan akses spreadsheet memerlukan otorisasi akun Google serta tunduk pada kuota layanan Google.
