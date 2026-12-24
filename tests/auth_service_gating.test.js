'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const AUTH_PATH = path.join(ROOT, 'src', 'core', 'auth_service.js');
const ANALYTICS_PATH = path.join(ROOT, 'src', 'core', 'analytics_service.js');
const CSS_PATH = path.join(ROOT, 'src', 'ui', 'auth_admin.css');
const UI_PATH = path.join(ROOT, 'src', 'ui', 'auth_admin_ui.js');

const GUEST_ALLOWLIST = [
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
];

const GUEST_GATED = [
  'transform_multi',
  'rezone',
  'transform_map',
  'map',
  'stakeout',
  'camera',
  'gps',
  'settings_rtk',
  'routing',
  'datamgmt',
  'export_modal',
  'settings_storage',
  'geodesy',
  'settings_resection',
  'profile_volume',
  'cad_tool',
  'map_layout',
  'settings_general',
  'datetime',
  'ai_file_intake',
  'ai_advanced_tool',
  'single_save',
  'single_export',
  'single_pick_map',
  'single_ai_extract',
  'single_to_multi',
  'admin_dashboard'
];

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    _dump() { return Object.fromEntries(map.entries()); }
  };
}

function loadAuthSandbox({ localStorage, fetchImpl } = {}) {
  const ls = localStorage || createMemoryStorage();
  const win = {
    localStorage: ls,
    safeStorage: ls,
    crypto: webcrypto,
    TextEncoder,
    Uint8Array,
    Set,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Date,
    JSON,
    Promise,
    Error,
    parseInt,
    fetch: fetchImpl || undefined
  };
  win.window = win;
  win.globalThis = win;
  const src = fs.readFileSync(AUTH_PATH, 'utf8');
  vm.runInNewContext(src, win, { filename: 'src/core/auth_service.js' });
  return { auth: win.appAuth, ls, win };
}

function loadAnalyticsSandbox({ localStorage, sessionStorage, timezone, fetchImpl } = {}) {
  const ls = localStorage || createMemoryStorage();
  const ss = sessionStorage || createMemoryStorage();
  const mockIntl = {
    DateTimeFormat: () => ({
      resolvedOptions: () => ({ timeZone: timezone || 'Asia/Ho_Chi_Minh' })
    })
  };
  const timers = [];
  const win = {
    localStorage: ls,
    safeStorage: ls,
    sessionStorage: ss,
    Intl: mockIntl,
    document: {
      visibilityState: 'visible',
      addEventListener() {}
    },
    navigator: {},
    addEventListener() {},
    setInterval(fn, ms) {
      const t = { fn, ms, unref() {} };
      timers.push(t);
      return t;
    },
    clearInterval() {},
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Set,
    Promise,
    parseInt,
    fetch: fetchImpl || undefined
  };
  win.window = win;
  win.globalThis = win;
  const src = fs.readFileSync(ANALYTICS_PATH, 'utf8');
  vm.runInNewContext(src, win, { filename: 'src/core/analytics_service.js' });
  return { analytics: win.appAnalytics, ls, ss, win, timers };
}

test('M2 syntax: all JS modules compile cleanly with vm.Script', () => {
  for (const filePath of [AUTH_PATH, ANALYTICS_PATH, UI_PATH]) {
    const code = fs.readFileSync(filePath, 'utf8');
    assert.doesNotThrow(() => new vm.Script(code, { filename: path.basename(filePath) }),
      `${path.basename(filePath)} must parse with vm.Script`);
  }
});

test('auth_service: registerLocal hashes password with PBKDF2 and listLocalAccountsSafe omits secrets', async () => {
  const { auth, ls } = loadAuthSandbox();
  assert.equal(auth.ADMIN_EMAIL, 'dnpn.ttqt@gmail.com');

  const badEmail = await auth.registerLocal({ email: 'not-an-email', name: 'Test', password: 'password123' });
  assert.equal(badEmail.ok, false);
  assert.equal(badEmail.error, 'invalid_email');

  const shortPw = await auth.registerLocal({ email: 'a@example.com', name: 'A', password: '123' });
  assert.equal(shortPw.ok, false);
  assert.equal(shortPw.error, 'password_too_short');

  const reg1 = await auth.registerLocal({ email: 'Surveyor1@Example.com', name: 'Kỹ sư 1', password: 'samePassword!' });
  assert.equal(reg1.ok, true);
  assert.equal(reg1.user.email, 'surveyor1@example.com');
  assert.equal(reg1.user.provider, 'local');
  assert.equal(reg1.user.role, 'user');
  assert.equal(reg1.user.verified, false);
  assert.equal(auth.isAuthenticated(), true);

  const dup = await auth.registerLocal({ email: 'surveyor1@example.com', name: 'Dup', password: 'otherPassword' });
  assert.equal(dup.ok, false);
  assert.equal(dup.error, 'email_exists');

  const reg2 = await auth.registerLocal({ email: 'surveyor2@example.com', name: 'Kỹ sư 2', password: 'samePassword!' });
  assert.equal(reg2.ok, true);

  // Verify raw stored records never contain plaintext password and use distinct random 16-byte salts.
  const rawStored = ls.getItem('vn2k_auth_users');
  assert.ok(rawStored);
  assert.equal(rawStored.includes('samePassword!'), false, 'plaintext password must never be stored');

  const records = JSON.parse(rawStored);
  assert.equal(records.length, 2);
  assert.equal(records[0].iterations, 100000);
  assert.match(records[0].passwordSalt, /^[0-9a-f]{32}$/);
  assert.match(records[0].passwordHash, /^[0-9a-f]{64}$/);
  assert.notEqual(records[0].passwordSalt, records[1].passwordSalt, 'salts must be random per user');
  assert.notEqual(records[0].passwordHash, records[1].passwordHash, 'hashes must differ per salt');

  // Verify safe listing strips all hash/salt metadata.
  const safeList = auth.listLocalAccountsSafe();
  assert.equal(safeList.length, 2);
  for (const item of safeList) {
    assert.equal('passwordHash' in item, false);
    assert.equal('passwordSalt' in item, false);
    assert.equal('iterations' in item, false);
    assert.equal('password' in item, false);
    assert.ok(item.id && item.email && item.createdAt && item.lastLoginAt);
  }
});

test('auth_service: loginLocal verifies password and rejects invalid credentials', async () => {
  const { auth } = loadAuthSandbox();
  await auth.registerLocal({ email: 'user@vn2k.test', name: 'User', password: 'correct-horse-battery' });
  await auth.logout();
  assert.equal(auth.isAuthenticated(), false);

  const wrongPw = await auth.loginLocal({ email: 'user@vn2k.test', password: 'wrong-password' });
  assert.equal(wrongPw.ok, false);
  assert.equal(wrongPw.error, 'invalid_credentials');
  assert.equal(auth.isAuthenticated(), false);

  const missingUser = await auth.loginLocal({ email: 'nobody@vn2k.test', password: 'correct-horse-battery' });
  assert.equal(missingUser.ok, false);
  assert.equal(missingUser.error, 'invalid_credentials');

  const okLogin = await auth.loginLocal({ email: 'USER@vn2k.test', password: 'correct-horse-battery' });
  assert.equal(okLogin.ok, true);
  assert.equal(okLogin.user.email, 'user@vn2k.test');
  assert.equal(auth.isAuthenticated(), true);
});

test('auth_service: isAdmin strictly rejects local accounts and tampered sessions, allows only verified Google ADMIN_EMAIL', async () => {
  // 1. Local account using admin email MUST NOT be admin.
  const localCase = loadAuthSandbox();
  const regAdminEmail = await localCase.auth.registerLocal({
    email: 'dnpn.ttqt@gmail.com',
    name: 'Fake Local Admin',
    password: 'password123'
  });
  assert.equal(regAdminEmail.ok, true);
  assert.equal(localCase.auth.isAuthenticated(), true);
  assert.equal(localCase.auth.isAdmin(), false);
  assert.equal(localCase.auth.canUse('admin_dashboard'), false);

  // 2. Tampered localStorage session with provider:'local' + role:'admin' MUST NOT be admin.
  const tamperedLs = createMemoryStorage({
    vn2k_auth_session: JSON.stringify({
      id: 'fake1',
      email: 'dnpn.ttqt@gmail.com',
      name: 'Tampered',
      provider: 'local',
      role: 'admin',
      verified: true
    })
  });
  const tamperedCase = loadAuthSandbox({ localStorage: tamperedLs });
  await tamperedCase.auth.init();
  assert.equal(tamperedCase.auth.isAdmin(), false);

  // 3. Verified Google account with DIFFERENT email MUST NOT be admin.
  const otherGoogleCase = loadAuthSandbox({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          ok: true,
          user: {
            id: 'g_other',
            email: 'someone@gmail.com',
            name: 'Someone',
            picture: null,
            provider: 'google',
            role: 'admin',
            verified: true
          }
        };
      }
    })
  });
  const otherRes = await otherGoogleCase.auth.signInWithGoogle('dummy-token');
  assert.equal(otherRes.ok, true);
  assert.equal(otherGoogleCase.auth.isAdmin(), false, 'non-ADMIN_EMAIL must never be granted admin');

  // 4. Verified Google account with ADMIN_EMAIL and role:'admin' IS admin.
  const realAdminCase = loadAuthSandbox({
    fetchImpl: async (_url, opts) => {
      if (opts && opts.method === 'POST') {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              ok: true,
              user: {
                id: 'g_admin',
                email: 'dnpn.ttqt@gmail.com',
                name: 'VN2000 Admin',
                picture: 'https://example.com/pic.png',
                provider: 'google',
                role: 'admin',
                verified: true
              }
            };
          }
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            ok: true,
            googleConfigured: true,
            googleClientId: '123.apps.googleusercontent.com',
            persistenceMode: 'redis',
            authenticated: true,
            user: {
              id: 'g_admin',
              email: 'dnpn.ttqt@gmail.com',
              name: 'VN2000 Admin',
              picture: 'https://example.com/pic.png',
              provider: 'google',
              role: 'admin',
              verified: true
            }
          };
        }
      };
    }
  });
  await realAdminCase.auth.init();
  assert.equal(realAdminCase.auth.isAdmin(), true);
  assert.equal(realAdminCase.auth.canUse('admin_dashboard'), true);
});

test('auth_service: signInWithGoogle fails cleanly when not configured and init clears stale Google session', async () => {
  const unconfigured = loadAuthSandbox({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          ok: true,
          googleConfigured: false,
          googleClientId: null,
          persistenceMode: 'local',
          authenticated: false,
          user: null
        };
      }
    })
  });
  await unconfigured.auth.init();
  const res = await unconfigured.auth.signInWithGoogle();
  assert.equal(res.ok, false);
  assert.equal(res.error, 'google_not_configured');
  assert.equal(unconfigured.auth.isAuthenticated(), false);

  // Stale cached Google session must be cleared when server says authenticated: false.
  const staleLs = createMemoryStorage({
    vn2k_auth_session: JSON.stringify({
      id: 'g_old',
      email: 'dnpn.ttqt@gmail.com',
      name: 'Old Admin',
      provider: 'google',
      role: 'admin',
      verified: true
    })
  });
  const staleCase = loadAuthSandbox({
    localStorage: staleLs,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          ok: true,
          googleConfigured: true,
          googleClientId: 'abc.apps.googleusercontent.com',
          persistenceMode: 'local',
          authenticated: false,
          user: null
        };
      }
    })
  });
  await staleCase.auth.init();
  assert.equal(staleCase.auth.isAuthenticated(), false);
  assert.equal(staleCase.auth.isAdmin(), false);
  assert.equal(staleLs.getItem('vn2k_auth_session'), null);
});

test('auth_service: canUse enforces guest allowlist, authenticated access, and admin_dashboard gate', async () => {
  const { auth } = loadAuthSandbox();

  // Guest
  for (const key of GUEST_ALLOWLIST) {
    assert.equal(auth.canUse(key), true, `Guest should be allowed: ${key}`);
  }
  for (const key of GUEST_GATED) {
    assert.equal(auth.canUse(key), false, `Guest must be blocked: ${key}`);
  }

  // Authenticated regular user
  await auth.registerLocal({ email: 'member@vn2k.test', name: 'Member', password: 'password123' });
  for (const key of GUEST_ALLOWLIST) {
    assert.equal(auth.canUse(key), true, `User should be allowed: ${key}`);
  }
  for (const key of GUEST_GATED) {
    if (key === 'admin_dashboard') {
      assert.equal(auth.canUse(key), false, 'Regular user must be blocked from admin_dashboard');
    } else {
      assert.equal(auth.canUse(key), true, `User should be allowed: ${key}`);
    }
  }
});

test('auth_service: feature flags, announcement, and onChange listener work cleanly', async () => {
  const { auth } = loadAuthSandbox();
  const events = [];
  const unsub = auth.onChange((snap) => events.push(snap));

  const flags = auth.setFeatureFlags({ maintenanceMode: true, allowMiniCad: false });
  assert.equal(flags.maintenanceMode, true);
  assert.equal(flags.allowMiniCad, false);
  assert.equal(flags.guestSingleOnly, true);

  assert.equal(auth.setAnnouncement('  Bảo trì 22h  '), 'Bảo trì 22h');
  assert.equal(auth.getAnnouncement(), 'Bảo trì 22h');
  assert.equal(events.length, 2);

  unsub();
  auth.setAnnouncement('Sau khi hủy');
  assert.equal(events.length, 2, 'unsubscribed listener must not be called');
});

test('analytics_service: detectLocalRegion maps VN and OTHER accurately', () => {
  const vn1 = loadAnalyticsSandbox({ timezone: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual({ ...vn1.analytics.detectLocalRegion() }, {
    region: 'VN',
    timezone: 'Asia/Ho_Chi_Minh',
    label: 'Việt Nam'
  });

  const vn2 = loadAnalyticsSandbox({ timezone: 'Asia/Saigon' });
  assert.equal(vn2.analytics.detectLocalRegion().region, 'VN');

  const other = loadAnalyticsSandbox({ timezone: 'America/New_York' });
  assert.deepEqual({ ...other.analytics.detectLocalRegion() }, {
    region: 'OTHER',
    timezone: 'America/New_York',
    label: 'Quốc tế'
  });
});

test('analytics_service: zero fake numbers, real local visit increment, and honest server scope sync', async () => {
  const ls = createMemoryStorage();
  const ss1 = createMemoryStorage();
  const tab1 = loadAnalyticsSandbox({ localStorage: ls, sessionStorage: ss1, timezone: 'Asia/Ho_Chi_Minh' });
  const stats1 = await tab1.analytics.init();
  assert.equal(stats1.totalVisits, 1);
  assert.equal(stats1.activeUsers, 1);
  assert.equal(stats1.region, 'VN');
  assert.equal(stats1.scope, 'local');
  assert.equal(stats1.estimated, true);
  assert.equal(stats1.regions.VN, 1);
  assert.equal(stats1.regions.other, 0);

  // Re-init inside same tab must not inflate totalVisits.
  const stats1Again = await tab1.analytics.init();
  assert.equal(stats1Again.totalVisits, 1);

  // Second tab session increments visits to 2 and detects 2 active tabs via localStorage presence.
  const ss2 = createMemoryStorage();
  const tab2 = loadAnalyticsSandbox({ localStorage: ls, sessionStorage: ss2, timezone: 'UTC' });
  const stats2 = await tab2.analytics.init();
  assert.equal(stats2.totalVisits, 2);
  assert.equal(stats2.activeUsers, 2);
  assert.equal(stats2.region, 'OTHER');
  assert.equal(stats2.regions.VN, 1);
  assert.equal(stats2.regions.other, 1);

  // Server sync with scope: 'global' sets estimated: false honestly.
  const synced = loadAnalyticsSandbox({
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          ok: true,
          totalVisits: 42,
          activeUsers: 3,
          region: 'VN',
          countryCode: 'VN',
          regions: { VN: 35, other: 7, countries: { VN: 35, US: 7 } },
          scope: 'global'
        };
      }
    })
  });
  const serverStats = await synced.analytics.init();
  assert.equal(serverStats.totalVisits, 42);
  assert.equal(serverStats.activeUsers, 3);
  assert.equal(serverStats.scope, 'global');
  assert.equal(serverStats.estimated, false);
  assert.equal(serverStats.regions.VN, 35);
  assert.equal(serverStats.regions.other, 7);
});

test('auth_admin.css: balanced braces, body.field-mode parity, zero raw vh units', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  const openCount = (css.match(/\{/g) || []).length;
  const closeCount = (css.match(/\}/g) || []).length;
  assert.equal(openCount, closeCount, `Unbalanced braces: {=${openCount} vs }=${closeCount}`);
  assert.ok(openCount > 20, 'CSS should contain meaningful style rules');

  // No raw NNvh units (dvh/svh/lvh are allowed).
  const rawVhMatches = css.match(/\b\d+(?:\.\d+)?vh\b/g);
  assert.equal(rawVhMatches, null, `Found raw vh units: ${rawVhMatches}`);

  // Field mode high-contrast overrides.
  assert.match(css, /body\.field-mode\s+#visitorStatsBar/);
  assert.match(css, /body\.field-mode\s+#authModal/);
  assert.match(css, /body\.field-mode\s+\.auth-modal-dialog/);
  assert.match(css, /#ffdf00/i);

  // Required component selectors.
  for (const sel of [
    '#visitorStatsBar',
    '#authModal',
    '.auth-header-btn',
    '.admin-header-btn',
    '.guest-lock-card',
    '.guest-lock-badge',
    '#appAnnouncementBanner'
  ]) {
    assert.ok(css.includes(sel), `Missing selector in auth_admin.css: ${sel}`);
  }
});

test('auth_admin_ui.js: zero OS emojis, zero inline color/bg styles, conditional GIS loading', () => {
  const code = fs.readFileSync(UI_PATH, 'utf8');
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2B50}]/u;
  const emojiMatch = code.match(emojiRegex);
  assert.equal(emojiMatch, null, `Found forbidden OS emoji in auth_admin_ui.js: ${emojiMatch && emojiMatch[0]}`);

  const inlineColorStyle = /style\s*=\s*["'][^"']*(?:color|background)\s*:/i;
  assert.equal(inlineColorStyle.test(code), false, 'Found forbidden inline color/background style');

  assert.ok(code.includes('https://accounts.google.com/gsi/client'));
  assert.ok(code.includes('cfg.googleConfigured && cfg.googleClientId'));

  for (const method of [
    'init',
    'openModal',
    'closeModal',
    'promptUpgrade',
    'renderStatsBar',
    'syncHeaderControls',
    'renderAnnouncementBanner'
  ]) {
    assert.ok(code.includes(`${method}:`), `Missing window.appAuthUi.${method}`);
  }
});
