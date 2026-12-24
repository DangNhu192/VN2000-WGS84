'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const assistantJs = fs.readFileSync(path.join(ROOT, 'assistant.js'), 'utf8');
const assistantCss = fs.readFileSync(path.join(ROOT, 'ui-assistant.css'), 'utf8');
const AssistantCore = require(path.join(ROOT, 'assistant-core.js'));
const Geodesy = require(path.join(ROOT, 'geodesy.js'));

function createClassList() {
  const set = new Set();
  return {
    add: (...cls) => cls.forEach(c => c && set.add(c)),
    remove: (...cls) => cls.forEach(c => set.delete(c)),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return !!force;
    },
    contains: c => set.has(c),
    toArray: () => Array.from(set)
  };
}

function createElement(tag, id) {
  const attrs = {};
  const listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: id || '',
    className: '',
    classList: createClassList(),
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    children: [],
    parentNode: null,
    scrollTop: 0,
    scrollHeight: 0,
    dataset: {},
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'class') {
        this.className = String(v);
        String(v).split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c));
      }
    },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    dispatchEvent(evt) {
      (listeners[evt.type] || []).forEach(fn => fn(evt));
    },
    querySelector(sel) {
      if (sel === '.ai-acts') {
        if (!this._acts) {
          this._acts = createElement('div');
          this._acts.className = 'ai-acts';
        }
        return this._acts;
      }
      if (sel === '.ai-msg.is-thinking') return null;
      return null;
    },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() { this._focused = true; },
    click() { if (typeof this.onclick === 'function') this.onclick({ target: this }); }
  };
  return el;
}

function loadAssistantSandbox({ search = '', authState = 'guest', readyState = 'complete' } = {}) {
  const byId = new Map();
  const docListeners = {};
  const authListeners = [];
  const calls = {
    openModal: [],
    promptUpgrade: [],
    showScreen: [],
    openTransformCoordScreen: [],
    goToMenu: [],
    openCadMap: [],
    openProjectMap: [],
    openTransformMap: [],
    openAdmin: 0
  };

  let state = authState; // 'guest' | 'user' | 'admin'
  const headerBtn = createElement('button', 'btnHeaderAssistant');
  byId.set('btnHeaderAssistant', headerBtn);

  function registerPanelIds(panel) {
    const ids = [
      'aiCloseBtn', 'aiClearBtn', 'aiCfgBtn', 'aiCfg', 'aiSpeakBtn',
      'aiMiniOn', 'aiMiniTest', 'aiMiniStatus', 'aiLlmUrl', 'aiLlmFile',
      'aiLlmOff', 'aiLlmStatus', 'aiCloudOn', 'aiCloudUrl', 'aiCloudModel',
      'aiCloudKey', 'aiCloudSave', 'aiCloudTest', 'aiCloudStatus',
      'aiLog', 'aiSuggest', 'aiQuick', 'aiFileProgress', 'aiFileProgressLbl',
      'aiFileProgressFill', 'aiFileChip', 'aiFileChipInfo', 'aiFileChipWarn',
      'aiFileClear', 'aiDropOverlay', 'aiForm', 'aiAttachBtn', 'aiDataFile',
      'aiMic', 'aiText', 'aiSub'
    ];
    ids.forEach(id => {
      if (!byId.has(id)) byId.set(id, createElement('div', id));
    });
    byId.set('aiPanel', panel);
  }

  const body = createElement('body', 'body');
  const origAppend = body.appendChild.bind(body);
  body.appendChild = child => {
    origAppend(child);
    if (child && child.id === 'aiPanel') registerPanelIds(child);
    return child;
  };

  const document = {
    readyState,
    body,
    getElementById: id => byId.get(id) || null,
    createElement: tag => createElement(tag),
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    dispatchEvent(evt) {
      (docListeners[evt.type] || []).forEach(fn => fn(evt));
    }
  };

  const appAuth = {
    isAuthenticated: () => state === 'user' || state === 'admin',
    isAdmin: () => state === 'admin',
    canUse: key => {
      if (state === 'admin') return true;
      if (state === 'user') return key !== 'admin_dashboard';
      return ['ai_chat_entry', 'transform_single', 'settings_ktt', 'user_guide', 'about', 'donate', 'theme', 'help', 'identity', 'time', 'date', 'stop'].includes(key);
    },
    onChange: fn => {
      authListeners.push(fn);
      return () => {};
    },
    _setState(next) {
      state = next;
      authListeners.forEach(fn => fn());
    }
  };

  const windowObj = {
    document,
    location: { search },
    AssistantCore,
    AssistantDataset: [],
    appAuth,
    appAuthUi: {
      openModal: mode => calls.openModal.push(mode),
      promptUpgrade: label => calls.promptUpgrade.push(label)
    },
    appAdmin: {
      open: () => { calls.openAdmin++; }
    },
    matchMedia: () => ({ matches: false }),
    localStorage: {
      _m: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._m, k) ? this._m[k] : null; },
      setItem(k, v) { this._m[k] = String(v); }
    },
    speechSynthesis: null,
    URLSearchParams,
    navigator: {}
  };

  const sandbox = {
    window: windowObj,
    document,
    location: windowObj.location,
    localStorage: windowObj.localStorage,
    matchMedia: windowObj.matchMedia,
    URLSearchParams,
    navigator: windowObj.navigator,
    setTimeout: fn => { /* avoid async timer leaks in unit tests */ return 0; },
    clearTimeout: () => {},
    console,
    AppState: { currentScreen: 'menu', mapMode: '', kttDeg: 105, kttMin: 45, scaleFactor: 0.9999, provinceName: 'TP. Hồ Chí Minh', currentProject: 'demo.csv', projectsList: ['demo.csv'] },
    VN_PROVINCES: Geodesy.VN_PROVINCES,
    convertWgsToVn2k: Geodesy.convertWgsToVn2k,
    convertVn2kToWgs: Geodesy.convertVn2kToWgs,
    calculateDistanceAndAzimuth: Geodesy.calculateDistanceAndAzimuth,
    calculatePolygonAreaAndPerimeter: Geodesy.calculatePolygonAreaAndPerimeter,
    appNav: {
      showScreen: s => calls.showScreen.push(s),
      openTransformCoordScreen: tab => calls.openTransformCoordScreen.push(tab),
      goToMenu: () => calls.goToMenu.push('menu'),
      openCadMap: () => calls.openCadMap.push('cad'),
      openProjectMap: o => calls.openProjectMap.push(o),
      openTransformMap: o => calls.openTransformMap.push(o)
    },
    appData: {
      getPoints: () => [{ name: 'M1', x: 1191942.305, y: 603797.261 }],
      savePoints: () => {}
    },
    appCadTool: {
      savedShapes: []
    },
    appModal: {
      openUnifiedSettings: () => {}
    }
  };
  sandbox.globalThis = sandbox;
  windowObj.AppState = sandbox.AppState;

  vm.createContext(sandbox);
  vm.runInContext(assistantJs, sandbox, { filename: 'assistant.js' });

  const getBotMessages = () => {
    const log = byId.get('aiLog');
    if (!log) return [];
    return log.children.filter(c => c.className.includes('is-bot'));
  };

  return { sandbox, window: windowObj, document, byId, calls, appAuth, getBotMessages };
}

test('1. assistant.js parses cleanly with vm.Script', () => {
  assert.doesNotThrow(() => new vm.Script(assistantJs, { filename: 'assistant.js' }));
});

test('2. window.appAssistant exports landing methods and preserves all existing exports', () => {
  const { window } = loadAssistantSandbox({ search: '' });
  const api = window.appAssistant;
  assert.ok(api, 'window.appAssistant must be defined');
  const required = [
    'open', 'close', 'toggle',
    'openLanding', 'closeLanding', 'setLandingMode', 'isLanding',
    'send', 'selfTest', 'miniAi', 'llm', 'voice', 'cloud',
    'tools', 'session', 'getContextChips', 'fileIntake',
    'undoLastSave', 'getLastSave'
  ];
  for (const key of required) {
    assert.ok(key in api, `window.appAssistant must export "${key}"`);
  }
});

test('3. Auto-opens landing AI chat on boot when no ?screen= param is set, skips when ?screen= is present', () => {
  const noParam = loadAssistantSandbox({ search: '' });
  assert.equal(noParam.window.appAssistant.isLanding(), true, 'Must auto-open landing when URL has no ?screen=');
  assert.equal(noParam.document.body.classList.contains('ai-landing'), true);
  assert.equal(noParam.document.body.classList.contains('ai-open'), true);
  assert.equal(noParam.byId.get('aiPanel').hidden, false);
  assert.equal(noParam.byId.get('aiPanel').classList.contains('is-landing'), true);

  const deepLink = loadAssistantSandbox({ search: '?screen=transform' });
  assert.equal(deepLink.window.appAssistant.isLanding(), false, 'Must NOT auto-open landing when ?screen= deep link exists');
  assert.equal(deepLink.document.body.classList.contains('ai-landing'), false);
});

test('4. Escape key does NOT dismiss landing chat; closeLanding() exits cleanly to transform/menu', () => {
  const ctx = loadAssistantSandbox({ search: '', authState: 'guest' });
  assert.equal(ctx.window.appAssistant.isLanding(), true);

  ctx.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(ctx.window.appAssistant.isLanding(), true, 'Escape must NOT dismiss AI landing chat');
  assert.equal(ctx.byId.get('aiPanel').hidden, false);

  ctx.window.appAssistant.closeLanding('transform');
  assert.equal(ctx.window.appAssistant.isLanding(), false);
  assert.equal(ctx.byId.get('aiPanel').classList.contains('is-landing'), false);
  assert.equal(ctx.document.body.classList.contains('ai-landing'), false);
  assert.equal(ctx.byId.get('aiPanel').hidden, true);
  assert.deepEqual(ctx.calls.openTransformCoordScreen, ['single']);

  ctx.window.appAssistant.openLanding();
  ctx.window.appAssistant.closeLanding('menu');
  assert.equal(ctx.window.appAssistant.isLanding(), false);
  assert.deepEqual(ctx.calls.goToMenu, ['menu']);
});

test('5. getContextChips() is auth-aware for guest, authenticated user, and admin, and updates on auth change', () => {
  const ctx = loadAssistantSandbox({ search: '', authState: 'guest' });
  const guestChips = ctx.window.appAssistant.getContextChips();
  assert.ok(guestChips.includes('Chuyển đổi đơn điểm'));
  assert.ok(guestChips.includes('Đăng nhập Google / Tạo tài khoản'));
  assert.ok(guestChips.includes('WGS-84 → VN-2000'));
  assert.ok(guestChips.includes('VN-2000 → WGS-84'));
  assert.ok(!guestChips.includes('Quản trị Admin'));

  ctx.appAuth._setState('user');
  const userChips = ctx.window.appAssistant.getContextChips();
  assert.ok(userChips.includes('Mở Menu chức năng'));
  assert.ok(!userChips.includes('Quản trị Admin'));
  assert.ok(!userChips.includes('Đăng nhập Google / Tạo tài khoản'));

  ctx.appAuth._setState('admin');
  const adminChips = ctx.window.appAssistant.getContextChips();
  assert.ok(adminChips.includes('Quản trị Admin'));
  assert.ok(adminChips.includes('Mở Menu chức năng'));

  // Quick chip HTML updates automatically via onChange listener
  const quickHtml = ctx.byId.get('aiQuick').innerHTML;
  assert.ok(quickHtml.includes('Quản trị Admin'));
  assert.ok(quickHtml.includes('ai-chip is-admin'));
});

test('6. Guest gating blocks non-single-point AI tools & fileIntake, while allowing wgs2vn/vn2wgs/kttOf/help', async () => {
  const ctx = loadAssistantSandbox({ search: '', authState: 'guest' });

  // Allowed single-point conversions & help
  await ctx.window.appAssistant.send('10.7769 106.7009');
  let last = ctx.getBotMessages().at(-1);
  assert.ok(last.innerHTML.includes('VN-2000: X ='), 'Guest must be able to convert WGS-84 to VN-2000');

  await ctx.window.appAssistant.send('1191942.305 603797.261');
  last = ctx.getBotMessages().at(-1);
  assert.ok(last.innerHTML.includes('WGS-84:'), 'Guest must be able to convert VN-2000 to WGS-84');

  await ctx.window.appAssistant.send('KTT TP.HCM');
  last = ctx.getBotMessages().at(-1);
  assert.ok(last.innerHTML.includes('KTT'), 'Guest must be able to look up KTT');

  await ctx.window.appAssistant.send('giúp');
  last = ctx.getBotMessages().at(-1);
  assert.ok(last.innerHTML.includes('Tôi chạy ngay trên máy'), 'Guest must be able to ask help');

  // Gated tools MUST NOT execute and must show Vietnamese login message + login button
  const gatedCommands = [
    'mở bảng kê MiniCAD',
    'bật địa cầu 3D',
    'kiểm tra số liệu',
    'tìm mốc M1',
    'tối ưu lộ trình xe máy',
    'đổi nền địa hình',
    'bật GPS'
  ];
  for (const cmd of gatedCommands) {
    await ctx.window.appAssistant.send(cmd);
    last = ctx.getBotMessages().at(-1);
    assert.ok(
      last.innerHTML.includes('chỉ sử dụng được chuyển đổi tọa độ đơn điểm'),
      `Guest command "${cmd}" must be blocked with Vietnamese login message`
    );
    const acts = last.querySelector('.ai-acts');
    const loginBtn = acts.children.find(b => b.textContent === 'Đăng nhập Google / Tạo tài khoản');
    assert.ok(loginBtn, `Blocked reply for "${cmd}" must expose login action button`);
    if (cmd === 'bật GPS') {
      loginBtn.click();
      assert.ok(ctx.calls.openModal.includes('login'), 'Login button must open auth modal');
    }
  }
  assert.equal(ctx.calls.openCadMap.length, 0, 'Guest must NEVER trigger openCadMap');
  assert.equal(ctx.calls.openProjectMap.length, 0, 'Guest must NEVER trigger openProjectMap');

  // Gated fileIntake
  ctx.window.appAssistant.fileIntake.handleAttachedRun('lưu sổ đo', {
    ok: true,
    fileName: 'points.csv',
    format: 'csv',
    points: [{ name: 'P1', x: 1191942.3, y: 603797.2 }]
  });
  last = ctx.getBotMessages().at(-1);
  assert.ok(last.innerHTML.includes('chỉ sử dụng được chuyển đổi tọa độ đơn điểm'), 'Guest fileIntake must be blocked');
});

test('7. ui-assistant.css defines landing mode, Field Mode overrides, balanced braces, --sy-* tokens, and no raw vh in landing rules', () => {
  const opens = (assistantCss.match(/\{/g) || []).length;
  const closes = (assistantCss.match(/\}/g) || []).length;
  assert.equal(opens, closes, `ui-assistant.css braces must be balanced (${opens} vs ${closes})`);

  const marker = '/* ---------- M3: Immediate Fullscreen AI Chat Landing Mode ---------- */';
  const idx = assistantCss.indexOf(marker);
  assert.ok(idx >= 0, 'Missing M3 landing CSS section');
  const landingCss = assistantCss.slice(idx);

  assert.ok(landingCss.includes('.ai-panel.is-landing'));
  assert.ok(landingCss.includes('body.ai-landing'));
  assert.ok(landingCss.includes('body.field-mode .ai-panel.is-landing'));
  assert.ok(landingCss.includes('body.field-mode .ai-chip.is-primary'));
  assert.ok(landingCss.includes('body.field-mode .ai-chip.is-auth'));
  assert.ok(landingCss.includes('body.field-mode .ai-chip.is-admin'));
  assert.ok(landingCss.includes('#ffdf00'), 'Field mode must use high-contrast #ffdf00');
  assert.ok(landingCss.includes('#000'), 'Field mode must use #000 background');
  assert.ok(landingCss.includes('--sy-header-h'));
  assert.ok(landingCss.includes('--sy-glass-strong'));
  assert.ok(landingCss.includes('100dvh'), 'Landing rules must use dvh units');
  assert.equal(/\d+vh\b/.test(landingCss), false, 'Landing CSS must NOT contain raw NNvh units');
});
