/* ==========================================================================
   VN2000-WGS84 — Dual-Mode Analytics Service (window.appAnalytics)
   Zero fake/random numbers. Honest scope labeling: 'global' | 'server-memory' | 'local'.
   - Local mode: localStorage visit counter, daily trend, BroadcastChannel +
     localStorage presence heartbeat, Intl timezone region detection.
   - Server mode: syncs with /api/analytics when reachable.
   ========================================================================== */
(function (global) {
  'use strict';

  var STORAGE_VISITS = 'vn2k_analytics_visits';
  var STORAGE_DAILY = 'vn2k_analytics_daily';
  var STORAGE_REGIONS = 'vn2k_analytics_regions';
  var STORAGE_PRESENCE = 'vn2k_analytics_presence';
  var SESSION_TAB_ID = 'vn2k_analytics_tab_id';
  var SESSION_COUNTED = 'vn2k_analytics_counted';
  var CHANNEL_NAME = 'vn2k_analytics_presence';
  var PRESENCE_TTL_MS = 45000;
  var HEARTBEAT_INTERVAL_MS = 30000;

  var _listeners = new Set();
  var _sessionId = null;
  var _channel = null;
  var _heartbeatTimer = null;
  var _initialized = false;
  var _peers = Object.create(null);
  var _localRegionInfo = { region: 'OTHER', timezone: '', label: 'Quốc tế' };

  var _state = {
    totalVisits: 0,
    activeUsers: 1,
    region: 'OTHER',
    regionLabel: 'Quốc tế',
    countryCode: 'UNKNOWN',
    regions: { VN: 0, other: 0, countries: {} },
    dailyTrend: [],
    scope: 'local',
    estimated: true
  };

  function getLocalStore() {
    if (global.safeStorage && typeof global.safeStorage.getItem === 'function') {
      return global.safeStorage;
    }
    try {
      if (global.localStorage) return global.localStorage;
    } catch (_e) { /* blocked */ }
    return null;
  }

  function getSessionStore() {
    try {
      if (global.sessionStorage) return global.sessionStorage;
    } catch (_e) { /* blocked */ }
    return null;
  }

  function lsGet(key, fallback) {
    var store = getLocalStore();
    if (!store) return fallback;
    try {
      var val = store.getItem(key);
      return (val !== null && val !== undefined) ? val : fallback;
    } catch (_e) {
      return fallback;
    }
  }

  function lsSet(key, val) {
    var store = getLocalStore();
    if (!store) return false;
    try {
      store.setItem(key, val);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function ssGet(key) {
    var store = getSessionStore();
    if (!store) return null;
    try {
      return store.getItem(key);
    } catch (_e) {
      return null;
    }
  }

  function ssSet(key, val) {
    var store = getSessionStore();
    if (!store) return;
    try {
      store.setItem(key, val);
    } catch (_e) { /* ignore */ }
  }

  function detectLocalRegion() {
    var tz = '';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (_e) {
      tz = '';
    }
    var lower = String(tz).toLowerCase();
    var isVn = lower === 'asia/ho_chi_minh' || lower === 'asia/saigon';
    return {
      region: isVn ? 'VN' : 'OTHER',
      timezone: tz,
      label: isVn ? 'Việt Nam' : 'Quốc tế'
    };
  }

  function todayKey() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function getOrCreateSessionId() {
    var existing = ssGet(SESSION_TAB_ID);
    if (existing) return existing;
    var id = 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    ssSet(SESSION_TAB_ID, id);
    return id;
  }

  function loadJson(key, fallback) {
    var raw = lsGet(key, null);
    if (!raw) return fallback;
    try {
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : fallback;
    } catch (_e) {
      return fallback;
    }
  }

  function buildDailyTrendArray(dailyMap) {
    var keys = Object.keys(dailyMap || {}).sort();
    var recent = keys.slice(-14);
    var arr = [];
    for (var i = 0; i < recent.length; i++) {
      var k = recent[i];
      var item = dailyMap[k] || {};
      arr.push({
        date: k,
        visits: Number(item.visits) || 0,
        VN: Number(item.VN) || 0,
        other: Number(item.other) || 0
      });
    }
    return arr;
  }

  function recordLocalVisit() {
    var alreadyCounted = ssGet(SESSION_COUNTED) === '1';
    var visits = parseInt(lsGet(STORAGE_VISITS, '0'), 10);
    if (!Number.isFinite(visits) || visits < 0) visits = 0;

    var daily = loadJson(STORAGE_DAILY, {});
    var regions = loadJson(STORAGE_REGIONS, { VN: 0, other: 0 });
    if (typeof regions.VN !== 'number' || !Number.isFinite(regions.VN)) regions.VN = 0;
    if (typeof regions.other !== 'number' || !Number.isFinite(regions.other)) regions.other = 0;

    if (!alreadyCounted) {
      visits += 1;
      lsSet(STORAGE_VISITS, String(visits));

      var key = todayKey();
      if (!daily[key] || typeof daily[key] !== 'object') {
        daily[key] = { visits: 0, VN: 0, other: 0 };
      }
      daily[key].visits = (Number(daily[key].visits) || 0) + 1;
      if (_localRegionInfo.region === 'VN') {
        daily[key].VN = (Number(daily[key].VN) || 0) + 1;
        regions.VN += 1;
      } else {
        daily[key].other = (Number(daily[key].other) || 0) + 1;
        regions.other += 1;
      }

      // Trim daily history to last 30 days to keep localStorage tiny.
      var allDays = Object.keys(daily).sort();
      while (allDays.length > 30) {
        delete daily[allDays.shift()];
      }

      lsSet(STORAGE_DAILY, JSON.stringify(daily));
      lsSet(STORAGE_REGIONS, JSON.stringify(regions));
      ssSet(SESSION_COUNTED, '1');
    }

    _state.totalVisits = visits;
    _state.regions = {
      VN: regions.VN,
      other: regions.other,
      countries: regions.VN > 0 && regions.other === 0
        ? { VN: regions.VN }
        : (regions.VN > 0 ? { VN: regions.VN } : {})
    };
    _state.dailyTrend = buildDailyTrendArray(daily);
  }

  function pruneAndCountLocalPresence(includeSelf) {
    var now = Date.now();
    var map = loadJson(STORAGE_PRESENCE, {});
    var clean = {};
    var ids = Object.keys(map);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var entry = map[id];
      if (entry && typeof entry.ts === 'number' && (now - entry.ts) <= PRESENCE_TTL_MS) {
        clean[id] = entry;
      }
    }

    if (includeSelf && _sessionId) {
      clean[_sessionId] = { ts: now, region: _localRegionInfo.region };
      _peers[_sessionId] = now;
    } else if (_sessionId) {
      delete clean[_sessionId];
      delete _peers[_sessionId];
    }

    lsSet(STORAGE_PRESENCE, JSON.stringify(clean));

    var peerIds = Object.keys(_peers);
    var combined = Object.create(null);
    for (var j = 0; j < peerIds.length; j++) {
      var pid = peerIds[j];
      if ((now - _peers[pid]) <= PRESENCE_TTL_MS) {
        combined[pid] = true;
      } else {
        delete _peers[pid];
      }
    }
    var cleanIds = Object.keys(clean);
    for (var k = 0; k < cleanIds.length; k++) {
      combined[cleanIds[k]] = true;
    }

    var count = Object.keys(combined).length;
    return includeSelf ? Math.max(1, count) : Math.max(0, count);
  }

  function setupBroadcastChannel() {
    if (typeof global.BroadcastChannel !== 'function') return;
    try {
      if (_channel) {
        try { _channel.close(); } catch (_e) { /* ignore */ }
      }
      _channel = new global.BroadcastChannel(CHANNEL_NAME);
      _channel.onmessage = function (ev) {
        var msg = ev && ev.data;
        if (!msg || !msg.id) return;
        if (msg.type === 'leave') {
          delete _peers[msg.id];
        } else if (msg.type === 'ping' || msg.type === 'pong') {
          _peers[msg.id] = Date.now();
          if (msg.type === 'ping' && msg.id !== _sessionId && _channel) {
            try {
              _channel.postMessage({ type: 'pong', id: _sessionId, region: _localRegionInfo.region, ts: Date.now() });
            } catch (_e) { /* ignore */ }
          }
        }
        if (_state.scope === 'local') {
          _state.activeUsers = pruneAndCountLocalPresence(true);
          notify();
        }
      };
      _channel.postMessage({ type: 'ping', id: _sessionId, region: _localRegionInfo.region, ts: Date.now() });
    } catch (_e) {
      _channel = null;
    }
  }

  function cloneStats() {
    return {
      totalVisits: _state.totalVisits,
      activeUsers: _state.activeUsers,
      region: _state.region,
      regionLabel: _state.regionLabel,
      countryCode: _state.countryCode,
      regions: {
        VN: _state.regions.VN,
        other: _state.regions.other,
        countries: Object.assign({}, _state.regions.countries)
      },
      dailyTrend: _state.dailyTrend.slice(),
      scope: _state.scope,
      estimated: _state.estimated
    };
  }

  function notify() {
    var snap = cloneStats();
    _listeners.forEach(function (fn) {
      try {
        fn(snap);
      } catch (_e) { /* keep other listeners alive */ }
    });
  }

  function applyServerPayload(data) {
    if (!data || !data.ok) return;
    var scope = (data.scope === 'global' || data.scope === 'server-memory') ? data.scope : 'server-memory';
    var region = (data.region === 'VN' || data.region === 'OTHER') ? data.region : _localRegionInfo.region;
    var countryCode = (typeof data.countryCode === 'string' && data.countryCode && data.countryCode !== 'UNKNOWN')
      ? data.countryCode.toUpperCase()
      : (region === 'VN' ? 'VN' : 'UNKNOWN');

    _state.totalVisits = Number.isFinite(Number(data.totalVisits)) ? Math.max(0, Number(data.totalVisits)) : _state.totalVisits;
    _state.activeUsers = Number.isFinite(Number(data.activeUsers)) ? Math.max(1, Number(data.activeUsers)) : _state.activeUsers;
    _state.region = region;
    _state.countryCode = countryCode;
    _state.regionLabel = region === 'VN' ? 'Việt Nam' : (countryCode !== 'UNKNOWN' ? ('Quốc tế (' + countryCode + ')') : 'Quốc tế');

    if (data.regions && typeof data.regions === 'object') {
      _state.regions = {
        VN: Number(data.regions.VN) || 0,
        other: Number(data.regions.other) || 0,
        countries: (data.regions.countries && typeof data.regions.countries === 'object')
          ? Object.assign({}, data.regions.countries)
          : {}
      };
    }

    _state.scope = scope;
    _state.estimated = scope !== 'global';
    notify();
  }

  function sendServerEvent(eventType, useBeacon) {
    if (!_sessionId) return Promise.resolve(false);
    var body = JSON.stringify({
      sessionId: _sessionId,
      event: eventType,
      regionHint: _localRegionInfo.region
    });

    if (useBeacon && global.navigator && typeof global.navigator.sendBeacon === 'function') {
      try {
        var blob = typeof Blob === 'function'
          ? new Blob([body], { type: 'application/json' })
          : body;
        var sent = global.navigator.sendBeacon('/api/analytics', blob);
        if (sent) return Promise.resolve(true);
      } catch (_e) { /* fallback to fetch */ }
    }

    if (typeof global.fetch !== 'function') {
      return Promise.resolve(false);
    }

    return global.fetch('/api/analytics', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      keepalive: Boolean(useBeacon),
      body: body
    }).then(function (res) {
      if (!res || !res.ok) return false;
      return res.json().catch(function () { return null; }).then(function (data) {
        if (data && data.ok) {
          applyServerPayload(data);
          return true;
        }
        return false;
      });
    }).catch(function () {
      return false;
    });
  }

  function handleLeave() {
    if (_channel && _sessionId) {
      try {
        _channel.postMessage({ type: 'leave', id: _sessionId, ts: Date.now() });
      } catch (_e) { /* ignore */ }
    }
    pruneAndCountLocalPresence(false);
    sendServerEvent('leave', true);
  }

  function handleVisibilityChange() {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible') {
      _state.activeUsers = pruneAndCountLocalPresence(true);
      if (_channel) {
        try {
          _channel.postMessage({ type: 'ping', id: _sessionId, region: _localRegionInfo.region, ts: Date.now() });
        } catch (_e) { /* ignore */ }
      }
      sendServerEvent('heartbeat', false);
      notify();
    } else if (document.visibilityState === 'hidden') {
      sendServerEvent('heartbeat', true);
    }
  }

  function getStats() {
    return cloneStats();
  }

  function onChange(listener) {
    if (typeof listener !== 'function') {
      return function () {};
    }
    _listeners.add(listener);
    return function () {
      _listeners.delete(listener);
    };
  }

  function init() {
    _localRegionInfo = detectLocalRegion();
    _sessionId = getOrCreateSessionId();

    _state.region = _localRegionInfo.region;
    _state.regionLabel = _localRegionInfo.label;
    _state.countryCode = _localRegionInfo.region === 'VN' ? 'VN' : 'UNKNOWN';
    _state.scope = 'local';
    _state.estimated = true;

    recordLocalVisit();
    _state.activeUsers = pruneAndCountLocalPresence(true);
    setupBroadcastChannel();
    notify();

    if (!_initialized) {
      _initialized = true;

      if (_heartbeatTimer) clearInterval(_heartbeatTimer);
      _heartbeatTimer = setInterval(function () {
        var count = pruneAndCountLocalPresence(true);
        if (_state.scope === 'local') {
          _state.activeUsers = count;
          notify();
        }
        sendServerEvent('heartbeat', false);
      }, HEARTBEAT_INTERVAL_MS);

      if (_heartbeatTimer && typeof _heartbeatTimer.unref === 'function') {
        _heartbeatTimer.unref();
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof global.addEventListener === 'function') {
        global.addEventListener('beforeunload', handleLeave);
        global.addEventListener('storage', function (ev) {
          if (ev && ev.key === STORAGE_PRESENCE && _state.scope === 'local') {
            _state.activeUsers = pruneAndCountLocalPresence(true);
            notify();
          }
        });
      }
    }

    return sendServerEvent('visit', false).then(function () {
      return cloneStats();
    });
  }

  global.appAnalytics = {
    init: init,
    getStats: getStats,
    onChange: onChange,
    detectLocalRegion: detectLocalRegion
  };
})(typeof window !== 'undefined' ? window : globalThis);
