'use strict';

/**
 * Dual-Track Opaque-Box E2E Test Suite (Tiers 1–4) for VN2000-WGS84 v2.9.0
 *
 * Strictly contract-driven against PROJECT.md § Interface Contracts,
 * ORIGINAL_REQUEST.md, and AGENTS.md §2 (UI Isolation Principle).
 *
 * Zero npm dependencies: uses Node.js built-ins only
 * (node:test, node:assert/strict, node:fs, node:path, node:vm, node:crypto).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const ADMIN_EMAIL = 'dnpn.ttqt@gmail.com';
const TEST_CLIENT_ID = '1234567890-vn2ktest.apps.googleusercontent.com';
const TEST_SESSION_SECRET = 'test-hmac-secret-vn2k-e2e-v290-must-be-long-enough';

const GUEST_ALLOWED_KEYS = [
  'ai_chat_entry', 'transform_single', 'settings_ktt', 'user_guide',
  'about', 'donate', 'theme', 'help', 'identity', 'time', 'date', 'stop'
];

const GUEST_BLOCKED_KEYS = [
  'transform_multi', 'rezone', 'transform_map', 'map', 'stakeout',
  'camera', 'gps', 'settings_rtk', 'routing', 'datamgmt', 'export_modal',
  'settings_storage', 'geodesy', 'settings_resection', 'profile_volume',
  'cad_tool', 'map_layout', 'settings_general', 'datetime',
  'ai_file_intake', 'ai_advanced_tool', 'single_save', 'single_export',
  'single_pick_map', 'single_ai_extract', 'single_to_multi', 'admin_dashboard'
];

const MAIN_SCREEN_IDS = [
  'screen-menu', 'screen-transform', 'screen-profile', 'screen-stakeout',
  'screen-camera', 'screen-datamgmt', 'screen-geodesy', 'screen-about',
  'screen-routing'
];

// ============================================================================
// Harness Helpers (Opaque-Box, Zero External Dependencies)
// ============================================================================

function absPath(relPath) {
  return path.join(ROOT, relPath);
}

function fileExists(relPath) {
  return fs.existsSync(absPath(relPath));
}

function readText(relPath) {
  assert.ok(fileExists(relPath), `Required file missing: ${relPath}`);
  return fs.readFileSync(absPath(relPath), 'utf8');
}

function loadModuleFresh(relPath) {
  const full = absPath(relPath);
  assert.ok(fs.existsSync(full), `Required module missing: ${relPath}`);
  delete require.cache[require.resolve(full)];
  return require(full);
}

function makeReq({ method = 'GET', url = '/', headers = {}, body } = {}) {
  const normHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    normHeaders[k.toLowerCase()] = v;
  }
  if (!normHeaders.host) normHeaders.host = 'localhost:8080';
  return {
    method,
    url,
    headers: normHeaders,
    body,
    on(event, cb) {
      if (event === 'end' && typeof cb === 'function') cb();
    },
    destroy() {}
  };
}

function makeRes() {
  const headers = {};
  let rawBody = '';
  return {
    statusCode: 200,
    headersSent: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name) {
      return headers[name.toLowerCase()];
    },
    writeHead(status, extraHeaders) {
      this.statusCode = status;
      this.headersSent = true;
      if (extraHeaders && typeof extraHeaders === 'object') {
        for (const [k, v] of Object.entries(extraHeaders)) {
          headers[k.toLowerCase()] = v;
        }
      }
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) rawBody += String(chunk);
      this.headersSent = true;
    },
    text() {
      return rawBody;
    },
    json() {
      return rawBody ? JSON.parse(rawBody) : null;
    },
    setCookieList() {
      const sc = headers['set-cookie'];
      if (!sc) return [];
      return Array.isArray(sc) ? sc : [String(sc)];
    },
    cookiePair(name = 'vn2k_session') {
      const list = this.setCookieList();
      for (const entry of list) {
        const first = entry.split(';')[0].trim();
        if (first.startsWith(`${name}=`)) return first;
      }
      return '';
    },
    cookieAttributes(name = 'vn2k_session') {
      const list = this.setCookieList();
      for (const entry of list) {
        if (entry.trim().startsWith(`${name}=`)) return entry;
      }
      return '';
    }
  };
}

async function withEnv(overrides, fn) {
  const saved = {};
  for (const k of Object.keys(overrides)) {
    saved[k] = Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined;
    if (overrides[k] === undefined || overrides[k] === null) {
      delete process.env[k];
    } else {
      process.env[k] = String(overrides[k]);
    }
  }
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(overrides)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

async function withMockFetch(mockFetch, fn) {
  const origFetch = global.fetch;
  global.fetch = mockFetch;
  try {
    return await fn(mockFetch);
  } finally {
    global.fetch = origFetch;
  }
}

async function callHandler(handler, req, res, fetchImpl) {
  if (fetchImpl) {
    await handler(req, res, fetchImpl);
  } else {
    await handler(req, res);
  }
  return res;
}

function makeMockTokenInfoFetch(tokenMap) {
  return async (url) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/tokeninfo')) {
      const parsed = new URL(u);
      const token = parsed.searchParams.get('id_token') || '';
      const payload = tokenMap[token];
      if (!payload) {
        return {
          ok: false,
          status: 400,
          async json() { return { error_description: 'Invalid Value' }; },
          async text() { return 'Invalid Value'; }
        };
      }
      return {
        ok: true,
        status: 200,
        async json() { return payload; },
        async text() { return JSON.stringify(payload); }
      };
    }
    throw new Error(`Unexpected fetch URL in E2E test: ${u}`);
  };
}

/**
 * Mints a real HMAC-signed vn2k_session cookie via the public /api/auth contract
 * (opaque-box: never depends on internal cookie format or signing implementation).
 */
async function mintGoogleSession({
  email = ADMIN_EMAIL,
  emailVerified = true,
  name = 'VN2K Test User',
  picture = 'https://example.com/avatar.png',
  aud = TEST_CLIENT_ID,
  sub = 'google-sub-12345',
  clientId = TEST_CLIENT_ID,
  secret = TEST_SESSION_SECRET,
  adminEmail = ADMIN_EMAIL
} = {}) {
  const credential = `fake-id-token-${crypto.randomBytes(6).toString('hex')}`;
  const mockFetch = makeMockTokenInfoFetch({
    [credential]: {
      sub,
      aud,
      email,
      email_verified: emailVerified ? 'true' : 'false',
      name,
      picture,
      exp: String(Math.floor(Date.now() / 1000) + 3600)
    }
  });
  return withEnv({
    GOOGLE_CLIENT_ID: clientId,
    AUTH_SESSION_SECRET: secret,
    ADMIN_EMAIL: adminEmail
  }, async () => withMockFetch(mockFetch, async () => {
    const authHandler = loadModuleFresh('api/auth.js');
    const req = makeReq({
      method: 'POST',
      url: '/api/auth',
      headers: { 'content-type': 'application/json' },
      body: { action: 'google', credential }
    });
    const res = makeRes();
    await callHandler(authHandler, req, res, mockFetch);
    return {
      statusCode: res.statusCode,
      body: res.json(),
      cookiePair: res.cookiePair('vn2k_session'),
      cookieAttrs: res.cookieAttributes('vn2k_session')
    };
  }));
}

function makeMemoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed).map(([k, v]) => [k, String(v)]));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    get length() { return map.size; },
    _dump() { return Object.fromEntries(map.entries()); }
  };
}

/**
 * Isolated VM browser sandbox to execute client modules (auth_service.js,
 * analytics_service.js) end-to-end with real Node Web Crypto (PBKDF2 SHA-256).
 */
function createBrowserSandbox({
  storageSeed = {},
  search = '',
  timeZone = 'Asia/Ho_Chi_Minh',
  fetchImpl = async () => { throw new Error('offline'); },
  onLine = true
} = {}) {
  const localStorage = makeMemoryStorage(storageSeed);
  const sessionStorage = makeMemoryStorage({});
  const channels = [];

  class FakeBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      this.listeners = [];
      channels.push(this);
    }
    postMessage(data) {
      for (const ch of channels) {
        if (ch !== this && ch.name === this.name) {
          const ev = { data };
          if (typeof ch.onmessage === 'function') ch.onmessage(ev);
          for (const fn of ch.listeners) fn(ev);
        }
      }
    }
    addEventListener(type, fn) {
      if (type === 'message') this.listeners.push(fn);
    }
    removeEventListener(type, fn) {
      this.listeners = this.listeners.filter(f => f !== fn);
    }
    close() {}
  }

  const fakeIntl = {
    DateTimeFormat: function (...args) {
      const real = new Intl.DateTimeFormat(...args);
      return {
        format: (d) => real.format(d),
        resolvedOptions: () => ({ ...real.resolvedOptions(), timeZone })
      };
    }
  };

  const listeners = {};
  const fakeDocument = {
    body: {
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (this._set.has(c)) { this._set.delete(c); return false; }
            this._set.add(c); return true;
          }
          if (force) this._set.add(c); else this._set.delete(c);
          return Boolean(force);
        }
      }
    },
    visibilityState: 'visible',
    addEventListener(ev, fn) {
      (listeners[ev] = listeners[ev] || []).push(fn);
    },
    removeEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() {
      return {
        style: {},
        classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
        setAttribute() {},
        getAttribute() { return null; },
        appendChild() {},
        addEventListener() {},
        innerHTML: '',
        textContent: ''
      };
    }
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
    Map,
    Set,
    URL,
    URLSearchParams,
    Uint8Array,
    ArrayBuffer,
    DataView,
    TextEncoder,
    TextDecoder,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    crypto: globalThis.crypto,
    Intl: fakeIntl,
    BroadcastChannel: FakeBroadcastChannel,
    fetch: fetchImpl,
    localStorage,
    sessionStorage,
    safeStorage: {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => localStorage.setItem(k, v),
      removeItem: (k) => localStorage.removeItem(k)
    },
    navigator: {
      onLine,
      language: 'vi-VN',
      languages: ['vi-VN', 'vi', 'en'],
      userAgent: 'VN2000-E2E-Test/2.9.0'
    },
    location: {
      origin: 'https://vn2000.example.test',
      protocol: 'https:',
      host: 'vn2000.example.test',
      pathname: '/',
      search,
      hash: ''
    },
    document: fakeDocument,
    addEventListener(ev, fn) {
      (listeners['win:' + ev] = listeners['win:' + ev] || []).push(fn);
    },
    removeEventListener() {},
    dispatchWindowEvent(ev, data = {}) {
      for (const fn of (listeners['win:' + ev] || [])) fn(data);
    },
    dispatchDocumentEvent(ev, data = {}) {
      for (const fn of (listeners[ev] || [])) fn(data);
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  return {
    window: sandbox,
    localStorage,
    sessionStorage,
    runScript(relPath) {
      const code = readText(relPath);
      vm.runInContext(code, ctx, { filename: relPath });
    }
  };
}

function extractBalancedSection(html, id) {
  const startRe = new RegExp(`<section[^>]*\\bid="${id}"[^>]*>`);
  const m = startRe.exec(html);
  if (!m) return null;
  let depth = 1;
  let end = html.length;
  const tagRe = /<\/?section\b[^>]*>/gi;
  tagRe.lastIndex = m.index + m[0].length;
  let t;
  while ((t = tagRe.exec(html)) !== null) {
    if (t[0].startsWith('</')) depth--;
    else depth++;
    if (depth === 0) {
      end = t.index + t[0].length;
      break;
    }
  }
  return html.slice(m.index, end);
}

// ============================================================================
// TIER 1 — FEATURE COVERAGE (Isolated Happy Paths)
// ============================================================================

test('T1.1 [F-AUTH-API] GET /api/auth reports readiness & unauthenticated state cleanly', async () => {
  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL,
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined
  }, async () => {
    const authHandler = loadModuleFresh('api/auth.js');
    const req = makeReq({ method: 'GET', url: '/api/auth' });
    const res = makeRes();
    await callHandler(authHandler, req, res);

    assert.equal(res.statusCode, 200);
    assert.match(String(res.getHeader('cache-control')), /no-store/i);
    assert.match(String(res.getHeader('content-type')), /application\/json/i);

    const data = res.json();
    assert.equal(data.ok, true);
    assert.equal(data.googleConfigured, true);
    assert.equal(data.googleClientId, TEST_CLIENT_ID);
    assert.equal(data.adminEmail.toLowerCase(), ADMIN_EMAIL);
    assert.equal(data.persistenceMode, 'local');
    assert.equal(data.authenticated, false);
    assert.equal(data.user, null);
  });
});

test('T1.2 [F-AUTH-API] POST /api/auth Google token flow mints HttpOnly session & logout clears it', async () => {
  const session = await mintGoogleSession({
    email: 'surveyor@example.com',
    emailVerified: true,
    name: 'Kỹ sư Trắc địa'
  });

  assert.equal(session.statusCode, 200);
  assert.equal(session.body.ok, true);
  assert.equal(session.body.user.email, 'surveyor@example.com');
  assert.equal(session.body.user.provider, 'google');
  assert.equal(session.body.user.verified, true);
  assert.equal(session.body.user.role, 'user');
  assert.ok(session.cookiePair.startsWith('vn2k_session='), 'Must set vn2k_session cookie');
  assert.match(session.cookieAttrs, /HttpOnly/i, 'Session cookie must be HttpOnly');
  assert.match(session.cookieAttrs, /SameSite=Lax/i, 'Session cookie must be SameSite=Lax');

  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const authHandler = loadModuleFresh('api/auth.js');

    // Verify authenticated GET with session cookie
    const getRes = makeRes();
    await callHandler(authHandler, makeReq({
      method: 'GET',
      url: '/api/auth',
      headers: { cookie: session.cookiePair }
    }), getRes);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().authenticated, true);
    assert.equal(getRes.json().user.email, 'surveyor@example.com');

    // Verify logout clears cookie
    const outRes = makeRes();
    await callHandler(authHandler, makeReq({
      method: 'POST',
      url: '/api/auth',
      headers: { cookie: session.cookiePair, 'content-type': 'application/json' },
      body: { action: 'logout' }
    }), outRes);
    assert.equal(outRes.statusCode, 200);
    assert.equal(outRes.json().ok, true);
    assert.ok(outRes.setCookieList().length > 0, 'Logout must emit Set-Cookie clearing session');
    assert.match(outRes.cookieAttributes('vn2k_session'), /(Max-Age=0|Expires=Thu,\s*01\s*Jan\s*1970)/i);
  });
});

test('T1.3 [F-AUTH-CLIENT] Local account register/login/logout with PBKDF2 & no leaked hashes', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  assert.ok(auth, 'window.appAuth must be exposed');
  assert.equal(auth.ADMIN_EMAIL.toLowerCase(), ADMIN_EMAIL);
  assert.equal(auth.isAuthenticated(), false);

  const reg = await auth.registerLocal({
    email: 'kysu.vn@example.com',
    name: 'Nguyễn Văn A',
    password: 'StrongPassword123'
  });
  assert.equal(reg.ok, true);
  assert.equal(reg.user.email, 'kysu.vn@example.com');
  assert.equal(reg.user.provider, 'local');
  assert.equal(reg.user.role, 'user');
  assert.equal(auth.isAuthenticated(), true);
  assert.equal(auth.isAdmin(), false);

  // Stored account list must never expose password hashes or salts
  const safeList = auth.listLocalAccountsSafe();
  assert.equal(safeList.length, 1);
  assert.equal(safeList[0].email, 'kysu.vn@example.com');
  assert.equal('password' in safeList[0], false);
  assert.equal('passwordHash' in safeList[0], false);
  assert.equal('hash' in safeList[0], false);
  assert.equal('salt' in safeList[0], false);

  // Logout then log back in with correct password
  await auth.logout();
  assert.equal(auth.isAuthenticated(), false);

  const login = await auth.loginLocal({
    email: 'kysu.vn@example.com',
    password: 'StrongPassword123'
  });
  assert.equal(login.ok, true);
  assert.equal(auth.isAuthenticated(), true);
  assert.equal(auth.getUser().name, 'Nguyễn Văn A');
});

test('T1.4 [F-AUTH-CLIENT] Guest single-point allowlist & non-single-point gating policy', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  assert.equal(auth.isAuthenticated(), false);
  for (const key of GUEST_ALLOWED_KEYS) {
    assert.equal(auth.canUse(key), true, `Guest MUST be allowed to use '${key}'`);
  }
  for (const key of GUEST_BLOCKED_KEYS) {
    assert.equal(auth.canUse(key), false, `Guest MUST be blocked from '${key}'`);
  }
});

test('T1.5 [F-ANALYTICS-API] POST/GET /api/analytics tracks real visits & VN vs OTHER region', async () => {
  await withEnv({
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined
  }, async () => {
    const analytics = loadModuleFresh('api/analytics.js');

    // VN visitor
    const vnRes = makeRes();
    await callHandler(analytics, makeReq({
      method: 'POST',
      url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'VN', 'content-type': 'application/json' },
      body: { sessionId: 'tab-vn-1', event: 'visit' }
    }), vnRes);
    assert.equal(vnRes.statusCode, 200);
    const vn = vnRes.json();
    assert.equal(vn.ok, true);
    assert.equal(vn.region, 'VN');
    assert.equal(vn.countryCode, 'VN');
    assert.equal(vn.totalVisits, 1);
    assert.equal(vn.activeUsers, 1);
    assert.equal(vn.regions.VN, 1);
    assert.equal(vn.scope, 'server-memory');

    // International visitor (US)
    const usRes = makeRes();
    await callHandler(analytics, makeReq({
      method: 'POST',
      url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'US', 'content-type': 'application/json' },
      body: { sessionId: 'tab-us-1', event: 'visit' }
    }), usRes);
    assert.equal(usRes.statusCode, 200);
    const us = usRes.json();
    assert.equal(us.region, 'OTHER');
    assert.equal(us.countryCode, 'US');
    assert.equal(us.totalVisits, 2);
    assert.equal(us.activeUsers, 2);
    assert.equal(us.regions.VN, 1);
    assert.equal(us.regions.other, 1);
    assert.equal(us.regions.countries.US, 1);

    // GET must NOT increment totalVisits
    const getRes = makeRes();
    await callHandler(analytics, makeReq({ method: 'GET', url: '/api/analytics' }), getRes);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().totalVisits, 2);
  });
});

test('T1.6 [F-ANALYTICS-CLIENT] window.appAnalytics detects VN vs OTHER timezone truthfully', async () => {
  const vnEnv = createBrowserSandbox({ timeZone: 'Asia/Ho_Chi_Minh' });
  vnEnv.runScript('src/core/analytics_service.js');
  const vnRegion = vnEnv.window.appAnalytics.detectLocalRegion();
  assert.equal(vnRegion.region, 'VN');
  assert.equal(vnRegion.timezone, 'Asia/Ho_Chi_Minh');

  const saigonEnv = createBrowserSandbox({ timeZone: 'Asia/Saigon' });
  saigonEnv.runScript('src/core/analytics_service.js');
  assert.equal(saigonEnv.window.appAnalytics.detectLocalRegion().region, 'VN');

  const jpEnv = createBrowserSandbox({ timeZone: 'Asia/Tokyo' });
  jpEnv.runScript('src/core/analytics_service.js');
  const jpRegion = jpEnv.window.appAnalytics.detectLocalRegion();
  assert.equal(jpRegion.region, 'OTHER');
  assert.equal(jpRegion.timezone, 'Asia/Tokyo');

  await vnEnv.window.appAnalytics.init();
  const stats = vnEnv.window.appAnalytics.getStats();
  assert.equal(stats.scope, 'local');
  assert.equal(stats.estimated, true);
  assert.ok(Number.isInteger(stats.totalVisits) && stats.totalVisits >= 1);
  assert.ok(Number.isInteger(stats.activeUsers) && stats.activeUsers >= 1);
  assert.equal(stats.region, 'VN');
});

test('T1.7 [F-ADMIN-API] Verified Google admin dnpn.ttqt@gmail.com accesses overview & updates settings', async () => {
  const adminSession = await mintGoogleSession({
    email: ADMIN_EMAIL,
    emailVerified: true,
    name: 'Admin VN2000'
  });
  assert.equal(adminSession.statusCode, 200);
  assert.equal(adminSession.body.user.role, 'admin');

  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const adminHandler = loadModuleFresh('api/admin.js');

    const getRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'GET',
      url: '/api/admin?action=overview',
      headers: { cookie: adminSession.cookiePair }
    }), getRes);
    assert.equal(getRes.statusCode, 200);
    const overview = getRes.json();
    assert.equal(overview.ok, true);
    assert.ok(overview.stats && typeof overview.stats === 'object');
    assert.ok(overview.config && overview.config.adminEmail.toLowerCase() === ADMIN_EMAIL);
    assert.ok('googleConfigured' in overview.config);
    assert.ok('redisConfigured' in overview.config);
    assert.ok('aiConfigured' in overview.config);

    const postRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'POST',
      url: '/api/admin',
      headers: { cookie: adminSession.cookiePair, 'content-type': 'application/json' },
      body: {
        action: 'update_settings',
        flags: { guestSingleOnly: true, allowMiniCad: false },
        announcement: 'Bảo trì định kỳ 22:00'
      }
    }), postRes);
    assert.equal(postRes.statusCode, 200);
    const updated = postRes.json();
    assert.equal(updated.ok, true);
    assert.equal(updated.flags.allowMiniCad, false);
    assert.equal(updated.announcement, 'Bảo trì định kỳ 22:00');
  });
});

test('T1.8 [F-AI-LANDING] Immediate fullscreen AI chat landing mode contract & exports', () => {
  const assistantJs = readText('assistant.js');
  const assistantCss = readText('ui-assistant.css');

  for (const sym of ['openLanding', 'closeLanding', 'setLandingMode', 'isLanding']) {
    assert.ok(assistantJs.includes(sym), `assistant.js must implement/export ${sym}`);
  }
  assert.match(assistantCss, /\.ai-panel\.is-landing\b/, 'ui-assistant.css must style .ai-panel.is-landing');
  assert.match(assistantCss, /body\.ai-landing\b/, 'ui-assistant.css must style body.ai-landing');
  assert.match(assistantCss, /body\.field-mode\b/, 'ui-assistant.css must support body.field-mode');
});

test('T1.9 [F-AUTH-UI & F-ADMIN-DASHBOARD] Dedicated UI modules, visitor stats bar, & Field Mode parity', () => {
  const authUiJs = readText('src/ui/auth_admin_ui.js');
  const authUiCss = readText('src/ui/auth_admin.css');
  const adminJs = readText('src/ui/admin_dashboard.js');
  const adminCss = readText('src/ui/admin_dashboard.css');

  for (const fn of ['openModal', 'closeModal', 'promptUpgrade', 'renderStatsBar', 'syncHeaderControls']) {
    assert.ok(authUiJs.includes(fn), `auth_admin_ui.js must expose ${fn}`);
  }
  assert.ok(authUiJs.includes('visitorStatsBar'), 'auth_admin_ui.js must render #visitorStatsBar');
  assert.match(authUiCss, /body\.field-mode\b/, 'auth_admin.css must have body.field-mode parity');

  for (const fn of ['open', 'close', 'isOpen', 'refresh', 'exportReportJson']) {
    assert.ok(adminJs.includes(fn), `admin_dashboard.js must expose ${fn}`);
  }
  assert.ok(adminJs.includes('svg') || adminJs.includes('<svg'), 'admin_dashboard.js must render SVG charts');
  assert.match(adminCss, /body\.field-mode\b/, 'admin_dashboard.css must have body.field-mode parity');
});

test('T1.10 [F-SW-BYPASS] sw.js bypasses /api/* & dynamic auth hosts early without caching', () => {
  const swJs = readText('sw.js');
  assert.match(swJs, /\/api\//, 'sw.js must explicitly bypass /api/* requests');
  assert.match(swJs, /oauth2\.googleapis\.com|accounts\.google\.com/, 'sw.js must bypass Google Auth hosts');
  assert.match(swJs, /return\s*;/, 'sw.js bypass must return early before caching strategy');
});

test('T1.11 [F-WIRING-VERSION] Version 2.9.1 synchronized across package, feature_list, sw, index, server', () => {
  const pkg = JSON.parse(readText('package.json'));
  const feat = JSON.parse(readText('feature_list.json'));
  const swJs = readText('sw.js');
  const html = readText('index.html');
  const serverJs = readText('server.js');

  assert.equal(pkg.version, '2.9.1', 'package.json version must be 2.9.1');
  assert.equal(feat.version, '2.9.1', 'feature_list.json version must be 2.9.1');
  assert.match(swJs, /CACHE_NAME\s*=\s*['"]vn2000-pro-v2\.9\.1['"]/, 'sw.js CACHE_NAME must be vn2000-pro-v2.9.1');
  assert.ok(html.includes('?v=2.9.1'), 'index.html must reference ?v=2.9.1');

  const expectedAssets = [
    'src/core/auth_service.js',
    'src/core/analytics_service.js',
    'src/ui/auth_admin.css',
    'src/ui/auth_admin_ui.js',
    'src/ui/admin_dashboard.css',
    'src/ui/admin_dashboard.js'
  ];
  for (const asset of expectedAssets) {
    assert.ok(html.includes(asset), `index.html must wire ${asset}`);
    assert.ok(swJs.includes(`./${asset}`), `sw.js ASSETS_TO_CACHE must precache ./${asset}`);
  }

  for (const route of ['/api/auth', '/api/analytics', '/api/admin']) {
    assert.ok(serverJs.includes(route), `server.js must mount ${route}`);
  }
});

test('T1.12 [UI Isolation — AGENTS.md §2] New auth/stats/admin containers stay outside 9 main screens', () => {
  const html = readText('index.html');

  // Preserve core menu anchors
  assert.ok(html.includes('id="screen-menu"'), '#screen-menu must be preserved');
  assert.ok(html.includes('id="btnHeaderAssistant"'), '#btnHeaderAssistant must be preserved');

  for (const screenId of MAIN_SCREEN_IDS) {
    const sec = extractBalancedSection(html, screenId);
    assert.ok(sec, `Main screen #${screenId} must exist`);
    assert.ok(!sec.includes('id="visitorStatsBar"'), `#visitorStatsBar must NOT pollute #${screenId}`);
    assert.ok(!sec.includes('id="authModal"'), `#authModal must NOT pollute #${screenId}`);
    assert.ok(!sec.includes('id="screen-admin"'), `#screen-admin must NOT live inside #${screenId}`);
  }
});

// ============================================================================
// TIER 2 — BOUNDARY & CORNER CASES
// ============================================================================

test('T2.1 [Auth Validation] Empty/invalid email, short password, duplicate email rejected', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  const rEmpty = await auth.registerLocal({ email: '', name: 'Test', password: 'password123' });
  assert.equal(rEmpty.ok, false);

  const rBadEmail = await auth.registerLocal({ email: 'not-an-email', name: 'Test', password: 'password123' });
  assert.equal(rBadEmail.ok, false);

  const rShortPw = await auth.registerLocal({ email: 'ok@example.com', name: 'Test', password: '123' });
  assert.equal(rShortPw.ok, false);

  const rOk = await auth.registerLocal({ email: 'dup@example.com', name: 'First', password: 'password123' });
  assert.equal(rOk.ok, true);

  const rDup = await auth.registerLocal({ email: 'DUP@example.com', name: 'Second', password: 'password456' });
  assert.equal(rDup.ok, false, 'Duplicate email (case-insensitive) must be rejected');

  const rWrongPw = await auth.loginLocal({ email: 'dup@example.com', password: 'wrong-password' });
  assert.equal(rWrongPw.ok, false, 'Wrong password login must be rejected');
});

test('T2.2 [Security] Tampered HMAC session cookie rejected (401 on /api/admin, unauth on /api/auth)', async () => {
  const valid = await mintGoogleSession({ email: ADMIN_EMAIL, emailVerified: true });
  assert.equal(valid.statusCode, 200);
  const rawCookie = valid.cookiePair;
  assert.ok(rawCookie.length > 20);

  // Flip the last non-empty character of the cookie value
  const lastChar = rawCookie.slice(-1);
  const tampered = rawCookie.slice(0, -1) + (lastChar === 'a' ? 'b' : 'a');

  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const authHandler = loadModuleFresh('api/auth.js');
    const adminHandler = loadModuleFresh('api/admin.js');

    const authRes = makeRes();
    await callHandler(authHandler, makeReq({
      method: 'GET',
      url: '/api/auth',
      headers: { cookie: tampered }
    }), authRes);
    assert.equal(authRes.statusCode, 200);
    assert.equal(authRes.json().authenticated, false, 'Tampered cookie must not authenticate');
    assert.equal(authRes.json().user, null);

    const adminRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'GET',
      url: '/api/admin?action=overview',
      headers: { cookie: tampered }
    }), adminRes);
    assert.equal(adminRes.statusCode, 401, 'Tampered cookie must be rejected with 401 on /api/admin');
  });
});

test('T2.3 [Security] Unverified Google email & wrong aud rejected by /api/auth', async () => {
  const unverified = await mintGoogleSession({
    email: ADMIN_EMAIL,
    emailVerified: false
  });
  assert.ok(
    unverified.statusCode === 401 || (unverified.body && unverified.body.user && unverified.body.user.role !== 'admin'),
    'Unverified Google email claiming admin must NEVER receive admin privileges'
  );

  const wrongAud = await mintGoogleSession({
    email: 'user@example.com',
    emailVerified: true,
    aud: 'other-app-client-id.apps.googleusercontent.com'
  });
  assert.equal(wrongAud.statusCode, 401, 'Mismatched Google token aud must return 401');
});

test('T2.4 [Security] Non-admin verified Google user gets 403 on /api/admin', async () => {
  const userSession = await mintGoogleSession({
    email: 'regular.user@gmail.com',
    emailVerified: true,
    name: 'Regular User'
  });
  assert.equal(userSession.statusCode, 200);
  assert.equal(userSession.body.user.role, 'user');

  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const adminHandler = loadModuleFresh('api/admin.js');
    const res = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'GET',
      url: '/api/admin?action=overview',
      headers: { cookie: userSession.cookiePair }
    }), res);
    assert.equal(res.statusCode, 403, 'Non-admin authenticated user must get 403 on /api/admin');
  });
});

test('T2.5 [Security] Spoofed local account with dnpn.ttqt@gmail.com is NEVER admin', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  const reg = await auth.registerLocal({
    email: ADMIN_EMAIL,
    name: 'Spoofed Admin',
    password: 'StrongPassword999'
  });
  // Either registration blocks admin email or assigns non-admin role.
  if (reg.ok) {
    assert.equal(reg.user.provider, 'local');
    assert.notEqual(reg.user.role, 'admin', 'Local account must never get admin role');
    assert.equal(auth.isAdmin(), false, 'Local account spoofing admin email MUST return isAdmin() === false');
    assert.equal(auth.canUse('admin_dashboard'), false, 'Spoofed local account MUST NOT access admin_dashboard');
  } else {
    assert.equal(auth.isAdmin(), false);
  }
});

test('T2.6 [Config] Missing GOOGLE_CLIENT_ID returns 503 google_not_configured cleanly', async () => {
  await withEnv({
    GOOGLE_CLIENT_ID: undefined,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET
  }, async () => {
    const authHandler = loadModuleFresh('api/auth.js');

    const getRes = makeRes();
    await callHandler(authHandler, makeReq({ method: 'GET', url: '/api/auth' }), getRes);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().googleConfigured, false);
    assert.equal(getRes.json().googleClientId, null);

    const postRes = makeRes();
    await callHandler(authHandler, makeReq({
      method: 'POST',
      url: '/api/auth',
      headers: { 'content-type': 'application/json' },
      body: { action: 'google', credential: 'any-token' }
    }), postRes);
    assert.equal(postRes.statusCode, 503);
    assert.equal(postRes.json().ok, false);
    assert.equal(postRes.json().error, 'google_not_configured');
  });
});

test('T2.7 [Analytics Boundary] Missing Redis uses server-memory; missing country header is UNKNOWN', async () => {
  await withEnv({
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined
  }, async () => {
    const analytics = loadModuleFresh('api/analytics.js');
    const res = makeRes();
    await callHandler(analytics, makeReq({
      method: 'POST',
      url: '/api/analytics',
      headers: { 'content-type': 'application/json' },
      body: { sessionId: 'no-country-1', event: 'visit' }
    }), res);
    assert.equal(res.statusCode, 200);
    const data = res.json();
    assert.equal(data.scope, 'server-memory');
    assert.equal(data.countryCode, 'UNKNOWN');
    assert.equal(data.region, 'UNKNOWN');
    assert.equal(data.totalVisits, 1, 'Must never invent fake inflated baseline visit counts');
  });
});

test('T2.8 [XSS Safety] Special/script characters in display name & announcement handled safely', async () => {
  const xssName = '<img src=x onerror="alert(1)">Kỹ sư';
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const reg = await env.window.appAuth.registerLocal({
    email: 'xss@example.com',
    name: xssName,
    password: 'SafePassword123'
  });
  assert.equal(reg.ok, true);
  // Ensure UI modules define HTML escaping helper rather than raw interpolation
  const authUiJs = readText('src/ui/auth_admin_ui.js');
  const adminJs = readText('src/ui/admin_dashboard.js');
  assert.match(authUiJs, /esc|escapeHtml|textContent/, 'auth_admin_ui.js must escape user-controlled strings');
  assert.match(adminJs, /esc|escapeHtml|textContent/, 'admin_dashboard.js must escape announcement/user strings');

  // Verify API stores announcement verbatim as JSON (no script execution)
  const adminSession = await mintGoogleSession({ email: ADMIN_EMAIL, emailVerified: true });
  const xssBanner = '<script>window.__pwned=1</script>Thông báo';
  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const adminHandler = loadModuleFresh('api/admin.js');
    const res = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'POST',
      url: '/api/admin',
      headers: { cookie: adminSession.cookiePair, 'content-type': 'application/json' },
      body: { action: 'update_settings', announcement: xssBanner }
    }), res);
    assert.equal(res.statusCode, 200);
    assert.match(String(res.getHeader('content-type')), /application\/json/i);
  });
});

test('T2.9 [Deep-Link Gating] Direct ?screen=map, ?screen=cad_tool, ?screen=admin gated in app.js & auth', () => {
  const appJs = readText('app.js');
  assert.match(appJs, /appAuth/, 'app.js must integrate central window.appAuth gating');
  assert.match(appJs, /canUse\(/, 'app.js must check appAuth.canUse() during navigation');

  const env = createBrowserSandbox({ search: '?screen=admin' });
  env.runScript('src/core/auth_service.js');
  assert.equal(env.window.appAuth.canUse('map'), false);
  assert.equal(env.window.appAuth.canUse('cad_tool'), false);
  assert.equal(env.window.appAuth.canUse('admin_dashboard'), false);
});

// ============================================================================
// TIER 3 — CROSS-FEATURE COMBINATIONS
// ============================================================================

test('T3.1 [AI + Auth] Guest AI allows single-point conversion, gates fileIntake & advanced tools', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  assert.equal(auth.canUse('ai_chat_entry'), true);
  assert.equal(auth.canUse('transform_single'), true);
  assert.equal(auth.canUse('ai_file_intake'), false);
  assert.equal(auth.canUse('ai_advanced_tool'), false);

  const assistantJs = readText('assistant.js');
  assert.match(assistantJs, /appAuth/, 'assistant.js must check window.appAuth for guest gating');
  assert.match(assistantJs, /ai_file_intake|canUse\(/, 'assistant.js must gate AI file intake/tools for guests');
});

test('T3.2 [Auth Lifecycle] Login unlocks multi-point/CAD/project; Logout re-locks gated features', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  const events = [];
  const unsub = auth.onChange((snap) => events.push(snap && snap.user ? snap.user.email : null));

  // Guest locked
  assert.equal(auth.canUse('transform_multi'), false);
  assert.equal(auth.canUse('cad_tool'), false);
  assert.equal(auth.canUse('map'), false);
  assert.equal(auth.canUse('admin_dashboard'), false);

  // Register & sign in
  const reg = await auth.registerLocal({
    email: 'combo@example.com',
    name: 'Combo User',
    password: 'ComboPassword123'
  });
  assert.equal(reg.ok, true);
  assert.equal(auth.canUse('transform_multi'), true);
  assert.equal(auth.canUse('cad_tool'), true);
  assert.equal(auth.canUse('map'), true);
  assert.equal(auth.canUse('datamgmt'), true);
  assert.equal(auth.canUse('admin_dashboard'), false, 'Standard user still cannot open admin_dashboard');

  // Logout re-locks everything
  await auth.logout();
  assert.equal(auth.canUse('transform_multi'), false);
  assert.equal(auth.canUse('cad_tool'), false);
  assert.equal(auth.canUse('map'), false);
  assert.equal(auth.canUse('transform_single'), true, 'Single-point remains available for guests');
  assert.ok(events.includes('combo@example.com') && events.includes(null));
  if (typeof unsub === 'function') unsub();
});

test('T3.3 [Admin → Client] Admin feature flag & announcement updates persist and sync cleanly', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  const auth = env.window.appAuth;

  auth.setFeatureFlags({ allowMiniCad: false, allowProjectMap: true, guestSingleOnly: true });
  const flags = auth.getFeatureFlags();
  assert.equal(flags.allowMiniCad, false);
  assert.equal(flags.allowProjectMap, true);
  assert.equal(flags.guestSingleOnly, true);

  auth.setAnnouncement('Phiên bản mới v2.9.0 đã sẵn sàng');
  assert.equal(auth.getAnnouncement(), 'Phiên bản mới v2.9.0 đã sẵn sàng');

  // Backend admin persistence check
  const adminSession = await mintGoogleSession({ email: ADMIN_EMAIL, emailVerified: true });
  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const adminHandler = loadModuleFresh('api/admin.js');
    const postRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'POST',
      url: '/api/admin',
      headers: { cookie: adminSession.cookiePair, 'content-type': 'application/json' },
      body: {
        action: 'update_settings',
        flags: { maintenanceMode: true, allowAiFileIntake: false },
        announcement: 'Hệ thống đang nâng cấp'
      }
    }), postRes);
    assert.equal(postRes.statusCode, 200);

    const getRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'GET',
      url: '/api/admin?action=overview',
      headers: { cookie: adminSession.cookiePair }
    }), getRes);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().flags.maintenanceMode, true);
    assert.equal(getRes.json().flags.allowAiFileIntake, false);
    assert.equal(getRes.json().announcement, 'Hệ thống đang nâng cấp');
  });
});

test('T3.4 [Analytics Presence] visit → heartbeat → leave accurately tracks activeUsers', async () => {
  await withEnv({
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined
  }, async () => {
    const analytics = loadModuleFresh('api/analytics.js');

    const v1 = makeRes();
    await callHandler(analytics, makeReq({
      method: 'POST', url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'VN' },
      body: { sessionId: 'sess-alpha', event: 'visit' }
    }), v1);
    assert.equal(v1.json().totalVisits, 1);
    assert.equal(v1.json().activeUsers, 1);

    const hb = makeRes();
    await callHandler(analytics, makeReq({
      method: 'POST', url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'VN' },
      body: { sessionId: 'sess-alpha', event: 'heartbeat' }
    }), hb);
    assert.equal(hb.json().totalVisits, 1, 'Heartbeat must NOT double-count totalVisits');
    assert.equal(hb.json().activeUsers, 1);

    const lv = makeRes();
    await callHandler(analytics, makeReq({
      method: 'POST', url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'VN' },
      body: { sessionId: 'sess-alpha', event: 'leave' }
    }), lv);
    assert.equal(lv.json().totalVisits, 1);
    assert.equal(lv.json().activeUsers, 0, 'Leave must decrement activeUsers');
  });
});

// ============================================================================
// TIER 4 — REAL-WORLD APPLICATION SCENARIOS
// ============================================================================

test('T4.1 [Journey 1] First-time guest lands in AI chat → converts single point → blocked on batch/CAD', async () => {
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  env.runScript('src/core/analytics_service.js');

  const auth = env.window.appAuth;
  const analytics = env.window.appAnalytics;
  await analytics.init();

  // Guest opens app: sees AI chat entry & single-point allowed
  assert.equal(auth.isAuthenticated(), false);
  assert.equal(auth.canUse('ai_chat_entry'), true);
  assert.equal(auth.canUse('transform_single'), true);

  // Guest converts a single point using core geodesy engine
  const G = require(absPath('geodesy.js'));
  const vn = G.convertWgsToVn2k(10.7769, 106.7009, 105.75, 0.9999);
  assert.ok(Number.isFinite(vn.X) && Number.isFinite(vn.Y), 'Single-point conversion must return valid VN-2000 X/Y');

  // Guest attempts batch, CAD, project map, save, export -> all denied (prompted to sign in)
  for (const gated of ['transform_multi', 'cad_tool', 'map', 'single_save', 'single_export', 'single_pick_map']) {
    assert.equal(auth.canUse(gated), false, `Guest must be prompted to sign in for '${gated}'`);
  }
  assert.ok(readText('app.js').includes('promptUpgrade') || readText('src/ui/auth_admin_ui.js').includes('promptUpgrade'));
});

test('T4.2 [Journey 2] Surveyor registers local account → unlocks full tools → analytics counts once & shows VN', async () => {
  const env = createBrowserSandbox({ timeZone: 'Asia/Ho_Chi_Minh' });
  env.runScript('src/core/auth_service.js');
  env.runScript('src/core/analytics_service.js');

  const auth = env.window.appAuth;
  const analytics = env.window.appAnalytics;

  await analytics.init();
  const s1 = analytics.getStats();
  assert.equal(s1.totalVisits, 1);
  assert.equal(s1.region, 'VN');

  const reg = await auth.registerLocal({
    email: 'tracdia.miennam@example.com',
    name: 'Đội Trắc Địa Miền Nam',
    password: 'Surveyor@2026'
  });
  assert.equal(reg.ok, true);
  assert.equal(auth.isAuthenticated(), true);
  assert.equal(auth.isAdmin(), false);

  for (const tool of ['transform_multi', 'rezone', 'map', 'stakeout', 'cad_tool', 'datamgmt', 'export_modal', 'ai_file_intake']) {
    assert.equal(auth.canUse(tool), true, `Signed-in surveyor must have access to '${tool}'`);
  }
  // Re-checking analytics stats does not inflate visits
  assert.equal(analytics.getStats().totalVisits, 1);
});

test('T4.3 [Journey 3] Admin dnpn.ttqt@gmail.com signs in via Google → overview → flags/banner → JSON export', async () => {
  const adminSession = await mintGoogleSession({
    email: ADMIN_EMAIL,
    emailVerified: true,
    name: 'Đặng Như (Admin)'
  });
  assert.equal(adminSession.statusCode, 200);
  assert.equal(adminSession.body.user.role, 'admin');
  assert.equal(adminSession.body.user.provider, 'google');
  assert.equal(adminSession.body.user.verified, true);

  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const analytics = loadModuleFresh('api/analytics.js');
    await callHandler(analytics, makeReq({
      method: 'POST', url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'VN' },
      body: { sessionId: 'j3-vn', event: 'visit' }
    }), makeRes());
    await callHandler(analytics, makeReq({
      method: 'POST', url: '/api/analytics',
      headers: { 'x-vercel-ip-country': 'JP' },
      body: { sessionId: 'j3-jp', event: 'visit' }
    }), makeRes());

    const adminHandler = loadModuleFresh('api/admin.js');
    const ovRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'GET', url: '/api/admin?action=overview',
      headers: { cookie: adminSession.cookiePair }
    }), ovRes);
    assert.equal(ovRes.statusCode, 200);
    const ov = ovRes.json();
    assert.equal(ov.ok, true);
    assert.ok(ov.stats && ov.config);

    const updRes = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'POST', url: '/api/admin',
      headers: { cookie: adminSession.cookiePair, 'content-type': 'application/json' },
      body: {
        action: 'update_settings',
        flags: { guestSingleOnly: true, allowMiniCad: true, allowProjectMap: true },
        announcement: 'Chào mừng kỹ sư đến với VN2000 v2.9.0'
      }
    }), updRes);
    assert.equal(updRes.statusCode, 200);
    assert.equal(updRes.json().announcement, 'Chào mừng kỹ sư đến với VN2000 v2.9.0');
  });

  // Verify admin dashboard UI exposes exportReportJson for report download
  const adminUiJs = readText('src/ui/admin_dashboard.js');
  assert.ok(adminUiJs.includes('exportReportJson'), 'admin_dashboard.js must support JSON report export');
});

test('T4.4 [Journey 4] Attacker privilege-escalation suite all rejected with 401/403', async () => {
  const nonAdminSession = await mintGoogleSession({
    email: 'attacker@gmail.com',
    emailVerified: true,
    name: 'Attacker'
  });
  const validAdmin = await mintGoogleSession({
    email: ADMIN_EMAIL,
    emailVerified: true,
    name: 'Real Admin'
  });
  const forgedCookie = validAdmin.cookiePair.replace(/=.{4}/, '=XXXX');

  await withEnv({
    GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    AUTH_SESSION_SECRET: TEST_SESSION_SECRET,
    ADMIN_EMAIL: ADMIN_EMAIL
  }, async () => {
    const adminHandler = loadModuleFresh('api/admin.js');

    // 1. Unauthenticated POST /api/admin -> 401
    const r1 = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'POST', url: '/api/admin',
      body: { action: 'update_settings', announcement: 'hacked' }
    }), r1);
    assert.equal(r1.statusCode, 401);

    // 2. Tampered cookie GET /api/admin -> 401
    const r2 = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'GET', url: '/api/admin?action=overview',
      headers: { cookie: forgedCookie }
    }), r2);
    assert.equal(r2.statusCode, 401);

    // 3. Non-admin Google user POST /api/admin -> 403
    const r3 = makeRes();
    await callHandler(adminHandler, makeReq({
      method: 'POST', url: '/api/admin',
      headers: { cookie: nonAdminSession.cookiePair },
      body: { action: 'update_settings', flags: { maintenanceMode: true } }
    }), r3);
    assert.equal(r3.statusCode, 403);
  });

  // 4. Local account spoofing dnpn.ttqt@gmail.com -> never admin
  const env = createBrowserSandbox();
  env.runScript('src/core/auth_service.js');
  await env.window.appAuth.registerLocal({
    email: ADMIN_EMAIL,
    name: 'Fake Local Admin',
    password: 'FakeAdminPassword123'
  });
  assert.equal(env.window.appAuth.isAdmin(), false);
  assert.equal(env.window.appAuth.canUse('admin_dashboard'), false);
});

test('T4.5 [Journey 5] Offline PWA mode operates truthfully with zero fake numbers & SW bypass', async () => {
  const swJs = readText('sw.js');
  assert.match(swJs, /CACHE_NAME\s*=\s*['"]vn2000-pro-v2\.9\.1['"]/);
  assert.match(swJs, /\/api\//);

  // Fully offline browser sandbox (fetch always throws)
  const env = createBrowserSandbox({
    onLine: false,
    timeZone: 'Asia/Ho_Chi_Minh',
    fetchImpl: async () => { throw new Error('NetworkError: offline'); }
  });
  env.runScript('src/core/auth_service.js');
  env.runScript('src/core/analytics_service.js');

  await env.window.appAuth.init();
  await env.window.appAnalytics.init();

  // Offline init must never crash
  assert.equal(env.window.appAuth.isAuthenticated(), false);
  assert.equal(env.window.appAuth.canUse('transform_single'), true);

  // Offline Google sign-in must fail cleanly without faking success
  const gRes = await env.window.appAuth.signInWithGoogle();
  assert.equal(gRes.ok, false);

  // Offline analytics must truthfully label local estimated stats (zero fake global counts)
  const stats = env.window.appAnalytics.getStats();
  assert.equal(stats.scope, 'local');
  assert.equal(stats.estimated, true);
  assert.equal(stats.totalVisits, 1);
  assert.equal(stats.region, 'VN');
});
