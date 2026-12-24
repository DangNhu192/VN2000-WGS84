/* ==========================================================================
   VN2000-WGS84 — Auth Modal, Visitor Stats Bar, Header Controls & Banner UI
   Exposes window.appAuthUi. Zero OS emojis, zero inline color/bg styles.
   Mounts strictly outside the 9 main <section id="screen-*"> elements.
   ========================================================================== */
(function (global) {
  'use strict';

  var MODAL_ID = 'authModal';
  var STATS_BAR_ID = 'visitorStatsBar';
  var ANNOUNCEMENT_ID = 'appAnnouncementBanner';
  var AUTH_BTN_ID = 'btnHeaderAuth';
  var ADMIN_BTN_ID = 'btnHeaderAdmin';
  var GIS_SCRIPT_ID = 'google-gsi-client-script';
  var GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

  var _initialized = false;
  var _mode = 'login';
  var _upgradeLabel = '';
  var _gisLoading = false;
  var _gisInitializedClientId = null;
  var _dismissedAnnouncement = '';
  var _unsubAuth = null;
  var _unsubAnalytics = null;

  var SVG_USER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"></path></svg>';
  var SVG_SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>';
  var SVG_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  var SVG_GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M2 12h20"></path><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
  var SVG_CLOSE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
  var SVG_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';
  var SVG_MEGAPHONE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-5v12L3 14v-3z"></path><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"></path></svg>';
  var SVG_GOOGLE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 12h9"></path><path d="M16.5 7.5A6.5 6.5 0 1 0 18.5 12"></path></svg>';

  var ERROR_MESSAGES = {
    invalid_email: 'Email không hợp lệ. Vui lòng kiểm tra lại.',
    password_too_short: 'Mật khẩu cần ít nhất 6 ký tự.',
    email_exists: 'Email này đã được đăng ký trên thiết bị.',
    invalid_credentials: 'Email hoặc mật khẩu không đúng.',
    google_not_configured: 'Đăng nhập Google chưa được cấu hình GOOGLE_CLIENT_ID trên máy chủ.',
    missing_credential: 'Không nhận được mã xác thực từ Google.',
    google_auth_failed: 'Xác thực tài khoản Google không thành công.',
    network_error: 'Không kết nối được máy chủ xác thực. Vui lòng thử lại khi có mạng.',
    network_unavailable: 'Trình duyệt không hỗ trợ kết nối xác thực lúc này.',
    storage_unavailable: 'Không thể lưu tài khoản trên thiết bị (bộ nhớ đầy hoặc bị chặn).',
    web_crypto_unavailable: 'Trình duyệt không hỗ trợ mã hóa PBKDF2 (Web Crypto).'
  };

  function getAuth() {
    return global.appAuth || null;
  }

  function getAnalytics() {
    return global.appAnalytics || null;
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatError(code) {
    return ERROR_MESSAGES[code] || 'Đã xảy ra lỗi. Vui lòng thử lại.';
  }

  function getMountAnchor() {
    if (typeof document === 'undefined') return null;
    var mainViewport = document.querySelector('main.app-viewport');
    if (mainViewport && mainViewport.parentNode) {
      return { parent: mainViewport.parentNode, before: mainViewport };
    }
    var contextBar = document.getElementById('appContextBar');
    if (contextBar && contextBar.parentNode) {
      return { parent: contextBar.parentNode, before: contextBar.nextSibling };
    }
    return { parent: document.body, before: document.body ? document.body.firstChild : null };
  }

  function ensureAnnouncementBanner() {
    if (typeof document === 'undefined') return null;
    var el = document.getElementById(ANNOUNCEMENT_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = ANNOUNCEMENT_ID;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    el.innerHTML =
      '<div class="announcement-main">' +
        '<span class="announcement-icon">' + SVG_MEGAPHONE + '</span>' +
        '<span class="announcement-text"></span>' +
      '</div>' +
      '<button type="button" class="announcement-close" aria-label="Đóng thông báo">' + SVG_CLOSE + '</button>';

    el.querySelector('.announcement-close').addEventListener('click', function () {
      var auth = getAuth();
      _dismissedAnnouncement = auth ? auth.getAnnouncement() : '';
      el.hidden = true;
    });

    var anchor = getMountAnchor();
    if (anchor && anchor.parent) {
      anchor.parent.insertBefore(el, anchor.before);
    }
    return el;
  }

  function renderAnnouncementBanner() {
    var el = ensureAnnouncementBanner();
    if (!el) return;
    var auth = getAuth();
    var text = auth && typeof auth.getAnnouncement === 'function' ? String(auth.getAnnouncement() || '').trim() : '';
    if (!text || text === _dismissedAnnouncement) {
      el.hidden = true;
      return;
    }
    var textNode = el.querySelector('.announcement-text');
    if (textNode) textNode.textContent = text;
    el.hidden = false;
  }

  function ensureStatsBar() {
    if (typeof document === 'undefined') return null;
    var el = document.getElementById(STATS_BAR_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = STATS_BAR_ID;
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Thống kê lượt truy cập');

    var anchor = getMountAnchor();
    if (anchor && anchor.parent) {
      anchor.parent.insertBefore(el, anchor.before);
    }
    return el;
  }

  function renderStatsBar() {
    var el = ensureStatsBar();
    if (!el) return;
    var analytics = getAnalytics();
    var stats = analytics && typeof analytics.getStats === 'function'
      ? analytics.getStats()
      : {
          totalVisits: 0,
          activeUsers: 1,
          region: 'OTHER',
          regionLabel: 'Quốc tế',
          scope: 'local',
          estimated: true
        };

    var scopeText = 'Trên thiết bị';
    var scopeClass = 'is-local';
    if (stats.scope === 'global') {
      scopeText = 'Toàn hệ thống';
      scopeClass = 'is-global';
    } else if (stats.scope === 'server-memory') {
      scopeText = 'Bộ nhớ máy chủ';
      scopeClass = 'is-memory';
    }

    var visitsNum = Number(stats.totalVisits) || 0;
    var activeNum = Number(stats.activeUsers) || 0;
    var regionText = stats.regionLabel || (stats.region === 'VN' ? 'Việt Nam' : 'Quốc tế');

    el.innerHTML =
      '<div class="vs-group">' +
        '<span class="vs-item" title="Tổng lượt đã truy cập">' +
          SVG_EYE +
          '<span>Đã truy cập:</span> ' +
          '<strong class="vs-val">' + escapeHtml(visitsNum.toLocaleString('vi-VN')) + '</strong>' +
        '</span>' +
        '<span class="vs-sep" aria-hidden="true"></span>' +
        '<span class="vs-item" title="Số tab / người đang truy cập">' +
          '<span class="vs-live-dot" aria-hidden="true"></span>' +
          '<span>Đang truy cập:</span> ' +
          '<strong class="vs-val">' + escapeHtml(activeNum.toLocaleString('vi-VN')) + '</strong>' +
        '</span>' +
        '<span class="vs-sep" aria-hidden="true"></span>' +
        '<span class="vs-item" title="Khu vực truy cập">' +
          SVG_GLOBE +
          '<span>Khu vực:</span> ' +
          '<strong class="vs-val">' + escapeHtml(regionText) + '</strong>' +
        '</span>' +
      '</div>' +
      '<span class="vs-scope-chip ' + scopeClass + '" title="Phạm vi số liệu thống kê thực tế">' + escapeHtml(scopeText) + '</span>';
  }

  function ensureHeaderControls() {
    if (typeof document === 'undefined') return null;
    var container =
      document.querySelector('.mac-control-center-capsule') ||
      document.querySelector('.header-actions') ||
      document.querySelector('header .header-right');
    if (!container) return null;

    var adminBtn = document.getElementById(ADMIN_BTN_ID);
    if (!adminBtn) {
      adminBtn = document.createElement('button');
      adminBtn.id = ADMIN_BTN_ID;
      adminBtn.type = 'button';
      adminBtn.className = 'admin-header-btn';
      adminBtn.hidden = true;
      adminBtn.title = 'Mở trang Thống kê & Quản trị Admin';
      adminBtn.setAttribute('aria-label', 'Trang quản trị Admin');
      adminBtn.innerHTML = SVG_SHIELD + '<span class="auth-btn-label">Admin</span>';
      adminBtn.addEventListener('click', function () {
        if (global.appAdmin && typeof global.appAdmin.open === 'function') {
          global.appAdmin.open();
        } else {
          openModal('account');
        }
      });
      container.appendChild(adminBtn);
    }

    var authBtn = document.getElementById(AUTH_BTN_ID);
    if (!authBtn) {
      authBtn = document.createElement('button');
      authBtn.id = AUTH_BTN_ID;
      authBtn.type = 'button';
      authBtn.className = 'auth-header-btn';
      authBtn.title = 'Đăng nhập hoặc tạo tài khoản';
      authBtn.setAttribute('aria-label', 'Tài khoản');
      authBtn.addEventListener('click', function () {
        var auth = getAuth();
        if (auth && auth.isAuthenticated()) {
          openModal('account');
        } else {
          openModal('login');
        }
      });
      container.appendChild(authBtn);
    }

    return { authBtn: authBtn, adminBtn: adminBtn };
  }

  function syncHeaderControls() {
    var controls = ensureHeaderControls();
    if (!controls) return;
    var auth = getAuth();
    var user = auth && typeof auth.getUser === 'function' ? auth.getUser() : null;
    var isAdminUser = Boolean(auth && typeof auth.isAdmin === 'function' && auth.isAdmin());

    controls.adminBtn.hidden = !isAdminUser;

    if (user) {
      var initial = String(user.name || user.email || 'U').trim().charAt(0).toUpperCase() || 'U';
      controls.authBtn.classList.add('is-signed-in');
      controls.authBtn.title = 'Tài khoản: ' + user.email;
      controls.authBtn.innerHTML =
        '<span class="auth-avatar-dot" aria-hidden="true">' + escapeHtml(initial) + '</span>' +
        '<span class="auth-btn-label">' + escapeHtml(user.name || user.email.split('@')[0]) + '</span>';
    } else {
      controls.authBtn.classList.remove('is-signed-in');
      controls.authBtn.title = 'Đăng nhập hoặc tạo tài khoản miễn phí';
      controls.authBtn.innerHTML = SVG_USER + '<span class="auth-btn-label">Đăng nhập</span>';
    }
  }

  function loadGoogleGsiIfConfigured() {
    if (typeof document === 'undefined') return;
    var auth = getAuth();
    if (!auth) return;
    var cfg = auth.getServerConfig();
    if (!cfg || !cfg.googleConfigured || !cfg.googleClientId) return;

    function mountButton() {
      var mount = document.getElementById('authGoogleGsiMount');
      if (!mount || !global.google || !global.google.accounts || !global.google.accounts.id) return;
      if (_gisInitializedClientId !== cfg.googleClientId) {
        global.google.accounts.id.initialize({
          client_id: cfg.googleClientId,
          callback: function (resp) {
            if (!resp || !resp.credential) return;
            setModalFeedback('Đang xác thực với máy chủ...', 'info');
            auth.signInWithGoogle(resp.credential).then(function (result) {
              if (result && result.ok) {
                _upgradeLabel = '';
                syncHeaderControls();
                renderModalBody();
                setModalFeedback('Đăng nhập Google thành công.', 'info');
              } else {
                setModalFeedback(formatError(result && result.error), 'error');
              }
            });
          }
        });
        _gisInitializedClientId = cfg.googleClientId;
      }
      mount.innerHTML = '';
      global.google.accounts.id.renderButton(mount, {
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        locale: 'vi',
        width: 320
      });
    }

    if (global.google && global.google.accounts && global.google.accounts.id) {
      mountButton();
      return;
    }

    if (_gisLoading || document.getElementById(GIS_SCRIPT_ID)) return;
    _gisLoading = true;
    var script = document.createElement('script');
    script.id = GIS_SCRIPT_ID;
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = function () {
      _gisLoading = false;
      mountButton();
    };
    script.onerror = function () {
      _gisLoading = false;
    };
    document.head.appendChild(script);
  }

  function ensureModal() {
    if (typeof document === 'undefined') return null;
    var el = document.getElementById(MODAL_ID);
    if (el) return el;

    el = document.createElement('div');
    el.id = MODAL_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'authModalTitle');
    el.hidden = true;
    el.innerHTML = '<div class="auth-modal-dialog" role="document"></div>';

    el.addEventListener('click', function (ev) {
      if (ev.target === el) {
        closeModal();
      }
    });

    if (document.body) {
      document.body.appendChild(el);
    }
    return el;
  }

  function setModalFeedback(message, kind) {
    var el = document.getElementById('authModalFeedback');
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'auth-feedback';
      return;
    }
    el.textContent = message;
    el.className = 'auth-feedback ' + (kind === 'info' ? 'is-info' : 'is-error');
    el.hidden = false;
  }

  function renderModalBody() {
    var modal = ensureModal();
    if (!modal) return;
    var dialog = modal.querySelector('.auth-modal-dialog');
    if (!dialog) return;

    var auth = getAuth();
    var user = auth && auth.getUser ? auth.getUser() : null;
    var isAdminUser = Boolean(auth && auth.isAdmin && auth.isAdmin());
    var cfg = auth && auth.getServerConfig ? auth.getServerConfig() : { googleConfigured: false };

    if (user || _mode === 'account') {
      if (!user) {
        _mode = 'login';
      } else {
        var initial = String(user.name || user.email || 'U').trim().charAt(0).toUpperCase() || 'U';
        var avatarInner = user.picture
          ? '<img src="' + escapeHtml(user.picture) + '" alt="Avatar">'
          : escapeHtml(initial);
        var providerLabel = user.provider === 'google' ? 'Google (đã xác thực)' : 'Tài khoản cục bộ';
        var roleLabel = isAdminUser ? 'Quản trị viên (Admin)' : 'Thành viên';

        dialog.innerHTML =
          '<div class="auth-modal-head">' +
            '<div class="auth-modal-title-wrap">' +
              '<h2 id="authModalTitle" class="auth-modal-title">Tài khoản của bạn</h2>' +
              '<p class="auth-modal-sub">Bạn đang mở khóa đầy đủ các phân hệ của ứng dụng.</p>' +
            '</div>' +
            '<button type="button" class="auth-modal-close" aria-label="Đóng">' + SVG_CLOSE + '</button>' +
          '</div>' +
          '<div class="auth-profile-card">' +
            '<div class="auth-profile-avatar">' + avatarInner + '</div>' +
            '<div class="auth-profile-meta">' +
              '<div class="auth-profile-name">' + escapeHtml(user.name || user.email) + '</div>' +
              '<div class="auth-profile-email">' + escapeHtml(user.email) + '</div>' +
              '<div class="auth-badges-row">' +
                '<span class="auth-role-badge' + (isAdminUser ? ' is-admin' : '') + '">' + escapeHtml(roleLabel) + '</span>' +
                '<span class="auth-role-badge">' + escapeHtml(providerLabel) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="auth-profile-actions">' +
            (isAdminUser
              ? '<button type="button" id="authBtnOpenAdmin" class="auth-btn-primary">' + SVG_SHIELD + '<span>Mở trang Thống kê &amp; Quản trị</span></button>'
              : '') +
            '<button type="button" id="authBtnLogout" class="auth-btn-secondary">Đăng xuất</button>' +
          '</div>';

        dialog.querySelector('.auth-modal-close').addEventListener('click', closeModal);
        var openAdminBtn = dialog.querySelector('#authBtnOpenAdmin');
        if (openAdminBtn) {
          openAdminBtn.addEventListener('click', function () {
            closeModal();
            if (global.appAdmin && typeof global.appAdmin.open === 'function') {
              global.appAdmin.open();
            }
          });
        }
        dialog.querySelector('#authBtnLogout').addEventListener('click', function () {
          if (auth) {
            auth.logout().then(function () {
              syncHeaderControls();
              closeModal();
            });
          }
        });
        return;
      }
    }

    var isRegister = _mode === 'register';
    var upgradeBanner = '';
    if (_upgradeLabel) {
      upgradeBanner =
        '<div class="guest-lock-card">' +
          '<div class="guest-lock-head">' + SVG_LOCK + '<span>Tính năng dành cho thành viên</span></div>' +
          '<div>Đăng nhập hoặc tạo tài khoản miễn phí để sử dụng <strong>' + escapeHtml(_upgradeLabel) + '</strong>. Khách chưa đăng nhập vẫn dùng được Chuyển đổi đơn điểm và Trợ lý AI cơ bản.</div>' +
        '</div>';
    }

    var googleBlock =
      '<div class="auth-google-section">' +
        '<div id="authGoogleGsiMount" class="auth-google-mount"></div>' +
        (cfg.googleConfigured
          ? '<p class="auth-google-note">Dùng Google để đồng bộ phiên đăng nhập và truy cập quản trị (Admin).</p>'
          : '<button type="button" id="authBtnGoogleUnavailable" class="auth-btn-google">' + SVG_GOOGLE + '<span>Đăng nhập bằng Google</span></button>' +
            '<p class="auth-google-note">Chưa cấu hình GOOGLE_CLIENT_ID trên máy chủ. Bạn có thể tạo tài khoản cục bộ miễn phí ngay bên trên.</p>') +
      '</div>';

    var formHtml = isRegister
      ? '<form id="authLocalForm" class="auth-form" novalidate>' +
          '<div class="auth-field">' +
            '<label for="authNameInput">Họ tên / Tên hiển thị</label>' +
            '<input id="authNameInput" type="text" autocomplete="name" placeholder="Ví dụ: Kỹ sư Nguyễn Văn A">' +
          '</div>' +
          '<div class="auth-field">' +
            '<label for="authEmailInput">Email</label>' +
            '<input id="authEmailInput" type="email" autocomplete="email" required placeholder="ban@domain.com">' +
          '</div>' +
          '<div class="auth-field">' +
            '<label for="authPasswordInput">Mật khẩu</label>' +
            '<input id="authPasswordInput" type="password" autocomplete="new-password" required placeholder="Ít nhất 6 ký tự">' +
            '<span class="auth-hint">Mật khẩu được băm bằng PBKDF2-SHA256 (100.000 vòng) ngay trên thiết bị, không lưu dạng rõ.</span>' +
          '</div>' +
          '<div id="authModalFeedback" class="auth-feedback" hidden></div>' +
          '<button type="submit" class="auth-btn-primary">Tạo tài khoản miễn phí</button>' +
        '</form>'
      : '<form id="authLocalForm" class="auth-form" novalidate>' +
          '<div class="auth-field">' +
            '<label for="authEmailInput">Email</label>' +
            '<input id="authEmailInput" type="email" autocomplete="email" required placeholder="ban@domain.com">' +
          '</div>' +
          '<div class="auth-field">' +
            '<label for="authPasswordInput">Mật khẩu</label>' +
            '<input id="authPasswordInput" type="password" autocomplete="current-password" required placeholder="Nhập mật khẩu">' +
          '</div>' +
          '<div id="authModalFeedback" class="auth-feedback" hidden></div>' +
          '<button type="submit" class="auth-btn-primary">Đăng nhập</button>' +
        '</form>';

    dialog.innerHTML =
      '<div class="auth-modal-head">' +
        '<div class="auth-modal-title-wrap">' +
          '<h2 id="authModalTitle" class="auth-modal-title">' + (isRegister ? 'Tạo tài khoản' : 'Đăng nhập') + '</h2>' +
          '<p class="auth-modal-sub">Mở khóa chuyển đổi hàng loạt, bản đồ dự án, MiniCAD, GPS thực địa và xuất file.</p>' +
        '</div>' +
        '<button type="button" class="auth-modal-close" aria-label="Đóng">' + SVG_CLOSE + '</button>' +
      '</div>' +
      upgradeBanner +
      '<div class="auth-tabs" role="tablist" aria-label="Chọn hình thức xác thực">' +
        '<button type="button" role="tab" class="auth-tab-btn" data-auth-tab="login" aria-selected="' + (!isRegister ? 'true' : 'false') + '">Đăng nhập</button>' +
        '<button type="button" role="tab" class="auth-tab-btn" data-auth-tab="register" aria-selected="' + (isRegister ? 'true' : 'false') + '">Tạo tài khoản</button>' +
      '</div>' +
      formHtml +
      '<div class="auth-divider"><span>Hoặc</span></div>' +
      googleBlock;

    dialog.querySelector('.auth-modal-close').addEventListener('click', closeModal);

    var tabBtns = dialog.querySelectorAll('.auth-tab-btn');
    for (var i = 0; i < tabBtns.length; i++) {
      tabBtns[i].addEventListener('click', function () {
        var nextMode = this.getAttribute('data-auth-tab');
        if (nextMode === 'login' || nextMode === 'register') {
          _mode = nextMode;
          renderModalBody();
        }
      });
    }

    var form = dialog.querySelector('#authLocalForm');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (!auth) return;
        var emailVal = (dialog.querySelector('#authEmailInput') || {}).value || '';
        var passwordVal = (dialog.querySelector('#authPasswordInput') || {}).value || '';
        var nameVal = (dialog.querySelector('#authNameInput') || {}).value || '';
        var submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        setModalFeedback('', 'info');

        var actionPromise = isRegister
          ? auth.registerLocal({ email: emailVal, name: nameVal, password: passwordVal })
          : auth.loginLocal({ email: emailVal, password: passwordVal });

        actionPromise.then(function (result) {
          if (submitBtn) submitBtn.disabled = false;
          if (result && result.ok) {
            _upgradeLabel = '';
            syncHeaderControls();
            closeModal();
          } else {
            setModalFeedback(formatError(result && result.error), 'error');
          }
        }).catch(function () {
          if (submitBtn) submitBtn.disabled = false;
          setModalFeedback(formatError('network_error'), 'error');
        });
      });
    }

    var googleUnavailableBtn = dialog.querySelector('#authBtnGoogleUnavailable');
    if (googleUnavailableBtn) {
      googleUnavailableBtn.addEventListener('click', function () {
        setModalFeedback(formatError('google_not_configured'), 'error');
      });
    }

    if (cfg.googleConfigured && cfg.googleClientId) {
      loadGoogleGsiIfConfigured();
    }
  }

  function openModal(mode) {
    var auth = getAuth();
    if (mode === 'login' || mode === 'register' || mode === 'google' || mode === 'account') {
      _mode = mode === 'google' ? 'login' : mode;
    } else {
      _mode = (auth && auth.isAuthenticated()) ? 'account' : 'login';
    }
    var modal = ensureModal();
    if (!modal) return;
    renderModalBody();
    modal.hidden = false;
    var firstInput = modal.querySelector('input');
    if (firstInput && typeof firstInput.focus === 'function') {
      try { firstInput.focus(); } catch (_e) { /* ignore */ }
    }
  }

  function closeModal() {
    var modal = typeof document !== 'undefined' ? document.getElementById(MODAL_ID) : null;
    if (modal) {
      modal.hidden = true;
    }
  }

  function promptUpgrade(featureLabel) {
    _upgradeLabel = String(featureLabel || 'tính năng nâng cao').trim();
    openModal('login');
  }

  function handleKeydown(ev) {
    if (ev && ev.key === 'Escape') {
      var modal = typeof document !== 'undefined' ? document.getElementById(MODAL_ID) : null;
      if (modal && !modal.hidden) {
        closeModal();
      }
    }
  }

  function init() {
    if (typeof document === 'undefined') return;
    ensureAnnouncementBanner();
    ensureStatsBar();
    ensureHeaderControls();
    ensureModal();

    renderAnnouncementBanner();
    renderStatsBar();
    syncHeaderControls();

    if (!_initialized) {
      _initialized = true;
      document.addEventListener('keydown', handleKeydown);
    }

    var auth = getAuth();
    if (auth && typeof auth.onChange === 'function') {
      if (_unsubAuth) _unsubAuth();
      _unsubAuth = auth.onChange(function () {
        syncHeaderControls();
        renderAnnouncementBanner();
        var modal = document.getElementById(MODAL_ID);
        if (modal && !modal.hidden) {
          renderModalBody();
        }
      });
    }

    var analytics = getAnalytics();
    if (analytics && typeof analytics.onChange === 'function') {
      if (_unsubAnalytics) _unsubAnalytics();
      _unsubAnalytics = analytics.onChange(function () {
        renderStatsBar();
      });
    }
  }

  global.appAuthUi = {
    init: init,
    openModal: openModal,
    closeModal: closeModal,
    promptUpgrade: promptUpgrade,
    renderStatsBar: renderStatsBar,
    syncHeaderControls: syncHeaderControls,
    renderAnnouncementBanner: renderAnnouncementBanner
  };
})(typeof window !== 'undefined' ? window : globalThis);
