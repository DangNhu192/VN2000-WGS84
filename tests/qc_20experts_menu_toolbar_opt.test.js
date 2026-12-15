const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const appShellJs = fs.readFileSync(path.join(ROOT, 'app-shell.js'), 'utf8');
const planningJs = fs.readFileSync(path.join(ROOT, 'src/core/planning_map.js'), 'utf8');
const mapLayoutJs = fs.readFileSync(path.join(ROOT, 'src/core/map_layout.js'), 'utf8');
const mapLayoutCss = fs.readFileSync(path.join(ROOT, 'src/ui/map_layout.css'), 'utf8');
const uiPolishCss = fs.readFileSync(path.join(ROOT, 'ui-polish.css'), 'utf8');

function extractBlockById(source, id, endMarker) {
  const idx = source.indexOf(`id="${id}"`);
  assert.notEqual(idx, -1, `Không tìm thấy khối id="${id}"`);
  const endIdx = source.indexOf(endMarker, idx);
  assert.notEqual(endIdx, -1, `Không tìm thấy mốc kết thúc "${endMarker}" cho #${id}`);
  return source.slice(idx, endIdx);
}

test('QC-P0: MiniCAD Ribbon/HUD/Draw button active state sync fixes', () => {
  // 1. toggleSnap() syncs #btnCadRibbonOsnap
  const toggleSnapIdx = appJs.indexOf('toggleSnap() {');
  assert.notEqual(toggleSnapIdx, -1);
  const toggleSnapSlice = appJs.slice(toggleSnapIdx, toggleSnapIdx + 1200);
  assert.match(toggleSnapSlice, /btnCadRibbonOsnap/, 'toggleSnap() phải đồng bộ active cho #btnCadRibbonOsnap');

  // 2. updateSnapLineUi() syncs #btnCadRibbonSnapLine
  const snapLineIdx = appJs.indexOf('updateSnapLineUi() {');
  assert.notEqual(snapLineIdx, -1);
  const snapLineSlice = appJs.slice(snapLineIdx, snapLineIdx + 1200);
  assert.match(snapLineSlice, /btnCadRibbonSnapLine/, 'updateSnapLineUi() phải đồng bộ active cho #btnCadRibbonSnapLine');

  // 3. setMarkupMode() syncs [data-markup-mode] buttons on #cadPanelDraw
  const markupIdx = appJs.indexOf('setMarkupMode(mode) {');
  assert.notEqual(markupIdx, -1);
  const markupSlice = appJs.slice(markupIdx, markupIdx + 1600);
  assert.match(markupSlice, /data-markup-mode/, 'setMarkupMode() phải đồng bộ active cho nút [data-markup-mode] trên tab Vẽ');

  // 4. planning_map.js syncs #btnCadHudGuland
  assert.match(planningJs, /btnCadHudGuland/, 'planning_map.js phải đồng bộ trạng thái active cho #btnCadHudGuland');

  // 5. HTML buttons in #cadPanelDraw carry data-markup-mode="rect" and "circle"
  const drawPanel = extractBlockById(html, 'cadPanelDraw', 'id="cadPanelSelect"');
  assert.match(drawPanel, /data-markup-mode="rect"/);
  assert.match(drawPanel, /data-markup-mode="circle"/);
});

test('QC-Menu: App Shell keywords, Drawer quickbar & theme-safe Header Help icon', () => {
  // Drawer search keywords cover modern capabilities (dxf, dgn, layout, trinh bay, gis, zip) + legacy dwg
  for (const kw of ['dwg', 'dxf', 'dgn', 'layout', 'trinh bay', 'gis', 'zip', 'chon nhieu']) {
    assert.ok(appShellJs.includes(kw), `app-shell.js phải có từ khóa tìm kiếm "${kw}"`);
  }
  assert.match(appShellJs, /fi-drawer-quickbar/, 'Drawer phải có thanh tác vụ nhanh .fi-drawer-quickbar');
  assert.match(appShellJs, /data-fi-action="settings"/, 'Drawer quickbar phải có nút mở Cài đặt hệ thống');
  assert.match(appShellJs, /data-fi-action="theme"/, 'Drawer quickbar phải có nút đổi Sáng / Tối');

  // Header help icon uses theme-safe .header-help-q instead of inline #93cc9c
  const helpBtnMatch = html.match(/id="btnHeaderHelpGuide"[\s\S]*?<\/button>/);
  assert.ok(helpBtnMatch, 'Phải tồn tại #btnHeaderHelpGuide');
  assert.match(helpBtnMatch[0], /class="header-help-q"/);
  assert.doesNotMatch(helpBtnMatch[0], /color:\s*#93cc9c/i);
});

test('QC-MiniCAD: All 5 toolbar panels use scientific clusters, separators, progressive disclosure & preserve all IDs', () => {
  const panels = [
    ['cadPanelDraw', 'id="cadPanelSelect"'],
    ['cadPanelSelect', 'id="cadPanelMarkup"'],
    ['cadPanelMarkup', 'id="cadPanelData"'],
    ['cadPanelData', 'id="cadPanelLayers"'],
    ['cadPanelLayers', 'id="cadCmdStatusRibbon"'],
  ];

  for (const [panelId, endMarker] of panels) {
    const block = extractBlockById(html, panelId, endMarker);
    const clusterCount = (block.match(/class="cad-tool-cluster"/g) || []).length;
    assert.ok(clusterCount >= 2, `#${panelId} phải chia tối thiểu 2 cụm .cad-tool-cluster (hiện có ${clusterCount})`);
    assert.match(block, /class="cad-cluster-sep/, `#${panelId} phải có vách ngăn .cad-cluster-sep giữa các cụm`);
  }

  // Draw panel puts Lưu [N] in Cluster 1 and tucks #cadVertexQuickBar in <details class="cad-more-group">
  const drawBlock = extractBlockById(html, 'cadPanelDraw', 'id="cadPanelSelect"');
  assert.ok(drawBlock.indexOf('id="btnCadSaveShape"') < drawBlock.indexOf('openPolarModal()'), 'Nút Lưu [N] phải nằm ngay cụm Vẽ chính trước Bắn điểm');
  assert.match(drawBlock, /<details class="cad-more-group">[\s\S]*?id="cadVertexQuickBar"/);

  // Select panel isolates destructive clearDrawing() behind danger separator
  const selectBlock = extractBlockById(html, 'cadPanelSelect', 'id="cadPanelMarkup"');
  assert.match(selectBlock, /cad-cluster-sep is-danger[\s\S]*?clearDrawing\(\)/);

  // Markup, Data, Layers use progressive disclosure <details class="cad-more-group">
  const markupBlock = extractBlockById(html, 'cadPanelMarkup', 'id="cadPanelData"');
  assert.match(markupBlock, /<details class="cad-more-group">[\s\S]*?clearAnnotations\(\)/);

  const dataBlock = extractBlockById(html, 'cadPanelData', 'id="cadPanelLayers"');
  assert.match(dataBlock, /<details class="cad-more-group">[\s\S]*?id="btnCadPlanning"/);

  const layersBlock = extractBlockById(html, 'cadPanelLayers', 'id="cadCmdStatusRibbon"');
  assert.match(layersBlock, /<details class="cad-more-group">[\s\S]*?id="cadCheckShowDistances"/);

  // Map Layout <-> CAD Export 2-way navigation + shared metadata + mobile anti-collision
  assert.match(mapLayoutJs, /btnCadLayoutToCadExport/, 'Map Layout Sidebar phải có nút quay lại Xuất bản vẽ CAD');
  assert.match(mapLayoutJs, /vn2k_cad_meta_saved/, 'Map Layout phải kế thừa metadata khung tên đã lưu từ CAD Export');
  assert.match(mapLayoutCss, /cad-layout-active\s+#mapCadToolbar/, 'Mobile <=768px phải ẩn #mapCadToolbar khi mở Map Layout');
});

test('QC-ProjectMap: #mapProjectBar priority order & mobile anti-clipping without breaking UI isolation', () => {
  const projBar = extractBlockById(html, 'mapProjectBar', 'id="mapProjectPlanningCtrl"');
  const idxView = projBar.indexOf('openPointsListModal()');
  const idxPlan = projBar.indexOf('toggleProjectMapPlanning()');
  const idxNew = projBar.indexOf('quickCreateProject()');
  const idxImp = projBar.indexOf('openImportProjectModal()');
  const idxFit = projBar.indexOf('fitProjectBounds()');
  assert.ok(idxView < idxPlan && idxPlan < idxNew && idxNew < idxImp && idxImp < idxFit,
    'Thứ tự ưu tiên trên #mapProjectBar phải là: Xem mốc → Quy hoạch → Dự án mới → Nhập File → Bao quát');
  assert.match(projBar, /map-proj-fit-desktop/, 'Nút Bao quát trùng với #btnFitProjectBounds phải có class .map-proj-fit-desktop để ẩn trên mobile');
});

test('QC-Deduplication: Transform, DataMgmt & AreaTable duplicate actions removed cleanly', () => {
  // 1. #boxConvertedResult keeps single copyCadResult() in header chip (no duplicate in footer)
  const convBox = extractBlockById(html, 'boxConvertedResult', 'id="modalSingleSavePoints"');
  const cadBtnCount = (convBox.match(/appTransform\.copyCadResult\(\)/g) || []).length;
  assert.equal(cadBtnCount, 1, '#boxConvertedResult chỉ được giữ 1 nút copyCadResult() duy nhất');

  // 2. #boxMultiTransResult keeps single exportMultiResultCsv() & openExportModal() in header chips
  const multiBox = extractBlockById(html, 'boxMultiTransResult', '<!-- ================= TAB 3');
  assert.equal((multiBox.match(/appTransform\.exportMultiResultCsv\(\)/g) || []).length, 1, '#boxMultiTransResult chỉ giữ 1 nút CSV');
  assert.equal((multiBox.match(/appTransform\.openExportModal\(\)/g) || []).length, 1, '#boxMultiTransResult chỉ giữ 1 nút Xuất File');

  // 3. #screen-datamgmt removes duplicate openGoogleConfig() button inside Google Sheets card
  const dataScreen = extractBlockById(html, 'screen-datamgmt', '📋 Danh sách mốc đã lưu');
  assert.equal((dataScreen.match(/appModal\.openGoogleConfig\(\)/g) || []).length, 1, 'Card Google Sheets chỉ giữ 1 nút Cấu hình duy nhất');
  assert.ok(dataScreen.indexOf('openImportProjectModal()') < dataScreen.indexOf('deleteCurrentProject()'), 'Nút Xóa file phải đứng cuối hàng tránh bấm nhầm');

  // 4. #modalCadAreaTable removes duplicate inline ▾ buttons & groups secondary footer tools into <details>
  const areaModal = extractBlockById(html, 'modalCadAreaTable', 'id="modalMapLayers"');
  assert.equal((areaModal.match(/toggleSection\('blocks'\)/g) || []).length, 1, 'Chỉ giữ 1 nút #btnToggleCollapseBlocks cho toggleSection(blocks)');
  assert.equal((areaModal.match(/toggleSection\('coords'\)/g) || []).length, 1, 'Chỉ giữ 1 nút #btnToggleCollapseCoords cho toggleSection(coords)');
  assert.match(areaModal, /<details class="cad-more-group cad-footer-more">[\s\S]*?window\.print\(\)[\s\S]*?exportAreaCsv\(\)/, 'Footer #modalCadAreaTable phải gom nhóm In/CSV/Nhập vào <details class="cad-more-group cad-footer-more">');
});

test('QC-DesignSystem: Semantic .btn-tone-* tokens exist for Dark, Light, and Field Mode with zero raw vh units', () => {
  for (const cls of ['.btn-tone-green', '.btn-tone-blue', '.btn-tone-amber', '.btn-tone-purple', '.btn-tone-cyan', '.btn-tone-red', '.btn-tone-neutral']) {
    assert.ok(uiPolishCss.includes(cls), `ui-polish.css phải định nghĩa ${cls}`);
    assert.ok(uiPolishCss.includes(`body[data-theme="light"] ${cls}`), `ui-polish.css phải định nghĩa Light Theme cho ${cls}`);
  }
  assert.match(uiPolishCss, /body\.field-mode[\s\S]*?\.btn-tone-green/);
  assert.match(uiPolishCss, /\.cad-tool-cluster/);
  assert.match(uiPolishCss, /\.cad-more-group/);
  assert.match(uiPolishCss, /\.fi-drawer-quickbar/);
  assert.equal(uiPolishCss.match(/\b\d+vh\b/g), null, 'ui-polish.css không được dùng raw NNvh');
});

test('QC-Integrity: Zero duplicate DOM IDs in index.html', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  const seen = new Set();
  const dups = [];
  for (const id of ids) {
    if (seen.has(id)) dups.push(id);
    seen.add(id);
  }
  assert.deepEqual(dups, [], `Phát hiện ID trùng lặp trong index.html: ${dups.join(', ')}`);
});
