/**
     * ATTENDLY – Smart Attendance, Performance & Payroll Management
     * Client-Side Application Logic (Indigo Mist Palette Edition)
     * File: js.html
     */

    const APP_STATE = {
        session: null,
        currentSection: 'dashboard',
        serverContext: {},
        config: {},
        employees: [],
        attendance: [],
        performance: [],
        payroll: [],
        invoices: [],
        users: [],
        gps: { lat: null, lng: null, distance: null, ready: false },
        camera: {
            stream: null,
            capturedDataUrl: null,
            photoConfirmed: false,
            fallbackApproved: false,
            deviceLabel: '',
            facingMode: 'user',
            isInitializing: false,
            wasSuspendedByVisibility: false,
            qrScanning: false,
            qrRafId: null,
            pendingQrFromFile: false
        },
        clockTimerId: null,
        chartInstance: null
    };


    // ============================================================================
    // INISIALISASI, REAL-TIME CLOCK & HELPER KOMUNIKASI SERVER
    // ============================================================================
    document.addEventListener('DOMContentLoaded', () => {
        startLiveRealtimeClock();
        initAuthListeners();
        initFormListeners();
        initNavigationListeners();
        initCameraLifecycleListeners();
        initNativeCameraFallbackListener();

        const savedSession = sessionStorage.getItem('attendly_session');
        if (savedSession) {
            try {
                APP_STATE.session = JSON.parse(savedSession);
                enterWorkspace();
            } catch (e) {
                sessionStorage.removeItem('attendly_session');
            }
        }
    });

    function initCameraLifecycleListeners() {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (APP_STATE.camera.stream) {
                    stopCameraStream(false);
                    APP_STATE.camera.wasSuspendedByVisibility = true;
                }
            } else {
                if (
                    APP_STATE.camera.wasSuspendedByVisibility &&
                    APP_STATE.currentSection === 'attendance' &&
                    !APP_STATE.camera.capturedDataUrl
                ) {
                    APP_STATE.camera.wasSuspendedByVisibility = false;
                    initCameraStream();
                }
            }
        });

        window.addEventListener('beforeunload', () => stopCameraStream(false));
        window.addEventListener('pagehide', () => stopCameraStream(false));
    }

    /**
     * Timestamp Correction:
     * Menampilkan jam digital (HH:MM:SS), hari, dan tanggal lokal pengguna secara real-time setiap 1 detik.
     */
    function startLiveRealtimeClock() {
        const updateClock = () => {
            const now = new Date();
            const timeStr = now.toLocaleTimeString('id-ID', {
                hour12: false,
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            }).replace(/\./g, ':');

            const dateStr = now.toLocaleDateString('id-ID', {
                weekday: 'long',
                day: '2-digit',
                month: 'short',
                year: 'numeric'
            });

            const timeEl = document.getElementById('liveClockTime');
            const dateEl = document.getElementById('liveClockDate');
            if (timeEl) timeEl.textContent = timeStr;
            if (dateEl) dateEl.textContent = dateStr;
        };

        updateClock();
        if (APP_STATE.clockTimerId) clearInterval(APP_STATE.clockTimerId);
        APP_STATE.clockTimerId = setInterval(updateClock, 1000);
    }

    // Hybrid API: seluruh request frontend melewati Vercel Serverless Proxy.
    // URL backend GAS hanya disimpan pada Environment Variables Vercel.
    const ATTENDLY_API_ENDPOINT = '/api/proxy';

    async function callServer(fnName, ...args) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 20000);
        try {
            const response = await fetch(ATTENDLY_API_ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                credentials: 'same-origin',
                signal: controller.signal,
                body: JSON.stringify({ fn: fnName, args: args })
            });
            const responseText = await response.text();
            let result;
            try {
                result = JSON.parse(responseText);
            } catch (parseError) {
                throw new Error('Respons API tidak valid. Periksa konfigurasi Vercel Proxy.');
            }
            if (!response.ok) {
                throw new Error(result.message || ('API HTTP ' + response.status));
            }
            return result;
        } catch (error) {
            if (error && error.name === 'AbortError') {
                throw new Error('Permintaan API melewati batas waktu 20 detik.');
            }
            if (error instanceof TypeError) {
                throw new Error('Tidak dapat terhubung ke API Vercel. Periksa deployment dan koneksi internet.');
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
        }
    }
    function showLoader(text = 'Memproses data...') {
        const loader = document.getElementById('globalLoader');
        document.getElementById('loaderText').textContent = text;
        loader.classList.remove('hidden');
        loader.classList.add('flex');
    }

    function hideLoader() {
        const loader = document.getElementById('globalLoader');
        loader.classList.add('hidden');
        loader.classList.remove('flex');
    }

    function showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        const bgMap = {
            success: 'bg-[#FFFFFF]',
            error: 'bg-[#1E104E]',
            warning: 'bg-[#E8EDF2]',
            info: 'bg-[#E8EDF2]'
        };
        const iconMap = {
            success: 'fa-circle-check',
            error: 'fa-circle-exclamation',
            warning: 'fa-triangle-exclamation',
            info: 'fa-circle-info'
        };

        toast.className = `pointer-events-auto p-3.5 rounded-[14px] nb-border nb-shadow-4 text-ink flex items-start gap-3 text-xs font-bold transition-all duration-300 ${bgMap[type] || bgMap.info}`;
        toast.innerHTML = `
    <i class="fa-solid ${iconMap[type] || iconMap.info} text-base mt-0.5 text-ink"></i>
    <div class="flex-1 leading-relaxed">${escapeHtml(message)}</div>
  `;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-8px)';
            setTimeout(() => toast.remove(), 300);
        }, 4200);
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function formatRupiah(num) {
        const val = Number(num) || 0;
        return 'Rp ' + val.toLocaleString('id-ID');
    }

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove('hidden');
            el.classList.add('flex');
        }
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('hidden');
            el.classList.remove('flex');
        }
    }

    // ============================================================================
    // AUTENTIKASI & KONTROL HAK AKSES (RBAC: Admin HRD vs Karyawan)
    // ============================================================================
    function quickFillLogin(username, password) {
        document.getElementById('loginUsername').value = username;
        document.getElementById('loginPassword').value = password;
    }

    function initAuthListeners() {
        const toggleBtn = document.getElementById('togglePassBtn');
        const passInput = document.getElementById('loginPassword');
        if (toggleBtn && passInput) {
            toggleBtn.addEventListener('click', () => {
                const isPwd = passInput.type === 'password';
                passInput.type = isPwd ? 'text' : 'password';
                toggleBtn.innerHTML = isPwd ? '<i class="fa-solid fa-eye-slash text-sm"></i>' : '<i class="fa-solid fa-eye text-sm"></i>';
            });
        }

        document.getElementById('loginForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = document.getElementById('loginUsername').value.trim();
            const password = document.getElementById('loginPassword').value.trim();
            if (!username || !password) return;

            showLoader('Memverifikasi kredensial...');
            try {
                const res = await callServer('loginUser', username, password);
                if (!res.success) {
                    showToast(res.message || 'Login gagal.', 'error');
                    return;
                }
                APP_STATE.session = res.user;
                sessionStorage.setItem('attendly_session', JSON.stringify(res.user));
                showToast(res.message, 'success');
                enterWorkspace();
            } catch (err) {
                showToast('Terjadi kesalahan koneksi: ' + err.message, 'error');
            } finally {
                hideLoader();
            }
        });
    }

    async function logoutUser() {
        const activeSession = APP_STATE.session;
        stopCameraStream();
        try {
            if (activeSession && activeSession.token) {
                await callServer('logoutSession', activeSession);
            }
        } catch (error) {
            // Local logout must still complete if the network is unavailable.
        }
        sessionStorage.removeItem('attendly_session');
        APP_STATE.session = null;
        document.getElementById('appShell').classList.add('hidden');
        document.getElementById('loginView').classList.remove('hidden');
        document.getElementById('loginPassword').value = '';
        showToast('Anda telah keluar dari sesi.', 'info');
    }

    function enterWorkspace() {
        const user = APP_STATE.session;
        if (!user) return;

        document.getElementById('loginView').classList.add('hidden');
        document.getElementById('appShell').classList.remove('hidden');

        const isAdmin = user.role === 'Admin HRD';
        const initials = (user.namaLengkap || user.username || 'US')
            .split(' ')
            .slice(0, 2)
            .map((s) => s[0])
            .join('')
            .toUpperCase();

        document.getElementById('sidebarUserAvatar').textContent = initials;
        document.getElementById('sidebarUserName').textContent = user.namaLengkap || user.username;
        document.getElementById('sidebarUserTier').textContent = user.jenjangJabatan || 'Staf';

        const roleBadge = document.getElementById('sidebarUserRoleBadge');
        roleBadge.textContent = user.role;
        roleBadge.className = isAdmin
            ? 'nb-pill px-2 py-0.5 text-[10px] font-mono font-bold bg-[#1E104E] text-ink'
            : 'nb-pill px-2 py-0.5 text-[10px] font-mono font-bold bg-[#FFFFFF] text-ink';

        document.querySelectorAll('[data-admin-only="true"]').forEach((el) => {
            if (isAdmin) {
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
            }
        });

        document.getElementById('navInvoiceLabel').textContent = isAdmin ? 'Invoice Generator' : 'Slip & Invoice Saya';
        buildMobileDrawerLinks(isAdmin);

        const now = new Date();
        const ym = now.toISOString().slice(0, 7);
        const payPeriod = document.getElementById('payPeriodInput');
        const payFilter = document.getElementById('payrollFilterPeriod');
        if (payPeriod && !payPeriod.value) payPeriod.value = ym;
        if (payFilter && !payFilter.value) payFilter.value = ym;

        refreshAppData();
        detectGpsLocation();
    }

    async function refreshAppData() {
        if (!APP_STATE.session) return;
        showLoader('Menyelaraskan data Attendly...');
        try {
            const res = await callServer('getAppData', APP_STATE.session);
            if (!res.success) {
                showToast(res.message || 'Gagal memuat data.', 'error');
                return;
            }

            APP_STATE.serverContext = res.serverContext || {};
            APP_STATE.config = res.config || {};
            APP_STATE.employees = res.employees || [];
            APP_STATE.attendance = res.attendance || [];
            APP_STATE.performance = res.performance || [];
            APP_STATE.payroll = res.payroll || [];
            APP_STATE.invoices = res.invoices || [];
            APP_STATE.users = res.users || [];

            applyConfigToUI();
            populateSelectOptions();
            renderAllViews();
        } catch (err) {
            showToast('Gagal memuat data server: ' + err.message, 'error');
            if (/sesi tidak valid|telah berakhir|silakan login kembali/i.test(String(err.message || ''))) {
                sessionStorage.removeItem('attendly_session');
                APP_STATE.session = null;
                document.getElementById('appShell').classList.add('hidden');
                document.getElementById('loginView').classList.remove('hidden');
            }
        } finally {
            hideLoader();
        }
    }

    // ============================================================================
    // NAVIGASI & DRAWER MOBILE
    // ============================================================================
    function initNavigationListeners() {
        document.querySelectorAll('[data-nav]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-nav');
                navigateToSection(target);
            });
        });

        const drawerBtn = document.getElementById('mobileDrawerBtn');
        const moreBtn = document.getElementById('mobileMoreMenuBtn');
        if (drawerBtn) drawerBtn.addEventListener('click', openMobileDrawer);
        if (moreBtn) moreBtn.addEventListener('click', openMobileDrawer);
    }

    function buildMobileDrawerLinks(isAdmin) {
        const container = document.getElementById('mobileDrawerLinks');
        if (!container) return;
        const menus = [
            { id: 'dashboard', icon: 'fa-chart-pie', label: 'Dashboard', adminOnly: false },
            { id: 'attendance', icon: 'fa-camera-retro', label: 'Digital Attendance', adminOnly: false },
            { id: 'employees', icon: 'fa-users-gear', label: 'Employee & QR Card', adminOnly: true },
            { id: 'performance', icon: 'fa-bolt', label: 'Daily Performance', adminOnly: false },
            { id: 'payroll', icon: 'fa-wallet', label: 'Payroll Management', adminOnly: true },
            { id: 'invoices', icon: 'fa-file-invoice-dollar', label: isAdmin ? 'Invoice Generator' : 'Slip & Invoice Saya', adminOnly: false },
            { id: 'reports', icon: 'fa-sliders', label: 'Reports & Settings', adminOnly: true }
        ];

        container.innerHTML = menus
            .filter((m) => isAdmin || !m.adminOnly)
            .map((m) => `
      <button onclick="navigateToSection('${m.id}'); closeMobileDrawer();"
        class="nb-btn w-full flex items-center gap-3 px-4 py-3 bg-white text-left text-xs font-bold text-ink">
        <i class="fa-solid ${m.icon} w-5 text-center"></i>
        <span>${m.label}</span>
      </button>
    `).join('');
    }

    function openMobileDrawer() {
        document.getElementById('mobileDrawerOverlay').classList.remove('hidden');
    }

    function closeMobileDrawer() {
        document.getElementById('mobileDrawerOverlay').classList.add('hidden');
    }

    function navigateToSection(sectionId) {
        const isAdmin = APP_STATE.session && APP_STATE.session.role === 'Admin HRD';
        const adminSections = ['employees', 'payroll', 'reports'];
        if (!isAdmin && adminSections.includes(sectionId)) {
            showToast('Akses terbatas: Hanya Admin HRD yang dapat membuka menu ini.', 'warning');
            return;
        }

        APP_STATE.currentSection = sectionId;
        document.querySelectorAll('.app-section').forEach((sec) => sec.classList.add('hidden'));
        const activeSec = document.getElementById('sec-' + sectionId);
        if (activeSec) activeSec.classList.remove('hidden');

        document.querySelectorAll('[data-nav]').forEach((btn) => {
            if (btn.getAttribute('data-nav') === sectionId) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });

        const titles = {
            dashboard: ['Dashboard', isAdmin ? 'Pemantauan seluruh karyawan berjenjang & ringkasan HR' : 'Ringkasan kehadiran, kinerja, dan slip gaji pribadi'],
            attendance: ['Digital Attendance', 'Presensi Kamera Depan/Internal, GPS & QR Code'],
            employees: ['Employee & QR Card', 'Manajemen karyawan Pimpinan hingga Staf & cetak kartu QR'],
            performance: ['Daily Performance', 'Laporan aktivitas harian & perhitungan skor kinerja otomatis'],
            payroll: ['Payroll Management', 'Pengisian komponen gaji opsional & rincian potongan'],
            invoices: [isAdmin ? 'Invoice Generator' : 'Slip & Invoice Saya', 'Dokumen rincian penggajian siap cetak & kirim email'],
            reports: ['Reports & Settings', 'Ekspor laporan CSV, jadwal khusus Jumat 16:30 & akun user']
        };

        if (titles[sectionId]) {
            document.getElementById('pageTitle').textContent = titles[sectionId][0];
            document.getElementById('pageSubtitle').textContent = titles[sectionId][1];
        }

        // Otomatis aktifkan kamera saat masuk ke halaman Digital Attendance
        if (sectionId === 'attendance') {
            if (!APP_STATE.camera.stream && !APP_STATE.camera.capturedDataUrl) {
                initCameraStream();
            }
        } else {
            stopCameraStream();
        }
    }

    // ============================================================================
    // KONFIGURASI & POPULASI SELECT OPTIONS
    // ============================================================================
    function applyConfigToUI() {
        const cfg = APP_STATE.config;
        const ctx = APP_STATE.serverContext;

        if (cfg.nama_perusahaan) {
            document.getElementById('sidebarCompanyTag').textContent = cfg.nama_perusahaan;
        }

        const pillText = document.getElementById('schedulePillText');
        const dayBadge = document.getElementById('dashServerDayBadge');
        if (ctx.isFriday) {
            pillText.textContent = `Jumat (Khusus): ${ctx.jamMasuk} – ${ctx.targetPulangHariIni}`;
            document.getElementById('schedulePill').className = 'hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#1E104E] nb-border text-xs font-mono font-bold text-ink';
        } else {
            pillText.textContent = `${ctx.dayName || 'Hari Kerja'}: ${ctx.jamMasuk || '08:00'} – ${ctx.targetPulangHariIni || '16:00'}`;
        }
        if (dayBadge) {
            dayBadge.textContent = `${ctx.dayName || '-'}, ${ctx.today || '-'} (Pulang ${ctx.targetPulangHariIni || '16:00'})`;
        }

        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        setVal('cfgNamaPerusahaan', cfg.nama_perusahaan);
        setVal('cfgAlamatPerusahaan', cfg.alamat_perusahaan);
        setVal('cfgJamMasuk', cfg.jam_masuk || '08:00');
        setVal('cfgPulangSenKam', cfg.jam_pulang_senin_kamis || '16:00');
        setVal('cfgPulangJumat', cfg.jam_pulang_jumat || '16:30');
        setVal('cfgLatKantor', cfg.lat_kantor);
        setVal('cfgLngKantor', cfg.lng_kantor);
        setVal('cfgRadiusGps', cfg.radius_gps_meter);
        setVal('cfgBobotHadir', cfg.bobot_skor_kehadiran);
        setVal('cfgBobotDurasi', cfg.bobot_skor_durasi);
        setVal('cfgBobotLaporan', cfg.bobot_skor_laporan);
    }

    function populateSelectOptions() {
        const isAdmin = APP_STATE.session.role === 'Admin HRD';
        const empOptionsHtml = APP_STATE.employees.map((e) =>
            `<option value="${escapeHtml(e.ID_Karyawan)}">[${escapeHtml(e.Jenjang_Jabatan)}] ${escapeHtml(e.Nama_Lengkap)} (${escapeHtml(e.ID_Karyawan)})</option>`
        ).join('');

        const attSel = document.getElementById('attEmployeeSelect');
        const perfSel = document.getElementById('perfEmpSelect');
        const paySel = document.getElementById('payEmpSelect');
        const usrEmpSel = document.getElementById('usrEmpLinkField');

        if (attSel) {
            attSel.innerHTML = empOptionsHtml || `<option value="${escapeHtml(APP_STATE.session.idKaryawan)}">${escapeHtml(APP_STATE.session.namaLengkap)}</option>`;
            if (!isAdmin) attSel.disabled = true;
        }
        if (perfSel) {
            perfSel.innerHTML = empOptionsHtml || `<option value="${escapeHtml(APP_STATE.session.idKaryawan)}">${escapeHtml(APP_STATE.session.namaLengkap)}</option>`;
            if (!isAdmin) perfSel.disabled = true;
        }
        if (paySel) {
            paySel.innerHTML = '<option value="">-- Pilih Karyawan --</option>' + empOptionsHtml;
        }
        if (usrEmpSel) {
            usrEmpSel.innerHTML = '<option value="">-- Tidak Tertaut / Umum --</option>' + empOptionsHtml;
        }
    }

    function renderAllViews() {
        renderDashboard();
        renderAttendanceList();
        renderEmployeesList();
        renderPerformanceList();
        renderPayrollList();
        renderInvoicesList();
        renderUsersAccountList();
    }

    // ============================================================================
    // RENDER 1: DASHBOARD, CANDY CHART, PROGRESS RING & KALENDER KEHADIRAN
    // ============================================================================
    function renderDashboard() {
        const isAdmin = APP_STATE.session.role === 'Admin HRD';
        const today = APP_STATE.serverContext.today || new Date().toISOString().slice(0, 10);
        const currentMonth = today.slice(0, 7);

        const monthAtt = APP_STATE.attendance.filter((a) => String(a.Tanggal).startsWith(currentMonth));
        const todayAtt = APP_STATE.attendance.filter((a) => String(a.Tanggal) === today);
        const monthPerf = APP_STATE.performance.filter((p) => String(p.Tanggal).startsWith(currentMonth));
        const monthPay = APP_STATE.payroll.filter((p) => String(p.Periode_Bulan) === currentMonth);

        if (isAdmin) {
            document.getElementById('kpi1Label').textContent = 'Kehadiran Hari Ini';
            document.getElementById('kpi1Value').textContent = `${todayAtt.length} / ${APP_STATE.employees.length}`;
            document.getElementById('kpi1Sub').textContent = 'Karyawan masuk';
        } else {
            document.getElementById('kpi1Label').textContent = 'Kehadiran Bulan Ini';
            document.getElementById('kpi1Value').textContent = `${monthAtt.length} Hari`;
            document.getElementById('kpi1Sub').textContent = todayAtt.length > 0 ? 'Sudah absen' : 'Belum absen';
        }

        const totalLateMin = monthAtt.reduce((s, a) => s + (Number(a.Menit_Terlambat) || 0), 0);
        document.getElementById('kpi2Value').textContent = `${totalLateMin} mnt`;

        const avgScore = monthPerf.length > 0
            ? Math.round(monthPerf.reduce((s, p) => s + (Number(p.Skor_Total) || 0), 0) / monthPerf.length)
            : 0;
        document.getElementById('kpi3Value').textContent = avgScore;

        const totalPayrollAmount = (monthPay.length > 0 ? monthPay : APP_STATE.payroll)
            .reduce((s, p) => s + (Number(p.Gaji_Bersih) || 0), 0);
        document.getElementById('kpi4Label').textContent = isAdmin ? 'Total Penggajian' : 'Gaji Bersih Saya';
        document.getElementById('kpi4Value').textContent = formatRupiah(totalPayrollAmount);

        const circle = document.getElementById('scoreProgressCircle');
        const circumference = 301.6;
        const offset = circumference - (Math.min(100, avgScore) / 100) * circumference;
        if (circle) circle.style.strokeDashoffset = offset;
        document.getElementById('ringScoreValue').textContent = `${avgScore}%`;

        renderPerformanceChart(monthPerf);
        renderAttendanceCalendar(currentMonth, monthAtt);

        const listEl = document.getElementById('dashHierarchyList');
        if (isAdmin) {
            document.getElementById('dashHierarchyTitle').textContent = 'Pemantauan Berjenjang';
            document.getElementById('dashHierarchySub').textContent = 'Pimpinan hingga Staf (Status hari ini & skor)';
            listEl.innerHTML = APP_STATE.employees.map((emp) => {
                const attTodayEmp = todayAtt.find((a) => a.ID_Karyawan === emp.ID_Karyawan);
                const empPerfs = APP_STATE.performance.filter((p) => p.ID_Karyawan === emp.ID_Karyawan);
                const empScore = empPerfs.length > 0
                    ? Math.round(empPerfs.reduce((s, p) => s + (Number(p.Skor_Total) || 0), 0) / empPerfs.length)
                    : 0;

                const statusBadge = attTodayEmp
                    ? `<span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold bg-[#FFFFFF] text-ink">Masuk ${escapeHtml(attTodayEmp.Jam_Masuk)}</span>`
                    : `<span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold bg-[#E8EDF2] text-ink">Belum Absen</span>`;

                return `
        <div class="p-3 rounded-[14px] nb-border bg-[#E8EDF2] flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="nb-pill px-2 py-0.5 text-[10px] font-mono font-bold bg-[#E8EDF2] text-ink">${escapeHtml(emp.Jenjang_Jabatan)}</span>
              <span class="text-xs font-bold text-ink truncate">${escapeHtml(emp.Nama_Lengkap)}</span>
            </div>
            <p class="text-[11px] font-medium text-ink/75 mt-0.5 truncate">${escapeHtml(emp.Jabatan)} • ${escapeHtml(emp.Divisi)}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            ${statusBadge}
            <span class="nb-pill px-2.5 py-0.5 text-[11px] font-mono font-bold bg-[#E8EDF2] text-ink">${empScore} pts</span>
          </div>
        </div>
      `;
            }).join('') || '<p class="text-xs font-mono text-ink/60">Belum ada data karyawan.</p>';
        } else {
            document.getElementById('dashHierarchyTitle').textContent = 'Aktivitas & Skor Terbaru Saya';
            document.getElementById('dashHierarchySub').textContent = 'Riwayat laporan harian pribadi';
            listEl.innerHTML = APP_STATE.performance.slice(0, 6).map((p) => `
      <div class="p-3 rounded-[14px] nb-border bg-[#E8EDF2] flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-bold text-ink truncate">${escapeHtml(p.Judul_Aktivitas)}</p>
          <p class="text-[11px] font-mono text-ink/70">${escapeHtml(p.Tanggal)} • Progres ${p.Persentase_Progres}%</p>
        </div>
        <span class="nb-pill px-2.5 py-0.5 text-xs font-mono font-bold bg-[#FFFFFF] text-ink">${p.Skor_Total} pts</span>
      </div>
    `).join('') || '<p class="text-xs font-mono text-ink/60">Belum ada laporan kinerja harian.</p>';
        }
    }

    function renderPerformanceChart(perfList) {
        const ctx = document.getElementById('performanceChart');
        if (!ctx) return;

        const grouped = {};
        perfList.slice().reverse().forEach((p) => {
            const d = String(p.Tanggal).slice(5);
            if (!grouped[d]) grouped[d] = [];
            grouped[d].push(Number(p.Skor_Total) || 0);
        });

        const labels = Object.keys(grouped).slice(-10);
        const values = labels.map((k) => Math.round(grouped[k].reduce((a, b) => a + b, 0) / grouped[k].length));

        if (APP_STATE.chartInstance) {
            APP_STATE.chartInstance.destroy();
        }

        APP_STATE.chartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels.length ? labels : ['Belum ada data'],
                datasets: [{
                    label: 'Skor Kinerja',
                    data: values.length ? values : [0],
                    backgroundColor: ['#1E104E', '#E8EDF2', 'rgba(30,16,78,0.22)', 'rgba(30,16,78,0.52)'],
                    borderColor: '#1E104E',
                    borderWidth: 2,
                    borderRadius: 10
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { color: '#1E104E', font: { family: 'Space Mono', weight: 'bold' } },
                        grid: { color: 'rgba(17,17,17,0.1)' }
                    },
                    x: {
                        ticks: { color: '#1E104E', font: { family: 'Space Mono', weight: 'bold' } },
                        grid: { display: false }
                    }
                }
            }
        });
    }

    function renderAttendanceCalendar(ym, monthAtt) {
        const grid = document.getElementById('attendanceCalendarGrid');
        const label = document.getElementById('calendarMonthLabel');
        if (!grid) return;

        label.textContent = ym;
        const [year, month] = ym.split('-').map(Number);
        const firstDay = new Date(year, month - 1, 1).getDay();
        const daysInMonth = new Date(year, month, 0).getDate();
        const todayStr = APP_STATE.serverContext.today || '';

        const dayHeaders = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
        let html = dayHeaders.map((d) => `<div class="font-bold text-ink py-1 bg-[#E8EDF2] rounded-lg nb-border">${d}</div>`).join('');

        for (let i = 0; i < firstDay; i++) {
            html += `<div></div>`;
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const dStr = `${ym}-${String(day).padStart(2, '0')}`;
            const records = monthAtt.filter((a) => String(a.Tanggal) === dStr);
            let cls = 'bg-white text-ink border-[#1E104E]/30';
            if (records.length > 0) {
                const hasLate = records.some((r) => (Number(r.Menit_Terlambat) || 0) > 0);
                cls = hasLate
                    ? 'bg-[#E8EDF2] text-ink border-[#1E104E] font-bold'
                    : 'bg-[#FFFFFF] text-ink border-[#1E104E] font-bold';
            }
            if (dStr === todayStr) {
                cls = 'bg-[#1E104E] text-ink border-[#1E104E] font-extrabold shadow-[2px_2px_0px_#1E104E]';
            }
            html += `<div class="py-2 rounded-lg border-2 ${cls}">${day}</div>`;
        }
        grid.innerHTML = html;
    }

    // ============================================================================
    // ACTIVE CAMERA INTEGRATION (LIVE PREVIEW, CAPTURE, RETAKE, CONFIRM, FALLBACK)
    // ============================================================================
    function detectGpsLocation() {
        const coordEl = document.getElementById('gpsCoordText');
        const distEl = document.getElementById('gpsDistanceText');
        if (!navigator.geolocation) {
            coordEl.textContent = 'GPS tidak didukung';
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                APP_STATE.gps.lat = lat;
                APP_STATE.gps.lng = lng;
                APP_STATE.gps.ready = true;
                coordEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

                const officeLat = parseFloat(APP_STATE.config.lat_kantor || '-0.8917');
                const officeLng = parseFloat(APP_STATE.config.lng_kantor || '119.8707');
                const dist = calcDistanceClient(lat, lng, officeLat, officeLng);
                APP_STATE.gps.distance = dist;
                distEl.textContent = `${dist} meter dari kantor`;
            },
            () => {
                coordEl.textContent = 'Izin GPS ditolak/timeout';
                distEl.textContent = 'Aktifkan izin lokasi';
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }

    function calcDistanceClient(lat1, lon1, lat2, lon2) {
        const R = 6371000;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
    }

    function isMobileDevice() {
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    }

    function isAppsScriptSandboxedContext() {
        const isOpaqueOrigin = window.origin === 'null' || location.origin === 'null';
        const inIframe = window.top !== window.self;
        const isGasHost = /googleusercontent\.com|script\.google\.com/i.test(location.hostname + ' ' + document.referrer);
        return {
            isOpaqueOrigin: isOpaqueOrigin,
            inAppsScriptIframe: inIframe && isGasHost
        };
    }

    function triggerNativeCameraInput(forQr = false) {
        const input = document.getElementById('cameraInput');
        if (!input) return;
        APP_STATE.camera.pendingQrFromFile = Boolean(forQr);
        // Gunakan kamera belakang saat scan QR, kamera depan untuk selfie absensi
        input.setAttribute('capture', forQr ? 'environment' : 'user');
        input.value = '';
        input.click();
    }

    function initNativeCameraFallbackListener() {
        const input = document.getElementById('cameraInput');
        if (!input) return;
        input.addEventListener('change', (event) => {
            const file = event.target.files && event.target.files[0];
            if (!file) {
                APP_STATE.camera.pendingQrFromFile = false;
                return;
            }
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const canvasEl = document.getElementById('attCanvas');
                    const previewEl = document.getElementById('attPhotoPreview');
                    const videoEl = document.getElementById('attVideo');
                    const placeholderEl = document.getElementById('cameraPlaceholder');

                    const maxDim = 1280;
                    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                    canvasEl.width = Math.round(img.width * scale);
                    canvasEl.height = Math.round(img.height * scale);
                    const ctx = canvasEl.getContext('2d');
                    ctx.drawImage(img, 0, 0, canvasEl.width, canvasEl.height);

                    const dataUrl = canvasEl.toDataURL('image/jpeg', 0.85);
                    APP_STATE.camera.capturedDataUrl = dataUrl;
                    APP_STATE.camera.photoConfirmed = false;
                    APP_STATE.camera.fallbackApproved = false;
                    APP_STATE.camera.deviceLabel = 'Kamera Native / Upload Foto';

                    previewEl.src = dataUrl;
                    previewEl.classList.remove('hidden');
                    if (videoEl) videoEl.classList.add('hidden');
                    if (placeholderEl) placeholderEl.classList.add('hidden');

                    const devLabelEl = document.getElementById('cameraDeviceLabel');
                    if (devLabelEl) devLabelEl.textContent = APP_STATE.camera.deviceLabel;

                    document.getElementById('photoReviewBar').classList.remove('hidden');
                    document.getElementById('photoConfirmedBadge').classList.add('hidden');

                    const wasQrRequest = APP_STATE.camera.pendingQrFromFile;
                    APP_STATE.camera.pendingQrFromFile = false;

                    if (wasQrRequest && typeof jsQR !== 'undefined') {
                        const imageData = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
                        const code = jsQR(imageData.data, imageData.width, imageData.height);
                        if (code && code.data) {
                            const scannedId = code.data.trim();
                            const foundEmp = APP_STATE.employees.find((emp) => String(emp.ID_Karyawan) === scannedId);
                            if (foundEmp) {
                                const sel = document.getElementById('attEmployeeSelect');
                                if (sel && !sel.disabled) sel.value = foundEmp.ID_Karyawan;
                                confirmCapturedPhoto();
                                showToast(`QR Terbaca: ${foundEmp.Nama_Lengkap} (${foundEmp.ID_Karyawan})`, 'success');
                                return;
                            }
                        }
                        showToast('QR Code karyawan tidak terdeteksi pada foto. Silakan foto ulang atau pilih karyawan manual.', 'warning');
                        return;
                    }

                    showToast('Foto berhasil diambil. Klik "Konfirmasi Foto" untuk melanjutkan absensi.', 'info');
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    function handleCameraUnavailable(reasonText) {
        const fallbackBox = document.getElementById('cameraFallbackBox');
        const reasonEl = document.getElementById('cameraFallbackReason');
        const placeholderTitle = document.getElementById('cameraPlaceholderTitle');
        const statusMsg = document.getElementById('cameraStatusMsg');

        if (reasonEl) reasonEl.textContent = reasonText;
        if (fallbackBox) fallbackBox.classList.remove('hidden');
        if (placeholderTitle) placeholderTitle.textContent = 'Kamera Tidak Tersedia';
        if (statusMsg) statusMsg.textContent = reasonText;
        document.getElementById('cameraDeviceLabel').textContent = 'Tidak tersedia / Diblokir';
    }

    function activateCameraFallbackMode() {
        if (!APP_STATE.gps.ready) {
            detectGpsLocation();
        }
        APP_STATE.camera.fallbackApproved = true;
        APP_STATE.camera.photoConfirmed = true;
        APP_STATE.camera.deviceLabel = 'Fallback GPS Terverifikasi (Tanpa Kamera)';

        document.getElementById('cameraDeviceLabel').textContent = 'Mode Darurat GPS Aktif';
        document.getElementById('cameraPlaceholderTitle').textContent = 'Mode Verifikasi GPS Darurat Aktif';
        document.getElementById('cameraStatusMsg').textContent = 'Anda dapat melanjutkan Absen Masuk / Pulang menggunakan koordinat GPS.';
        document.getElementById('photoConfirmedBadge').classList.remove('hidden');
        document.getElementById('photoConfirmedBadge').innerHTML = '<i class="fa-solid fa-location-crosshairs mr-1"></i>VERIFIKASI GPS DARURAT';
        showToast('Mode verifikasi darurat GPS diaktifkan.', 'warning');
    }

    // Progressive constraint fallback resolution for getUserMedia
    async function requestMediaStreamWithFallback(preferredFacingMode) {
        const targetFacing = preferredFacingMode || 'user';
        const fallbackFacing = targetFacing === 'user' ? 'environment' : 'user';

        // Tier 1: Target facingMode dengan resolusi ideal HD
        try {
            return await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: targetFacing },
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                },
                audio: false
            });
        } catch (e1) {
            console.warn('Camera Tier 1 (ideal facingMode HD) failed:', e1.name, e1.message);
        }

        // Tier 2: Target facingMode tanpa constraint resolusi
        try {
            return await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: targetFacing
                },
                audio: false
            });
        } catch (e2) {
            console.warn('Camera Tier 2 (basic facingMode) failed:', e2.name, e2.message);
        }

        // Tier 3: Facing mode alternatif (fallback jika kamera utama tidak responsif)
        try {
            return await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: fallbackFacing }
                },
                audio: false
            });
        } catch (e3) {
            console.warn('Camera Tier 3 (fallback facingMode) failed:', e3.name, e3.message);
        }

        // Tier 4: Constraint paling longgar (kompatibel dengan semua kamera laptop/PC/USB/Android)
        return await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
        });
    }

    async function initCameraStream(requestedFacingMode) {
        if (APP_STATE.camera.isInitializing) return;
        APP_STATE.camera.isInitializing = true;

        try {
            const fallbackBox = document.getElementById('cameraFallbackBox');
            const reviewBar = document.getElementById('photoReviewBar');
            const confirmedBadge = document.getElementById('photoConfirmedBadge');
            const placeholderTitle = document.getElementById('cameraPlaceholderTitle');
            const statusMsg = document.getElementById('cameraStatusMsg');
            const videoEl = document.getElementById('attVideo');
            const previewEl = document.getElementById('attPhotoPreview');
            const placeholderEl = document.getElementById('cameraPlaceholder');

            if (fallbackBox) fallbackBox.classList.add('hidden');
            if (reviewBar) reviewBar.classList.add('hidden');
            if (confirmedBadge) confirmedBadge.classList.add('hidden');

            APP_STATE.camera.capturedDataUrl = null;
            APP_STATE.camera.photoConfirmed = false;
            APP_STATE.camera.fallbackApproved = false;

            // Cek context HTTPS, opaque origin (sandbox iframe), dan dukungan WebRTC
            const sandboxInfo = isAppsScriptSandboxedContext();
            if (sandboxInfo.isOpaqueOrigin) {
                handleCameraUnavailable('Origin sandbox terisolasi (opaque origin) memblokir live WebRTC kamera. Gunakan tombol "Ambil Foto (Kamera Native)" di bawah.');
                return;
            }

            if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
                handleCameraUnavailable('Koneksi tidak aman (HTTPS diperlukan untuk izin akses kamera). Silakan buka melalui URL HTTPS.');
                return;
            }

            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                handleCameraUnavailable('Live WebRTC kamera tidak tersedia di context ini. Gunakan tombol "Ambil Foto (Kamera Native)" di bawah.');
                return;
            }

            // Hentikan stream sebelumnya secara aman sebelum meminta stream baru
            stopCameraStream(false);

            if (placeholderTitle) placeholderTitle.textContent = 'Menghubungkan Kamera...';
            if (statusMsg) statusMsg.textContent = 'Meminta izin akses video atau menyiapkan perangkat...';

            const targetFacing = requestedFacingMode || APP_STATE.camera.facingMode || 'user';
            const liveStream = await requestMediaStreamWithFallback(targetFacing);

            const track = liveStream.getVideoTracks()[0];
            const trackLabel = (track && track.label) ? track.label : '';

            // Filter kamera virtual software (OBS, DroidCam, ManyCam, dll)
            const virtualRegex = /(obs|virtual camera|droidcam|iriun|epoccam|manycam|snap camera|xsplit|ndi|splitcam)/i;
            if (trackLabel && virtualRegex.test(trackLabel)) {
                liveStream.getTracks().forEach((t) => {
                    try { t.stop(); } catch (e) { }
                });
                handleCameraUnavailable('Kamera virtual terdeteksi (' + trackLabel + '). Harap gunakan kamera fisik perangkat.');
                return;
            }

            // Deteksi facingMode efektif dari track atau label
            let detectedFacing = targetFacing;
            if (track && track.getSettings && typeof track.getSettings === 'function') {
                const settings = track.getSettings();
                if (settings.facingMode) {
                    detectedFacing = settings.facingMode;
                }
            }
            if (trackLabel) {
                if (/(back|rear|environment|belakang)/i.test(trackLabel)) {
                    detectedFacing = 'environment';
                } else if (/(front|user|depan|selfie)/i.test(trackLabel)) {
                    detectedFacing = 'user';
                }
            }

            APP_STATE.camera.facingMode = detectedFacing;
            APP_STATE.camera.stream = liveStream;

            const isFront = detectedFacing === 'user';
            const friendlyName = trackLabel || (isFront ? 'Kamera Depan' : 'Kamera Belakang');
            APP_STATE.camera.deviceLabel = friendlyName;

            // Mirroring hanya untuk kamera depan (selfie); kamera belakang tidak di-mirror agar teks/QR tidak terbalik
            if (isFront) {
                videoEl.classList.add('scale-x-[-1]');
            } else {
                videoEl.classList.remove('scale-x-[-1]');
            }

            videoEl.srcObject = liveStream;
            videoEl.setAttribute('playsinline', '');
            videoEl.setAttribute('webkit-playsinline', '');
            videoEl.muted = true;

            try {
                const playPromise = videoEl.play();
                if (playPromise !== undefined) {
                    await playPromise;
                }
            } catch (playErr) {
                console.warn('Video play deferred or interrupted by browser:', playErr);
            }

            videoEl.classList.remove('hidden');
            if (previewEl) previewEl.classList.add('hidden');
            if (placeholderEl) placeholderEl.classList.add('hidden');

            const devLabelEl = document.getElementById('cameraDeviceLabel');
            if (devLabelEl) devLabelEl.textContent = friendlyName;

            const facingLabelEl = document.getElementById('cameraFacingLabel');
            if (facingLabelEl) facingLabelEl.textContent = isFront ? 'Depan' : 'Belakang';

            const policyBadge = document.getElementById('cameraPolicyBadge');
            if (policyBadge) {
                policyBadge.innerHTML = isFront
                    ? '<i class="fa-solid fa-camera mr-1"></i>KAMERA DEPAN'
                    : '<i class="fa-solid fa-camera mr-1"></i>KAMERA BELAKANG';
            }

            showToast('Kamera aktif: ' + friendlyName, 'success');
        } catch (err) {
            console.error('Camera initialization error:', err);
            const sandboxInfo = isAppsScriptSandboxedContext();
            let msg = 'Gagal mengakses kamera perangkat.';
            if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError' || err.name === 'SecurityError')) {
                if (sandboxInfo.inAppsScriptIframe || sandboxInfo.isOpaqueOrigin) {
                    msg = 'Iframe sandbox Google Apps Script memblokir live WebRTC kamera (tanpa izin Permissions-Policy). Gunakan tombol "Ambil Foto (Kamera Native)" di bawah.';
                } else if (err.name === 'SecurityError') {
                    msg = 'Akses kamera diblokir oleh kebijakan keamanan atau iframe sandbox. Gunakan "Ambil Foto (Kamera Native)".';
                } else {
                    msg = 'Izin akses kamera diblokir browser atau pengguna. Izinkan kamera pada ikon gembok di address bar, atau gunakan "Ambil Foto (Kamera Native)".';
                }
            } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError')) {
                msg = 'Tidak ditemukan perangkat kamera fisik pada perangkat ini.';
            } else if (err && (err.name === 'NotReadableError' || err.name === 'TrackStartError')) {
                msg = 'Kamera sedang digunakan aplikasi lain (Zoom, Meet, dll) atau hardware terkunci. Tutup aplikasi kamera lain lalu coba lagi.';
            } else if (err && err.name === 'OverconstrainedError') {
                msg = 'Parameter atau resolusi kamera tidak didukung perangkat.';
            } else if (err && err.message) {
                msg = 'Error kamera: ' + err.message;
            }
            handleCameraUnavailable(msg);
            showToast(msg, 'error');
        } finally {
            APP_STATE.camera.isInitializing = false;
        }
    }

    // Wrapper untuk mempertahankan kompatibilitas pemanggilan yang sudah ada
    function startStrictFrontCamera() {
        return initCameraStream('user');
    }

    // Penggantian kamera depan / belakang untuk perangkat mobile / multi-kamera
    async function switchCameraFacingMode() {
        if (APP_STATE.camera.isInitializing) return;
        const nextMode = APP_STATE.camera.facingMode === 'user' ? 'environment' : 'user';
        showToast('Beralih ke kamera ' + (nextMode === 'user' ? 'depan...' : 'belakang...'), 'info');
        await initCameraStream(nextMode);
    }

    function stopCameraStream(resetPlaceholder = true) {
        if (APP_STATE.camera.qrRafId) {
            cancelAnimationFrame(APP_STATE.camera.qrRafId);
            APP_STATE.camera.qrRafId = null;
        }
        APP_STATE.camera.qrScanning = false;
        const qrOverlay = document.getElementById('qrScanOverlay');
        if (qrOverlay) qrOverlay.classList.add('hidden');

        if (APP_STATE.camera.stream) {
            APP_STATE.camera.stream.getTracks().forEach((t) => {
                try {
                    t.stop();
                } catch (e) {
                    console.warn('Error stopping track:', e);
                }
            });
            APP_STATE.camera.stream = null;
        }

        const videoEl = document.getElementById('attVideo');
        if (videoEl) {
            videoEl.srcObject = null;
        }

        if (resetPlaceholder && !APP_STATE.camera.capturedDataUrl) {
            if (videoEl) videoEl.classList.add('hidden');
            const placeholderEl = document.getElementById('cameraPlaceholder');
            if (placeholderEl) placeholderEl.classList.remove('hidden');
            const placeholderTitle = document.getElementById('cameraPlaceholderTitle');
            if (placeholderTitle) placeholderTitle.textContent = 'Kamera Siap Diaktifkan';
            const statusMsg = document.getElementById('cameraStatusMsg');
            if (statusMsg) statusMsg.textContent = 'Klik tombol "Aktifkan" untuk memulai live preview wajah.';
            const devLabel = document.getElementById('cameraDeviceLabel');
            if (devLabel) devLabel.textContent = 'Tidak aktif';
        }
    }

    function captureAttendancePhoto() {
        const videoEl = document.getElementById('attVideo');
        const canvasEl = document.getElementById('attCanvas');
        const previewEl = document.getElementById('attPhotoPreview');

        if (!APP_STATE.camera.stream || videoEl.readyState < 2 || !videoEl.videoWidth) {
            showToast('Aktifkan live kamera terlebih dahulu sebelum melakukan Capture.', 'warning');
            return;
        }

        canvasEl.width = videoEl.videoWidth || 640;
        canvasEl.height = videoEl.videoHeight || 480;
        const ctx = canvasEl.getContext('2d');

        const isFrontCamera = APP_STATE.camera.facingMode === 'user';
        if (isFrontCamera) {
            ctx.save();
            ctx.translate(canvasEl.width, 0);
            ctx.scale(-1, 1);
            ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
            ctx.restore();
        } else {
            ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
        }

        const dataUrl = canvasEl.toDataURL('image/jpeg', 0.85);
        APP_STATE.camera.capturedDataUrl = dataUrl;
        APP_STATE.camera.photoConfirmed = false;

        previewEl.src = dataUrl;
        previewEl.classList.remove('hidden');
        videoEl.classList.add('hidden');

        document.getElementById('photoReviewBar').classList.remove('hidden');
        document.getElementById('photoConfirmedBadge').classList.add('hidden');
        showToast('Foto berhasil di-capture. Silakan Konfirmasi Foto atau Retake.', 'info');
    }

    function retakeAttendancePhoto() {
        APP_STATE.camera.capturedDataUrl = null;
        APP_STATE.camera.photoConfirmed = false;

        document.getElementById('photoReviewBar').classList.add('hidden');
        document.getElementById('photoConfirmedBadge').classList.add('hidden');
        document.getElementById('attPhotoPreview').classList.add('hidden');

        if (APP_STATE.camera.stream) {
            document.getElementById('attVideo').classList.remove('hidden');
        } else {
            initCameraStream();
        }
        showToast('Silakan ambil ulang foto wajah Anda.', 'info');
    }

    function confirmCapturedPhoto() {
        if (!APP_STATE.camera.capturedDataUrl) {
            showToast('Belum ada hasil foto yang di-capture.', 'warning');
            return;
        }
        APP_STATE.camera.photoConfirmed = true;
        const badge = document.getElementById('photoConfirmedBadge');
        badge.innerHTML = '<i class="fa-solid fa-circle-check mr-1"></i>FOTO TERKONFIRMASI';
        badge.classList.remove('hidden');
        showToast('Foto terkonfirmasi! Klik Absen Masuk atau Absen Pulang.', 'success');
    }

    function toggleQrScannerMode() {
        if (!APP_STATE.camera.stream) {
            initCameraStream().then(() => {
                if (APP_STATE.camera.stream) {
                    startQrLoop();
                } else {
                    showToast('Live kamera diblokir sandbox. Pilih/foto kartu QR melalui kamera native.', 'info');
                    triggerNativeCameraInput(true);
                }
            });
            return;
        }
        if (APP_STATE.camera.qrScanning) {
            APP_STATE.camera.qrScanning = false;
            document.getElementById('qrScanOverlay').classList.add('hidden');
            if (APP_STATE.camera.qrRafId) cancelAnimationFrame(APP_STATE.camera.qrRafId);
        } else {
            startQrLoop();
        }
    }

    function startQrLoop() {
        const videoEl = document.getElementById('attVideo');
        const canvasEl = document.getElementById('attCanvas');
        const previewEl = document.getElementById('attPhotoPreview');
        previewEl.classList.add('hidden');
        videoEl.classList.remove('hidden');

        APP_STATE.camera.qrScanning = true;
        document.getElementById('qrScanOverlay').classList.remove('hidden');
        showToast('Pemindai QR aktif. Arahkan ID Card ke kamera.', 'info');

        const scanFrame = () => {
            if (!APP_STATE.camera.qrScanning) return;
            if (videoEl.readyState === videoEl.HAVE_ENOUGH_DATA && typeof jsQR !== 'undefined') {
                canvasEl.width = videoEl.videoWidth;
                canvasEl.height = videoEl.videoHeight;
                const ctx = canvasEl.getContext('2d');
                ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
                const imageData = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
                const code = jsQR(imageData.data, imageData.width, imageData.height);

                if (code && code.data) {
                    const scannedId = code.data.trim();
                    const foundEmp = APP_STATE.employees.find((e) => String(e.ID_Karyawan) === scannedId);
                    if (foundEmp) {
                        const sel = document.getElementById('attEmployeeSelect');
                        if (sel && !sel.disabled) sel.value = foundEmp.ID_Karyawan;
                        APP_STATE.camera.qrScanning = false;
                        document.getElementById('qrScanOverlay').classList.add('hidden');
                        captureAttendancePhoto();
                        confirmCapturedPhoto();
                        showToast(`QR Terbaca: ${foundEmp.Nama_Lengkap} (${foundEmp.ID_Karyawan})`, 'success');
                        return;
                    }
                }
            }
            APP_STATE.camera.qrRafId = requestAnimationFrame(scanFrame);
        };
        APP_STATE.camera.qrRafId = requestAnimationFrame(scanFrame);
    }

    async function submitAttendanceAction(tipe) {
        if (!APP_STATE.camera.photoConfirmed && !APP_STATE.camera.fallbackApproved) {
            if (APP_STATE.camera.capturedDataUrl) {
                showToast('Klik tombol "Konfirmasi Foto" terlebih dahulu sebelum mengirim absensi.', 'warning');
            } else {
                showToast('Ambil (Capture) dan konfirmasi foto wajah terlebih dahulu sebelum absensi.', 'warning');
            }
            return;
        }

        const selEmp = document.getElementById('attEmployeeSelect').value;
        const catatan = document.getElementById('attNoteInput').value.trim();

        const payload = {
            tipe: tipe,
            idKaryawan: selEmp || APP_STATE.session.idKaryawan,
            lat: APP_STATE.gps.lat,
            lng: APP_STATE.gps.lng,
            hasPhoto: true,
            cameraLabel: APP_STATE.camera.deviceLabel || 'Kamera Depan/Internal',
            catatan: catatan
        };

        showLoader(`Mencatat absensi ${tipe}...`);
        try {
            const res = await callServer('recordAttendance', APP_STATE.session, payload);
            if (!res.success) {
                showToast(res.message, 'error');
                return;
            }
            showToast(res.message, 'success');
            document.getElementById('attNoteInput').value = '';
            APP_STATE.camera.capturedDataUrl = null;
            APP_STATE.camera.photoConfirmed = false;
            APP_STATE.camera.fallbackApproved = false;
            stopCameraStream();

            document.getElementById('photoReviewBar').classList.add('hidden');
            document.getElementById('photoConfirmedBadge').classList.add('hidden');
            document.getElementById('attPhotoPreview').classList.add('hidden');
            document.getElementById('cameraPlaceholder').classList.remove('hidden');
            document.getElementById('cameraPlaceholderTitle').textContent = 'Kamera Siap Diaktifkan';
            document.getElementById('cameraStatusMsg').textContent = 'Klik tombol "Aktifkan" untuk memulai live preview wajah.';

            await refreshAppData();
        } catch (err) {
            showToast('Gagal menyimpan absensi: ' + err.message, 'error');
        } finally {
            hideLoader();
        }
    }

    function renderAttendanceList() {
        const filterDate = document.getElementById('attFilterDate').value;
        const list = filterDate
            ? APP_STATE.attendance.filter((a) => String(a.Tanggal) === filterDate)
            : APP_STATE.attendance;

        const tbody = document.getElementById('attTableBody');
        const cards = document.getElementById('attMobileCards');

        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center font-mono text-ink/60">Belum ada data presensi.</td></tr>';
            cards.innerHTML = '<div class="p-6 text-center text-xs font-mono text-ink/60 bg-[#E8EDF2] rounded-[14px] nb-border">Belum ada data presensi.</div>';
            return;
        }

        tbody.innerHTML = list.map((a) => {
            const isLate = (Number(a.Menit_Terlambat) || 0) > 0;
            const badgeCls = isLate ? 'bg-[#E8EDF2] text-ink' : 'bg-[#FFFFFF] text-ink';
            const isFri = String(a.Hari) === 'Jumat';
            return `
      <tr class="hover:bg-[#E8EDF2]">
        <td class="py-3 px-3 font-mono">
          <div class="font-bold text-ink">${escapeHtml(a.Tanggal)}</div>
          <div class="text-[11px] ${isFri ? 'bg-[#1E104E] nb-pill px-2 inline-block font-bold text-ink' : 'text-ink/70'}">${escapeHtml(a.Hari || '')}</div>
        </td>
        <td class="py-3 px-3">
          <div class="font-bold text-ink">${escapeHtml(a.Nama_Karyawan)}</div>
          <div class="text-[11px] font-mono text-ink/70">${escapeHtml(a.Jenjang_Jabatan || '')}</div>
        </td>
        <td class="py-3 px-3 font-mono font-bold">
          <span>${escapeHtml(a.Jam_Masuk || '-')}</span> /
          <span>${escapeHtml(a.Jam_Pulang || '--:--')}</span>
        </td>
        <td class="py-3 px-3 font-mono font-bold text-ink">${escapeHtml(a.Target_Pulang || (isFri ? '16:30' : '16:00'))}</td>
        <td class="py-3 px-3 font-mono">${a.Durasi_Menit ? a.Durasi_Menit + ' mnt' : '-'}</td>
        <td class="py-3 px-3">
          <span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold ${badgeCls}">${escapeHtml(a.Status_Kehadiran)}</span>
        </td>
      </tr>
    `;
        }).join('');

        cards.innerHTML = list.map((a) => `
    <div class="p-4 rounded-[16px] nb-border bg-[#E8EDF2] nb-shadow-4 space-y-2 text-xs">
      <div class="flex items-center justify-between">
        <span class="font-bold text-ink">${escapeHtml(a.Nama_Karyawan)}</span>
        <span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold bg-[#E8EDF2] text-ink">${escapeHtml(a.Tanggal)} (${escapeHtml(a.Hari || '')})</span>
      </div>
      <div class="flex items-center justify-between text-ink font-mono">
        <span>Masuk: <strong>${escapeHtml(a.Jam_Masuk || '-')}</strong></span>
        <span>Pulang: <strong>${escapeHtml(a.Jam_Pulang || '--:--')}</strong></span>
        <span>Target: <strong>${escapeHtml(a.Target_Pulang || '16:00')}</strong></span>
      </div>
      <div class="text-[11px] font-mono text-ink/80">${escapeHtml(a.Status_Kehadiran)} • ${escapeHtml(a.Perangkat_Kamera || '')}</div>
    </div>
  `).join('');
    }

    // ============================================================================
    // EMPLOYEE MANAGEMENT & QR CODE ID CARD GENERATOR (ADMIN HRD)
    // ============================================================================
    function renderEmployeesList() {
        const query = (document.getElementById('empSearchInput')?.value || '').toLowerCase();
        const tier = document.getElementById('empTierFilter')?.value || '';

        const filtered = APP_STATE.employees.filter((e) => {
            const matchQ = !query ||
                String(e.Nama_Lengkap).toLowerCase().includes(query) ||
                String(e.NIK).toLowerCase().includes(query) ||
                String(e.Divisi).toLowerCase().includes(query) ||
                String(e.Jabatan).toLowerCase().includes(query);
            const matchT = !tier || String(e.Jenjang_Jabatan) === tier;
            return matchQ && matchT;
        });

        const tbody = document.getElementById('empTableBody');
        const cards = document.getElementById('empMobileCards');
        if (!tbody) return;

        if (!filtered.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center font-mono text-ink/60">Tidak ada data karyawan yang sesuai.</td></tr>';
            cards.innerHTML = '<div class="p-6 text-center text-xs font-mono text-ink/60">Tidak ada data karyawan.</div>';
            return;
        }

        tbody.innerHTML = filtered.map((e) => `
    <tr class="hover:bg-[#E8EDF2]">
      <td class="py-3 px-3 font-mono">
        <div class="font-bold text-ink">${escapeHtml(e.ID_Karyawan)}</div>
        <div class="text-[11px] text-ink/70">${escapeHtml(e.NIK)}</div>
      </td>
      <td class="py-3 px-3">
        <div class="font-bold text-ink">${escapeHtml(e.Nama_Lengkap)}</div>
        <div class="text-[11px] font-mono text-ink/70">${escapeHtml(e.Email || 'Email belum diatur')}</div>
      </td>
      <td class="py-3 px-3">
        <span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold bg-[#E8EDF2] text-ink">${escapeHtml(e.Jenjang_Jabatan)}</span>
      </td>
      <td class="py-3 px-3">
        <div class="font-bold text-ink">${escapeHtml(e.Jabatan)}</div>
        <div class="text-[11px] text-ink/70">${escapeHtml(e.Divisi)} (${escapeHtml(e.Status_Kepegawaian)})</div>
      </td>
      <td class="py-3 px-3 font-mono text-[11px]">
        <div>GP: ${formatRupiah(e.Gaji_Pokok_Default)}</div>
        <div class="text-ink/70">TK: ${formatRupiah(e.Tunjangan_Default)}</div>
      </td>
      <td class="py-3 px-3">
        <span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold bg-[#FFFFFF] text-ink">${escapeHtml(e.Status_Aktif)}</span>
      </td>
      <td class="py-3 px-3 text-right space-x-1">
        <button onclick="openQrCardModal('${escapeHtml(e.ID_Karyawan)}')" title="Kartu QR Code" class="nb-btn px-2.5 py-1.5 bg-[#E8EDF2] text-ink text-[11px] font-bold">
          <i class="fa-solid fa-qrcode"></i>
        </button>
        <button onclick="openEmployeeModal('${escapeHtml(e.ID_Karyawan)}')" title="Edit" class="nb-btn px-2.5 py-1.5 bg-[#E8EDF2] text-ink text-[11px] font-bold">
          <i class="fa-solid fa-pen"></i>
        </button>
        <button onclick="handleDeleteEmployee('${escapeHtml(e.ID_Karyawan)}')" title="Hapus" class="nb-btn px-2.5 py-1.5 bg-[#1E104E] text-ink text-[11px] font-bold">
          <i class="fa-solid fa-trash"></i>
        </button>
      </td>
    </tr>
  `).join('');

        cards.innerHTML = filtered.map((e) => `
    <div class="p-4 rounded-[16px] nb-border bg-[#E8EDF2] nb-shadow-4 space-y-2.5 text-xs">
      <div class="flex items-start justify-between gap-2">
        <div>
          <span class="nb-pill px-2 py-0.5 text-[10px] font-mono font-bold bg-[#E8EDF2] text-ink">${escapeHtml(e.Jenjang_Jabatan)}</span>
          <h4 class="font-display text-sm text-ink mt-1.5">${escapeHtml(e.Nama_Lengkap)}</h4>
          <p class="text-ink/80 font-medium">${escapeHtml(e.Jabatan)} • ${escapeHtml(e.Divisi)}</p>
        </div>
        <button onclick="openQrCardModal('${escapeHtml(e.ID_Karyawan)}')" class="nb-btn p-2.5 bg-[#E8EDF2] text-ink">
          <i class="fa-solid fa-qrcode"></i>
        </button>
      </div>
      <div class="flex items-center justify-between pt-2 border-t-2 border-[#1E104E]">
        <span class="font-mono text-[11px] font-bold text-ink">${escapeHtml(e.ID_Karyawan)}</span>
        <div class="space-x-2">
          <button onclick="openEmployeeModal('${escapeHtml(e.ID_Karyawan)}')" class="nb-btn px-2.5 py-1 bg-[#E8EDF2] text-ink font-bold">Edit</button>
          <button onclick="handleDeleteEmployee('${escapeHtml(e.ID_Karyawan)}')" class="nb-btn px-2.5 py-1 bg-[#1E104E] text-ink font-bold">Hapus</button>
        </div>
      </div>
    </div>
  `).join('');
    }

    function openEmployeeModal(empId = '') {
        const form = document.getElementById('employeeForm');
        form.reset();
        document.getElementById('empIdField').value = '';

        if (empId) {
            const emp = APP_STATE.employees.find((e) => String(e.ID_Karyawan) === String(empId));
            if (emp) {
                document.getElementById('empModalTitle').textContent = 'Edit Data Karyawan';
                document.getElementById('empIdField').value = emp.ID_Karyawan;
                document.getElementById('empNikField').value = emp.NIK || '';
                document.getElementById('empTierField').value = emp.Jenjang_Jabatan || 'Staf';
                document.getElementById('empNameField').value = emp.Nama_Lengkap || '';
                document.getElementById('empEmailField').value = emp.Email || '';
                document.getElementById('empStatusKepegField').value = emp.Status_Kepegawaian || 'Tetap';
                document.getElementById('empJabatanField').value = emp.Jabatan || '';
                document.getElementById('empDivisiField').value = emp.Divisi || '';
                document.getElementById('empGajiDefaultField').value = emp.Gaji_Pokok_Default || '';
                document.getElementById('empTunjDefaultField').value = emp.Tunjangan_Default || '';
                document.getElementById('empCreateLoginBox').classList.add('hidden');
            }
        } else {
            document.getElementById('empModalTitle').textContent = 'Tambah Karyawan Baru';
            document.getElementById('empCreateLoginBox').classList.remove('hidden');
        }
        openModal('employeeModal');
    }

    async function handleDeleteEmployee(empId) {
        if (!confirm('Hapus data karyawan ini dari database?')) return;
        showLoader('Menghapus data karyawan...');
        try {
            const res = await callServer('deleteEmployee', APP_STATE.session, empId);
            showToast(res.message, res.success ? 'success' : 'error');
            if (res.success) await refreshAppData();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            hideLoader();
        }
    }

    function openQrCardModal(empId) {
        const emp = APP_STATE.employees.find((e) => String(e.ID_Karyawan) === String(empId));
        if (!emp) return;

        document.getElementById('qrCardCompany').textContent = APP_STATE.config.nama_perusahaan || 'Attendly HR System';
        document.getElementById('qrCardName').textContent = emp.Nama_Lengkap;
        document.getElementById('qrCardRole').textContent = `${emp.Jenjang_Jabatan} • ${emp.Jabatan}`;
        document.getElementById('qrCardId').textContent = emp.ID_Karyawan;

        const target = document.getElementById('qrCodeRenderTarget');
        target.innerHTML = '';
        if (typeof QRCode !== 'undefined') {
            new QRCode(target, {
                text: String(emp.ID_Karyawan),
                width: 156,
                height: 156,
                colorDark: '#1E104E',
                colorLight: '#FFFFFF',
                correctLevel: QRCode.CorrectLevel.H
            });
        }
        openModal('qrCardModal');
    }

    function printQrIdCard() {
        const cardHtml = document.getElementById('printableQrCard').outerHTML;
        const win = window.open('', '_blank', 'width=450,height=650');
        win.document.write(`
    <html><head><title>Cetak ID Card QR</title>
    <script src="https://cdn.tailwindcss.com"><\/script>
    <style>.nb-border{border:2px solid #1E104E;} .nb-pill{border:2px solid #1E104E;border-radius:9999px;}</style></head>
    <body class="p-8 flex items-center justify-center bg-[#E8EDF2]">
      <div class="w-80">${cardHtml}</div>
      <script>setTimeout(() => { window.print(); }, 500);<\/script>
    </body></html>
  `);
        win.document.close();
    }

    // ============================================================================
    // DAILY PERFORMANCE & AUTOMATIC SCORING
    // ============================================================================
    function renderPerformanceList() {
        const tbody = document.getElementById('perfTableBody');
        const cards = document.getElementById('perfMobileCards');
        if (!tbody) return;

        if (!APP_STATE.performance.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center font-mono text-ink/60">Belum ada laporan kinerja harian.</td></tr>';
            cards.innerHTML = '<div class="p-6 text-center text-xs font-mono text-ink/60">Belum ada laporan kinerja harian.</div>';
            return;
        }

        tbody.innerHTML = APP_STATE.performance.map((p) => {
            const score = Number(p.Skor_Total) || 0;
            const scoreBadge = score >= 80
                ? 'bg-[#FFFFFF] text-ink'
                : score >= 60 ? 'bg-[#E8EDF2] text-ink' : 'bg-[#1E104E] text-ink';
            return `
      <tr class="hover:bg-[#E8EDF2]">
        <td class="py-3 px-3 font-mono font-bold text-ink">${escapeHtml(p.Tanggal)}</td>
        <td class="py-3 px-3">
          <div class="font-bold text-ink">${escapeHtml(p.Nama_Karyawan)}</div>
          <div class="text-[10px] font-mono text-ink/70">${escapeHtml(p.Jenjang_Jabatan || '')}</div>
        </td>
        <td class="py-3 px-3">
          <div class="font-bold text-ink">${escapeHtml(p.Judul_Aktivitas)}</div>
          <div class="text-[11px] text-ink/75 line-clamp-1">${escapeHtml(p.Deskripsi_Progres)}</div>
        </td>
        <td class="py-3 px-3 font-mono font-bold text-ink">${p.Persentase_Progres}%</td>
        <td class="py-3 px-3">
          <span class="nb-pill px-2.5 py-0.5 text-xs font-mono font-bold ${scoreBadge}">${score}/100</span>
        </td>
      </tr>
    `;
        }).join('');

        cards.innerHTML = APP_STATE.performance.map((p) => `
    <div class="p-4 rounded-[16px] nb-border bg-[#E8EDF2] nb-shadow-4 space-y-1.5 text-xs">
      <div class="flex items-center justify-between">
        <span class="font-bold text-ink">${escapeHtml(p.Nama_Karyawan)}</span>
        <span class="nb-pill px-2.5 py-0.5 font-mono font-bold bg-[#FFFFFF] text-ink">${p.Skor_Total}/100</span>
      </div>
      <div class="font-bold text-ink">${escapeHtml(p.Judul_Aktivitas)}</div>
      <div class="text-[11px] font-mono text-ink/75">${escapeHtml(p.Tanggal)} • Progres ${p.Persentase_Progres}% (${escapeHtml(p.Status_Tugas)})</div>
    </div>
  `).join('');
    }

    // ============================================================================
    // PAYROLL MANAGEMENT (KOMPONEN OPSIONAL + POTONGAN GAJI DINAMIS)
    // ============================================================================
    function addDeductionRow(nama = '', nominal = '') {
        const container = document.getElementById('deductionRowsContainer');
        const row = document.createElement('div');
        row.className = 'deduction-item flex items-center gap-2';
        row.innerHTML = `
    <input type="text" placeholder="Nama potongan (BPJS, PPh, Telat...)" value="${escapeHtml(nama)}"
      class="ded-name nb-input flex-1 px-3 py-2 bg-white text-xs font-bold" />
    <input type="number" min="0" step="1000" placeholder="Nominal Rp" value="${nominal}" oninput="recalcPayrollPreview()"
      class="ded-amount nb-input w-32 px-3 py-2 bg-white text-xs font-mono font-bold" />
    <button type="button" onclick="this.parentElement.remove(); recalcPayrollPreview();"
      class="nb-btn w-8 h-8 bg-[#1E104E] text-ink flex items-center justify-center shrink-0">
      <i class="fa-solid fa-xmark text-xs"></i>
    </button>
  `;
        container.appendChild(row);
        recalcPayrollPreview();
    }

    function getDeductionItemsFromForm() {
        const items = [];
        document.querySelectorAll('#deductionRowsContainer .deduction-item').forEach((row) => {
            const nama = row.querySelector('.ded-name').value.trim();
            const nominal = Number(row.querySelector('.ded-amount').value) || 0;
            if (nama && nominal > 0) {
                items.push({ nama, nominal });
            }
        });
        return items;
    }

    function onPayrollEmployeeChange() {
        const empId = document.getElementById('payEmpSelect').value;
        const periode = document.getElementById('payPeriodInput').value;
        const hintEl = document.getElementById('payEmpMetricsHint');

        if (!empId) {
            hintEl.textContent = 'Pilih karyawan untuk memuat kehadiran & skor kinerja.';
            return;
        }

        const emp = APP_STATE.employees.find((e) => String(e.ID_Karyawan) === String(empId));
        const attList = APP_STATE.attendance.filter((a) => String(a.ID_Karyawan) === empId && String(a.Tanggal).startsWith(periode));
        const perfList = APP_STATE.performance.filter((p) => String(p.ID_Karyawan) === empId && String(p.Tanggal).startsWith(periode));

        const hadir = attList.length;
        const telat = attList.reduce((s, a) => s + (Number(a.Menit_Terlambat) || 0), 0);
        const skor = perfList.length > 0
            ? Math.round(perfList.reduce((s, p) => s + (Number(p.Skor_Total) || 0), 0) / perfList.length)
            : 0;

        hintEl.textContent = `Jenjang: ${emp?.Jenjang_Jabatan || '-'} | Hadir: ${hadir} hr | Telat: ${telat} mnt | Skor: ${skor}/100`;

        const gpInput = document.getElementById('payGajiPokokInput');
        const tkInput = document.getElementById('payTunjanganInput');
        if (!gpInput.value && emp && emp.Gaji_Pokok_Default) gpInput.value = emp.Gaji_Pokok_Default;
        if (!tkInput.value && emp && emp.Tunjangan_Default) tkInput.value = emp.Tunjangan_Default;

        recalcPayrollPreview();
    }

    function recalcPayrollPreview() {
        const gp = Number(document.getElementById('payGajiPokokInput').value) || 0;
        const tk = Number(document.getElementById('payTunjanganInput').value) || 0;
        const lb = Number(document.getElementById('payLemburInput').value) || 0;
        const bruto = gp + tk + lb;

        const deductions = getDeductionItemsFromForm();
        const totalPotongan = deductions.reduce((s, d) => s + d.nominal, 0);
        const netto = Math.max(0, bruto - totalPotongan);

        document.getElementById('previewBrutoText').textContent = formatRupiah(bruto);
        document.getElementById('previewPotonganText').textContent = '- ' + formatRupiah(totalPotongan);
        document.getElementById('previewNettoText').textContent = formatRupiah(netto);
    }

    function resetPayrollForm() {
        document.getElementById('payrollForm').reset();
        document.getElementById('payIdInput').value = '';
        document.getElementById('deductionRowsContainer').innerHTML = '';
        const ym = new Date().toISOString().slice(0, 7);
        document.getElementById('payPeriodInput').value = ym;
        recalcPayrollPreview();
    }

    function editPayrollRecord(idPayroll) {
        const pay = APP_STATE.payroll.find((p) => String(p.ID_Payroll) === String(idPayroll));
        if (!pay) return;

        document.getElementById('payIdInput').value = pay.ID_Payroll;
        document.getElementById('payPeriodInput').value = pay.Periode_Bulan;
        document.getElementById('payStatusInput').value = pay.Status_Payroll || 'Final';
        document.getElementById('payEmpSelect').value = pay.ID_Karyawan;
        document.getElementById('payGajiPokokInput').value = pay.Gaji_Pokok || '';
        document.getElementById('payTunjanganInput').value = pay.Tunjangan_Kinerja || '';
        document.getElementById('payLemburInput').value = pay.Lembur_Bonus || '';

        const container = document.getElementById('deductionRowsContainer');
        container.innerHTML = '';
        try {
            const list = JSON.parse(pay.Detail_Potongan || '[]');
            if (Array.isArray(list)) {
                list.forEach((item) => addDeductionRow(item.nama, item.nominal));
            }
        } catch (e) { }

        onPayrollEmployeeChange();
        recalcPayrollPreview();
        showToast('Data payroll dimuat ke formulir.', 'info');
    }

    function renderPayrollList() {
        const filterPeriod = document.getElementById('payrollFilterPeriod')?.value || '';
        const list = filterPeriod
            ? APP_STATE.payroll.filter((p) => String(p.Periode_Bulan) === filterPeriod)
            : APP_STATE.payroll;

        const tbody = document.getElementById('payrollTableBody');
        const cards = document.getElementById('payrollMobileCards');
        if (!tbody) return;

        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center font-mono text-ink/60">Belum ada data penggajian pada periode ini.</td></tr>';
            cards.innerHTML = '<div class="p-6 text-center text-xs font-mono text-ink/60">Belum ada data penggajian.</div>';
            return;
        }

        tbody.innerHTML = list.map((p) => `
    <tr class="hover:bg-[#E8EDF2]">
      <td class="py-3 px-3 font-mono font-bold text-ink">${escapeHtml(p.Periode_Bulan)}</td>
      <td class="py-3 px-3">
        <div class="font-bold text-ink">${escapeHtml(p.Nama_Karyawan)}</div>
        <div class="text-[11px] font-mono text-ink/70">${escapeHtml(p.Jenjang_Jabatan)} • ${escapeHtml(p.Divisi_Jabatan)}</div>
      </td>
      <td class="py-3 px-3 font-mono">
        <div>${p.Total_Hadir} Hari</div>
        <div class="text-[11px] font-bold text-ink">Skor ${p.Rata_Skor_Kinerja}/100</div>
      </td>
      <td class="py-3 px-3 font-mono text-[11px]">
        <div>GP: ${formatRupiah(p.Gaji_Pokok)} | TK: ${formatRupiah(p.Tunjangan_Kinerja)}</div>
        <div class="font-bold">Potongan: -${formatRupiah(p.Total_Potongan)}</div>
      </td>
      <td class="py-3 px-3 font-mono font-extrabold text-ink">
        <span class="nb-pill px-2.5 py-0.5 bg-[#FFFFFF]">${formatRupiah(p.Gaji_Bersih)}</span>
      </td>
      <td class="py-3 px-3 text-right space-x-1">
        <button onclick="handleGenerateInvoice('${escapeHtml(p.ID_Payroll)}')" title="Terbitkan Invoice" class="nb-btn px-2.5 py-1.5 bg-[#E8EDF2] text-ink text-[11px] font-bold">
          <i class="fa-solid fa-file-invoice"></i> Invoice
        </button>
        <button onclick="editPayrollRecord('${escapeHtml(p.ID_Payroll)}')" title="Edit" class="nb-btn px-2 py-1.5 bg-white text-ink text-[11px]">
          <i class="fa-solid fa-pen"></i>
        </button>
        <button onclick="handleDeletePayroll('${escapeHtml(p.ID_Payroll)}')" title="Hapus" class="nb-btn px-2 py-1.5 bg-[#1E104E] text-ink text-[11px]">
          <i class="fa-solid fa-trash"></i>
        </button>
      </td>
    </tr>
  `).join('');

        cards.innerHTML = list.map((p) => `
    <div class="p-4 rounded-[16px] nb-border bg-[#E8EDF2] nb-shadow-4 space-y-2 text-xs">
      <div class="flex items-center justify-between">
        <span class="font-bold text-ink">${escapeHtml(p.Nama_Karyawan)}</span>
        <span class="nb-pill px-2 py-0.5 bg-[#E8EDF2] font-mono font-bold text-ink">${escapeHtml(p.Periode_Bulan)}</span>
      </div>
      <div class="text-[11px] font-mono text-ink/80">GP: ${formatRupiah(p.Gaji_Pokok)} | TK: ${formatRupiah(p.Tunjangan_Kinerja)} | Pot: -${formatRupiah(p.Total_Potongan)}</div>
      <div class="flex items-center justify-between pt-2 border-t-2 border-[#1E104E]">
        <span class="nb-pill px-2.5 py-0.5 bg-[#FFFFFF] font-mono font-bold text-sm text-ink">${formatRupiah(p.Gaji_Bersih)}</span>
        <div class="space-x-1.5">
          <button onclick="handleGenerateInvoice('${escapeHtml(p.ID_Payroll)}')" class="nb-btn px-3 py-1 bg-[#E8EDF2] text-ink font-bold">Invoice</button>
          <button onclick="editPayrollRecord('${escapeHtml(p.ID_Payroll)}')" class="nb-btn px-2.5 py-1 bg-white text-ink font-bold">Edit</button>
        </div>
      </div>
    </div>
  `).join('');
    }

    async function handleDeletePayroll(idPayroll) {
        if (!confirm('Hapus data penggajian ini?')) return;
        showLoader('Menghapus data payroll...');
        try {
            const res = await callServer('deletePayroll', APP_STATE.session, idPayroll);
            showToast(res.message, res.success ? 'success' : 'error');
            if (res.success) await refreshAppData();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            hideLoader();
        }
    }

    // ============================================================================
    // INVOICE GENERATOR, PREVIEW & KIRIM EMAIL
    // ============================================================================
    async function handleGenerateInvoice(idPayroll) {
        showLoader('Menerbitkan dokumen invoice...');
        try {
            const res = await callServer('generateInvoice', APP_STATE.session, idPayroll, '');
            showToast(res.message, res.success ? 'success' : 'error');
            if (res.success) {
                await refreshAppData();
                navigateToSection('invoices');
            }
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            hideLoader();
        }
    }

    function renderInvoicesList() {
        const isAdmin = APP_STATE.session && APP_STATE.session.role === 'Admin HRD';
        const tbody = document.getElementById('invoiceTableBody');
        const cards = document.getElementById('invoiceMobileCards');
        if (!tbody) return;

        if (!APP_STATE.invoices.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center font-mono text-ink/60">Belum ada invoice yang diterbitkan.</td></tr>';
            cards.innerHTML = '<div class="p-6 text-center text-xs font-mono text-ink/60">Belum ada invoice tersedia.</div>';
            return;
        }

        tbody.innerHTML = APP_STATE.invoices.map((inv) => `
    <tr class="hover:bg-[#E8EDF2]">
      <td class="py-3 px-3 font-mono font-bold text-ink">${escapeHtml(inv.Nomor_Invoice)}</td>
      <td class="py-3 px-3 font-mono">${escapeHtml(inv.Periode_Bulan)}</td>
      <td class="py-3 px-3">
        <div class="font-bold text-ink">${escapeHtml(inv.Nama_Karyawan)}</div>
        <div class="text-[11px] font-mono text-ink/70">${escapeHtml(inv.Jenjang_Jabatan)} • ${escapeHtml(inv.Email_Karyawan || '-')}</div>
      </td>
      <td class="py-3 px-3 font-mono font-extrabold text-ink">
        <span class="nb-pill px-2.5 py-0.5 bg-[#FFFFFF]">${formatRupiah(inv.Total_Nominal)}</span>
      </td>
      <td class="py-3 px-3">
        <span class="nb-pill px-2.5 py-0.5 text-[10px] font-mono font-bold ${String(inv.Status_Email).startsWith('Terkirim') ? 'bg-[#FFFFFF]' : 'bg-[#E8EDF2]'} text-ink">
          ${escapeHtml(inv.Status_Email || 'Belum Dikirim')}
        </span>
      </td>
      <td class="py-3 px-3 text-right space-x-1.5">
        <button onclick="openInvoicePreview('${escapeHtml(inv.ID_Invoice)}')" class="nb-btn px-3 py-1.5 bg-[#E8EDF2] text-ink text-[11px] font-bold">
          <i class="fa-solid fa-eye mr-1"></i>Pratinjau / PDF
        </button>
        ${isAdmin ? `
          <button onclick="handleSendInvoiceEmail('${escapeHtml(inv.ID_Invoice)}')" class="nb-btn px-3 py-1.5 bg-[#1E104E] text-ink text-[11px] font-bold">
            <i class="fa-solid fa-paper-plane mr-1"></i>Kirim Email
          </button>
        ` : ''}
      </td>
    </tr>
  `).join('');

        cards.innerHTML = APP_STATE.invoices.map((inv) => `
    <div class="p-4 rounded-[16px] nb-border bg-[#E8EDF2] nb-shadow-4 space-y-2 text-xs">
      <div class="flex items-center justify-between">
        <span class="font-mono font-bold text-ink">${escapeHtml(inv.Nomor_Invoice)}</span>
        <span class="font-mono text-ink/70">${escapeHtml(inv.Periode_Bulan)}</span>
      </div>
      <div class="font-bold text-ink">${escapeHtml(inv.Nama_Karyawan)}</div>
      <div class="flex items-center justify-between pt-2 border-t-2 border-[#1E104E]">
        <span class="nb-pill px-2.5 py-0.5 bg-[#FFFFFF] font-mono font-bold text-sm text-ink">${formatRupiah(inv.Total_Nominal)}</span>
        <div class="space-x-1.5">
          <button onclick="openInvoicePreview('${escapeHtml(inv.ID_Invoice)}')" class="nb-btn px-3 py-1.5 bg-[#E8EDF2] text-ink font-bold">Pratinjau</button>
          ${isAdmin ? `<button onclick="handleSendInvoiceEmail('${escapeHtml(inv.ID_Invoice)}')" class="nb-btn px-3 py-1.5 bg-[#1E104E] text-ink font-bold">Email</button>` : ''}
        </div>
      </div>
    </div>
  `).join('');
    }

    function openInvoicePreview(idInvoice) {
        const inv = APP_STATE.invoices.find((i) => String(i.ID_Invoice) === String(idInvoice));
        if (!inv) return;

        const pay = APP_STATE.payroll.find((p) => String(p.ID_Payroll) === String(inv.ID_Payroll)) || {};
        const cfg = APP_STATE.config;
        const isAdmin = APP_STATE.session && APP_STATE.session.role === 'Admin HRD';

        let potonganRows = `<tr><td class="py-1.5 text-ink/70">Tidak ada komponen potongan</td><td class="py-1.5 text-right font-mono">Rp 0</td></tr>`;
        try {
            const list = JSON.parse(pay.Detail_Potongan || '[]');
            if (Array.isArray(list) && list.length > 0) {
                potonganRows = list.map((pt) => `
        <tr>
          <td class="py-1.5 font-bold text-ink">Potongan: ${escapeHtml(pt.nama)}</td>
          <td class="py-1.5 text-right font-mono font-bold text-ink">- ${formatRupiah(pt.nominal)}</td>
        </tr>
      `).join('');
            }
        } catch (e) { }

        document.getElementById('invoiceDocumentBody').innerHTML = `
    <div id="printableInvoiceArea" class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-[#1E104E]">
        <div>
          <span class="nb-pill px-3 py-0.5 bg-[#1E104E] text-[10px] font-mono font-bold uppercase text-ink">OFFICIAL PAYROLL INVOICE</span>
          <h2 class="text-xl font-display text-ink mt-2">${escapeHtml(cfg.nama_perusahaan || 'PT Attendly Teknologi Nusantara')}</h2>
          <p class="text-xs font-medium text-ink/75 mt-0.5">${escapeHtml(cfg.alamat_perusahaan || '')}</p>
        </div>
        <div class="sm:text-right font-mono">
          <div class="text-sm font-bold text-ink">${escapeHtml(inv.Nomor_Invoice)}</div>
          <div class="text-xs text-ink/75 mt-1">Terbit: ${escapeHtml(inv.Tanggal_Terbit)}</div>
          <div class="nb-pill inline-block px-2.5 py-0.5 bg-[#E8EDF2] text-xs font-bold text-ink mt-1">Periode: ${escapeHtml(inv.Periode_Bulan)}</div>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-[14px] bg-[#E8EDF2] nb-border text-xs">
        <div>
          <span class="font-mono text-ink/70 block">Diterbitkan Kepada:</span>
          <strong class="text-sm font-display text-ink block mt-0.5">${escapeHtml(inv.Nama_Karyawan)}</strong>
          <span class="font-bold text-ink">${escapeHtml(inv.Jenjang_Jabatan)} — ${escapeHtml(inv.Divisi_Jabatan)}</span>
          <span class="font-mono text-ink/70 block mt-0.5">${escapeHtml(inv.Email_Karyawan || '')}</span>
        </div>
        <div class="sm:text-right font-mono">
          <span class="text-ink/70 block">Evaluasi Periode:</span>
          <span class="font-bold text-ink block mt-0.5">Total Hadir: ${pay.Total_Hadir || 0} Hari</span>
          <span class="font-bold text-ink block">Keterlambatan: ${pay.Total_Terlambat || 0} Menit</span>
          <span class="font-bold text-ink block">Skor Kinerja: ${pay.Rata_Skor_Kinerja || 0} / 100</span>
        </div>
      </div>

      <table class="w-full text-xs border-collapse">
        <thead>
          <tr class="border-b-2 border-[#1E104E] bg-[#E8EDF2] text-left font-mono font-bold text-ink uppercase">
            <th class="py-2 px-2">Deskripsi Komponen</th>
            <th class="py-2 px-2 text-right">Jumlah</th>
          </tr>
        </thead>
        <tbody class="divide-y-2 divide-[#1E104E]/15">
          <tr>
            <td class="py-2.5 px-2 font-bold">Gaji Pokok (Komponen Opsional)</td>
            <td class="py-2.5 px-2 text-right font-mono font-bold">${formatRupiah(pay.Gaji_Pokok)}</td>
          </tr>
          <tr>
            <td class="py-2.5 px-2 font-bold">Tunjangan Kinerja (Komponen Opsional)</td>
            <td class="py-2.5 px-2 text-right font-mono font-bold">${formatRupiah(pay.Tunjangan_Kinerja)}</td>
          </tr>
          <tr>
            <td class="py-2.5 px-2 font-bold">Lembur &amp; Bonus Tambahan</td>
            <td class="py-2.5 px-2 text-right font-mono font-bold">${formatRupiah(pay.Lembur_Bonus)}</td>
          </tr>
          ${potonganRows}
        </tbody>
        <tfoot>
          <tr class="border-t-2 border-[#1E104E] bg-[#FFFFFF]">
            <td class="py-3.5 px-2 text-sm font-display text-ink">TOTAL GAJI BERSIH DITERIMA</td>
            <td class="py-3.5 px-2 text-right text-base font-mono font-bold text-ink">${formatRupiah(inv.Total_Nominal)}</td>
          </tr>
        </tfoot>
      </table>

      <div class="text-[11px] font-mono text-ink/75 pt-3 border-t-2 border-[#1E104E]">
        Keterangan: ${escapeHtml(inv.Keterangan || '-')}
      </div>
    </div>
  `;

        const emailBtn = document.getElementById('modalSendEmailBtn');
        if (isAdmin) {
            emailBtn.classList.remove('hidden');
            emailBtn.onclick = () => handleSendInvoiceEmail(inv.ID_Invoice);
        } else {
            emailBtn.classList.add('hidden');
        }

        openModal('invoicePreviewModal');
    }

    async function handleSendInvoiceEmail(idInvoice) {
        showLoader('Mengirim invoice melalui email...');
        try {
            const res = await callServer('sendInvoiceEmail', APP_STATE.session, idInvoice);
            showToast(res.message, res.success ? 'success' : 'error');
            if (res.success) await refreshAppData();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            hideLoader();
        }
    }

    // ============================================================================
    // EKSPOR LAPORAN MASSAL KE CSV & MANAJEMEN AKUN USERS (ADMIN HRD)
    // ============================================================================
    function exportReportCSV(type) {
        let rows = [];
        let filename = `Attendly_${type}_${new Date().toISOString().slice(0, 10)}.csv`;

        if (type === 'attendance') {
            rows.push(['ID_Absensi', 'Tanggal', 'Hari', 'ID_Karyawan', 'Nama_Karyawan', 'Jenjang_Jabatan', 'Jam_Masuk', 'Jam_Pulang', 'Target_Pulang', 'Durasi_Menit', 'Menit_Terlambat', 'Status_Kehadiran', 'Koordinat_GPS']);
            APP_STATE.attendance.forEach((a) => {
                rows.push([a.ID_Absensi, a.Tanggal, a.Hari, a.ID_Karyawan, a.Nama_Karyawan, a.Jenjang_Jabatan, a.Jam_Masuk, a.Jam_Pulang, a.Target_Pulang, a.Durasi_Menit, a.Menit_Terlambat, a.Status_Kehadiran, a.Koordinat_GPS]);
            });
        } else if (type === 'performance') {
            rows.push(['ID_Laporan', 'Tanggal', 'ID_Karyawan', 'Nama_Karyawan', 'Jenjang_Jabatan', 'Judul_Aktivitas', 'Persentase_Progres', 'Status_Tugas', 'Skor_Kehadiran', 'Skor_Kelengkapan', 'Skor_Total']);
            APP_STATE.performance.forEach((p) => {
                rows.push([p.ID_Laporan, p.Tanggal, p.ID_Karyawan, p.Nama_Karyawan, p.Jenjang_Jabatan, p.Judul_Aktivitas, p.Persentase_Progres, p.Status_Tugas, p.Skor_Kehadiran, p.Skor_Kelengkapan, p.Skor_Total]);
            });
        } else if (type === 'payroll') {
            rows.push(['ID_Payroll', 'Periode_Bulan', 'ID_Karyawan', 'Nama_Karyawan', 'Jenjang_Jabatan', 'Total_Hadir', 'Rata_Skor_Kinerja', 'Gaji_Pokok', 'Tunjangan_Kinerja', 'Lembur_Bonus', 'Total_Potongan', 'Gaji_Bersih', 'Status_Payroll']);
            APP_STATE.payroll.forEach((p) => {
                rows.push([p.ID_Payroll, p.Periode_Bulan, p.ID_Karyawan, p.Nama_Karyawan, p.Jenjang_Jabatan, p.Total_Hadir, p.Rata_Skor_Kinerja, p.Gaji_Pokok, p.Tunjangan_Kinerja, p.Lembur_Bonus, p.Total_Potongan, p.Gaji_Bersih, p.Status_Payroll]);
            });
        }

        if (rows.length <= 1) {
            showToast('Belum ada data pada kategori laporan tersebut untuk diekspor.', 'warning');
            return;
        }

        const csvContent = rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast(`File ${filename} berhasil diunduh.`, 'success');
    }

    function renderUsersAccountList() {
        const container = document.getElementById('usersAccountList');
        if (!container) return;

        container.innerHTML = APP_STATE.users.map((u) => `
    <div class="p-3 rounded-[14px] nb-border bg-[#E8EDF2] flex items-center justify-between gap-2 text-xs">
      <div>
        <div class="flex items-center gap-2">
          <span class="font-bold text-ink">${escapeHtml(u.Username)}</span>
          <span class="nb-pill px-2 py-0.5 text-[10px] font-mono font-bold ${u.Role === 'Admin HRD' ? 'bg-[#1E104E]' : 'bg-[#FFFFFF]'} text-ink">${escapeHtml(u.Role)}</span>
        </div>
        <div class="text-[11px] font-mono text-ink/75 mt-0.5">${escapeHtml(u.Nama_Lengkap)} • Pass: <strong>${escapeHtml(u.Password)}</strong></div>
      </div>
      <div class="space-x-1">
        <button onclick="openUserAccountModal('${escapeHtml(u.ID_User)}')" class="nb-btn px-2.5 py-1.5 bg-[#E8EDF2] text-ink font-bold">Edit</button>
        <button onclick="handleDeleteUserAccount('${escapeHtml(u.ID_User)}')" class="nb-btn px-2.5 py-1.5 bg-[#1E104E] text-ink font-bold">Hapus</button>
      </div>
    </div>
  `).join('') || '<p class="text-xs font-mono text-ink/60">Tidak ada akun pengguna.</p>';
    }

    function openUserAccountModal(idUser = '') {
        document.getElementById('userAccountForm').reset();
        document.getElementById('usrIdField').value = '';
        if (idUser) {
            const u = APP_STATE.users.find((x) => String(x.ID_User) === String(idUser));
            if (u) {
                document.getElementById('usrIdField').value = u.ID_User;
                document.getElementById('usrUsernameField').value = u.Username;
                document.getElementById('usrPasswordField').value = u.Password;
                document.getElementById('usrRoleField').value = u.Role;
                document.getElementById('usrStatusField').value = u.Status_Aktif || 'Aktif';
                document.getElementById('usrEmpLinkField').value = u.ID_Karyawan || '';
            }
        }
        openModal('userAccountModal');
    }

    async function handleDeleteUserAccount(idUser) {
        if (!confirm('Hapus akun login pengguna ini?')) return;
        showLoader('Menghapus akun...');
        try {
            const res = await callServer('deleteUserAccount', APP_STATE.session, idUser);
            showToast(res.message, res.success ? 'success' : 'error');
            if (res.success) await refreshAppData();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            hideLoader();
        }
    }

    // ============================================================================
    // EVENT LISTENERS UNTUK SEMUA FORM SUBMIT
    // ============================================================================
    function initFormListeners() {
        document.getElementById('employeeForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                ID_Karyawan: document.getElementById('empIdField').value,
                NIK: document.getElementById('empNikField').value,
                Jenjang_Jabatan: document.getElementById('empTierField').value,
                Nama_Lengkap: document.getElementById('empNameField').value,
                Email: document.getElementById('empEmailField').value,
                Status_Kepegawaian: document.getElementById('empStatusKepegField').value,
                Jabatan: document.getElementById('empJabatanField').value,
                Divisi: document.getElementById('empDivisiField').value,
                Gaji_Pokok_Default: document.getElementById('empGajiDefaultField').value,
                Tunjangan_Default: document.getElementById('empTunjDefaultField').value,
                Status_Aktif: 'Aktif',
                createLoginAccount: document.getElementById('empAutoCreateUserCheck').checked,
                loginUsername: document.getElementById('empNewUsername').value,
                loginPassword: document.getElementById('empNewPassword').value
            };

            showLoader('Menyimpan data karyawan...');
            try {
                const res = await callServer('saveEmployee', APP_STATE.session, payload);
                showToast(res.message, res.success ? 'success' : 'error');
                if (res.success) {
                    closeModal('employeeModal');
                    await refreshAppData();
                }
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                hideLoader();
            }
        });

        document.getElementById('performanceForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                idKaryawan: document.getElementById('perfEmpSelect').value || APP_STATE.session.idKaryawan,
                judulAktivitas: document.getElementById('perfTitleInput').value,
                deskripsiProgres: document.getElementById('perfDescInput').value,
                persentaseProgres: document.getElementById('perfProgressInput').value,
                statusTugas: document.getElementById('perfStatusInput').value
            };

            showLoader('Menghitung skor kinerja otomatis...');
            try {
                const res = await callServer('submitDailyPerformance', APP_STATE.session, payload);
                showToast(res.message, res.success ? 'success' : 'error');
                if (res.success) {
                    document.getElementById('perfTitleInput').value = '';
                    document.getElementById('perfDescInput').value = '';
                    await refreshAppData();
                }
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                hideLoader();
            }
        });

        document.getElementById('payrollForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                idPayroll: document.getElementById('payIdInput').value,
                periodeBulan: document.getElementById('payPeriodInput').value,
                statusPayroll: document.getElementById('payStatusInput').value,
                idKaryawan: document.getElementById('payEmpSelect').value,
                gajiPokok: document.getElementById('payGajiPokokInput').value,
                tunjanganKinerja: document.getElementById('payTunjanganInput').value,
                lemburBonus: document.getElementById('payLemburInput').value,
                potonganList: getDeductionItemsFromForm()
            };

            showLoader('Menyimpan kalkulasi penggajian...');
            try {
                const res = await callServer('savePayroll', APP_STATE.session, payload);
                showToast(res.message, res.success ? 'success' : 'error');
                if (res.success) {
                    resetPayrollForm();
                    await refreshAppData();
                }
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                hideLoader();
            }
        });

        document.getElementById('configForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const updates = {
                nama_perusahaan: document.getElementById('cfgNamaPerusahaan').value,
                alamat_perusahaan: document.getElementById('cfgAlamatPerusahaan').value,
                jam_masuk: document.getElementById('cfgJamMasuk').value,
                jam_pulang_senin_kamis: document.getElementById('cfgPulangSenKam').value,
                jam_pulang_jumat: document.getElementById('cfgPulangJumat').value,
                lat_kantor: document.getElementById('cfgLatKantor').value,
                lng_kantor: document.getElementById('cfgLngKantor').value,
                radius_gps_meter: document.getElementById('cfgRadiusGps').value,
                bobot_skor_kehadiran: document.getElementById('cfgBobotHadir').value,
                bobot_skor_durasi: document.getElementById('cfgBobotDurasi').value,
                bobot_skor_laporan: document.getElementById('cfgBobotLaporan').value
            };

            showLoader('Menyimpan konfigurasi sistem...');
            try {
                const res = await callServer('saveConfiguration', APP_STATE.session, updates);
                showToast(res.message, res.success ? 'success' : 'error');
                if (res.success) await refreshAppData();
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                hideLoader();
            }
        });

        document.getElementById('userAccountForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const linkedEmpId = document.getElementById('usrEmpLinkField').value;
            const linkedEmp = APP_STATE.employees.find((x) => String(x.ID_Karyawan) === String(linkedEmpId));

            const payload = {
                ID_User: document.getElementById('usrIdField').value,
                Username: document.getElementById('usrUsernameField').value,
                Password: document.getElementById('usrPasswordField').value,
                Role: document.getElementById('usrRoleField').value,
                Status_Aktif: document.getElementById('usrStatusField').value,
                ID_Karyawan: linkedEmpId,
                Nama_Lengkap: linkedEmp ? linkedEmp.Nama_Lengkap : document.getElementById('usrUsernameField').value,
                Jenjang_Jabatan: linkedEmp ? linkedEmp.Jenjang_Jabatan : 'Staf'
            };

            showLoader('Menyimpan akun pengguna...');
            try {
                const res = await callServer('saveUserAccount', APP_STATE.session, payload);
                showToast(res.message, res.success ? 'success' : 'error');
                if (res.success) {
                    closeModal('userAccountModal');
                    await refreshAppData();
                }
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                hideLoader();
            }
        });
    }
