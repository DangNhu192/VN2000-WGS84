/* ==========================================================================
   Admin Statistics & Management Dashboard — VN2000-WGS84 v2.9.0
   Isolated dedicated workspace (#screen-admin) mounted directly on
   document.body, strictly outside the 9 main <section id="screen-*"> views.
   Security gate: requires verified Google admin (window.appAuth.isAdmin()).
   Zero external chart libraries, zero OS emojis, zero inline color/background.
   ========================================================================== */
(function (root) {
  'use strict';

  var DEFAULT_ADMIN_EMAIL = 'dnpn.ttqt@gmail.com';
  var CONTAINER_ID = 'screen-admin';

  var FLAG_DEFS = [
    {
      key: 'guestSingleOnly',
      label: 'Khách chỉ dùng đơn điểm',
      desc: 'Khách chưa đăng nhập chỉ được dùng chuyển đổi đơn điểm và các mục tra cứu cơ bản.'
    },
    {
      key: 'allowAiFileIntake',
      label: 'Nhận file AI',
      desc: 'Cho phép người dùng đã đăng nhập đính kèm Excel, CSV, TXT, KML/KMZ hoặc ảnh vào trợ lý AI.'
    },
    {
      key: 'allowProjectMap',
      label: 'Bản đồ dự án',
      desc: 'Mở phân hệ Bản đồ dự án & Mốc cho người dùng đã đăng nhập.'
    },
    {
      key: 'allowMiniCad',
      label: 'MiniCAD',
      desc: 'Mở phân hệ vẽ kỹ thuật MiniCAD 2D cho người dùng đã đăng nhập.'
    },
    {
      key: 'maintenanceMode',
      label: 'Chế độ bảo trì',
      desc: 'Hiển thị thông báo bảo trì hệ thống và hạn chế thao tác ghi dữ liệu mới.'
    }
  ];

  var DEFAULT_FLAGS = {
    guestSingleOnly: true,
    allowAiFileIntake: true,
    allowProjectMap: true,
    allowMiniCad: true,
    maintenanceMode: false
  };

  var ICONS = {
    shield: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    lock: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    refresh: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
    download: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    close: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    users: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    globe: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    activity: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
    database: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>',
    sliders: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>',
    megaphone: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>',
    arrowLeft: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
    save: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>',
    trash: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
    google: '<svg class="adm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 12h8"/><path d="M15 8.5A5 5 0 1 0 16.9 14"/></svg>'
  };

  var state = {
    open: false,
    loading: false,
    saving: false,
    statusText: '',
    statusTone: 'neutral',
    overview: null,
    authUnsubscribed: false,
    keyBound: false,
    unsubscribeAuth: null
  };

  function getAdminEmail() {
    var email = root.appAuth && root.appAuth.ADMIN_EMAIL;
    return typeof email === 'string' && email.trim() ? email.trim() : DEFAULT_ADMIN_EMAIL;
  }

  function checkIsAdmin() {
    if (!root.appAuth || typeof root.appAuth.isAdmin !== 'function') return false;
    try {
      return root.appAuth.isAdmin() === true;
    } catch (_) {
      return false;
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toNonNegInt(value) {
    var n = Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(n);
  }

  function formatNumber(value) {
    var n = toNonNegInt(value);
    try {
      return n.toLocaleString('vi-VN');
    } catch (_) {
      return String(n);
    }
  }

  function formatPercent(part, total) {
    if (!total || total <= 0) return '0%';
    var pct = (part / total) * 100;
    if (!Number.isFinite(pct)) return '0%';
    return (pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)) + '%';
  }

  function formatTimestamp(ts) {
    if (!ts) return '—';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    try {
      return d.toLocaleString('vi-VN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function getScopeLabel(scope) {
    if (scope === 'global') return 'Global';
    if (scope === 'server-memory') return 'Server Memory';
    return 'Local';
  }

  function normalizeFlags(raw) {
    var out = {};
    for (var i = 0; i < FLAG_DEFS.length; i++) {
      var k = FLAG_DEFS[i].key;
      out[k] = raw && typeof raw[k] === 'boolean' ? raw[k] : DEFAULT_FLAGS[k];
    }
    return out;
  }

  function getLocalFallbackSnapshot() {
    var analyticsStats = {};
    if (root.appAnalytics && typeof root.appAnalytics.getStats === 'function') {
      try {
        analyticsStats = root.appAnalytics.getStats() || {};
      } catch (_) {
        analyticsStats = {};
      }
    }

    var serverCfg = {};
    if (root.appAuth && typeof root.appAuth.getServerConfig === 'function') {
      try {
        serverCfg = root.appAuth.getServerConfig() || {};
      } catch (_) {
        serverCfg = {};
      }
    }

    var localFlags = null;
    if (root.appAuth && typeof root.appAuth.getFeatureFlags === 'function') {
      try {
        localFlags = root.appAuth.getFeatureFlags();
      } catch (_) {
        localFlags = null;
      }
    }

    var localAnnouncement = '';
    if (root.appAuth && typeof root.appAuth.getAnnouncement === 'function') {
      try {
        localAnnouncement = String(root.appAuth.getAnnouncement() || '');
      } catch (_) {
        localAnnouncement = '';
      }
    }

    var regionsRaw = analyticsStats.regions && typeof analyticsStats.regions === 'object'
      ? analyticsStats.regions
      : {};
    var countriesRaw = regionsRaw.countries && typeof regionsRaw.countries === 'object'
      ? regionsRaw.countries
      : {};

    return {
      scope: analyticsStats.scope || 'local',
      stats: {
        totalVisits: toNonNegInt(analyticsStats.totalVisits),
        activeUsers: toNonNegInt(analyticsStats.activeUsers),
        regions: {
          VN: toNonNegInt(regionsRaw.VN),
          other: toNonNegInt(regionsRaw.other),
          countries: countriesRaw
        }
      },
      dailyTrend: Array.isArray(analyticsStats.dailyTrend) ? analyticsStats.dailyTrend : [],
      flags: normalizeFlags(localFlags),
      announcement: localAnnouncement,
      config: {
        version: (typeof root.APP_VERSION === 'string' && root.APP_VERSION) || '2.9.0',
        adminEmail: getAdminEmail(),
        googleConfigured: serverCfg.googleConfigured === true ? true : (serverCfg.googleConfigured === false ? false : null),
        redisConfigured: serverCfg.persistenceMode === 'redis' ? true : (serverCfg.persistenceMode === 'local' ? false : null),
        aiConfigured: null
      }
    };
  }

  function mergeOverviewData(serverPayload) {
    var fallback = getLocalFallbackSnapshot();
    if (!serverPayload || typeof serverPayload !== 'object') {
      return fallback;
    }

    var sStats = serverPayload.stats && typeof serverPayload.stats === 'object'
      ? serverPayload.stats
      : {};
    var sRegions = sStats.regions && typeof sStats.regions === 'object'
      ? sStats.regions
      : {};
    var sCountries = sRegions.countries && typeof sRegions.countries === 'object'
      ? sRegions.countries
      : fallback.stats.regions.countries;
    var sConfig = serverPayload.config && typeof serverPayload.config === 'object'
      ? serverPayload.config
      : {};

    return {
      scope: serverPayload.scope || sStats.scope || fallback.scope,
      stats: {
        totalVisits: sStats.totalVisits != null ? toNonNegInt(sStats.totalVisits) : fallback.stats.totalVisits,
        activeUsers: sStats.activeUsers != null ? toNonNegInt(sStats.activeUsers) : fallback.stats.activeUsers,
        regions: {
          VN: sRegions.VN != null ? toNonNegInt(sRegions.VN) : fallback.stats.regions.VN,
          other: sRegions.other != null ? toNonNegInt(sRegions.other) : fallback.stats.regions.other,
          countries: sCountries || {}
        }
      },
      dailyTrend: Array.isArray(serverPayload.dailyTrend) && serverPayload.dailyTrend.length
        ? serverPayload.dailyTrend
        : fallback.dailyTrend,
      flags: normalizeFlags(serverPayload.flags || fallback.flags),
      announcement: typeof serverPayload.announcement === 'string'
        ? serverPayload.announcement
        : fallback.announcement,
      config: {
        version: sConfig.version || fallback.config.version,
        adminEmail: sConfig.adminEmail || fallback.config.adminEmail,
        googleConfigured: typeof sConfig.googleConfigured === 'boolean' ? sConfig.googleConfigured : fallback.config.googleConfigured,
        redisConfigured: typeof sConfig.redisConfigured === 'boolean' ? sConfig.redisConfigured : fallback.config.redisConfigured,
        aiConfigured: typeof sConfig.aiConfigured === 'boolean' ? sConfig.aiConfigured : fallback.config.aiConfigured
      }
    };
  }

  function getSafeAccounts() {
    if (!root.appAuth || typeof root.appAuth.listLocalAccountsSafe !== 'function') {
      return [];
    }
    try {
      var list = root.appAuth.listLocalAccountsSafe();
      if (!Array.isArray(list)) return [];
      return list.map(function (acc) {
        return {
          id: acc && acc.id != null ? String(acc.id) : '',
          email: acc && acc.email != null ? String(acc.email) : '',
          name: acc && acc.name != null ? String(acc.name) : '',
          provider: acc && acc.provider === 'google' ? 'google' : 'local',
          role: acc && acc.role === 'admin' ? 'admin' : 'user',
          createdAt: acc ? acc.createdAt : null,
          lastLoginAt: acc ? acc.lastLoginAt : null
        };
      });
    } catch (_) {
      return [];
    }
  }

  function buildDailyChartSvg(dailyTrend) {
    var items = Array.isArray(dailyTrend)
      ? dailyTrend.filter(function (d) { return d && (d.date != null || d.label != null); }).slice(-14)
      : [];

    if (!items.length) {
      return '<div class="adm-empty-chart">Chưa có dữ liệu xu hướng lượt truy cập theo ngày.</div>';
    }

    var values = items.map(function (d) { return toNonNegInt(d.visits != null ? d.visits : d.count); });
    var maxVal = Math.max.apply(null, values);
    var chartMax = maxVal > 0 ? maxVal : 1;

    var vbW = 560;
    var vbH = 196;
    var padL = 36;
    var padR = 16;
    var padT = 20;
    var padB = 34;
    var plotW = vbW - padL - padR;
    var plotH = vbH - padT - padB;
    var baseY = padT + plotH;

    var gridHtml = '';
    var steps = 4;
    for (var s = 0; s <= steps; s++) {
      var gy = (padT + (plotH * s) / steps).toFixed(1);
      var gVal = Math.round((chartMax * (steps - s)) / steps);
      gridHtml += '<line class="adm-chart-grid" x1="' + padL + '" y1="' + gy + '" x2="' + (vbW - padR) + '" y2="' + gy + '"/>';
      gridHtml += '<text class="adm-chart-axis" x="' + (padL - 8) + '" y="' + (Number(gy) + 4).toFixed(1) + '" text-anchor="end">' + escapeHtml(String(gVal)) + '</text>';
    }

    var slotW = plotW / items.length;
    var barW = Math.max(8, Math.min(28, slotW * 0.54));
    var barsHtml = '';
    var linePts = [];
    var dotsHtml = '';
    var labelsHtml = '';
    var labelStep = items.length > 8 ? 2 : 1;

    for (var i = 0; i < items.length; i++) {
      var val = values[i];
      var cx = padL + slotW * i + slotW / 2;
      var barH = maxVal > 0 ? (val / chartMax) * plotH : 0;
      var y = baseY - barH;
      var rawDate = String(items[i].date != null ? items[i].date : items[i].label);
      var shortDate = rawDate.length >= 10 ? rawDate.slice(5, 10) : rawDate;

      barsHtml += '<rect class="adm-chart-bar" x="' + (cx - barW / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(0, barH).toFixed(1) + '" rx="4"><title>' + escapeHtml(rawDate + ': ' + val + ' lượt') + '</title></rect>';
      linePts.push(cx.toFixed(1) + ',' + y.toFixed(1));
      dotsHtml += '<circle class="adm-chart-dot" cx="' + cx.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.2"/>';

      if (i % labelStep === 0 || i === items.length - 1) {
        labelsHtml += '<text class="adm-chart-axis" x="' + cx.toFixed(1) + '" y="' + (baseY + 18).toFixed(1) + '" text-anchor="middle">' + escapeHtml(shortDate) + '</text>';
      }
    }

    var areaPath = '';
    if (linePts.length > 1) {
      var firstX = (padL + slotW / 2).toFixed(1);
      var lastX = (padL + slotW * (items.length - 1) + slotW / 2).toFixed(1);
      areaPath = '<path class="adm-chart-area" d="M' + firstX + ',' + baseY + ' L' + linePts.join(' L') + ' L' + lastX + ',' + baseY + ' Z"/>';
    }

    var polyHtml = linePts.length > 1
      ? '<polyline class="adm-chart-line" points="' + linePts.join(' ') + '"/>'
      : '';

    return (
      '<svg class="adm-chart-svg" viewBox="0 0 ' + vbW + ' ' + vbH + '" role="img" aria-label="Biểu đồ lượt truy cập theo ngày">' +
      gridHtml +
      areaPath +
      barsHtml +
      polyHtml +
      dotsHtml +
      labelsHtml +
      '</svg>'
    );
  }

  function buildRegionDonutSvg(vnCount, otherCount) {
    var vn = toNonNegInt(vnCount);
    var other = toNonNegInt(otherCount);
    var total = vn + other;
    var r = 50;
    var circ = 2 * Math.PI * r;
    var vnLen = total > 0 ? (vn / total) * circ : 0;
    var otherLen = total > 0 ? (other / total) * circ : 0;
    var centerPct = total > 0 ? formatPercent(vn, total) : '—';

    var vnCircle = vnLen > 0
      ? '<circle class="adm-donut-vn" cx="70" cy="70" r="' + r + '" stroke-dasharray="' + vnLen.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="0" transform="rotate(-90 70 70)"/>'
      : '';
    var otherCircle = otherLen > 0
      ? '<circle class="adm-donut-other" cx="70" cy="70" r="' + r + '" stroke-dasharray="' + otherLen.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-vnLen).toFixed(2) + '" transform="rotate(-90 70 70)"/>'
      : '';

    return (
      '<svg class="adm-donut-svg" viewBox="0 0 140 140" role="img" aria-label="Biểu đồ phân bổ khu vực Việt Nam và Quốc tế">' +
      '<circle class="adm-donut-track" cx="70" cy="70" r="' + r + '"/>' +
      vnCircle +
      otherCircle +
      '<text class="adm-donut-value" x="70" y="68" text-anchor="middle">' + escapeHtml(centerPct) + '</text>' +
      '<text class="adm-donut-caption" x="70" y="85" text-anchor="middle">Việt Nam</text>' +
      '</svg>'
    );
  }

  function buildCountryRowsHtml(countriesObj) {
    var entries = [];
    if (countriesObj && typeof countriesObj === 'object') {
      var keys = Object.keys(countriesObj);
      for (var i = 0; i < keys.length; i++) {
        var code = String(keys[i] || '').toUpperCase().trim();
        var count = toNonNegInt(countriesObj[keys[i]]);
        if (code && count > 0) {
          entries.push({ code: code, count: count });
        }
      }
    }
    entries.sort(function (a, b) { return b.count - a.count; });
    entries = entries.slice(0, 8);

    if (!entries.length) {
      return '<tr><td colspan="3" class="adm-table-empty">Chưa ghi nhận mã quốc gia cụ thể.</td></tr>';
    }

    var total = 0;
    for (var j = 0; j < entries.length; j++) total += entries[j].count;

    return entries.map(function (entry) {
      var label = entry.code === 'VN' ? 'VN (Việt Nam)' : (entry.code === 'UNKNOWN' ? 'UNKNOWN (Cục bộ)' : entry.code);
      return (
        '<tr>' +
        '<td>' + escapeHtml(label) + '</td>' +
        '<td class="adm-num">' + escapeHtml(formatNumber(entry.count)) + '</td>' +
        '<td class="adm-num">' + escapeHtml(formatPercent(entry.count, total)) + '</td>' +
        '</tr>'
      );
    }).join('');
  }

  function buildHealthBadgeHtml(flag) {
    if (flag === true) return '<span class="adm-pill adm-pill-ok">Sẵn sàng</span>';
    if (flag === false) return '<span class="adm-pill adm-pill-warn">Chưa cấu hình</span>';
    return '<span class="adm-pill adm-pill-muted">Chưa xác minh</span>';
  }

  function buildGateMarkup() {
    var adminEmail = getAdminEmail();
    var currentUser = root.appAuth && typeof root.appAuth.getUser === 'function' ? root.appAuth.getUser() : null;
    var userNote = '';
    if (currentUser && currentUser.email) {
      var providerLabel = currentUser.provider === 'google' ? 'Google' : 'Tài khoản cục bộ';
      userNote = (
        '<p class="adm-gate-current">' +
        'Phiên hiện tại: <strong>' + escapeHtml(currentUser.email) + '</strong> (' + escapeHtml(providerLabel) + '). ' +
        'Tài khoản này chưa đáp ứng quyền quản trị viên đã xác thực.' +
        '</p>'
      );
    }

    return (
      '<div class="adm-gate">' +
      '<div class="adm-gate-card">' +
      '<div class="adm-gate-icon">' + ICONS.lock + '</div>' +
      '<h1 id="admTitle" class="adm-gate-title">Khu vực quản trị bị giới hạn</h1>' +
      '<p class="adm-gate-desc">' +
      'Bảng điều khiển thống kê &amp; quản lý VN2000 chỉ cho phép truy cập bằng tài khoản Google đã xác thực ' +
      '<strong>' + escapeHtml(adminEmail) + '</strong>.' +
      '</p>' +
      userNote +
      '<div class="adm-gate-actions">' +
      '<button type="button" class="adm-btn adm-btn-primary" data-adm-action="google-signin">' + ICONS.google + '<span>Đăng nhập Google</span></button>' +
      '<button type="button" class="adm-btn adm-btn-secondary" data-adm-action="close">' + ICONS.arrowLeft + '<span>Quay lại ứng dụng</span></button>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function buildDashboardMarkup() {
    var snap = state.overview || getLocalFallbackSnapshot();
    var stats = snap.stats || { totalVisits: 0, activeUsers: 0, regions: { VN: 0, other: 0, countries: {} } };
    var regions = stats.regions || { VN: 0, other: 0, countries: {} };
    var vnCount = toNonNegInt(regions.VN);
    var otherCount = toNonNegInt(regions.other);
    var regionTotal = vnCount + otherCount;
    var accounts = getSafeAccounts();
    var flags = normalizeFlags(snap.flags);
    var cfg = snap.config || {};
    var adminEmail = cfg.adminEmail || getAdminEmail();
    var scopeLabel = getScopeLabel(snap.scope);
    var swVersion = cfg.version || '2.9.0';

    var statusClass = state.statusTone === 'ok'
      ? 'adm-status-ok'
      : (state.statusTone === 'warn' ? 'adm-status-warn' : 'adm-status-neutral');
    var statusHtml = state.statusText
      ? '<div class="adm-status ' + statusClass + '" role="status" aria-live="polite">' + escapeHtml(state.statusText) + '</div>'
      : '';

    var flagsHtml = FLAG_DEFS.map(function (def) {
      var checked = flags[def.key] ? ' checked' : '';
      return (
        '<div class="adm-flag-row">' +
        '<div class="adm-flag-copy">' +
        '<label class="adm-flag-label" for="adm-flag-' + escapeHtml(def.key) + '">' + escapeHtml(def.label) + '</label>' +
        '<p class="adm-flag-desc">' + escapeHtml(def.desc) + '</p>' +
        '</div>' +
        '<label class="adm-switch">' +
        '<input type="checkbox" id="adm-flag-' + escapeHtml(def.key) + '" data-adm-flag="' + escapeHtml(def.key) + '"' + checked + '>' +
        '<span class="adm-switch-track" aria-hidden="true"></span>' +
        '</label>' +
        '</div>'
      );
    }).join('');

    var accountsRowsHtml = accounts.length
      ? accounts.map(function (acc) {
        return (
          '<tr>' +
          '<td>' + escapeHtml(acc.email || '—') + '</td>' +
          '<td>' + escapeHtml(acc.name || '—') + '</td>' +
          '<td><span class="adm-pill adm-pill-muted">' + escapeHtml(acc.provider === 'google' ? 'Google' : 'Cục bộ') + '</span></td>' +
          '<td>' + escapeHtml(acc.role === 'admin' ? 'Admin' : 'Người dùng') + '</td>' +
          '<td class="adm-num">' + escapeHtml(formatTimestamp(acc.createdAt)) + '</td>' +
          '<td class="adm-num">' + escapeHtml(formatTimestamp(acc.lastLoginAt)) + '</td>' +
          '</tr>'
        );
      }).join('')
      : '<tr><td colspan="6" class="adm-table-empty">Chưa có tài khoản cục bộ trên thiết bị này.</td></tr>';

    return (
      '<div class="adm-shell">' +
      '<header class="adm-header">' +
      '<div class="adm-header-main">' +
      '<div class="adm-brand-icon">' + ICONS.shield + '</div>' +
      '<div class="adm-header-titles">' +
      '<h1 id="admTitle" class="adm-title">Quản trị &amp; Thống kê VN2000</h1>' +
      '<div class="adm-meta-row">' +
      '<span class="adm-admin-badge">' + escapeHtml(adminEmail) + '</span>' +
      '<span class="adm-scope-badge">Chế độ: ' + escapeHtml(scopeLabel) + '</span>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="adm-header-actions">' +
      '<button type="button" class="adm-btn adm-btn-secondary" data-adm-action="refresh"' + (state.loading ? ' disabled' : '') + '>' + ICONS.refresh + '<span>' + (state.loading ? 'Đang tải...' : 'Làm mới') + '</span></button>' +
      '<button type="button" class="adm-btn adm-btn-secondary" data-adm-action="export">' + ICONS.download + '<span>Xuất JSON</span></button>' +
      '<button type="button" class="adm-btn adm-btn-ghost" data-adm-action="close" aria-label="Đóng bảng điều khiển quản trị">' + ICONS.close + '<span>Quay lại</span></button>' +
      '</div>' +
      '</header>' +

      statusHtml +

      '<section class="adm-kpi-grid" aria-label="Chỉ số tổng quan">' +
      '<article class="adm-card adm-kpi">' +
      '<div class="adm-kpi-head"><span>Tổng lượt truy cập</span>' + ICONS.activity + '</div>' +
      '<div class="adm-kpi-val adm-num">' + escapeHtml(formatNumber(stats.totalVisits)) + '</div>' +
      '<div class="adm-kpi-sub">Dữ liệu thực (' + escapeHtml(scopeLabel) + ')</div>' +
      '</article>' +
      '<article class="adm-card adm-kpi">' +
      '<div class="adm-kpi-head"><span>Đang truy cập trực tuyến</span>' + ICONS.users + '</div>' +
      '<div class="adm-kpi-val adm-num">' + escapeHtml(formatNumber(stats.activeUsers)) + '</div>' +
      '<div class="adm-kpi-sub">Phiên hoạt động hiện tại</div>' +
      '</article>' +
      '<article class="adm-card adm-kpi">' +
      '<div class="adm-kpi-head"><span>Việt Nam (%)</span>' + ICONS.globe + '</div>' +
      '<div class="adm-kpi-val adm-num">' + escapeHtml(formatPercent(vnCount, regionTotal)) + '</div>' +
      '<div class="adm-kpi-sub adm-num">' + escapeHtml(formatNumber(vnCount)) + ' lượt</div>' +
      '</article>' +
      '<article class="adm-card adm-kpi">' +
      '<div class="adm-kpi-head"><span>Quốc tế (%)</span>' + ICONS.globe + '</div>' +
      '<div class="adm-kpi-val adm-num">' + escapeHtml(formatPercent(otherCount, regionTotal)) + '</div>' +
      '<div class="adm-kpi-sub adm-num">' + escapeHtml(formatNumber(otherCount)) + ' lượt</div>' +
      '</article>' +
      '<article class="adm-card adm-kpi">' +
      '<div class="adm-kpi-head"><span>Tài khoản cục bộ</span>' + ICONS.users + '</div>' +
      '<div class="adm-kpi-val adm-num">' + escapeHtml(formatNumber(accounts.length)) + '</div>' +
      '<div class="adm-kpi-sub">Đã lưu an toàn trên thiết bị</div>' +
      '</article>' +
      '<article class="adm-card adm-kpi">' +
      '<div class="adm-kpi-head"><span>Chế độ dữ liệu</span>' + ICONS.database + '</div>' +
      '<div class="adm-kpi-val adm-kpi-text">' + escapeHtml(scopeLabel) + '</div>' +
      '<div class="adm-kpi-sub">Phiên bản v' + escapeHtml(swVersion) + '</div>' +
      '</article>' +
      '</section>' +

      '<section class="adm-grid-charts" aria-label="Biểu đồ thống kê">' +
      '<article class="adm-card adm-panel">' +
      '<div class="adm-panel-head">' +
      '<h2 class="adm-panel-title">Xu hướng lượt truy cập theo ngày</h2>' +
      '<span class="adm-panel-hint">14 ngày gần nhất</span>' +
      '</div>' +
      '<div class="adm-chart-wrap">' + buildDailyChartSvg(snap.dailyTrend) + '</div>' +
      '</article>' +

      '<article class="adm-card adm-panel">' +
      '<div class="adm-panel-head">' +
      '<h2 class="adm-panel-title">Phân bổ khu vực truy cập</h2>' +
      '<span class="adm-panel-hint">VN / Quốc tế</span>' +
      '</div>' +
      '<div class="adm-region-layout">' +
      '<div class="adm-donut-wrap">' + buildRegionDonutSvg(vnCount, otherCount) + '</div>' +
      '<div class="adm-region-legend">' +
      '<div class="adm-legend-item"><span class="adm-swatch adm-swatch-vn"></span><span>Việt Nam</span><strong class="adm-num">' + escapeHtml(formatNumber(vnCount)) + ' (' + escapeHtml(formatPercent(vnCount, regionTotal)) + ')</strong></div>' +
      '<div class="adm-legend-item"><span class="adm-swatch adm-swatch-other"></span><span>Quốc tế</span><strong class="adm-num">' + escapeHtml(formatNumber(otherCount)) + ' (' + escapeHtml(formatPercent(otherCount, regionTotal)) + ')</strong></div>' +
      '</div>' +
      '</div>' +
      '<div class="adm-table-wrap">' +
      '<table class="adm-table">' +
      '<thead><tr><th>Mã quốc gia</th><th class="adm-num">Lượt</th><th class="adm-num">Tỷ lệ</th></tr></thead>' +
      '<tbody>' + buildCountryRowsHtml(regions.countries) + '</tbody>' +
      '</table>' +
      '</div>' +
      '</article>' +
      '</section>' +

      '<section class="adm-grid-ops" aria-label="Quản lý ứng dụng và trạng thái tích hợp">' +
      '<article class="adm-card adm-panel">' +
      '<div class="adm-panel-head">' +
      '<h2 class="adm-panel-title">' + ICONS.sliders + '<span>Quản lý ứng dụng</span></h2>' +
      '<span class="adm-panel-hint">Feature Flags</span>' +
      '</div>' +
      '<div class="adm-flags-list">' + flagsHtml + '</div>' +
      '<div class="adm-banner-editor">' +
      '<label class="adm-flag-label" for="admAnnouncementInput">' + ICONS.megaphone + '<span>Thông báo toàn ứng dụng (Announcement Banner)</span></label>' +
      '<input id="admAnnouncementInput" class="adm-input" type="text" maxlength="240" placeholder="Ví dụ: Bảo trì máy chủ bản đồ lúc 23:00 hôm nay..." value="' + escapeHtml(snap.announcement || '') + '">' +
      '<div class="adm-editor-actions">' +
      '<button type="button" class="adm-btn adm-btn-primary" data-adm-action="save-settings"' + (state.saving ? ' disabled' : '') + '>' + ICONS.save + '<span>' + (state.saving ? 'Đang lưu...' : 'Lưu cấu hình') + '</span></button>' +
      '<button type="button" class="adm-btn adm-btn-secondary" data-adm-action="clear-announcement"><span>Xóa thông báo</span></button>' +
      '</div>' +
      '</div>' +
      '</article>' +

      '<article class="adm-card adm-panel">' +
      '<div class="adm-panel-head">' +
      '<h2 class="adm-panel-title">' + ICONS.database + '<span>Tình trạng tích hợp</span></h2>' +
      '<span class="adm-panel-hint">Backend &amp; PWA</span>' +
      '</div>' +
      '<div class="adm-table-wrap">' +
      '<table class="adm-table">' +
      '<thead><tr><th>Thành phần</th><th>Khóa / Đường dẫn</th><th>Trạng thái</th></tr></thead>' +
      '<tbody>' +
      '<tr><td>AI Cloud</td><td class="adm-mono">/api/ai</td><td>' + buildHealthBadgeHtml(cfg.aiConfigured) + '</td></tr>' +
      '<tr><td>Google OAuth</td><td class="adm-mono">GOOGLE_CLIENT_ID</td><td>' + buildHealthBadgeHtml(cfg.googleConfigured) + '</td></tr>' +
      '<tr><td>Persistent Store</td><td class="adm-mono">Upstash Redis</td><td>' + buildHealthBadgeHtml(cfg.redisConfigured) + '</td></tr>' +
      '<tr><td>Service Worker</td><td class="adm-mono">vn2000-pro-v' + escapeHtml(swVersion) + '</td><td><span class="adm-pill adm-pill-ok">v' + escapeHtml(swVersion) + '</span></td></tr>' +
      '</tbody>' +
      '</table>' +
      '</div>' +
      '</article>' +
      '</section>' +

      '<section class="adm-card adm-panel adm-accounts-panel" aria-label="Danh sách tài khoản cục bộ">' +
      '<div class="adm-panel-head">' +
      '<h2 class="adm-panel-title">' + ICONS.users + '<span>Danh sách tài khoản cục bộ</span></h2>' +
      '<span class="adm-panel-hint">Chỉ hiển thị thông tin an toàn (không có mã băm mật khẩu / salt)</span>' +
      '</div>' +
      '<div class="adm-table-wrap">' +
      '<table class="adm-table">' +
      '<thead><tr><th>Email</th><th>Tên hiển thị</th><th>Loại</th><th>Vai trò</th><th class="adm-num">Ngày tạo</th><th class="adm-num">Đăng nhập gần nhất</th></tr></thead>' +
      '<tbody>' + accountsRowsHtml + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>' +

      '</div>'
    );
  }

  function ensureContainer() {
    if (typeof document === 'undefined' || !document.body) return null;
    var el = document.getElementById(CONTAINER_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = CONTAINER_ID;
      el.className = 'adm-overlay';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'admTitle');
      el.hidden = true;
      document.body.appendChild(el);
      bindContainerEvents(el);
    }
    return el;
  }

  function bindGlobalHooks() {
    if (!state.keyBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      state.keyBound = true;
      document.addEventListener('keydown', function (ev) {
        if (ev && ev.key === 'Escape' && isOpen()) {
          close();
        }
      });
    }

    if (!state.unsubscribeAuth && root.appAuth && typeof root.appAuth.onChange === 'function') {
      try {
        state.unsubscribeAuth = root.appAuth.onChange(function () {
          if (!state.open) return;
          if (!checkIsAdmin()) {
            state.overview = null;
            state.statusText = '';
            render();
          } else {
            render();
            refresh();
          }
        });
      } catch (_) {
        state.unsubscribeAuth = null;
      }
    }
  }

  function readSettingsFromDom(el) {
    var flags = {};
    for (var i = 0; i < FLAG_DEFS.length; i++) {
      var key = FLAG_DEFS[i].key;
      var input = el.querySelector ? el.querySelector('[data-adm-flag="' + key + '"]') : null;
      flags[key] = !!(input && input.checked);
    }
    var bannerInput = typeof document !== 'undefined' ? document.getElementById('admAnnouncementInput') : null;
    var announcement = bannerInput && typeof bannerInput.value === 'string'
      ? bannerInput.value.trim().slice(0, 240)
      : '';
    return { flags: flags, announcement: announcement };
  }

  function saveSettings(overrideAnnouncement) {
    if (!checkIsAdmin()) {
      render();
      return Promise.resolve({ ok: false, error: 'forbidden' });
    }
    var el = ensureContainer();
    if (!el) return Promise.resolve({ ok: false, error: 'no_dom' });

    var payload = readSettingsFromDom(el);
    if (typeof overrideAnnouncement === 'string') {
      payload.announcement = overrideAnnouncement.trim().slice(0, 240);
    }

    state.saving = true;
    state.statusText = 'Đang lưu cấu hình...';
    state.statusTone = 'neutral';
    render();

    if (root.appAuth && typeof root.appAuth.setFeatureFlags === 'function') {
      try { root.appAuth.setFeatureFlags(payload.flags); } catch (_) { /* ignore */ }
    }
    if (root.appAuth && typeof root.appAuth.setAnnouncement === 'function') {
      try { root.appAuth.setAnnouncement(payload.announcement); } catch (_) { /* ignore */ }
    }

    if (!state.overview) state.overview = getLocalFallbackSnapshot();
    state.overview.flags = normalizeFlags(payload.flags);
    state.overview.announcement = payload.announcement;

    if (typeof root.fetch !== 'function') {
      state.saving = false;
      state.statusText = 'Đã lưu cấu hình cục bộ trên thiết bị.';
      state.statusTone = 'ok';
      render();
      return Promise.resolve({ ok: true, localOnly: true, flags: payload.flags, announcement: payload.announcement });
    }

    return root.fetch('/api/admin', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_settings',
        flags: payload.flags,
        announcement: payload.announcement
      })
    }).then(function (res) {
      if (!res || !res.ok) {
        var code = res ? res.status : 0;
        if (code === 401 || code === 403) {
          state.statusText = 'Máy chủ từ chối cập nhật (HTTP ' + code + '). Vui lòng đăng nhập lại bằng Google quản trị.';
          state.statusTone = 'warn';
          state.saving = false;
          render();
          return { ok: false, status: code, error: 'forbidden' };
        }
        state.statusText = 'Đã áp dụng cục bộ; chưa đồng bộ được máy chủ (HTTP ' + code + ').';
        state.statusTone = 'warn';
        state.saving = false;
        render();
        return { ok: true, localOnly: true, status: code };
      }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (data && data.flags) {
          state.overview.flags = normalizeFlags(data.flags);
          if (root.appAuth && typeof root.appAuth.setFeatureFlags === 'function') {
            try { root.appAuth.setFeatureFlags(state.overview.flags); } catch (_) { /* ignore */ }
          }
        }
        if (data && typeof data.announcement === 'string') {
          state.overview.announcement = data.announcement;
          if (root.appAuth && typeof root.appAuth.setAnnouncement === 'function') {
            try { root.appAuth.setAnnouncement(state.overview.announcement); } catch (_) { /* ignore */ }
          }
        }
        state.saving = false;
        state.statusText = 'Đã lưu cấu hình lên máy chủ và đồng bộ giao diện.';
        state.statusTone = 'ok';
        render();
        return { ok: true, data: data };
      });
    }).catch(function () {
      state.saving = false;
      state.statusText = 'Đã lưu cục bộ (đang ngoại tuyến hoặc chưa kết nối được /api/admin).';
      state.statusTone = 'warn';
      render();
      return { ok: true, localOnly: true };
    });
  }

  function bindContainerEvents(el) {
    if (!el || typeof el.addEventListener !== 'function') return;
    el.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      var btn = target.closest('[data-adm-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-adm-action');

      if (action === 'close') {
        close();
      } else if (action === 'google-signin') {
        if (root.appAuthUi && typeof root.appAuthUi.openModal === 'function') {
          root.appAuthUi.openModal('google');
        }
      } else if (action === 'refresh') {
        refresh();
      } else if (action === 'export') {
        exportReportJson();
      } else if (action === 'save-settings') {
        saveSettings();
      } else if (action === 'clear-announcement') {
        var inp = typeof document !== 'undefined' ? document.getElementById('admAnnouncementInput') : null;
        if (inp) inp.value = '';
        saveSettings('');
      }
    });
  }

  function render() {
    var el = ensureContainer();
    if (!el) return;
    if (!checkIsAdmin()) {
      el.innerHTML = buildGateMarkup();
    } else {
      el.innerHTML = buildDashboardMarkup();
    }
  }

  function open() {
    bindGlobalHooks();
    var el = ensureContainer();
    if (!el) return;
    state.open = true;
    el.hidden = false;
    if (document.body && document.body.classList) {
      document.body.classList.add('admin-open');
    }

    if (!checkIsAdmin()) {
      state.overview = null;
      state.statusText = '';
      render();
      return;
    }

    if (!state.overview) {
      state.overview = getLocalFallbackSnapshot();
    }
    render();
    refresh();
  }

  function close() {
    state.open = false;
    if (typeof document !== 'undefined') {
      var el = document.getElementById(CONTAINER_ID);
      if (el) el.hidden = true;
      if (document.body && document.body.classList) {
        document.body.classList.remove('admin-open');
      }
    }
  }

  function isOpen() {
    if (!state.open) return false;
    if (typeof document === 'undefined') return state.open;
    var el = document.getElementById(CONTAINER_ID);
    return !!(el && !el.hidden);
  }

  function refresh() {
    if (!checkIsAdmin()) {
      state.overview = null;
      render();
      return Promise.resolve({ ok: false, error: 'forbidden' });
    }

    state.loading = true;
    state.overview = mergeOverviewData(state.overview);
    render();

    if (typeof root.fetch !== 'function') {
      state.loading = false;
      state.statusText = 'Hiển thị dữ liệu cục bộ trên thiết bị.';
      state.statusTone = 'neutral';
      render();
      return Promise.resolve({ ok: true, data: state.overview, localOnly: true });
    }

    return root.fetch('/api/admin?action=overview', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store'
    }).then(function (res) {
      if (!res || !res.ok) {
        var code = res ? res.status : 0;
        state.loading = false;
        state.overview = getLocalFallbackSnapshot();
        if (code === 401 || code === 403) {
          state.statusText = 'Phiên máy chủ chưa được xác thực quản trị (HTTP ' + code + '). Đang hiển thị dữ liệu cục bộ.';
          state.statusTone = 'warn';
        } else {
          state.statusText = 'Không kết nối được /api/admin (HTTP ' + code + '). Đang hiển thị dữ liệu cục bộ.';
          state.statusTone = 'warn';
        }
        render();
        return { ok: false, status: code, data: state.overview };
      }
      return res.json().catch(function () { return null; }).then(function (data) {
        state.loading = false;
        if (data && data.ok !== false) {
          state.overview = mergeOverviewData(data);
          state.statusText = 'Đã cập nhật dữ liệu mới nhất (' + getScopeLabel(state.overview.scope) + ').';
          state.statusTone = 'ok';
          render();
          return { ok: true, data: state.overview };
        }
        state.overview = getLocalFallbackSnapshot();
        state.statusText = 'Phản hồi /api/admin không hợp lệ. Đang hiển thị dữ liệu cục bộ.';
        state.statusTone = 'warn';
        render();
        return { ok: false, data: state.overview };
      });
    }).catch(function () {
      state.loading = false;
      state.overview = getLocalFallbackSnapshot();
      state.statusText = 'Đang ngoại tuyến — hiển thị dữ liệu cục bộ trên thiết bị.';
      state.statusTone = 'neutral';
      render();
      return { ok: false, offline: true, data: state.overview };
    });
  }

  function buildReportObject() {
    var snap = state.overview || getLocalFallbackSnapshot();
    return {
      exportedAt: new Date().toISOString(),
      version: (snap.config && snap.config.version) || '2.9.0',
      adminEmail: (snap.config && snap.config.adminEmail) || getAdminEmail(),
      scope: snap.scope || 'local',
      stats: snap.stats || { totalVisits: 0, activeUsers: 0, regions: { VN: 0, other: 0, countries: {} } },
      dailyTrend: Array.isArray(snap.dailyTrend) ? snap.dailyTrend : [],
      flags: normalizeFlags(snap.flags),
      announcement: snap.announcement || '',
      config: snap.config || {},
      accounts: getSafeAccounts()
    };
  }

  function exportReportJson() {
    if (!checkIsAdmin()) return null;
    var report = buildReportObject();
    var jsonText = JSON.stringify(report, null, 2);

    try {
      if (
        typeof root.Blob === 'function' &&
        root.URL && typeof root.URL.createObjectURL === 'function' &&
        typeof document !== 'undefined' && typeof document.createElement === 'function' && document.body
      ) {
        var blob = new root.Blob([jsonText], { type: 'application/json;charset=utf-8' });
        var url = root.URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'vn2000-admin-report-' + report.exportedAt.slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        if (typeof root.URL.revokeObjectURL === 'function') {
          setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
        }
      }
    } catch (_) {
      /* ignore download errors in restricted environments */
    }

    state.statusText = 'Đã tạo báo cáo JSON quản trị.';
    state.statusTone = 'ok';
    if (isOpen()) render();
    return report;
  }

  root.appAdmin = {
    open: open,
    close: close,
    isOpen: isOpen,
    refresh: refresh,
    exportReportJson: exportReportJson
  };
})(typeof window !== 'undefined' ? window : globalThis);
