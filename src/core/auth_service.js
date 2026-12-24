/* ==========================================================================
   VN2000-WGS84 — Auth & Gating Service (window.appAuth)
   Zero-dependency browser IIFE, compatible with vm.Script() and offline PWA.
   - Local accounts: Web Crypto API PBKDF2 (SHA-256, 100,000 iterations, random 16-byte salt)
   - Google Sign-In: Server-verified ID token via POST /api/auth
   - Admin grant: strictly verified Google account matching ADMIN_EMAIL
   ========================================================================== */
(function (global) {
  'use strict';

  var ADMIN_EMAIL = 'dnpn.ttqt@gmail.com';
  var STORAGE_USERS = 'vn2k_auth_users';
  var STORAGE_SESSION = 'vn2k_auth_session';
  var STORAGE_FLAGS = 'vn2k_app_flags';
  var STORAGE_ANNOUNCEMENT = 'vn2k_app_announcement';
  var PBKDF2_ITERATIONS = 100000;
  var PBKDF2_SALT_BYTES = 16;
  var PBKDF2_HASH_BITS = 256;

  var GUEST_ALLOWLIST = new Set([
    'ai_chat_entry',
    'transform_single',
    'settings_ktt',
    'user_guide',
    'about',
    'donate',
    'theme',
    'help',
    'identity',
    'time',
    'date',
    'stop'
  ]);

  var DEFAULT_FLAGS = {
    maintenanceMode: false,
    guestSingleOnly: true,
    allowAiFileIntake: true,
    allowProjectMap: true,
    allowMiniCad: true
  };

  var _user = null;
  var _listeners = new Set();
  var _serverConfig = {
    googleConfigured: false,
    googleClientId: null,
    persistenceMode: 'local',
    onlineChecked: false
  };
  var _flags = cloneFlags(DEFAULT_FLAGS);
  var _announcement = '';

  function getStore() {
    if (global.safeStorage && typeof global.safeStorage.getItem === 'function') {
      return global.safeStorage;
    }
    try {
      if (global.localStorage) {
        return global.localStorage;
      }
    } catch (_e) { /* storage blocked */ }
    return null;
  }

  function storageGet(key, fallback) {
    var store = getStore();
    if (!store) return fallback;
    try {
      var val = store.getItem(key);
      return (val !== null && val !== undefined) ? val : fallback;
    } catch (_e) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    var store = getStore();
    if (!store) return false;
    try {
      store.setItem(key, value);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function storageRemove(key) {
    var store = getStore();
    if (!store) return false;
    try {
      store.removeItem(key);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function cloneFlags(src) {
    var out = {};
    var keys = Object.keys(DEFAULT_FLAGS);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      out[k] = (src && typeof src[k] === 'boolean') ? src[k] : DEFAULT_FLAGS[k];
    }
    return out;
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function getCrypto() {
    var c = global.crypto || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
      return null;
    }
    return c;
  }

  function bytesToHex(bytes) {
    var hex = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      hex += h.length === 1 ? '0' + h : h;
    }
    return hex;
  }

  function hexToBytes(hex) {
    var clean = String(hex || '');
    if (clean.length % 2 !== 0) return new Uint8Array(0);
    var out = new Uint8Array(clean.length / 2);
    for (var i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.substr(i * 2, 2), 16) & 0xff;
    }
    return out;
  }

  function timingSafeEqualHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
      return false;
    }
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  function derivePbkdf2Hash(password, saltBytes, iterations) {
    var c = getCrypto();
    if (!c) {
      return Promise.reject(new Error('web_crypto_unavailable'));
    }
    var enc = new TextEncoder();
    return c.subtle.importKey(
      'raw',
      enc.encode(String(password)),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    ).then(function (keyMaterial) {
      return c.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: saltBytes,
          iterations: iterations || PBKDF2_ITERATIONS,
          hash: 'SHA-256'
        },
        keyMaterial,
        PBKDF2_HASH_BITS
      );
    }).then(function (bits) {
      return bytesToHex(new Uint8Array(bits));
    });
  }

  function hashPassword(password) {
    var c = getCrypto();
    if (!c) {
      return Promise.reject(new Error('web_crypto_unavailable'));
    }
    var saltBytes = new Uint8Array(PBKDF2_SALT_BYTES);
    c.getRandomValues(saltBytes);
    return derivePbkdf2Hash(password, saltBytes, PBKDF2_ITERATIONS).then(function (hashHex) {
      return {
        hash: hashHex,
        salt: bytesToHex(saltBytes),
        iterations: PBKDF2_ITERATIONS
      };
    });
  }

  function verifyPassword(password, saltHex, expectedHashHex, iterations) {
    if (!saltHex || !expectedHashHex) {
      return Promise.resolve(false);
    }
    var saltBytes = hexToBytes(saltHex);
    return derivePbkdf2Hash(password, saltBytes, iterations || PBKDF2_ITERATIONS).then(function (computedHex) {
      return timingSafeEqualHex(computedHex, expectedHashHex);
    });
  }

  function generateUserId() {
    var c = getCrypto();
    if (c && typeof c.getRandomValues === 'function') {
      var buf = new Uint8Array(12);
      c.getRandomValues(buf);
      return 'local_' + bytesToHex(buf);
    }
    return 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  function loadLocalUsers() {
    var raw = storageGet(STORAGE_USERS, null);
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function saveLocalUsers(users) {
    return storageSet(STORAGE_USERS, JSON.stringify(users));
  }

  function sanitizeUserDto(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var email = normalizeEmail(raw.email);
    if (!email) return null;
    var provider = raw.provider === 'google' ? 'google' : 'local';
    var verified = provider === 'google' && raw.verified === true;
    var role = (verified && raw.role === 'admin' && email === ADMIN_EMAIL.toLowerCase()) ? 'admin' : 'user';
    return {
      id: String(raw.id || ''),
      email: email,
      name: String(raw.name || email.split('@')[0] || '').trim(),
      picture: (typeof raw.picture === 'string' && raw.picture) ? raw.picture : null,
      provider: provider,
      role: role,
      verified: verified
    };
  }

  function persistSession(user) {
    if (!user) {
      storageRemove(STORAGE_SESSION);
      return;
    }
    storageSet(STORAGE_SESSION, JSON.stringify(user));
  }

  function loadPersistedSession() {
    var raw = storageGet(STORAGE_SESSION, null);
    if (!raw) return null;
    try {
      return sanitizeUserDto(JSON.parse(raw));
    } catch (_e) {
      return null;
    }
  }

  function loadFlags() {
    var raw = storageGet(STORAGE_FLAGS, null);
    if (!raw) return cloneFlags(DEFAULT_FLAGS);
    try {
      return cloneFlags(JSON.parse(raw));
    } catch (_e) {
      return cloneFlags(DEFAULT_FLAGS);
    }
  }

  function loadAnnouncement() {
    var raw = storageGet(STORAGE_ANNOUNCEMENT, '');
    return typeof raw === 'string' ? raw : '';
  }

  function getSnapshot() {
    return {
      user: _user ? Object.assign({}, _user) : null,
      authenticated: Boolean(_user),
      isAdmin: isAdmin(),
      serverConfig: Object.assign({}, _serverConfig),
      flags: cloneFlags(_flags),
      announcement: _announcement
    };
  }

  function notify() {
    var snap = getSnapshot();
    _listeners.forEach(function (fn) {
      try {
        fn(snap);
      } catch (_e) { /* keep other listeners alive */ }
    });
  }

  function getUser() {
    return _user ? Object.assign({}, _user) : null;
  }

  function isAuthenticated() {
    return Boolean(_user);
  }

  function isAdmin() {
    return Boolean(
      _user &&
      _user.provider === 'google' &&
      _user.verified === true &&
      _user.role === 'admin' &&
      typeof _user.email === 'string' &&
      _user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );
  }

  function getServerConfig() {
    return Object.assign({}, _serverConfig);
  }

  function canUse(featureKey) {
    var key = String(featureKey || '').trim();
    if (!key) return false;
    if (key === 'admin_dashboard') {
      return isAdmin();
    }
    if (isAuthenticated()) {
      return true;
    }
    return GUEST_ALLOWLIST.has(key);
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

  function getFeatureFlags() {
    return cloneFlags(_flags);
  }

  function setFeatureFlags(flags) {
    if (flags && typeof flags === 'object') {
      var next = cloneFlags(_flags);
      var keys = Object.keys(DEFAULT_FLAGS);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (typeof flags[k] === 'boolean') {
          next[k] = flags[k];
        }
      }
      _flags = next;
      storageSet(STORAGE_FLAGS, JSON.stringify(_flags));
      notify();
    }
    return cloneFlags(_flags);
  }

  function getAnnouncement() {
    return _announcement;
  }

  function setAnnouncement(text) {
    _announcement = String(text === null || text === undefined ? '' : text).trim();
    storageSet(STORAGE_ANNOUNCEMENT, _announcement);
    notify();
    return _announcement;
  }

  function listLocalAccountsSafe() {
    var users = loadLocalUsers();
    var out = [];
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      if (!u || typeof u !== 'object') continue;
      out.push({
        id: String(u.id || ''),
        email: normalizeEmail(u.email),
        name: String(u.name || ''),
        provider: 'local',
        role: 'user',
        createdAt: u.createdAt || null,
        lastLoginAt: u.lastLoginAt || null
      });
    }
    return out;
  }

  function registerLocal(payload) {
    var input = payload && typeof payload === 'object' ? payload : {};
    var email = normalizeEmail(input.email);
    var password = String(input.password || '');
    var name = String(input.name || '').trim();

    if (!isValidEmail(email)) {
      return Promise.resolve({ ok: false, error: 'invalid_email' });
    }
    if (password.length < 6) {
      return Promise.resolve({ ok: false, error: 'password_too_short' });
    }
    if (!name) {
      name = email.split('@')[0];
    }

    var users = loadLocalUsers();
    for (var i = 0; i < users.length; i++) {
      if (normalizeEmail(users[i].email) === email) {
        return Promise.resolve({ ok: false, error: 'email_exists' });
      }
    }

    return hashPassword(password).then(function (derived) {
      var now = new Date().toISOString();
      var record = {
        id: generateUserId(),
        email: email,
        name: name,
        provider: 'local',
        role: 'user',
        verified: false,
        passwordHash: derived.hash,
        passwordSalt: derived.salt,
        iterations: derived.iterations,
        createdAt: now,
        lastLoginAt: now
      };
      users.push(record);
      if (!saveLocalUsers(users)) {
        return { ok: false, error: 'storage_unavailable' };
      }

      var dto = sanitizeUserDto({
        id: record.id,
        email: record.email,
        name: record.name,
        picture: null,
        provider: 'local',
        role: 'user',
        verified: false
      });
      _user = dto;
      persistSession(dto);
      notify();
      return { ok: true, user: getUser() };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'crypto_error' };
    });
  }

  function loginLocal(payload) {
    var input = payload && typeof payload === 'object' ? payload : {};
    var email = normalizeEmail(input.email);
    var password = String(input.password || '');

    if (!email || !password) {
      return Promise.resolve({ ok: false, error: 'invalid_credentials' });
    }

    var users = loadLocalUsers();
    var idx = -1;
    for (var i = 0; i < users.length; i++) {
      if (normalizeEmail(users[i].email) === email) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      return Promise.resolve({ ok: false, error: 'invalid_credentials' });
    }

    var rec = users[idx];
    return verifyPassword(password, rec.passwordSalt, rec.passwordHash, rec.iterations).then(function (match) {
      if (!match) {
        return { ok: false, error: 'invalid_credentials' };
      }
      rec.lastLoginAt = new Date().toISOString();
      users[idx] = rec;
      saveLocalUsers(users);

      var dto = sanitizeUserDto({
        id: rec.id,
        email: rec.email,
        name: rec.name,
        picture: null,
        provider: 'local',
        role: 'user',
        verified: false
      });
      _user = dto;
      persistSession(dto);
      notify();
      return { ok: true, user: getUser() };
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'crypto_error' };
    });
  }

  function signInWithGoogle(credential) {
    if (!credential || typeof credential !== 'string') {
      if (!_serverConfig.googleConfigured) {
        return Promise.resolve({ ok: false, error: 'google_not_configured' });
      }
      return Promise.resolve({ ok: false, error: 'missing_credential' });
    }
    if (typeof global.fetch !== 'function') {
      return Promise.resolve({ ok: false, error: 'network_unavailable' });
    }

    return global.fetch('/api/auth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'google', credential: credential })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 503 || data.error === 'google_not_configured') {
          _serverConfig.googleConfigured = false;
          notify();
          return { ok: false, error: 'google_not_configured' };
        }
        if (!res.ok || !data || !data.ok || !data.user) {
          return { ok: false, error: (data && data.error) || 'google_auth_failed' };
        }
        var dto = sanitizeUserDto(data.user);
        if (!dto || dto.provider !== 'google') {
          return { ok: false, error: 'invalid_server_user' };
        }
        _user = dto;
        persistSession(dto);
        notify();
        return { ok: true, user: getUser() };
      });
    }).catch(function () {
      return { ok: false, error: 'network_error' };
    });
  }

  function logout() {
    var hadGoogle = Boolean(_user && _user.provider === 'google');
    _user = null;
    persistSession(null);
    notify();

    if (typeof global.fetch === 'function' && (_serverConfig.onlineChecked || hadGoogle)) {
      return global.fetch('/api/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' })
      }).then(function () {
        return { ok: true };
      }).catch(function () {
        return { ok: true };
      });
    }
    return Promise.resolve({ ok: true });
  }

  function init() {
    _flags = loadFlags();
    _announcement = loadAnnouncement();
    _user = loadPersistedSession();
    notify();

    if (typeof global.fetch !== 'function') {
      return Promise.resolve(getSnapshot());
    }

    return global.fetch('/api/auth', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' }
    }).then(function (res) {
      if (!res || !res.ok) {
        return getSnapshot();
      }
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!data || !data.ok) {
          return getSnapshot();
        }
        _serverConfig = {
          googleConfigured: Boolean(data.googleConfigured),
          googleClientId: data.googleClientId || null,
          persistenceMode: data.persistenceMode === 'redis' ? 'redis' : 'local',
          onlineChecked: true
        };

        if (data.authenticated && data.user) {
          var serverUser = sanitizeUserDto(data.user);
          if (serverUser) {
            _user = serverUser;
            persistSession(serverUser);
          }
        } else if (_user && _user.provider === 'google') {
          // Server says Google session is not valid anymore: never trust stale local Google cache.
          _user = null;
          persistSession(null);
        }

        notify();
        return getSnapshot();
      });
    }).catch(function () {
      return getSnapshot();
    });
  }

  global.appAuth = {
    ADMIN_EMAIL: ADMIN_EMAIL,
    init: init,
    getUser: getUser,
    isAuthenticated: isAuthenticated,
    isAdmin: isAdmin,
    getServerConfig: getServerConfig,
    registerLocal: registerLocal,
    loginLocal: loginLocal,
    signInWithGoogle: signInWithGoogle,
    logout: logout,
    listLocalAccountsSafe: listLocalAccountsSafe,
    canUse: canUse,
    onChange: onChange,
    getFeatureFlags: getFeatureFlags,
    setFeatureFlags: setFeatureFlags,
    getAnnouncement: getAnnouncement,
    setAnnouncement: setAnnouncement
  };
})(typeof window !== 'undefined' ? window : globalThis);
