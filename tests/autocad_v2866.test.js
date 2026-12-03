/**
 * tests/autocad_v2866.test.js — NHÓM 3 (AutoCAD) đợt soát v2.8.66
 * Chạy THẬT các hàm xuất DXF tách nguyên văn từ app.js (không viết lại công thức), đọc lại tệp DXF bằng
 * bộ phân tích mã nhóm tối giản để kiểm tra cấu trúc R2000 (handle, 330, subclass), chữ tiếng Việt \U+XXXX,
 * cao độ, bảng tọa độ, nhãn cạnh, lineweight; kèm dòng lệnh MiniCAD, ô cự ly–phương vị và level DGN.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const DxfR2000 = require('../src/core/dxf_writer.js');

// ---------- Tách nguyên văn phương thức / hàm từ app.js ----------
function sliceBlock(start, headLen) {
    let i = start + headLen, depth = 1;
    while (i < appJs.length && depth > 0) {
        const ch = appJs[i];
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        i++;
    }
    return appJs.slice(start, i);
}
function method(name, owner) {
    const from = owner ? appJs.indexOf(`\nconst ${owner} = {`) : 0;
    const re = new RegExp('\\n    ' + name + '\\([^)]*\\) \\{', 'g');
    re.lastIndex = from;
    const m = re.exec(appJs);
    if (!m) throw new Error('Không tìm thấy phương thức ' + name);
    return sliceBlock(m.index + 1, m[0].length - 1);
}
function topFn(name) {
    const m = new RegExp('\\nfunction ' + name + '\\([^)]*\\) \\{').exec(appJs);
    if (!m) throw new Error('Không tìm thấy hàm ' + name);
    return sliceBlock(m.index + 1, m[0].length - 1);
}

// ---------- Đọc DXF tối giản ----------
function parseDxf(str) {
    const lines = str.split('\r\n');
    if (lines[lines.length - 1] === '') lines.pop();
    assert.equal(lines.length % 2, 0, 'DXF phải gồm từng cặp mã nhóm / giá trị');
    const objs = [];
    let cur = null;
    for (let i = 0; i < lines.length; i += 2) {
        const code = parseInt(lines[i].trim(), 10);
        assert.ok(Number.isInteger(code), `Mã nhóm không phải số ở dòng ${i + 1}: "${lines[i]}"`);
        const val = lines[i + 1];
        if (code === 0) { cur = { type: val, tags: [] }; objs.push(cur); } else if (cur) cur.tags.push([code, val]);
    }
    return objs;
}
const tag = (o, c) => { const t = o.tags.find(x => x[0] === c); return t ? t[1] : undefined; };
const tags = (o, c) => o.tags.filter(x => x[0] === c).map(x => x[1]);
const decode = s => String(s).replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%d/gi, '°');
const entitiesOf = objs => {
    const i = objs.findIndex((o, k) => o.type === 'SECTION' && tag(o, 2) === 'ENTITIES');
    const out = [];
    for (let k = i + 1; k < objs.length && objs[k].type !== 'ENDSEC'; k++) out.push(objs[k]);
    return out;
};
const texts = (ents, layer) => ents.filter(e => e.type === 'TEXT' && (!layer || tag(e, 8) === layer));
function assertR2000Structure(dxf, label) {
    assert.ok(/^[\x20-\x7E\r\n]*$/.test(dxf), `${label}: tệp chỉ gồm ASCII (chữ Việt mã \\U+XXXX)`);
    assert.ok(dxf.includes('$DWGCODEPAGE\r\n3\r\nANSI_1252'), `${label}: HEADER có $DWGCODEPAGE`);
    const objs = parseDxf(dxf);
    const handles = [];
    objs.forEach(o => { if (o.type !== 'SECTION') tags(o, 5).forEach(h => handles.push(h)); });
    const dup = handles.filter((h, i) => handles.indexOf(h) !== i);
    assert.deepEqual(dup, [], `${label}: handle (mã 5) phải duy nhất`);
    const seed = parseInt(objs.find(o => o.type === 'SECTION').tags.find((t, i, a) => a[i - 1] && a[i - 1][1] === '$HANDSEED')[1], 16);
    assert.ok(handles.every(h => parseInt(h, 16) < seed), `${label}: $HANDSEED lớn hơn mọi handle`);
    entitiesOf(objs).forEach(e => {
        assert.ok(tag(e, 5), `${label}: ${e.type} có handle`);
        assert.ok(tag(e, 330), `${label}: ${e.type} có mã 330 (chủ sở hữu)`);
        assert.ok(tags(e, 100).includes('AcDbEntity'), `${label}: ${e.type} có subclass AcDbEntity`);
    });
    const layerNames = objs.filter(o => o.type === 'LAYER').map(o => tag(o, 2));
    const ltypes = objs.filter(o => o.type === 'LTYPE').map(o => tag(o, 2));
    objs.filter(o => o.type === 'LAYER').forEach(o => assert.ok(ltypes.includes(tag(o, 6)), `${label}: lớp ${tag(o, 2)} dùng kiểu đường đã khai báo (${tag(o, 6)})`));
    entitiesOf(objs).forEach(e => assert.ok(layerNames.includes(tag(e, 8)), `${label}: lớp ${tag(e, 8)} của ${e.type} có trong bảng LAYER`));
    assert.ok(layerNames.every(n => /^[A-Z0-9_]+$/.test(n)), `${label}: tên lớp ASCII`);
    ['TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS'].forEach(sec => assert.ok(objs.some(o => o.type === 'SECTION' && tag(o, 2) === sec), `${label}: có SECTION ${sec}`));
    assert.ok(objs.some(o => o.type === 'BLOCK_RECORD' && tag(o, 2) === '*MODEL_SPACE'), `${label}: có BLOCK_RECORD *MODEL_SPACE`);
    return objs;
}

// ---------- Dựng appCadTool thu nhỏ: hàm thật + hàm phụ đơn giản ----------
const CAD_METHODS = ['exportDwg', 'dxfLayerLineweight', 'dxfCrsLabel', 'dxfEdgeLabelPlacement', 'dxfTableRowsFit', 'formatAngleDMS',
    'collectExportLayers', 'sanitizeLayerId', 'getShapeLayerId', 'cadLayerColorToAci', 'exportGlyphFlag', 'toCadAscii', '_calculatePaperLayout'];

function edgeStats(vs, closed) {
    const edges = [];
    const n = vs.length;
    let area = 0;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = vs[i], b = vs[(i + 1) % n];
        const dx = b.x - a.x, dy = b.y - a.y;
        let az = Math.atan2(dy, dx) * 180 / Math.PI;
        if (az < 0) az += 360;
        const length = Math.hypot(dx, dy);
        edges.push({ from: a.name, to: b.name, length, lengthFormatted: length.toFixed(2), azimuth: az, azFormatted: '' });
        area += a.x * b.y - b.x * a.y;
    }
    area = closed ? Math.abs(area) / 2 : 0;
    return { area, areaFormatted: area.toFixed(2), haFormatted: (area / 10000).toFixed(4), perimeter: edges.reduce((t, e) => t + e.length, 0), perimeterFormatted: '', edges };
}

function makeCadEnv(state = {}) {
    const env = { files: [], toasts: [] };
    env.AppState = Object.assign({ kttVal: 105.75, kttDeg: 105, kttMin: 45, muiVal: 3, scaleFactor: 0.9999, provinceName: 'TP. Hồ Chí Minh', currentProject: 'Dự án Hòa Bình' }, state);
    const src = `return ({\n${CAD_METHODS.map(n => method(n, 'appCadTool')).join(',\n')}\n});`;
    const factory = new Function('AppState', 'showToast', 'saveBlobFile', 'DxfR2000', 'summaryTablesMode', 'titleBlockLines', 'exportRasterLayerNames', 'convertWgsToVn2k', 'effectiveCentralMeridian',
        `${topFn('summaryTablesMode')}\n${topFn('titleBlockLines')}\n${topFn('cadArea01')}\n${src}`);
    const cad = factory(env.AppState, (msg, isErr) => env.toasts.push({ msg, isErr: !!isErr }), (data, name) => env.files.push({ name, data: String(data) }),
        DxfR2000, undefined, undefined, () => [], () => ({ X: 0, Y: 0 }), state.effectiveCentralMeridian);
    Object.assign(cad, {
        layersTable: [], annotations: [],
        _normalizeVertex: (v, i) => Object.assign({}, v, { name: v.name || `Đ${i + 1}`, h: Number(v.h) || 0 }),
        getPointStyleFor: () => 'circle',
        exportLabelAnchor: (shape, p, cx, cy, r, h) => ({ x: cx + r + 0.5, y: cy, h, align: 'left', base: 'middle' }),
        calculatePolygonVisualCenter: pts => ({ x: pts.reduce((t, p) => t + p.x, 0) / pts.length, y: pts.reduce((t, p) => t + p.y, 0) / pts.length }),
        calculateAreaAndPerimeter: (pts, mode) => edgeStats(pts, mode === 'polygon')
    });
    env.cad = cad;
    return env;
}
const V = (name, x, y, h = 0) => ({ name, x, y, h });
const polygon = (name, vs, extra = {}) => Object.assign({ name, mode: 'polygon', vertices: vs, stats: edgeStats(vs, true) }, extra);
const baseMeta = (extra = {}) => Object.assign({ paper: 'A3', paperW: 420, paperH: 297, scaleVal: 500, showGrid: false, showNorth: false, summaryTables: 'both', drawingDate: '02/12/2026', titleRows: [] }, extra);

function runExportDwg(shapes, meta, state) {
    const env = makeCadEnv(state);
    env.cad.exportDwg({ shapes, meta: baseMeta(meta), fileBase: 'Dự án Hòa Bình' });
    assert.equal(env.files.length, 1, 'xuất đúng một tệp .dxf');
    env.dxf = env.files[0].data;
    env.objs = parseDxf(env.dxf);
    env.ents = entitiesOf(env.objs);
    return env;
}

const A = V('Mốc Đ1', 1191842.445, 603699.120, 2.153), B = V('Đ2', 1191875.630, 603699.017, 2.874),
    C = V('Đ3', 1191875.766, 603742.781, 3.012), D = V('Đ4', 1191842.100, 603742.500, 1.905), E = V('Đ5', 1191905.000, 603742.700, 0);
const PARCELS = () => [
    polygon('Thửa đất ông Nguyễn Văn Đức', [A, B, C, D].map(v => ({ ...v })), { symbol: 'ONT' }),
    polygon('Thửa 2', [B, E, C].map(v => ({ ...v })))
];

// =====================================================================
test('[AC2] toDxfText: NFC, ° → %%d, mọi ký tự ngoài ASCII → \\U+XXXX, bỏ ký tự điều khiển', () => {
    const t = DxfR2000.toDxfText;
    assert.equal(t('Thửa'), 'Th\\U+1EEDa');
    assert.equal(t('Nguyễn Văn Đức'), 'Nguy\\U+1EC5n V\\U+0103n \\U+0110\\U+1EE9c');
    assert.equal(t('Thửa'), 'Th\\U+1EEDa', 'dấu tổ hợp (NFD) được dựng sẵn trước khi mã hóa');
    assert.equal(t("105°45'"), "105%%d45'");
    assert.equal(t('25 m² – ô'), '25 m\\U+00B2 \\U+2013 \\U+00F4', 'cả ký tự có trong cp1252 cũng mã hóa để tệp thuần ASCII');
    assert.equal(t('a\r\nb\tc'), 'a b c');
    assert.equal(t('😀'), '?', 'ký tự ngoài BMP không có dạng \\U+ 4 chữ số');
    assert.equal(t(null), '');
    assert.equal(decode(t('Thửa đất ông Nguyễn Văn Đức • 45°')), 'Thửa đất ông Nguyễn Văn Đức • 45°');
});

test('[AC1] Khung tên DXF ghi đủ KTT độ-phút và múi chiếu', () => {
    const env = runExportDwg(PARCELS(), {});
    const crs = texts(env.ents, 'KHUNG_TEN').map(e => tag(e, 1)).find(s => s.includes('VN-2000'));
    assert.ok(crs, 'có dòng hệ tọa độ trong khung tên');
    assert.ok(crs.includes("KTT 105%%d45' m\\U+00FAi 3%%d"), `ghi đúng dạng AutoCAD: ${crs}`);
    assert.equal(decode(crs), "Hệ VN-2000: TP. Hồ Chí Minh KTT 105°45' múi 3°");
    assert.ok(!env.dxf.includes('KTT:105'), 'không còn "KTT:105" thiếu phút');
    // Tỉnh khác, phút 30 / 15, múi 6
    assert.equal(makeCadEnv({ kttVal: 104.5, kttDeg: 104, kttMin: 30, provinceName: 'Cà Mau' }).cad.dxfCrsLabel(), "Hệ VN-2000: Cà Mau KTT 104°30' múi 3°");
    assert.equal(makeCadEnv({ kttVal: 107.25, kttDeg: 107, kttMin: 15, provinceName: 'Bình Thuận' }).cad.dxfCrsLabel(), "Hệ VN-2000: Bình Thuận KTT 107°15' múi 3°");
    assert.equal(makeCadEnv({ kttVal: 105.75, muiVal: 6 }).cad.dxfCrsLabel(), "Hệ VN-2000: TP. Hồ Chí Minh KTT 105°45' múi 6°");
    // Khi nhánh Đo đạc có hàm kinh tuyến giữa dùng chung cho múi 6° → khung tên ghi đúng kinh tuyến thực sự đã dùng
    const eff = (k, m) => (m === 6 ? (k < 108 ? 105 : (k < 114 ? 111 : 117)) : k);
    assert.equal(makeCadEnv({ kttVal: 105.75, muiVal: 6, effectiveCentralMeridian: eff }).cad.dxfCrsLabel(), "Hệ VN-2000: TP. Hồ Chí Minh KTT 105°00' múi 6°");
});

test('[AC2] DXF bản vẽ chính: tiếng Việt giữ nguyên dấu, tệp ASCII thuần, cấu trúc R2000 hợp lệ', () => {
    const env = runExportDwg(PARCELS(), { surveyor: 'Trần Thị Ánh', notes: 'Đo đạc ngày 1/12', drawingName: 'Bản đồ hiện trạng', showBlockInfo: true, showDistances: true });
    assertR2000Structure(env.dxf, 'Bản vẽ chính');
    const all = texts(env.ents).map(e => decode(tag(e, 1)));
    assert.ok(all.some(s => s.includes('Thửa đất ông Nguyễn Văn Đức')), 'tên thửa giữ dấu trên bản vẽ');
    assert.ok(all.includes('Mốc Đ1'), 'tên mốc giữ dấu');
    assert.ok(all.some(s => s === 'Người đo: TRẦN THỊ ÁNH'), 'người đo viết hoa có dấu');
    assert.ok(all.some(s => s === 'Ghi chú: Đo đạc ngày 1/12'));
    assert.ok(all.some(s => s === 'BẢN ĐỒ HIỆN TRẠNG'));
    assert.ok(all.includes('BẢNG TỔNG HỢP DIỆN TÍCH') && all.includes('BẢNG TỔNG HỢP CÁC ĐIỂM') && all.includes('Diện tích (m²)'));
    assert.ok(all.some(s => /^S=.*m² \(/.test(s)), 'm² giữ ký hiệu mũ');
    assert.ok(!all.some(s => / deg\b/.test(s)), 'không còn " deg"');
    // Kiểu chữ TrueType để AutoCAD vẽ được chữ Unicode
    const style = env.objs.find(o => o.type === 'STYLE' && tag(o, 2) === 'VN_ARIAL');
    assert.equal(tag(style, 3), 'arial.ttf');
    assert.ok(texts(env.ents).every(e => tag(e, 7) === 'VN_ARIAL'), 'mọi TEXT dùng kiểu VN_ARIAL');
    // Mã nguồn: exportDwg không còn hàm bỏ dấu
    assert.ok(!method('exportDwg', 'appCadTool').includes('toCadAscii(str)') && !/this\.toCadAscii\(/.test(method('exportDwg', 'appCadTool').replace("(t => this.toCadAscii(t))", '')), 'exportDwg không gọi toCadAscii (chỉ dự phòng khi thiếu bộ mã hóa)');
});

test('[AC5] POINT mang cao độ H (z) và nhãn cao độ trên lớp CAO_DO khi H ≠ 0', () => {
    const env = runExportDwg(PARCELS(), {});
    const pts = env.ents.filter(e => e.type === 'POINT' && tag(e, 8) === 'DINH_MOC');
    const zs = pts.map(e => Number(tag(e, 30))).sort((a, b) => a - b);
    assert.deepEqual(zs, [0, 1.905, 2.153, 2.874, 3.012], 'mỗi mốc một POINT, z = H');
    const cao = texts(env.ents, 'CAO_DO').map(e => tag(e, 1)).sort();
    assert.deepEqual(cao, ['1.91', '2.15', '2.87', '3.01'], 'mốc H = 0 không ghi nhãn cao độ');
    assert.ok(env.objs.some(o => o.type === 'LAYER' && tag(o, 2) === 'CAO_DO'), 'khai báo lớp CAO_DO');
});

test('[AC9 một phần] Đỉnh chung giữa hai thửa chỉ vẽ ký hiệu / tên mốc một lần', () => {
    const env = runExportDwg(PARCELS(), {});
    const names = texts(env.ents, 'TEN_MOC').map(e => decode(tag(e, 1))).sort();
    assert.deepEqual(names, ['Mốc Đ1', 'Đ2', 'Đ3', 'Đ4', 'Đ5'].sort(), '5 vị trí thật → 5 tên mốc (trước đây Đ2, Đ3 bị vẽ 2 lần)');
    assert.equal(env.ents.filter(e => e.type === 'CIRCLE' && tag(e, 8) === 'DINH_MOC').length, 5);
    // Đỉnh lặp khép vòng (điểm cuối trùng điểm đầu) cũng không vẽ chồng
    const ring = polygon('Khép lặp', [A, B, C, D, A].map(v => ({ ...v })));
    const env2 = runExportDwg([ring], {});
    assert.equal(env2.ents.filter(e => e.type === 'POINT').length, 4);
});

test('[AC7] Phương vị trong bảng DXF ghi độ-phút-giây (%%d), không "359.8 deg"', () => {
    const env = runExportDwg(PARCELS(), {});
    const vals = texts(env.ents, 'TEXT_SO_LIEU').map(e => tag(e, 1));
    const az = vals.filter(s => s.includes('%%d'));
    assert.ok(az.length >= 7, 'mỗi dòng cạnh có phương vị D-M-S');
    az.forEach(s => assert.match(s, /^\d{1,3}%%d\d{2}'\d{2}"$/));
    // A → B: ΔX = 33.185, ΔY = −0.103 → 359°49'20"
    const expected = makeCadEnv().cad.formatAngleDMS(Math.atan2(B.y - A.y, B.x - A.x) * 180 / Math.PI + 360, false).replace('°', '%%d');
    assert.ok(vals.includes(expected), `có ${expected}`);
    assert.equal(expected, `359%%d49'20"`);
});

test('[AC6] Bảng tọa độ hết chỗ: dòng cuối "... còn N điểm" + toast cảnh báo, không cắt lặng lẽ', () => {
    const vs = [];
    for (let i = 0; i < 40; i++) {
        const a = i / 40 * 2 * Math.PI;
        vs.push(V(`P${i + 1}`, 1191900 + 40 * Math.cos(a), 603720 + 40 * Math.sin(a), 0));
    }
    const env = runExportDwg([polygon('Thửa 40 đỉnh', vs)], { paper: 'A4', paperW: 297, paperH: 210, scaleVal: 1000, summaryTables: 'both' });
    const rows = texts(env.ents, 'TEXT_SO_LIEU').map(e => decode(tag(e, 1)));
    const more = rows.find(s => s.startsWith('... còn '));
    assert.ok(more, 'có dòng "... còn N điểm"');
    const omitted = Number(/còn (\d+) điểm/.exec(more)[1]);
    const listed = rows.filter(s => /^P\d+$/.test(s)).length;
    assert.ok(omitted > 0 && listed + omitted === 40, `${listed} dòng + còn ${omitted} = 40 điểm`);
    // Thông báo sau thay thế thông báo trước → cảnh báo phải nằm ở thông báo CUỐI CÙNG
    const last = env.toasts[env.toasts.length - 1];
    assert.ok(last.isErr && last.msg.startsWith('⚠️') && last.msg.includes('Bảng tọa độ DXF chỉ chứa') && last.msg.includes(`${listed}/40`), 'toast cuối báo k/n điểm');
    // Đủ chỗ thì không có dòng "còn" và không cảnh báo
    const env2 = runExportDwg(PARCELS(), {});
    assert.ok(!texts(env2.ents, 'TEXT_SO_LIEU').some(e => tag(e, 1).startsWith('... c')));
    assert.ok(!env2.toasts.some(t => t.msg.includes('Bảng tọa độ DXF chỉ chứa')));
    // Hàm đếm dòng
    const fit = makeCadEnv().cad.dxfTableRowsFit;
    assert.deepEqual(fit(100, 60, 4, 5), { rows: 5, omitted: 0 });
    assert.deepEqual(fit(100, 60, 4, 10), { rows: 10, omitted: 0 });
    assert.deepEqual(fit(100, 60, 4, 11), { rows: 9, omitted: 2 }, '10 dòng chỗ: 9 dòng số liệu + 1 dòng "còn 2 điểm"');
});

test('[AC13] LAYER có lineweight (370), $LWDISPLAY 1, LTYPE theo mm giấy chỉ nhân $LTSCALE', () => {
    const env = runExportDwg(PARCELS(), {});
    const lw = n => Number(tag(env.objs.find(o => o.type === 'LAYER' && tag(o, 2) === n), 370));
    ['RANH_THUA', 'KHUNG_TRONG', 'DIEN_TICH_THUA'].forEach(n => assert.equal(lw(n), 50, n));
    ['KHUNG_TEN', 'BANG_BIEU'].forEach(n => assert.equal(lw(n), 25, n));
    assert.equal(lw('LUOI_TOADO'), 13);
    ['DINH_MOC', 'TEN_MOC', 'CAO_DO', 'KICH_THUOC', '0'].forEach(n => assert.equal(lw(n), 18, n));
    assert.ok(env.dxf.includes('$LWDISPLAY\r\n290\r\n1\r\n'));
    assert.ok(env.dxf.includes('$LTSCALE\r\n40\r\n0.5000\r\n'), '$LTSCALE = S (1:500 → 0.5)');
    const dashed = env.objs.find(o => o.type === 'LTYPE' && tag(o, 2) === 'DASHED');
    assert.deepEqual(tags(dashed, 49).map(Number), [6, -2], 'mẫu nét 6 mm / 2 mm giấy, không nhân S lần nữa');
    assert.equal(Number(tag(dashed, 40)), 8);
    assert.equal(tags(dashed, 74).length, 2, 'mỗi phần tử mẫu nét có mã 74');
    // Bộ ghi dùng chung cũng vậy
    assert.equal(DxfR2000.dxfLineweight(50), 50);
    assert.equal(DxfR2000.dxfLineweight(17), 18, 'quy về lineweight hợp lệ gần nhất');
    assert.equal(DxfR2000.dxfLineweight(undefined), -3);
});

test('[AC14] Nhãn chiều dài cạnh căn giữa (72=1, 73=1, 11/21), lật chữ khi góc ∈ (90°, 270°]; số trong bảng căn phải', () => {
    const P = makeCadEnv().cad.dxfEdgeLabelPlacement;
    const a = { x: 0, y: 0 };
    assert.deepEqual(P(a, { x: 10, y: 0 }, 1), { x: 5, y: 1, rot: 0 }, 'cạnh hướng Đông: chữ nằm trên cạnh');
    const w = P(a, { x: -10, y: 0 }, 1);
    assert.equal(w.rot, 0, 'cạnh hướng Tây (180°) lật về 0°');
    assert.ok(Math.abs(w.x + 5) < 1e-9 && Math.abs(w.y - 1) < 1e-9, 'vẫn nằm phía trên của chữ');
    assert.equal(P(a, { x: 0, y: 10 }, 1).rot, 90, 'cạnh hướng Bắc: 90°');
    const s = P(a, { x: 0, y: -10 }, 1);
    assert.equal(s.rot, 90, 'cạnh hướng Nam (270°) lật về 90° — đọc từ dưới lên');
    assert.ok(Math.abs(s.x + 1) < 1e-9, 'chữ xoay 90° nằm phía Tây của cạnh');
    assert.equal(P(a, { x: -10, y: 0.0001 }, 1).rot, 0, 'gần 180° vẫn quy về 0° (không ra 360°)');
    assert.ok(P(a, { x: -10, y: -10 }, 1).rot === 45, 'cạnh 225° lật về 45°');
    assert.ok(P(a, { x: 10, y: -10 }, 1).rot === 315, 'cạnh 315° giữ nguyên (đọc trái sang)');
    // Cạnh gần thẳng đứng (lỗi chuyên gia ghi nhận: nhãn 270.18° đọc từ trên xuống) → luôn ~90°, đọc từ dưới lên
    const up = P(a, { x: -0.103, y: 33.185 }, 1), down = P(a, { x: 0.103, y: -33.185 }, 1);
    assert.ok(Math.abs(up.rot - 90.18) < 0.01 && Math.abs(down.rot - 90.18) < 0.01, `cạnh 90.18° và 270.18° đều ghi 90.18° (được ${up.rot}, ${down.rot})`);
    assert.equal(P(a, { x: Math.cos(100 * Math.PI / 180), y: Math.sin(100 * Math.PI / 180) }, 1).rot, 280, 'ngoài dung sai 5° thì lật như thường');

    const env = runExportDwg(PARCELS(), { showDistances: true });
    const dims = texts(env.ents, 'KICH_THUOC');
    assert.ok(dims.length >= 7);
    dims.forEach(e => {
        assert.equal(tag(e, 72), '1', 'căn giữa ngang');
        assert.equal(tag(e, 73), '1', 'căn đáy chữ (Bottom)');
        assert.ok(tag(e, 11) !== undefined && tag(e, 21) !== undefined, 'có điểm căn 11/21');
        const r = Number(tag(e, 50) || 0);
        assert.ok(r <= 95 || r > 275, `góc chữ ${r} đọc được (từ trái sang / dưới lên)`);
    });
    // Cột số (X, Y, Cạnh, Diện tích, Tỉ lệ) căn phải
    const nums = texts(env.ents, 'TEXT_SO_LIEU').filter(e => /^\d+\.\d{2,3}%?$/.test(tag(e, 1)));
    assert.ok(nums.length > 10);
    nums.forEach(e => assert.equal(tag(e, 72), '2', `số ${tag(e, 1)} căn phải`));
});

test('[AC3 + AC4] DXF hố đào: cấu trúc R2000 đầy đủ, miệng hố là 3D polyline giữ cao độ, chữ tiếng Việt, không "•"', () => {
    const files = [], toasts = [];
    const AppState = { currentProject: 'Dự án Hòa Bình' };
    const pit = new Function('AppState', 'showToast', 'saveBlobFile', 'DxfR2000', 'triggerHaptic',
        `return ({ ${method('exportPitDwg', 'appElevationProfile')} });`)(AppState, (m, e) => toasts.push({ m, e }), (d, n) => files.push({ n, d: String(d) }), DxfR2000, () => {});
    const mk = (name, x, y, z) => ({ name, x, y, z });
    pit.pitPoints = [1, 2, 3, 4];
    pit.lastPitStats = {
        f1: 100, f2: 160, p1: 40, hBar: 1.5, deltaD: 0, m: 1, alpha: 45, kTx: 1.25, vDao: 190, vNo: 237.5, vTruck: 10, numTrucks: 24, designH: 0.5, avgNatH: 2,
        bottomPts: [mk('Góc Đ1', 1191842, 603699, 2.1), mk('Đ2', 1191852, 603699, 2.3), mk('Đ3', 1191852, 603709, 2.6), mk('Đ4', 1191842, 603709, 2.0)],
        topPts: [mk('a', 1191840.5, 603697.5, 2.1), mk('b', 1191853.5, 603697.5, 2.3), mk('c', 1191853.5, 603710.5, 2.6), mk('d', 1191840.5, 603710.5, 2.0)]
    };
    pit.exportPitDwg();
    assert.equal(files.length, 1);
    assert.equal(files[0].n, 'MatBang_HoDao_Dự án Hòa Bình.dxf');
    const dxf = files[0].d;
    const objs = assertR2000Structure(dxf, 'Hố đào');
    const ents = entitiesOf(objs);
    assert.ok(objs.some(o => o.type === 'LTYPE' && tag(o, 2) === 'DASHED'), 'khai báo LTYPE DASHED cho lớp miệng hố');
    const poly = ents.find(e => e.type === 'POLYLINE' && tag(e, 8) === 'HODAO_MIENG');
    assert.equal(tag(poly, 70), '9', 'miệng hố: POLYLINE 3D khép kín (8 | 1)');
    assert.ok(tags(poly, 100).includes('AcDb3dPolyline'));
    const verts = ents.filter(e => e.type === 'VERTEX');
    assert.equal(verts.length, 4);
    verts.forEach(v => { assert.equal(tag(v, 70), '32'); assert.equal(tag(v, 330), tag(poly, 5), 'VERTEX trỏ về POLYLINE cha'); assert.ok(tags(v, 100).includes('AcDb3dPolylineVertex')); });
    assert.deepEqual(verts.map(v => Number(tag(v, 30))), [2.1, 2.3, 2.6, 2.0], 'giữ cao độ từng đỉnh miệng hố');
    assert.ok(ents.some(e => e.type === 'SEQEND' && tag(e, 330) === tag(poly, 5)));
    const bottom = ents.find(e => e.type === 'LWPOLYLINE' && tag(e, 8) === 'HODAO_DAY');
    assert.equal(tag(bottom, 70), '1');
    assert.equal(Number(tag(bottom, 38)), 0.5, 'đáy phẳng tại cao độ thiết kế');
    const all = texts(ents).map(e => decode(tag(e, 1)));
    assert.ok(all.some(s => s.startsWith('Góc Đ1 (H_đáy=0.50m')), 'tên đỉnh giữ dấu');
    assert.ok(all.some(s => s === 'BẢN VẼ MẶT BẰNG HỐ ĐÀO - DỰ ÁN: DỰ ÁN HÒA BÌNH'));
    assert.ok(all.some(s => s.includes('Diện tích đáy móng (F1)') && s.includes('m²')));
    assert.ok(!all.some(s => s.includes('•')), 'không còn ký tự "•"');
    const tal = ents.filter(e => e.type === 'LINE' && tag(e, 8) === 'HODAO_TALUY');
    assert.ok(tal.length > 0 && tal.every(e => Number(tag(e, 30)) >= 2.0 && Number(tag(e, 31)) < Number(tag(e, 30))), 'vạch taluy đi từ cao độ miệng xuống phía đáy');
});

test('[AC3 + AC4] DXF trắc dọc: handle VPORT không trùng APPID, chữ tiếng Việt mã \\U+XXXX', () => {
    const files = [];
    const AppState = { currentProject: 'Dự án Hòa Bình' };
    const prof = new Function('AppState', 'showToast', 'saveBlobFile', 'DxfR2000',
        `return ({ ${method('exportDwgProfile', 'appElevationProfile')} });`)(AppState, () => {}, (d, n) => files.push({ n, d: String(d) }), DxfR2000);
    prof.profileData = [
        { name: 'Cọc Đầu', dist: 0, zNat: 2.10, zDesign: 2.50, deltaH: 0.40 },
        { name: 'Cọc Giữa', dist: 25, zNat: 2.80, zDesign: 2.50, deltaH: -0.30 },
        { name: 'C3', dist: 50, zNat: 3.00, zDesign: 2.60, deltaH: -0.40 }
    ];
    prof.exportDwgProfile();
    const dxf = files[0].d;
    assert.equal(files[0].n, 'TracDoc_ThietKe_Dự án Hòa Bình.dxf');
    const objs = assertR2000Structure(dxf, 'Trắc dọc');
    assert.equal(tag(objs.find(o => o.type === 'VPORT'), 5), '10', 'VPORT *ACTIVE handle 10 (APPID giữ 9)');
    const all = texts(entitiesOf(objs)).map(e => decode(tag(e, 1)));
    assert.ok(all.includes('Cọc Đầu') && all.includes('Cọc Giữa'));
    assert.ok(all.some(s => s === 'BẢN VẼ TRẮC DỌC THIẾT KẾ & ĐÀO ĐẮP - DỰ ÁN: DỰ ÁN HÒA BÌNH'));
    assert.ok(all.includes('CAO ĐỘ TỰ NHIÊN (Z_TN)'));
});

test('[AC3] Bộ ghi DXF R2000 dùng chung được nạp trong trang và trong bộ nhớ đệm ngoại tuyến', () => {
    const io = html.indexOf('src/core/gis_io.js'), dw = html.indexOf('src/core/dxf_writer.js'), app = html.indexOf('<script src="app.js');
    assert.ok(dw > io && (app < 0 || dw < app), 'dxf_writer.js nạp trước app.js');
    assert.ok(sw.includes("'./src/core/dxf_writer.js'"), 'sw.js lưu cache dxf_writer.js');
    const w = DxfR2000.createWriter({ layers: [{ name: 'A', color: 1 }] });
    w.text('A', 0, 0, 1, 'Đ1', 0, { h: 'center', v: 'middle' });
    w.polyline3d('A', [{ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 2 }], false);
    const out = w.toString();
    const objs = assertR2000Structure(out, 'Bộ ghi dùng chung');
    assert.equal(tag(entitiesOf(objs).find(e => e.type === 'POLYLINE'), 70), '8', '3D polyline hở: 70 = 8');
});

// =====================================================================
// [AC11 một phần] Dòng lệnh MiniCAD + clearDrawing
function makeCli(state = {}) {
    const env = { toasts: [], calls: [], added: [], history: 0 };
    const elements = {
        txtCadCommandLine: { value: '' },
        cadCmdAutocomplete: { style: { display: 'none' }, classList: { add() {}, remove() {} }, innerHTML: '' },
        cadFloatingCmdBar: null
    };
    env.elements = elements;
    const documentStub = { getElementById: id => elements[id] || null };
    const AppState = { kttVal: 105.75, scaleFactor: 0.9999, leafletMap: null };
    const names = ['executeCommandLine', 'parseCadCoordinateCommand', 'applyCadCoordinateCommand', '_addVertexFromVn2k', 'parseAngleInput', 'formatAngleDMS', 'onCmdInputChange', 'hideCmdAutocomplete'];
    const api = new Function('document', 'AppState', 'showToast', 'convertVn2kToWgs', 'validateVn2kCoordinates',
        `return ({ ${names.map(n => method(n, 'appCadTool')).join(',\n')} });`)(documentStub, AppState, (m, e) => env.toasts.push({ m, e: !!e }),
        (x, y) => ({ lat: x / 1e5, lng: y / 1e5 }), undefined);
    const spy = name => function (...a) { env.calls.push([name, ...a]); };
    const cad = Object.assign(api, {
        isActive: true, mode: 'polygon', markupMode: null, toolAction: null, vertices: [], cadCmdHistory: [], cadCmdHistoryIndex: 0,
        cadCommandList: [{ cmd: 'REDO', desc: 'Làm lại' }, { cmd: 'U', desc: 'Hoàn tác' }],
        openToolbar: spy('openToolbar'), switchToolTab: spy('switchToolTab'), updateCmdRibbonActiveStates() {},
        setMode(m) { this.mode = m; env.calls.push(['setMode', m]); },
        undo: spy('undo'), redo: spy('redo'), zoomExtents: spy('zoomExtents'), zoomMax: spy('zoomMax'),
        openAreaTableModal: spy('openAreaTableModal'), clearDrawing: spy('clearDrawing'),
        addVertex(lat, lng, name, isSnapped, note, x, y, h) {
            env.added.push({ name, note, x, y, h });
            this.vertices.push({ name, x: parseFloat(x.toFixed(3)), y: parseFloat(y.toFixed(3)), h });
        }
    }, state);
    env.cad = cad;
    env.run = (txt) => { elements.txtCadCommandLine.value = txt; cad.executeCommandLine(); };
    return env;
}

test('[AC11] Dòng lệnh: nhập đỉnh X,Y (X = Bắc, Y = Đông), @dX,dY, @S<góc (DMS) khi đang vẽ', () => {
    const env = makeCli();
    env.run('1191850,603700');
    assert.deepEqual(env.added.map(a => [a.x, a.y]), [[1191850, 603700]], 'X,Y tuyệt đối: X = Bắc, Y = Đông');
    env.run('@10,0');
    assert.deepEqual([env.added[1].x, env.added[1].y], [1191860, 603700], '@10,0 = 10 m về phía Bắc');
    env.run('@0,-5.5');
    assert.deepEqual([env.added[2].x, env.added[2].y], [1191860, 603694.5], '@0,-5.5 = 5.5 m về phía Tây');
    env.run('@25<90');
    assert.ok(Math.abs(env.added[3].x - 1191860) < 1e-6 && Math.abs(env.added[3].y - 603719.5) < 1e-6, '@25<90: góc định hướng 90° = hướng Đông');
    env.run(`@20<45°30'15"`);
    const az = (45 + 30 / 60 + 15 / 3600) * Math.PI / 180;
    assert.ok(Math.abs(env.added[4].x - (1191860 + 20 * Math.cos(az))) < 1e-6 && Math.abs(env.added[4].y - (603719.5 + 20 * Math.sin(az))) < 1e-6, '@S<góc nhận độ-phút-giây');
    assert.match(env.added[4].note, /45°30'15"/);
    env.run('@20<45 30 15');
    assert.equal(env.added.length, 6, '@S<D M S (cách nhau dấu cách) cũng được');
    assert.ok(env.toasts.every(t => !t.m.includes('Không nhận diện')), 'tọa độ không bị coi là lệnh lạ');

    // Kiểu AutoCAD (Đông, Bắc) → ngoài miền VN-2000 theo quy ước X = Bắc: báo rõ, không thêm đỉnh
    const n = env.added.length;
    env.run('603700,1191850');
    assert.equal(env.added.length, n);
    assert.ok(env.toasts.at(-1).e && env.toasts.at(-1).m.includes('X = Bắc'), 'báo quy ước X = Bắc, Y = Đông');
    env.run('@10<45 75');
    assert.equal(env.added.length, n, 'phút ≥ 60 bị từ chối');
    assert.ok(env.toasts.at(-1).e);

    // Không ở chế độ vẽ → không thêm đỉnh
    const e2 = makeCli({ mode: 'select' });
    e2.run('@10,0');
    assert.equal(e2.added.length, 0);
    assert.match(e2.toasts.at(-1).m, /chỉ dùng khi đang vẽ/);
    // Tương đối khi chưa có đỉnh đầu
    const e3 = makeCli();
    e3.run('@10,0');
    assert.equal(e3.added.length, 0);
    assert.match(e3.toasts.at(-1).m, /Chưa có đỉnh trước/);
    // Đỉnh thêm từ dòng lệnh giữ cao độ đỉnh trước
    const e4 = makeCli({ vertices: [{ name: 'Đ1', x: 1191850, y: 603700, h: 2.35 }] });
    e4.run('@5,5');
    assert.equal(e4.added[0].h, 2.35);
});

test('[AC11] Dòng lệnh: U/UNDO → hoàn tác, REDO → làm lại, "Z E"/"ZOOM E" → toàn cảnh; E, X, M giữ nghĩa cũ', () => {
    const env = makeCli();
    const last = () => env.calls.at(-1)[0];
    env.run('U'); assert.equal(last(), 'undo');
    env.run('undo'); assert.equal(last(), 'undo');
    env.run('REDO'); assert.equal(last(), 'redo');
    env.run('Z E'); assert.equal(last(), 'zoomExtents');
    env.run('ZOOM E'); assert.equal(last(), 'zoomExtents');
    env.run('zoom extents'); assert.equal(last(), 'zoomExtents');
    env.run('Z'); assert.equal(last(), 'zoomMax', 'Z trơn giữ nghĩa siêu zoom');
    env.run('E'); assert.equal(last(), 'openAreaTableModal', 'E vẫn mở bảng kê (chưa đổi nghĩa — chờ người dùng quyết)');
    env.run('X'); assert.equal(last(), 'clearDrawing', 'X vẫn là xóa bản vẽ (có hỏi xác nhận)');
    env.run('M'); assert.ok(env.calls.some(c => c[0] === 'setMode' && c[1] === 'select'), 'M vẫn là bật con trỏ chọn');
    // Gợi ý tự động không bật khi đang gõ tọa độ (Enter thực thi đúng tọa độ)
    env.cad.onCmdInputChange('@10,0');
    assert.equal(env.elements.cadCmdAutocomplete.style.display, 'none');
    env.cad.onCmdInputChange('1191850,6037');
    assert.equal(env.elements.cadCmdAutocomplete.style.display, 'none');
    env.cad.onCmdInputChange('RED');
    assert.equal(env.elements.cadCmdAutocomplete.style.display, 'block');
    // Gõ đúng tên lệnh + Enter phải chọn chính lệnh đó (trước đây "U" khớp mô tả "tuyến" của L và chạy L)
    const i = appJs.indexOf('    cadCommandList: [');
    env.cad.cadCommandList = new Function('return ' + appJs.slice(i + '    cadCommandList: '.length, appJs.indexOf('\n    ],', i) + 6))();
    const first = q => { env.cad.onCmdInputChange(q); return /data-cmd="([^"]*)"/.exec(env.elements.cadCmdAutocomplete.innerHTML)[1]; };
    assert.equal(first('U'), 'U');
    assert.equal(first('u'), 'U');
    assert.equal(first('C'), 'C', 'gõ C chọn Circle, không phải mục đầu có chữ C trong mô tả');
    assert.equal(first('REDO'), 'REDO');
    assert.equal(first('Z E'), 'Z E');
    assert.equal(first('Z'), 'Z');
    assert.equal(first('TOADO'), 'TOADO');
    assert.ok(env.elements.cadCmdAutocomplete.innerHTML.includes('@S&lt;góc') && !/<g[óo]c/.test(env.elements.cadCmdAutocomplete.innerHTML), 'mô tả có "<" được thoát (&lt;), không vỡ HTML');
    // Danh mục gợi ý có lệnh mới + cách nhập tọa độ
    ["{ cmd: 'U',", "{ cmd: 'REDO',", "{ cmd: 'Z E',", "{ cmd: 'TOADO',"].forEach(k => assert.ok(appJs.includes(k), k));
    assert.ok(/case 'TOADO':[\s\S]{0,300}X = Bắc, Y = Đông/.test(method('executeCommandLine', 'appCadTool')), 'lệnh TOADO giải thích quy ước');
});

test('[AC11] clearDrawing: chỉ ghi lịch sử SAU khi người dùng xác nhận (Hủy không để lại bước Undo ảo)', () => {
    let answer = false;
    const toasts = [];
    const make = (shapes, verts) => {
        const o = new Function('AppState', 'showToast', 'confirm', `return ({ ${method('clearDrawing', 'appCadTool')} });`)(
            { currentProject: 'P' }, m => toasts.push(m), () => answer);
        return Object.assign(o, {
            savedShapes: shapes, vertices: verts, pushed: 0,
            pushHistoryState() { this.pushed++; }, layers: { group: { clearLayers() {} } }, clearDynamicHelpers() {}, saveShapesForProject() {},
            pruneCadProjectPoints() {}, renderGeometry() {}, bringCadToFront() {}, updateUi() {}, renderBlocksPanel() {}, refreshPointLayerBar() {}
        });
    };
    let c = make([{ id: 1 }], []);
    answer = false; c.clearDrawing();
    assert.equal(c.pushed, 0, 'Hủy xóa khối → không ghi lịch sử');
    assert.equal(c.savedShapes.length, 1);
    answer = true; c.clearDrawing();
    assert.equal(c.pushed, 1, 'Đồng ý → ghi đúng 1 bước');
    assert.equal(c.savedShapes.length, 0);
    c = make([], [{ x: 1 }]);
    answer = false; c.clearDrawing();
    assert.equal(c.pushed, 0, 'Hủy xóa nét đang vẽ → không ghi lịch sử');
    assert.equal(c.vertices.length, 1);
    c = make([{ id: 1 }], [{ x: 1 }]);
    answer = false; c.clearDrawing();
    assert.equal(c.pushed, 1, 'Hộp chọn 2 nhánh: Cancel = chỉ xóa nét dở (vẫn là thao tác xóa) → 1 bước');
    assert.equal(c.savedShapes.length, 1);
    assert.equal(c.vertices.length, 0);
});

// =====================================================================
// [AC12] Ô cự ly – góc định hướng nhận độ-phút-giây
test('[AC12] parseAngleInput: 45°30\'15", 45 30 15, 45-30-15, 45d30m15s, thập phân; từ chối phút/giây ≥ 60', () => {
    const P = new Function(`return ({ ${method('parseAngleInput', 'appCadTool')}, ${method('formatAngleDMS', 'appCadTool')} });`)();
    const near = (s, v) => { const r = P.parseAngleInput(s); assert.ok(r && Math.abs(r.deg - v) < 1e-9, `${s} → ${v} (được ${r && r.deg})`); return r; };
    const v = 45 + 30 / 60 + 15 / 3600;
    assert.equal(near(`45°30'15"`, v).dms, `45°30'15"`);
    near('45 30 15', v); near('45-30-15', v); near('45d30m15s', v); near('45:30:15', v);
    near('45°30′15″', v); near(`45° 30' 15"`, v); near(`45°30'15.5"`, 45 + 30 / 60 + 15.5 / 3600);
    near(`45°30'`, 45.5); near('45 30', 45.5);
    near('45.5', 45.5); near('45,5', 45.5); near('45.3000', 45.3); near('90', 90); near('0', 0); near('359.9999', 359.9999);
    assert.equal(P.parseAngleInput('360').deg, 0, '360° = 0°');
    assert.equal(P.parseAngleInput('45.3').dms, `45°18'00"`, 'hiện lại cho người dùng thấy 45.3 = 45°18\', không phải 45°30\'');
    ['361', '45 60 00', '45 30 60', 'abc', '', null, '-10', '45°30\'15"abc'].forEach(s => assert.equal(P.parseAngleInput(s), null, `từ chối "${s}"`));
});

test('[AC12] submitPolarVertex: ô góc là type="text", bắn đỉnh theo D-M-S, hiển thị lại giá trị đã hiểu', () => {
    const input = /<input[^>]*id="txtCadPolarAzimuth"[^>]*>/.exec(html)[0];
    assert.match(input, /type="text"/);
    assert.doesNotMatch(input, /type="number"/);
    assert.match(input, /oninput="appCadTool\.previewPolarAzimuth\(this\.value\)"/);
    assert.ok(html.includes('id="cadPolarAzimuthEcho"'), 'có dòng hiển thị lại góc đã hiểu');
    assert.ok(/Góc định hướng α \(0 - 360°, độ-phút-giây hoặc độ thập phân\):/.test(html));
    assert.ok(appJs.includes('"Góc định hướng α (0 - 360°, độ-phút-giây hoặc độ thập phân):": "'), 'khóa dịch tiếng Anh theo nhãn mới');
    const polarModal = html.slice(html.indexOf('id="modalCadPolarInput"'), html.indexOf('id="modalCadCoordInput"'));
    assert.ok(!polarModal.includes('$S$') && !polarModal.includes('$\\alpha$'), 'mô tả không còn ký hiệu LaTeX thô $S$ / $\\alpha$');
    assert.ok(polarModal.includes('góc định hướng α (0° - 360°, tính từ hướng Bắc theo chiều kim đồng hồ)'));

    const els = { txtCadPolarDist: { value: '25' }, txtCadPolarAzimuth: { value: '45 30 15' }, cadPolarAzimuthEcho: { textContent: '', style: {} }, modalCadPolarInput: { style: {} } };
    const toasts = [], added = [];
    const names = ['submitPolarVertex', 'parseAngleInput', 'previewPolarAzimuth', 'formatAngleDMS', '_addVertexFromVn2k', 'closePolarModal'];
    const cad = new Function('document', 'AppState', 'showToast', 'convertVn2kToWgs', `return ({ ${names.map(n => method(n, 'appCadTool')).join(',\n')} });`)(
        { getElementById: id => els[id] || null }, { kttVal: 105.75, scaleFactor: 0.9999 }, (m, e) => toasts.push({ m, e: !!e }), (x, y) => ({ lat: x / 1e5, lng: y / 1e5 }));
    Object.assign(cad, {
        vertices: [{ name: 'Đ1', x: 1191850, y: 603700, h: 1.2 }],
        addVertex(lat, lng, name, s, note, x, y, h) { added.push({ name, note, x, y, h }); this.vertices.push({ name, x, y, h }); }
    });
    assert.equal(cad.previewPolarAzimuth('45 30 15').dms, `45°30'15"`);
    assert.equal(els.cadPolarAzimuthEcho.textContent, `= 45°30'15" (45.504167°)`);
    cad.submitPolarVertex();
    const az = (45 + 30 / 60 + 15 / 3600) * Math.PI / 180;
    assert.equal(added.length, 1);
    assert.ok(Math.abs(added[0].x - (1191850 + 25 * Math.cos(az))) < 1e-6 && Math.abs(added[0].y - (603700 + 25 * Math.sin(az))) < 1e-6, 'X = Bắc + S·cos α, Y = Đông + S·sin α');
    assert.equal(added[0].h, 1.2);
    assert.match(toasts.at(-1).m, /α=45°30'15"/);
    assert.equal(els.modalCadPolarInput.style.display, 'none', 'đóng hộp sau khi thêm');
    // Góc sai → không thêm, báo lỗi, dòng hiển thị báo chưa hiểu
    els.txtCadPolarAzimuth.value = '45°75\'';
    cad.submitPolarVertex();
    assert.equal(added.length, 1);
    assert.ok(toasts.at(-1).e);
    assert.match(els.cadPolarAzimuthEcho.textContent, /Chưa hiểu góc/);
    // Thập phân vẫn dùng được
    els.txtCadPolarAzimuth.value = '90';
    cad.submitPolarVertex();
    assert.equal(added.length, 2);
});

// =====================================================================
// [AC15 một phần] DGN: level theo lớp MiniCAD
test('[AC15] DGN V7: level theo lớp MiniCAD (bảng ánh xạ), lớp ranh thửa / lớp lạ giữ 10/20', () => {
    const GisIO = require('../src/core/gis_io.js');
    const files = [], toasts = [];
    const prop = (() => { const i = appJs.indexOf('\n    dgnLayerLevels: {'); return sliceBlock(i + 1, '    dgnLayerLevels: {'.length); })();
    const cad = new Function('GisIO', 'showToast', 'saveBlobFile', `return ({ ${prop}, ${['exportDgn', 'dgnLevelForShape', 'sanitizeLayerId', 'getShapeLayerId'].map(n => method(n, 'appCadTool')).join(',\n')} });`)(
        GisIO, (m, e) => toasts.push({ m, e }), (blob, name) => files.push({ blob, name }));
    Object.assign(cad, {
        layersTable: ['RANH_THUA', 'MOC_TOADO', 'TIM_DUONG', 'NHA_CONGTRINH', 'QUY_HOACH', 'DIA_VAT', 'GHI_CHU', 'CAY_XANH', 'Mương nước'].map(id => ({ id })),
        _shapesForFileExport: opts => opts.shapes, _getExportMeta: () => ({}), _calculatePaperLayout: () => ({ scaleVal: 500 }),
        _dgnColorIndex: () => 3, _cadBaseName: () => 'MiniCAD'
    });
    const sq = (x0, y0) => [[x0, y0], [x0 + 20, y0], [x0 + 20, y0 + 20], [x0, y0 + 20]].map(([x, y]) => ({ x: y, y: x }));
    const shapes = [
        { mode: 'polygon', layer: 'RANH_THUA', vertices: sq(603700, 1191800) },
        { mode: 'polygon', layer: 'NHA_CONGTRINH', vertices: sq(603730, 1191800) },
        { mode: 'polyline', layer: 'NHA_CONGTRINH', vertices: sq(603760, 1191800).slice(0, 3) },
        { mode: 'polyline', layer: 'TIM_DUONG', vertices: sq(603790, 1191800).slice(0, 2) },
        { mode: 'polygon', layer: 'CAY_XANH', vertices: sq(603820, 1191800) },
        { mode: 'polygon', layer: 'Mương nước', vertices: sq(603850, 1191800) },
        { mode: 'polygon', layer: 'LOP_LA', vertices: sq(603880, 1191800) },
        { mode: 'polyline', vertices: sq(603910, 1191800).slice(0, 2) }
    ];
    assert.deepEqual(shapes.map(s => cad.dgnLevelForShape(s, s.mode === 'polygon')), [10, 11, 21, 22, 41, 42, 10, 20]);
    cad.exportDgn({ shapes });
    assert.equal(files.length, 1);
    return files[0].blob.arrayBuffer().then(buf => {
        const r = GisIO.readDgn(new Uint8Array(buf));
        const geom = r.features.filter(f => f.kind === 'polygon' || f.kind === 'line').map(f => f.note);
        assert.deepEqual(geom, ['Lớp 10', 'Lớp 11', 'Lớp 21', 'Lớp 22', 'Lớp 41', 'Lớp 42', 'Lớp 10', 'Lớp 20'], 'đọc lại tệp DGN: mỗi khối đúng level của lớp');
        assert.match(toasts.at(-1).m, /level theo lớp: RANH_THUA→10\/20, NHA_CONGTRINH→11\/21, TIM_DUONG→22, CAY_XANH→41, MUONG_NUOC→42, LOP_LA→10/);
    });
});

// QC v2.8.66 (gộp nhánh): diện tích trên DXF cũng làm tròn 0.1 m² như bản in (TT 26/2024), dòng tổng = tổng các số đã ghi
test('[QC BĐ5] DXF: nhãn S= và bảng thửa ghi diện tích 0.1 m², tổng cộng bằng tổng các số đã in', () => {
    const env = runExportDwg(PARCELS(), { showBlockInfo: true });
    const all = env.ents.filter(e => e.type === 'TEXT' || e.type === 'MTEXT').map(e => decode(tag(e, 1) || ''));
    const sLabels = all.filter(s => /^S=/.test(s));
    assert.ok(sLabels.length >= 2, 'có nhãn diện tích tại tâm thửa');
    sLabels.forEach(s => assert.match(s, /^S=\d+\.\dm²/, `1 số lẻ: ${s}`));
    const parcels = PARCELS();
    const rounded = parcels.map(p => Number((Math.round(p.stats.area * 10) / 10).toFixed(1)));
    rounded.forEach(r => assert.ok(all.includes(r.toFixed(1)), `bảng có ${r.toFixed(1)}`));
    const total = rounded.reduce((t, v) => t + v, 0).toFixed(1);
    assert.ok(all.includes(total), `dòng tổng cộng ${total}`);
});
