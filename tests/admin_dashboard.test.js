'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const JS_PATH = path.join(ROOT, 'src/ui/admin_dashboard.js');
const CSS_PATH = path.join(ROOT, 'src/ui/admin_dashboard.css');

const jsSource = fs.readFileSync(JS_PATH, 'utf8');
const cssSource = fs.readFileSync(CSS_PATH, 'utf8');

function createClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c)
  };
}

function createFakeElement(tag) {
  const attrs = Object.create(null);
  const listeners = Object.create(null);
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    innerHTML: '',
    value: '',
    checked: false,
    children: [],
    classList: createClassList(),
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    dispatchEvent(ev) {
      const list = listeners[ev.type] || [];
      for (const fn of list) fn(ev);
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el });
    },
    querySelector() { return null; }
  };
  return el;
}

function createSandbox(overrides = {}) {
  const body = createFakeElement('body');
  const elementsById = Object.create(null);
  const docListeners = Object.create(null);

  const document = {
    body,
    createElement(tag) {
      const el = createFakeElement(tag);
      return el;
    },
    getElementById(id) {
      if (elementsById[id]) return elementsById[id];
      for (const child of body.children) {
        if (child.id === id) return child;
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    _fire(type, ev) {
      const list = docListeners[type] || [];
      for (const fn of list) fn(ev);
    },
    _register(id, el) {
      elementsById[id] = el;
    }
  };

  // Capture dynamically appended elements into elementsById for quick lookup
  const origAppend = body.appendChild.bind(body);
  body.appendChild = (child) => {
    if (child && child.id) elementsById[child.id] = child;
    return origAppend(child);
  };

  const sandbox = {
    window: null,
    document,
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Promise,
    Number,
    String,
    Array,
    Object,
    Blob: function FakeBlob(parts, opts) { this.parts = parts; this.opts = opts; },
    URL: {
      createObjectURL: () => 'blob:fake-report',
      revokeObjectURL: () => {}
    },
    ...overrides
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(jsSource, sandbox, { filename: 'src/ui/admin_dashboard.js' });
  return { sandbox, document, body };
}

test('admin_dashboard.js parses cleanly with vm.Script', () => {
  assert.doesNotThrow(() => new vm.Script(jsSource, { filename: 'src/ui/admin_dashboard.js' }));
});

test('window.appAdmin exposes required public API', () => {
  const { sandbox } = createSandbox();
  assert.ok(sandbox.appAdmin, 'window.appAdmin must exist');
  for (const fnName of ['open', 'close', 'isOpen', 'refresh', 'exportReportJson']) {
    assert.strictEqual(typeof sandbox.appAdmin[fnName], 'function', `Missing method ${fnName}`);
  }
  assert.strictEqual(sandbox.appAdmin.isOpen(), false);
});

test('strict unauthorized gate blocks guests and never renders dashboard data', async () => {
  let modalMode = null;
  const { sandbox, document } = createSandbox({
    appAuthUi: {
      openModal(mode) { modalMode = mode; }
    }
  });

  sandbox.appAdmin.open();
  const container = document.getElementById('screen-admin');
  assert.ok(container, '#screen-admin must be mounted on document.body');
  assert.strictEqual(sandbox.appAdmin.isOpen(), true);
  assert.ok(container.innerHTML.includes('Khu vực quản trị bị giới hạn'));
  assert.ok(container.innerHTML.includes('dnpn.ttqt@gmail.com'));
  assert.ok(!container.innerHTML.includes('adm-kpi-grid'), 'Must NOT render KPI grid to guest');
  assert.ok(!container.innerHTML.includes('adm-flags-list'), 'Must NOT render feature flags to guest');

  // Trigger Google Sign-In button action on gate
  container.dispatchEvent({
    type: 'click',
    target: {
      closest(sel) {
        if (sel === '[data-adm-action]') {
          return { getAttribute: () => 'google-signin' };
        }
        return null;
      }
    }
  });
  assert.strictEqual(modalMode, 'google');

  // Forbidden refresh & export
  const refreshRes = await sandbox.appAdmin.refresh();
  assert.strictEqual(refreshRes.ok, false);
  assert.strictEqual(refreshRes.error, 'forbidden');
  assert.strictEqual(sandbox.appAdmin.exportReportJson(), null);
});

test('strict gate blocks local non-Google account even with admin email', () => {
  const { sandbox, document } = createSandbox({
    appAuth: {
      ADMIN_EMAIL: 'dnpn.ttqt@gmail.com',
      isAdmin: () => false,
      getUser: () => ({
        email: 'dnpn.ttqt@gmail.com',
        provider: 'local',
        verified: false,
        role: 'user'
      })
    }
  });

  sandbox.appAdmin.open();
  const container = document.getElementById('screen-admin');
  assert.ok(container.innerHTML.includes('Khu vực quản trị bị giới hạn'));
  assert.ok(container.innerHTML.includes('Tài khoản cục bộ'));
  assert.ok(!container.innerHTML.includes('adm-kpi-grid'));
});

test('authorized admin renders KPIs, inline SVG charts, flags, health, and safe accounts', async () => {
  const savedCalls = [];
  let flagsSynced = null;
  let bannerSynced = null;
  let authChangeCb = null;

  const mockOverview = {
    ok: true,
    scope: 'global',
    stats: {
      totalVisits: 1250,
      activeUsers: 18,
      regions: {
        VN: 1000,
        other: 250,
        countries: { VN: 1000, US: 150, JP: 100 }
      }
    },
    dailyTrend: [
      { date: '2026-12-20', visits: 120 },
      { date: '2026-12-21', visits: 185 },
      { date: '2026-12-22', visits: 240 }
    ],
    flags: {
      guestSingleOnly: true,
      allowAiFileIntake: true,
      allowProjectMap: true,
      allowMiniCad: false,
      maintenanceMode: false
    },
    announcement: 'Bảo trì nhẹ lúc 23:00',
    config: {
      version: '2.9.0',
      adminEmail: 'dnpn.ttqt@gmail.com',
      googleConfigured: true,
      redisConfigured: true,
      aiConfigured: true
    }
  };

  let isAdminFlag = true;
  const { sandbox, document } = createSandbox({
    appAuth: {
      ADMIN_EMAIL: 'dnpn.ttqt@gmail.com',
      isAdmin: () => isAdminFlag,
      getUser: () => ({ email: 'dnpn.ttqt@gmail.com', provider: 'google', verified: true, role: 'admin' }),
      getServerConfig: () => ({ googleConfigured: true, persistenceMode: 'redis' }),
      getFeatureFlags: () => mockOverview.flags,
      getAnnouncement: () => mockOverview.announcement,
      setFeatureFlags: (f) => { flagsSynced = f; },
      setAnnouncement: (a) => { bannerSynced = a; },
      onChange: (cb) => { authChangeCb = cb; return () => {}; },
      listLocalAccountsSafe: () => ([
        {
          id: 'u1',
          email: 'ky_su@example.com',
          name: 'Kỹ sư A',
          provider: 'local',
          role: 'user',
          createdAt: '2026-12-01T08:00:00Z',
          lastLoginAt: '2026-12-22T09:30:00Z',
          passwordHash: 'SECRET_HASH_MUST_NOT_APPEAR',
          salt: 'SECRET_SALT_MUST_NOT_APPEAR'
        }
      ])
    },
    fetch: async (url, opts) => {
      if (opts && opts.method === 'POST') {
        savedCalls.push({ url, body: JSON.parse(opts.body) });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            flags: JSON.parse(opts.body).flags,
            announcement: JSON.parse(opts.body).announcement
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => mockOverview
      };
    }
  });

  sandbox.appAdmin.open();
  await sandbox.appAdmin.refresh();

  const container = document.getElementById('screen-admin');
  const html = container.innerHTML;

  // KPIs
  assert.ok(html.includes('Tổng lượt truy cập'));
  assert.ok(html.includes('1.250') || html.includes('1,250'));
  assert.ok(html.includes('18'));
  assert.ok(html.includes('80%'));
  assert.ok(html.includes('20%'));
  assert.ok(html.includes('Global'));

  // Inline SVG charts
  assert.ok(html.includes('class="adm-chart-svg"'));
  assert.ok(html.includes('class="adm-donut-svg"'));
  assert.ok(html.includes('VN (Việt Nam)'));
  assert.ok(html.includes('US'));
  assert.ok(html.includes('JP'));

  // Feature flags
  for (const key of ['guestSingleOnly', 'allowAiFileIntake', 'allowProjectMap', 'allowMiniCad', 'maintenanceMode']) {
    assert.ok(html.includes(`data-adm-flag="${key}"`), `Missing toggle for ${key}`);
  }

  // Integration health
  assert.ok(html.includes('/api/ai'));
  assert.ok(html.includes('GOOGLE_CLIENT_ID'));
  assert.ok(html.includes('Upstash Redis'));
  assert.ok(html.includes('vn2000-pro-v2.9.0'));

  // Accounts table (no secret hashes/salts)
  assert.ok(html.includes('ky_su@example.com'));
  assert.ok(!html.includes('SECRET_HASH_MUST_NOT_APPEAR'));
  assert.ok(!html.includes('SECRET_SALT_MUST_NOT_APPEAR'));

  // JSON Export
  const report = sandbox.appAdmin.exportReportJson();
  assert.ok(report);
  assert.strictEqual(report.scope, 'global');
  assert.strictEqual(report.stats.totalVisits, 1250);
  assert.strictEqual(report.accounts.length, 1);
  assert.strictEqual(report.accounts[0].passwordHash, undefined);
  assert.strictEqual(report.accounts[0].salt, undefined);

  // Save settings POSTs to /api/admin and syncs appAuth
  const bannerInput = { value: 'Thông báo mới' };
  document._register('admAnnouncementInput', bannerInput);
  container.querySelector = (sel) => {
    if (sel.includes('maintenanceMode')) return { checked: true };
    return { checked: false };
  };
  container.dispatchEvent({
    type: 'click',
    target: { closest: (s) => (s === '[data-adm-action]' ? { getAttribute: () => 'save-settings' } : null) }
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(savedCalls.length, 1);
  assert.strictEqual(savedCalls[0].url, '/api/admin');
  assert.strictEqual(savedCalls[0].body.action, 'update_settings');
  assert.strictEqual(savedCalls[0].body.announcement, 'Thông báo mới');
  assert.strictEqual(savedCalls[0].body.flags.maintenanceMode, true);
  assert.strictEqual(flagsSynced.maintenanceMode, true);
  assert.strictEqual(bannerSynced, 'Thông báo mới');

  // Auth sign-out revokes dashboard immediately
  isAdminFlag = false;
  assert.ok(typeof authChangeCb === 'function');
  authChangeCb();
  assert.ok(container.innerHTML.includes('Khu vực quản trị bị giới hạn'));
  assert.ok(!container.innerHTML.includes('adm-kpi-grid'));

  // Close
  sandbox.appAdmin.close();
  assert.strictEqual(sandbox.appAdmin.isOpen(), false);
  assert.strictEqual(container.hidden, true);
});

test('XSS payloads in accounts, announcement, and country codes are escaped', async () => {
  const xssName = '<script>alert("xss")</script>';
  const xssBanner = '" onmouseover="alert(1)';
  const { sandbox, document } = createSandbox({
    appAuth: {
      ADMIN_EMAIL: 'dnpn.ttqt@gmail.com',
      isAdmin: () => true,
      getAnnouncement: () => xssBanner,
      listLocalAccountsSafe: () => ([
        { id: '1', email: 'a@b.com', name: xssName, provider: 'local', role: 'user' }
      ])
    },
    appAnalytics: {
      getStats: () => ({
        totalVisits: 5,
        activeUsers: 1,
        scope: 'local',
        regions: { VN: 5, other: 0, countries: { '<img src=x>': 5 } },
        dailyTrend: [{ date: '2026-12-22', visits: 5 }]
      })
    }
  });

  sandbox.appAdmin.open();
  await sandbox.appAdmin.refresh();
  const html = document.getElementById('screen-admin').innerHTML;

  assert.ok(!html.includes('<script>alert("xss")</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(!html.includes('" onmouseover="alert(1)'));
  assert.ok(html.includes('&quot; onmouseover=&quot;alert(1)'));
  assert.ok(!html.includes('<img src=x>'));
  assert.ok(html.includes('&lt;IMG SRC=X&gt;'));
});

test('static hygiene: zero OS emojis, zero inline color/background styles, zero external CDNs', () => {
  const emojiRe = /\p{Extended_Pictographic}/u;
  assert.strictEqual(emojiRe.test(jsSource), false, 'admin_dashboard.js must contain zero OS emojis');
  assert.strictEqual(emojiRe.test(cssSource), false, 'admin_dashboard.css must contain zero OS emojis');

  assert.strictEqual(/style\s*=\s*["'][^"']*(color|background)/i.test(jsSource), false, 'No inline color/background style attributes');
  assert.strictEqual(/https?:\/\/(cdn|unpkg|jsdelivr|cdnjs)/i.test(jsSource), false, 'Zero external CDN dependencies');
});

test('CSS quality: balanced braces, --sy-* tokens, field-mode parity, no raw vh units', () => {
  const opens = (cssSource.match(/{/g) || []).length;
  const closes = (cssSource.match(/}/g) || []).length;
  assert.strictEqual(opens, closes, `Unbalanced CSS braces: ${opens} open vs ${closes} close`);

  assert.ok(cssSource.includes('--sy-'), 'Must use --sy-* Sylva tokens');
  assert.ok(cssSource.includes('body.field-mode'), 'Must include body.field-mode overrides');
  assert.ok(cssSource.includes('#ffdf00'), 'Field mode must use high-contrast #ffdf00');
  assert.ok(cssSource.includes('#000000') || cssSource.includes('#000'), 'Field mode must use #000 background');
  assert.ok(cssSource.includes('tabular-nums'), 'Must use tabular-nums');
  assert.ok(cssSource.includes(':focus-visible'), 'Must include :focus-visible styling');
  assert.strictEqual(/\b\d+(\.\d+)?vh\b/i.test(cssSource), false, 'Must NOT use raw NNvh units');
});
