const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const MiniAI = require(path.join(ROOT, 'src/ai/vn2000_mini_ai.js'));

test('1. Vn2000MiniAI.extractCoordinates handles VN-2000, DMS, tabular, multi-line Zalo, swapped X/Y, elevation & notes', () => {
  assert.equal(typeof MiniAI.extractCoordinates, 'function', 'Vn2000MiniAI.extractCoordinates must be exported');

  // Case A: VN decimal/thousand separators + axis labels + descriptive note
  const r1 = MiniAI.extractCoordinates('M1: X=1.191.942,305 Y=603.797,312 - Cọc bê tông góc hàng rào phía Bắc');
  assert.equal(r1.ok, true);
  assert.equal(r1.dominantSystem, 'vn2000');
  assert.equal(r1.points.length, 1);
  assert.equal(r1.points[0].name, 'M1');
  assert.ok(Math.abs(r1.points[0].x - 1191942.305) < 1e-4);
  assert.ok(Math.abs(r1.points[0].y - 603797.312) < 1e-4);
  assert.equal(r1.points[0].note, 'Cọc bê tông góc hàng rào phía Bắc');

  // Case B: DMS + natural Vietnamese note
  const r2 = MiniAI.extractCoordinates('Điểm A (10°46\'36.8"N, 106°42\'03.2"E) gần trụ điện 22kV');
  assert.equal(r2.ok, true);
  assert.equal(r2.dominantSystem, 'wgs84');
  assert.equal(r2.points.length, 1);
  assert.equal(r2.points[0].name, 'Điểm A');
  assert.ok(Math.abs(r2.points[0].lat - 10.776889) < 1e-5);
  assert.ok(Math.abs(r2.points[0].lng - 106.700889) < 1e-5);
  assert.equal(r2.points[0].note, 'gần trụ điện 22kV');

  // Case C: Tab-separated Excel with STT, Name, Lat, Lng, Note
  const r3 = MiniAI.extractCoordinates(
    'STT\tTên mốc\tLat\tLng\tGhi chú\n' +
    '1\tDC01\t10.776889\t106.700806\tGóc ngã tư Lê Lợi\n' +
    '2\tDC02\t10.778123\t106.702456\tCổng chính công trình'
  );
  assert.equal(r3.ok, true);
  assert.equal(r3.points.length, 2);
  assert.equal(r3.points[0].name, 'DC01');
  assert.equal(r3.points[0].note, 'Góc ngã tư Lê Lợi');
  assert.equal(r3.points[1].name, 'DC02');
  assert.equal(r3.points[1].note, 'Cổng chính công trình');

  // Case D: Multi-line Zalo message + KTT & Múi hint
  const r4 = MiniAI.extractCoordinates(
    "KTT 105°45' múi 3°\n" +
    "Tên mốc: KV-01\n" +
    "X: 1144058.623\n" +
    "Y: 539624.574\n" +
    "Ghi chú: Mốc khống chế khu vực 1"
  );
  assert.equal(r4.ok, true);
  assert.equal(r4.detectedKtt, 105.75);
  assert.equal(r4.detectedMui, 3);
  assert.equal(r4.points.length, 1);
  assert.equal(r4.points[0].name, 'KV-01');
  assert.equal(r4.points[0].note, 'Mốc khống chế khu vực 1');

  // Case E: Swapped Y before X in natural sentence
  const r5 = MiniAI.extractCoordinates('Gửi anh tọa độ bị đảo Y trước X: 603797.31 1191942.30 (đất ở đô thị)');
  assert.equal(r5.ok, true);
  assert.equal(r5.swappedCount, 1);
  assert.equal(r5.points[0].swapped, true);
  assert.ok(Math.abs(r5.points[0].x - 1191942.3) < 1e-3);
  assert.ok(Math.abs(r5.points[0].y - 603797.31) < 1e-3);
  assert.match(r5.points[0].note, /đất ở đô thị/);

  // Case F: Noisy text with date, scale, phone, elevation H
  const r6 = MiniAI.extractCoordinates('Mốc 3 ngày 15/12/2026 tỷ lệ 1/500 liên hệ 0901234567: 1191950.12, 603810.45 H=12.5m ranh phía Tây');
  assert.equal(r6.ok, true);
  assert.equal(r6.points[0].name, 'Mốc 3');
  assert.equal(r6.points[0].h, 12.5);
  assert.ok(Math.abs(r6.points[0].x - 1191950.12) < 1e-3);
  assert.ok(Math.abs(r6.points[0].y - 603810.45) < 1e-3);
  assert.doesNotMatch(r6.points[0].note, /1191950\.12/);
  assert.match(r6.points[0].note, /ranh phía Tây/);

  // Case G: Empty / non-coordinate text does not hallucinate
  const r7 = MiniAI.extractCoordinates('Hôm nay trời đẹp đi uống cà phê nhé!');
  assert.equal(r7.ok, false);
  assert.equal(r7.points.length, 0);
});

test('2. Transform UI (Single, Multi, Map Sheet) includes Ghi chú field & AI Bóc tách controls with A11y labels', () => {
  // Single transform AI extract + result note row
  for (const id of ['btnSingleAiExtractToggle', 'boxSingleAiExtract', 'txtSingleAiExtract', 'btnSingleAiExtractRun', 'singleAiExtractStatus', 'resPtNoteRow', 'resPtNote']) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in index.html`);
  }
  assert.match(html, /id="txtSingleAiExtract"[^>]*aria-label="[^"]+"/, '#txtSingleAiExtract must have aria-label');

  // Multi transform AI extract + Ghi chú column in input, result, save modal
  for (const id of ['btnMultiAiExtractToolbar', 'btnMultiAiExtract', 'multiAiExtractBanner']) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in index.html`);
  }
  assert.match(html, /id="tblMultiInputPoints"[\s\S]*?<th[^>]*>Ghi chú<\/th>/, '#tblMultiInputPoints must have Ghi chú column');
  assert.match(html, /id="tblMultiTransResult"[\s\S]*?<th[^>]*>Ghi chú<\/th>/, '#tblMultiTransResult must have Ghi chú column');
  assert.match(html, /id="modalMultiSavePoints"[\s\S]*?<th[^>]*>Ghi chú<\/th>/, '#modalMultiSavePoints must have Ghi chú column');

  // app.js hooks
  for (const fn of ['toggleSingleAiExtract(', 'runSingleAiExtract(', 'openMultiAiExtract(', 'aiExtractMultiText(', 'updatePointNote(', 'updateMultiPointNote(']) {
    assert.ok(appJs.includes(fn), `app.js must implement ${fn}`);
  }
  assert.match(appJs, /Ghi_Chu,Kinh_Tuyen_Truc/, 'CSV export in appTransform must include Ghi_Chu column');
});

test('3. MiniCAD supports Ghi chú on shapes/blocks and vertices across toolbar, tables, popups & GIS exports', () => {
  // Toolbar #cadActiveShapeNote with aria-label inside #cadPanelDraw
  assert.ok(html.includes('id="cadActiveShapeNote"'), 'Missing #cadActiveShapeNote in MiniCAD toolbar');
  assert.match(html, /id="cadActiveShapeNote"[^>]*aria-label="[^"]+"/, '#cadActiveShapeNote must have aria-label');

  // Tab 2 vertices table has Ghi chú column
  assert.match(html, /id="tabContentCadTableVertices"[\s\S]*?<th[^>]*>Ghi chú<\/th>/, '#tabContentCadTableVertices must have Ghi chú column');

  // appCadTool note methods & wiring
  assert.ok(appJs.includes('updateShapeNote('), 'appCadTool must implement updateShapeNote()');
  assert.ok(appJs.includes('updateVertexNote('), 'appCadTool must implement updateVertexNote()');
  assert.ok(appJs.includes('cad-block-note-input'), 'MiniCAD block tables must render .cad-block-note-input');
  assert.ok(appJs.includes('cad-vertex-note-input'), 'MiniCAD vertex tables must render .cad-vertex-note-input');
  assert.ok(appJs.includes('id="txtCadQuickNoteInput"'), 'MiniCAD map quick-edit popup must include #txtCadQuickNoteInput');

  // GIS export preserves shape.note
  assert.match(appJs, /featuresFromShapes\(shapes\)[\s\S]*?note:\s*s\.note\s*\|\|\s*''/, 'appGis.featuresFromShapes must preserve shape note');
});

test('4. Zero duplicate DOM IDs and UI Isolation preserved (AGENTS.md §2)', () => {
  const idRe = /\bid="([^"]+)"/g;
  const seen = new Set();
  const dups = [];
  let m;
  while ((m = idRe.exec(html))) {
    if (seen.has(m[1])) dups.push(m[1]);
    seen.add(m[1]);
  }
  assert.deepEqual(dups, [], `Duplicate DOM IDs found: ${dups.join(', ')}`);

  // Verify Transform screen does not cross-call openProjectMap or #mapProjectBar
  const transIdx = html.indexOf('id="screen-transform"');
  const transEnd = html.indexOf('id="screen-transform-map"', transIdx);
  const transBlock = html.slice(transIdx, transEnd);
  assert.ok(!transBlock.includes('openProjectMap'), 'Transform screen must not cross-call openProjectMap');
  assert.ok(!transBlock.includes('mapProjectBar'), 'Transform screen must not include #mapProjectBar');
});

test('5. Esri Wayback: customizable time steps (1m/3m/6m/1y/2y/3y/all) & missing/reused imagery alerts', () => {
  const appEarth = require(path.join(ROOT, 'src/core/earth_3d.js'));
  const earthCss = fs.readFileSync(path.join(ROOT, 'src/ui/earth_glass.css'), 'utf8');

  const sampleCatalog = [
    { id: 10, date: '2014-02-20', year: 2014, label: '02/2014' },
    { id: 522, date: '2015-05-06', year: 2015, label: '05/2015' },
    { id: 31144, date: '2022-06-29', year: 2022, label: '06/2022' },
    { id: 41468, date: '2023-07-19', year: 2023, label: '07/2023' },
    { id: 64776, date: '2025-11-12', year: 2025, label: '11/2025' }
  ];
  const byId = new Map(sampleCatalog.map(r => [r.id, r]));

  // 1. Monthly step ('1m') flags empty months with hasData: false + fallbackRelease
  const monthly = appEarth.buildWaybackTimelineSlots(sampleCatalog, '1m', { endYear: 2026, endMonth: 1 });
  assert.ok(monthly.length > 100, 'Bước 1 tháng từ 02/2014 đến 01/2026 phải > 100 mốc');
  const feb2014 = monthly.find(s => s.periodLabel === '02/2014');
  const mar2014 = monthly.find(s => s.periodLabel === '03/2014');
  assert.equal(feb2014?.hasData, true);
  assert.equal(mar2014?.hasData, false);
  assert.equal(mar2014?.fallbackRelease?.id, 10);

  // 2. Yearly step ('1y') covers 2014..2026 and marks 2026 as missing when catalog stops at 2025
  const yearly = appEarth.buildWaybackTimelineSlots(sampleCatalog, '1y', { endYear: 2026 });
  const slot2026 = yearly.find(s => s.year === 2026);
  assert.ok(slot2026, 'Bước 1 năm phải hiển thị mốc 2026');
  assert.equal(slot2026.hasData, false, '2026 chưa có phát hành phải gắn hasData=false');
  assert.equal(slot2026.fallbackRelease?.id, 64776);

  // 3. 2-year step ('2y') & all releases ('all')
  const biYearly = appEarth.buildWaybackTimelineSlots(sampleCatalog, '2y', { endYear: 2026 });
  assert.ok(biYearly.some(s => s.periodLabel === '2014–2015'));
  assert.ok(biYearly.some(s => s.periodLabel === '2022–2023'));
  const allOnly = appEarth.buildWaybackTimelineSlots(sampleCatalog, 'all');
  assert.equal(allOnly.length, sampleCatalog.length);
  assert.ok(allOnly.every(s => s.hasData === true));

  // 4. Availability evaluator distinguishes all 4 cases cleanly
  const eNoRel = appEarth.evaluateWaybackTilemapResponse(mar2014, null, byId);
  assert.equal(eNoRel.state, 'no_release');
  assert.match(eNoRel.message, /03\/2014/);
  assert.match(eNoRel.message, /02\/2014/);

  const slot2023 = yearly.find(s => s.year === 2023);
  const eNoTile = appEarth.evaluateWaybackTilemapResponse(slot2023, { data: [0] }, byId);
  assert.equal(eNoTile.state, 'no_tile');
  assert.match(eNoTile.message, /chưa có ảnh vệ tinh/);

  const eReused = appEarth.evaluateWaybackTilemapResponse(slot2023, { data: [1], select: [31144] }, byId);
  assert.equal(eReused.state, 'reused_older');
  assert.equal(eReused.actualRelease?.id, 31144);
  assert.match(eReused.message, /06\/2022/);

  const eOk = appEarth.evaluateWaybackTilemapResponse(slot2023, { data: [1], select: [41468] }, byId);
  assert.equal(eOk.state, 'available');

  // 5. HTML & CSS controls + A11y check
  assert.ok(html.includes('id="selEarthTimelineStep"'), 'Missing #selEarthTimelineStep in index.html');
  assert.match(html, /id="selEarthTimelineStep"[^>]*aria-label="[^"]+"/, '#selEarthTimelineStep must have aria-label');
  for (const val of ['1m', '3m', '6m', '1y', '2y', '3y', 'all']) {
    assert.ok(html.includes(`value="${val}"`), `Missing step option "${val}" in #selEarthTimelineStep`);
  }
  assert.ok(html.includes('id="earthTimelineStatus"'), 'Missing #earthTimelineStatus in index.html');
  assert.ok(earthCss.includes('.earth-timeline-status.is-warn'), 'earth_glass.css must style .earth-timeline-status.is-warn');
  assert.ok(earthCss.includes('.earth-timeline-step-select'), 'earth_glass.css must style .earth-timeline-step-select');
});

