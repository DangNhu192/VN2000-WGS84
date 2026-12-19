const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const feat = JSON.parse(fs.readFileSync(path.join(ROOT, 'feature_list.json'), 'utf8'));
const mapLayoutCss = fs.readFileSync(path.join(ROOT, 'src/ui/map_layout.css'), 'utf8');
const earthGlassCss = fs.readFileSync(path.join(ROOT, 'src/ui/earth_glass.css'), 'utf8');
const AssistantCore = require(path.join(ROOT, 'assistant-core.js'));
const assistantJs = fs.readFileSync(path.join(ROOT, 'assistant.js'), 'utf8');

test('1. Version sync v2.8.74 across sw.js, index.html, package.json, feature_list.json', () => {
  const expected = '2.8.74';
  assert.equal(pkg.version, expected, 'package.json version must be 2.8.74');
  assert.equal(feat.version, expected, 'feature_list.json version must be 2.8.74');
  assert.match(swJs, /CACHE_NAME\s*=\s*['"]vn2000-pro-v2\.8\.74['"]/, 'sw.js CACHE_NAME must match v2.8.74');
  assert.ok(html.includes('style.css?v=2.8.74'), 'index.html style.css must use ?v=2.8.74');
  assert.ok(html.includes('app.js?v=2.8.74'), 'index.html app.js must use ?v=2.8.74');
  assert.ok(html.includes('src/core/earth_3d.js?v=2.8.74'), 'index.html earth_3d.js must use ?v=2.8.74');
  assert.ok(html.includes('src/core/map_layout.js?v=2.8.74'), 'index.html map_layout.js must use ?v=2.8.74');
  assert.ok(html.includes('src/ai/vn2000_mini_ai.js?v=2.8.74'), 'index.html vn2000_mini_ai.js must use ?v=2.8.74');
  assert.ok(!html.includes('?v=2.8.73'), 'No stale ?v=2.8.73 query strings should remain in index.html');
});

test('2. A11y 100%: zero unlabelled visible form controls & zero duplicate IDs in index.html', () => {
  // Check duplicate IDs
  const idRe = /\bid="([^"]+)"/g;
  const seen = new Set();
  const dups = [];
  let m;
  while ((m = idRe.exec(html))) {
    if (seen.has(m[1])) dups.push(m[1]);
    seen.add(m[1]);
  }
  assert.deepEqual(dups, [], `Duplicate DOM IDs found: ${dups.join(', ')}`);

  // Check all 28 previously flagged inputs/selects now carry explicit aria-label
  const requiredAriaIds = [
    'txtCamStampHeader', 'chkCamStampMarkProj', 'txtCamStampMark', 'txtCamStampProject',
    'chkCamStampVn2000', 'txtCamStampX', 'txtCamStampY', 'txtCamStampKtt',
    'chkCamStampWgs84', 'txtCamStampLat', 'txtCamStampLng', 'chkCamStampFieldLine',
    'chkCamStampAcc', 'txtCamStampAcc', 'chkCamStampHeading', 'txtCamStampHeading',
    'txtCamStampMiddle', 'chkCamStampTime', 'txtCamStampTime', 'chkCamStampUseFieldOnUpload',
    'chkCamStampAddress', 'txtCamStampAddress', 'chkGallerySelectAll',
    'wkThresholdSlider', 'wkRadiusSlider', 'wkGridStepSelect',
    'cadExportSummaryTables', 'selExportSummaryTables'
  ];
  for (const id of new Set(requiredAriaIds)) {
    const tagMatch = html.match(new RegExp(`<[^>]+\\bid="${id}"[^>]*>`));
    assert.ok(tagMatch, `Element #${id} must exist in index.html`);
    assert.match(tagMatch[0], /\baria-label="[^"]+"/, `Element #${id} must have a non-empty aria-label`);
  }
});

test('3. CSS Safe-Area & Typography compliance in map_layout.css and earth_glass.css', () => {
  assert.ok(!/\b\d+vh\b/.test(mapLayoutCss), 'map_layout.css must not use raw NNvh units (use --ui-avail-h)');
  assert.ok(!/\b\d+vh\b/.test(earthGlassCss), 'earth_glass.css must not use raw NNvh units');
  assert.ok(mapLayoutCss.includes('var(--ui-avail-h'), 'map_layout.css mobile sheet must use var(--ui-avail-h)');
  // Sidebar tab and badge font sizes >= 11px
  assert.match(mapLayoutCss, /\.cad-ml-tab\s*\{[^}]*font-size:\s*11px/, '.cad-ml-tab font-size must be >= 11px');
  assert.match(mapLayoutCss, /\.cad-ml-badge\s*\{[^}]*font-size:\s*11px/, '.cad-ml-badge font-size must be >= 11px');
});

test('4. AI Assistant supports Earth 3D, Wayback Historical Imagery, Orbit Tour 360°, and MiniCAD Map Layout GIS', () => {
  const ctx = { provinces: [] };
  const cases = [
    ['bật địa cầu 3D', 'earthView', { action: 'enter3d' }],
    ['mở google earth', 'earthView', { action: 'enter3d' }],
    ['tắt địa cầu 3D', 'earthView', { action: 'exit3d' }],
    ['quay về bản đồ 2D', 'earthView', { action: 'exit3d' }],
    ['bay xoay 360', 'earthView', { action: 'orbit' }],
    ['mở ảnh vệ tinh lịch sử', 'earthView', { action: 'wayback_on' }],
    ['tắt ảnh vệ tinh lịch sử', 'earthView', { action: 'wayback_off' }],
    ['mở trình bày bản đồ', 'cadAction', { action: 'layout' }],
    ['map layout', 'cadAction', { action: 'layout' }]
  ];
  for (const [q, expectedIntent, expectedArgs] of cases) {
    const r = AssistantCore.route(q, ctx);
    assert.equal(r.intent, expectedIntent, `Query "${q}" should route to ${expectedIntent}, got ${r.intent}`);
    assert.deepEqual(r.args, expectedArgs, `Query "${q}" args mismatch`);
  }
  assert.ok(AssistantCore.TOOLS.some(t => t.name === 'earthView'), 'TOOLS must include earthView');
  assert.ok(AssistantCore.CAD_ACTIONS.includes('layout'), 'CAD_ACTIONS must include layout');
  assert.ok(assistantJs.includes('earthView({ action })'), 'assistant.js must implement earthView handler');
  assert.ok(assistantJs.includes("appMapLayout.open()"), 'assistant.js must wire cadAction.layout to appMapLayout.open()');
  // UI isolation check inside assistant.js
  assert.ok(assistantJs.includes("S().mapMode !== 'project'"), 'earthView handler must isolate to Project Map');
});

test('5. English i18n coverage for Earth 3D, Wayback, KMZ, and GIS Map Layout Studio', () => {
  const expectedPhrases = [
    '"Bay tới": "Fly to"',
    '"🕒 Ảnh vệ tinh lịch sử": "🕒 Historical Satellite Imagery"',
    '"🔄 Bay xoay 360°": "🔄 360° Orbit Tour"',
    '"🌐 Địa cầu": "🌐 Globe"',
    '"Trình bày bản đồ GIS": "GIS Map Layout Studio"',
    '"Xuất KMZ": "Export KMZ"'
  ];
  for (const entry of expectedPhrases) {
    assert.ok(appJs.includes(entry), `app.js phraseMap must contain ${entry}`);
  }
});

test('6. All local stylesheet/script assets referenced in index.html exist on disk and are precached in sw.js', () => {
  const assetRe = /(?:href|src)="([^"?#]+\.(?:js|css))(?:\?[^"]*)?"/g;
  const missingDisk = [];
  const missingSw = [];
  let m;
  while ((m = assetRe.exec(html))) {
    const rel = m[1];
    if (/^https?:\/\//i.test(rel)) continue;
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) missingDisk.push(rel);
    if (!swJs.includes(`'./${rel}'`) && !swJs.includes(`"./${rel}"`)) missingSw.push(rel);
  }
  assert.deepEqual(missingDisk, [], `Missing assets on disk: ${missingDisk.join(', ')}`);
  assert.deepEqual(missingSw, [], `Assets missing from sw.js precache: ${missingSw.join(', ')}`);
});
