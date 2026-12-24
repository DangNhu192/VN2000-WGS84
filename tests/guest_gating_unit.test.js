const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const appShellJs = fs.readFileSync(path.join(ROOT, 'app-shell.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const feat = JSON.parse(fs.readFileSync(path.join(ROOT, 'feature_list.json'), 'utf8'));

test('1. All 6 new JS/CSS assets wired in index.html (?v=2.9.1) before assistant.js and precached in sw.js', () => {
  const cssAssets = [
    'src/ui/auth_admin.css',
    'src/ui/admin_dashboard.css'
  ];
  const jsAssets = [
    'src/core/auth_service.js',
    'src/core/analytics_service.js',
    'src/ui/auth_admin_ui.js',
    'src/ui/admin_dashboard.js'
  ];
  const assistantCssIdx = html.indexOf('href="ui-assistant.css?v=2.9.1"');
  const assistantJsIdx = html.indexOf('src="assistant.js?v=2.9.1"');
  assert.ok(assistantCssIdx > -1, 'ui-assistant.css?v=2.9.1 must exist in index.html');
  assert.ok(assistantJsIdx > -1, 'assistant.js?v=2.9.1 must exist in index.html');

  for (const rel of cssAssets) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} must exist on disk`);
    const tagIdx = html.indexOf(`href="${rel}?v=2.9.1"`);
    assert.ok(tagIdx > assistantCssIdx, `${rel}?v=2.9.1 must be linked after ui-assistant.css?v=2.9.1`);
    assert.ok(swJs.includes(`'./${rel}'`), `${rel} must be precached in sw.js ASSETS_TO_CACHE`);
  }
  for (const rel of jsAssets) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} must exist on disk`);
    const tagIdx = html.indexOf(`src="${rel}?v=2.9.1"`);
    assert.ok(tagIdx > -1 && tagIdx < assistantJsIdx, `${rel}?v=2.9.1 must load before assistant.js?v=2.9.1`);
    assert.ok(swJs.includes(`'./${rel}'`), `${rel} must be precached in sw.js ASSETS_TO_CACHE`);
  }
});

test('2. Version sync 2.9.1 across package.json, feature_list.json, sw.js, index.html', () => {
  assert.equal(pkg.version, '2.9.1');
  assert.equal(feat.version, '2.9.1');
  assert.equal(feat.active_feature, 'F-034');
  assert.ok(feat.features.some(f => f.id === 'F-033'), 'feature_list.json must contain F-033');
  assert.ok(feat.features.some(f => f.id === 'F-034'), 'feature_list.json must contain F-034');
  assert.match(swJs, /CACHE_NAME\s*=\s*['"]vn2000-pro-v2\.9\.1['"]/);
  assert.ok(!html.includes('?v=2.9.0'), 'No stale ?v=2.9.0 query strings allowed in index.html');
  assert.ok(html.includes('v2.9.1 Pro'), '#screen-about must show v2.9.1 Pro');
  assert.ok(html.includes('PRO v2.9.1'), 'Settings welcome badge must show PRO v2.9.1');
});

test('3. canUseFeature / guardFeature behavior and central routing gating', () => {
  const helperStart = appJs.indexOf('function canUseFeature(key)');
  const helperEnd = appJs.indexOf('// ================= 3. ĐIỀU HƯỚNG MÀN HÌNH');
  assert.ok(helperStart > -1 && helperEnd > helperStart, 'canUseFeature/guardFeature helpers must exist before appNav');
  const helperSrc = appJs.slice(helperStart, helperEnd);

  const prompts = [];
  const toasts = [];
  const guestCtx = {
    window: {
      appAuth: { canUse: (k) => ['transform_single', 'about', 'settings_ktt'].includes(k) },
      appAuthUi: { promptUpgrade: (label) => prompts.push(label) }
    },
    showToast: (msg) => toasts.push(msg)
  };
  vm.createContext(guestCtx);
  vm.runInContext(helperSrc, guestCtx);

  assert.equal(guestCtx.canUseFeature('transform_single'), true);
  assert.equal(guestCtx.canUseFeature('map'), false);
  assert.equal(guestCtx.guardFeature('map', 'Bản đồ dự án'), false);
  assert.deepEqual(prompts, ['Bản đồ dự án']);
  assert.equal(guestCtx.guardFeature('transform_single', 'Đơn điểm'), true);

  // Check toast fallback when appAuthUi is absent
  const fallbackCtx = {
    window: { appAuth: { canUse: () => false } },
    showToast: (msg) => toasts.push(msg)
  };
  vm.createContext(fallbackCtx);
  vm.runInContext(helperSrc, fallbackCtx);
  assert.equal(fallbackCtx.guardFeature('cad_tool', 'MiniCAD'), false);
  assert.ok(toasts.some(t => t.includes('MiniCAD')));

  // Verify central routing funnels enforce gating
  const navStart = appJs.indexOf('navigateTo(action, param)');
  const navEnd = appJs.indexOf('toggleTreeFolder(folderId)');
  const navBody = appJs.slice(navStart, navEnd);
  for (const gated of [
    'batch_import', 'rezone', 'transform_map', 'map', 'stakeout', 'camera',
    'settings_rtk', 'routing', 'datamgmt', 'export_modal', 'settings_storage',
    'geodesy', 'settings_resection', 'profile_volume', 'cad_tool', 'map_layout',
    'settings_general', 'datetime'
  ]) {
    assert.ok(navBody.includes(`${gated}:`), `navigateTo NAV_GATES must gate '${gated}'`);
  }
  assert.ok(navBody.includes("if (action === 'admin')"), 'navigateTo must handle admin route');
  assert.ok(navBody.includes('window.appAdmin.open()'), 'navigateTo admin route must open window.appAdmin');
  assert.ok(navBody.includes('guardFeature(gate[0], gate[1])'), 'navigateTo must call guardFeature');

  // Verify showScreen gates non-public screens
  const showStart = appJs.indexOf('showScreen(screenName)');
  const showEnd = appJs.indexOf('AppState.prevScreen = AppState.currentScreen;');
  const showBody = appJs.slice(showStart, showEnd);
  for (const scr of ["'transform-map'", 'gps', 'stakeout', 'camera', 'datamgmt', 'geodesy', 'profile', 'routing']) {
    assert.ok(showBody.includes(`${scr}:`), `showScreen SCREEN_GATES must gate ${scr}`);
  }
  assert.ok(showBody.includes('guardFeature(screenGate[0], screenGate[1])'));

  // Verify switchTransformSubTab gates multi, rezone, livemap while allowing single
  const tabStart = appJs.indexOf('switchTransformSubTab(tab)');
  const tabEnd = appJs.indexOf('openPickMultiOnMap()');
  const tabBody = appJs.slice(tabStart, tabEnd);
  assert.match(tabBody, /tab === 'multi' && !guardFeature\('transform_multi'/);
  assert.match(tabBody, /tab === 'rezone' && !guardFeature\('rezone'/);
  assert.match(tabBody, /tab === 'livemap' && !guardFeature\('transform_map'/);
});

test('4. Adjacent actions inside #panelTransSingle are gated via guardFeature', () => {
  const expected = [
    ['openPickOnMap()', 'single_pick_map'],
    ['runSingleAiExtract(rawOverride)', 'single_ai_extract'],
    ['sendSingleToMulti()', 'single_to_multi'],
    ['savePointToCsv()', 'single_save'],
    ['viewConvertedOnMap()', 'transform_map'],
    ['openExportSingleModal()', 'single_export'],
    ['saveConvertedToProject(direct = false)', 'single_save'],
    ['openFullConvertedMap()', 'transform_map']
  ];
  for (const [sig, key] of expected) {
    const idx = appJs.indexOf(sig);
    assert.ok(idx > -1, `Method signature '${sig}' must exist in app.js`);
    const snippet = appJs.slice(idx, idx + 200);
    assert.ok(
      snippet.includes(`guardFeature('${key}'`),
      `Method '${sig}' must call guardFeature('${key}', ...) near its start`
    );
  }
});

test('5. ?screen=admin deep link calls window.appAdmin.open() and auth services initialize safely', () => {
  const bootStart = appJs.indexOf("window.addEventListener('DOMContentLoaded'");
  const bootEnd = appJs.indexOf('const appI18n = {');
  const bootBody = appJs.slice(bootStart, bootEnd);
  assert.ok(bootBody.includes('window.appAuth.init()'), 'DOMContentLoaded must init window.appAuth');
  assert.ok(bootBody.includes('window.appAnalytics.init()'), 'DOMContentLoaded must init window.appAnalytics');
  assert.ok(bootBody.includes('window.appAuthUi.init()'), 'DOMContentLoaded must init window.appAuthUi');
  assert.ok(bootBody.includes("classList.toggle('is-guest'"), 'DOMContentLoaded must toggle body.is-guest');
  assert.ok(bootBody.includes("if (targetScreen === 'admin')"), 'DOMContentLoaded must handle ?screen=admin');
  assert.ok(bootBody.includes('window.appAdmin.open()'), '?screen=admin must call window.appAdmin.open()');
});

test('6. sw.js preserves /api/* and dynamic host bypass rules and SKIP_WAITING safety', () => {
  assert.ok(swJs.includes("url.pathname.startsWith('/api/')"), 'sw.js must bypass /api/* requests');
  assert.ok(swJs.includes('DYNAMIC_BYPASS_HOSTS'), 'sw.js must preserve DYNAMIC_BYPASS_HOSTS');
  assert.ok(swJs.includes('accounts.google.com'), 'sw.js must bypass accounts.google.com');
  assert.ok(swJs.includes('oauth2.googleapis.com'), 'sw.js must bypass oauth2.googleapis.com');
  assert.ok(swJs.includes("event.data === 'SKIP_WAITING'"), 'sw.js must wait for SKIP_WAITING');
});

test('7. app-shell.js marks gated items with .is-guest-locked without changing 25 ITEM_META entries', () => {
  const AppShell = require(path.join(ROOT, 'app-shell.js'));
  assert.equal(Object.keys(AppShell.ITEM_META).length, 25, 'ITEM_META must remain exactly 25 items');
  assert.ok(appShellJs.includes('is-guest-locked'), 'app-shell.js must apply .is-guest-locked class in guest mode');
  assert.ok(appShellJs.includes('function markScreen()'), 'app-shell.js must preserve markScreen()');
});
