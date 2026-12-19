'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const shellJs = fs.readFileSync(path.join(ROOT, 'app-shell.js'), 'utf8');
const sylvaCss = fs.readFileSync(path.join(ROOT, 'ui-sylva.css'), 'utf8');

test('1. Command Palette Ctrl+K / Cmd+K & keyboard navigation in app-shell.js', () => {
  assert.match(shellJs, /api\.openQuickCommandPalette\s*=/, 'AppShell must expose openQuickCommandPalette()');
  assert.match(shellJs, /api\.svgIcon\s*=/, 'AppShell must expose svgIcon()');
  assert.match(shellJs, /ctrlKey\s*\|\|\s*e\.metaKey/, 'app-shell.js must bind Ctrl+K / Cmd+K shortcut');
  assert.match(shellJs, /e\.key\s*===\s*['"]Escape['"]/, 'app-shell.js must close drawer on Escape');
  assert.match(shellJs, /e\.key\s*===\s*['"]Enter['"]/, 'app-shell.js must launch top search match on Enter');
  assert.ok(shellJs.includes('scopes.drawer.search'), 'Command palette must focus scopes.drawer.search');
  assert.ok(html.includes('id="txtDrawerSearch"'), 'index.html must include #txtDrawerSearch');
});

test('2. Crisp Lucide SVG icons & Desktop-only sidebar quick workspace in app.js', () => {
  assert.match(appJs, /_getNavSvgIcon\s*\(/, 'appNav must provide _getNavSvgIcon()');
  assert.ok(appJs.includes('class="vn-nav-svg"'), 'Nav SVG helper must stamp .vn-nav-svg class');
  assert.ok(appJs.includes('id="sidebarDesktopExtras"'), 'Desktop sidebar must include #sidebarDesktopExtras');
  assert.ok(appJs.includes('class="sidebar-kbd">⌘K</kbd>'), 'Desktop sidebar must display ⌘K command hint');
  assert.ok(appJs.includes("metricVal.replace(' Điểm Mốc', ' mốc')"), 'Dashboard metric badge must use concise " mốc" label');
});

test('3. DataMgmt streamlined sync card & actionable empty state', () => {
  assert.ok(html.includes('class="app-card dm-sync-card"'), 'DataMgmt Google Sheets card must use .dm-sync-card');
  assert.ok(html.includes('class="dm-sync-actions-grid"'), 'DataMgmt sync buttons must use .dm-sync-actions-grid');
  assert.ok(html.includes('id="btnSyncCurrentProject"'), 'Must preserve #btnSyncCurrentProject');
  assert.ok(html.includes('id="btnSyncAllProjects"'), 'Must preserve #btnSyncAllProjects');
  assert.ok(appJs.includes('class="dm-empty-state"'), 'Empty points table must render .dm-empty-state');
  assert.ok(
    appJs.includes('Chưa có mốc đo nào trong dự án này.'),
    'Empty points table must preserve expected Vietnamese message'
  );
});

test('4. Transform concise sub-tabs & Profile non-clipping source buttons', () => {
  assert.ok(html.includes('id="tabTransRezone"'), 'Transform rezone tab must exist');
  assert.ok(html.includes('Đổi KTT'), 'Transform rezone tab must use concise non-clipping label');
  assert.ok(html.includes('id="tabTransLiveMap"'), 'Transform full map tab must exist');
  assert.ok(html.includes('class="prof-src-btn-row"'), 'Profile source buttons must use .prof-src-btn-row');
  assert.ok(html.includes('Vẽ trên MiniCAD'), 'Profile CAD draw button must use crisp non-clipping label');
  assert.ok(html.includes('Nạp MiniCAD'), 'Profile CAD load button must use crisp non-clipping label');
  assert.ok(html.includes('id="homeGreetingTitle"'), 'Home screen must include friendly greeting');
  assert.ok(html.includes('class="fw-tip-banner"'), 'Welcome box must be streamlined into 1-line tip banner');
  assert.ok(html.includes('class="hdr-svg hdr-svg-sun"'), 'Header theme toggle must provide crisp SVG sun icon');
  assert.ok(html.includes('class="hdr-svg hdr-svg-moon"'), 'Header theme toggle must provide crisp SVG moon icon');
});

test('5. ui-sylva.css 2026 system: balanced braces, Field Mode isolation, Craft-Floor rules', () => {
  const opens = (sylvaCss.match(/\{/g) || []).length;
  const closes = (sylvaCss.match(/\}/g) || []).length;
  assert.equal(opens, closes, `ui-sylva.css braces must be balanced (${opens} vs ${closes})`);

  const polishCss = fs.readFileSync(path.join(ROOT, 'ui-polish.css'), 'utf8');
  assert.ok(sylvaCss.includes('#sidebarDesktopExtras'), 'ui-sylva.css must style #sidebarDesktopExtras');
  assert.ok(polishCss.includes('body.field-mode #sidebarDesktopExtras'), 'Field Mode must explicitly hide #sidebarDesktopExtras in ui-polish.css');
  assert.ok(sylvaCss.includes('font-variant-numeric: tabular-nums'), 'Craft-Floor must enforce tabular-nums');
  assert.ok(sylvaCss.includes(':focus-visible'), 'Craft-Floor must provide accessible :focus-visible ring');
  assert.ok(sylvaCss.includes('prefers-reduced-motion: reduce'), 'Craft-Floor must respect prefers-reduced-motion');
  assert.ok(sylvaCss.includes('text-wrap: balance'), 'Craft-Floor must apply balanced headings');
  assert.ok(sylvaCss.includes('.convert-actions-card'), 'Transform CTA grid must be styled in ui-sylva.css');
  assert.ok(sylvaCss.includes('.dm-sync-actions-grid'), 'DataMgmt sync grid must be styled in ui-sylva.css');
  assert.ok(sylvaCss.includes('body[data-theme="light"]:not(.field-mode) #screen-profile'), 'Profile must have Light Mode parity');
});
