/**
 * NHÓM BẢN ĐỒ / GIS — v2.8.66 (QC backlog nhóm 2)
 * Chạy: node --test tests/bando_v2866.test.js
 *
 * Các hàm nghiệp vụ được cắt nguyên văn từ app.js (sandbox new Function) hoặc gọi thẳng module
 * src/core/gis_io.js / src/core/georef.js, để test khóa đúng hành vi đã sửa.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const GisIO = require('../src/core/gis_io.js');

const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

/** Cắt nguyên văn method `name(...) { ... }` (thụt 4 dấu cách) sau vị trí `from`. */
function extractMethod(name, from = 0) {
    const start = appJs.indexOf('\n    ' + name + '(', from);
    if (start < 0) throw new Error('Không tìm thấy method: ' + name);
    let parenDepth = 0, parenClose = -1;
    for (let j = appJs.indexOf('(', start); j < appJs.length; j++) {
        if (appJs[j] === '(') parenDepth++;
        else if (appJs[j] === ')') { parenDepth--; if (parenDepth === 0) { parenClose = j; break; } }
    }
    const open = appJs.indexOf('{', parenClose);
    let depth = 0;
    for (let j = open; j < appJs.length; j++) {
        if (appJs[j] === '{') depth++;
        else if (appJs[j] === '}') { depth--; if (depth === 0) return appJs.slice(start + 1, j + 1); }
    }
    throw new Error('Ngoặc nhọn không cân bằng: ' + name);
}

/** Hai đoạn thẳng cắt nhau thực sự (không tính chạm đầu mút chung). */
function segCross(a, b, c, d) {
    const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function ringSelfIntersects(ring) {
    const r = ring.slice();
    if (r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
    const n = r.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
        if (segCross(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return true;
    }
    // đỉnh lặp (đi qua cùng một mốc hai lần) cũng là vòng không đơn
    const keys = r.map(p => p[0] + ',' + p[1]);
    return new Set(keys).size !== keys.length;
}
function signedArea(ring) {
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    return a / 2;
}

// ---------- Dữ liệu mẫu giống SEED của bộ kiểm tra trình duyệt ----------
const V = {
    M1: [10.7760, 106.7000], M2: [10.7763, 106.7000], M3: [10.7763, 106.7004], M4: [10.7760, 106.7004],
    M5: [10.7766, 106.7000], M6: [10.7766, 106.7004], GPS1: [10.7770, 106.7010]
};
const tag = (shapeId, shapeName, shapeMode, names) => names.map((n, i) => ({
    name: n, lat: V[n][0], lng: V[n][1], x: 1191842 + i, y: 603699 + i, h: 0,
    shapeId, shapeName, shapeMode, shapeOrder: i + 1
}));
const SEED_POINTS = [].concat(
    tag('s1', 'Thửa 12', 'polygon', ['M1', 'M2', 'M3', 'M4']),
    tag('s2', 'Thửa 13', 'polygon', ['M2', 'M5', 'M6', 'M3']),
    tag('s3', 'Đường đi', 'polyline', ['M4', 'M3', 'M6']),
    tag('s4', 'Mốc lẻ', 'point', ['GPS1'])
);

function appGisFeaturesFromShapes() {
    const start = appJs.indexOf('const appGis = {');
    const src = extractMethod('featuresFromShapes', start);
    return new Function(`return ({ ${src} });`)().featuresFromShapes;
}
// Bản rút gọn shapesFromTaggedPoints: nhóm theo khối, sắp theo shapeOrder (hành vi thật kiểm ở trình duyệt)
const cadStub = {
    shapesFromTaggedPoints(pts) {
        const m = new Map();
        pts.forEach(p => {
            const k = p.shapeId + '|' + p.shapeName;
            if (!m.has(k)) m.set(k, { name: p.shapeName, mode: p.shapeMode, vertices: [] });
            m.get(k).vertices.push(p);
        });
        return [...m.values()].map(s => Object.assign(s, { vertices: s.vertices.sort((a, b) => a.shapeOrder - b.shapeOrder), stats: { area: 1, perimeter: 2 } }));
    }
};
function getExportGeometryWith(points) {
    const dataStart = appJs.indexOf('const appData = {');
    const src = extractMethod('getExportGeometry', dataStart);
    const ctx = { getExportPoints: () => points };
    const obj = new Function('appData', 'appCadTool', 'appGis', 'AppState', `return ({ ${src} });`)(
        ctx, cadStub, { featuresFromShapes: appGisFeaturesFromShapes() }, { currentProject: 'DuAn' });
    return obj.getExportGeometry.call(ctx);
}

// =====================================================================
// 1. [BĐ1] Xuất dữ liệu không dựng một "Ranh" từ toàn bộ điểm
// =====================================================================
test('BĐ1: dự án mẫu (2 thửa + tuyến + điểm rời) xuất đúng từng khối, không còn đa giác tự cắt', () => {
    const g = getExportGeometryWith(SEED_POINTS);
    assert.deepStrictEqual(g.geometry.map(f => f.kind + ':' + f.name), ['polygon:Thửa 12', 'polygon:Thửa 13', 'line:Đường đi']);
    assert.ok(!g.geometry.some(f => /^Ranh_/.test(f.name)), 'không còn đa giác "Ranh_<dự án>" ghép từ mọi mốc');
    assert.strictEqual(g.points.length, 7, 'đỉnh chung của nhiều thửa chỉ ghi một điểm (M1–M6 + GPS1)');
    const gj = JSON.parse(GisIO.toGeoJsonText(g.geometry));
    gj.features.filter(f => f.geometry.type === 'Polygon').forEach(f => {
        assert.ok(!ringSelfIntersects(f.geometry.coordinates[0]), f.properties.name + ' không tự cắt');
    });
    const wkt = GisIO.toWktText(g.geometry, { precision: 7, names: false });
    assert.ok(!/GPS1/.test(wkt) && (wkt.match(/POLYGON/g) || []).length === 2, 'WKT: đúng 2 POLYGON, điểm rời không lọt vào ranh');
});

test('BĐ1: mốc chưa gắn mã khối chỉ xuất điểm (không tự nối thành ranh)', () => {
    const loose = ['M1', 'M3', 'M2', 'M4'].map(n => ({ name: n, lat: V[n][0], lng: V[n][1], x: 1, y: 2 }));
    const g = getExportGeometryWith(loose);
    assert.strictEqual(g.geometry.length, 0);
    assert.strictEqual(g.points.length, 4);
});

test('BĐ1: GeoJSON / KML của "Xuất dữ liệu" lấy ranh từ getExportGeometry, không còn khối Ranh_/Tuyen_ tự dựng', () => {
    const start = appJs.indexOf('const appData = {');
    const gj = extractMethod('exportGeoJsonFile', start);
    const kml = extractMethod('exportKmlFile', start);
    assert.ok(!/name: `Ranh_\$\{projName\}`/.test(gj) && !/Tuyen_\$\{projName\}/.test(gj), 'GeoJSON không tự dựng Ranh_/Tuyen_');
    assert.ok(/this\.getExportGeometry\(\)/.test(gj) && /this\.getExportGeometry\(\)/.test(kml), 'GeoJSON và KML dùng getExportGeometry');
    assert.ok(!/<name>Ranh: /.test(kml), 'KML không còn Placemark "Ranh: <dự án>" ghép từ mọi mốc');
});

// =====================================================================
// 2. [BĐ2 + BĐ13] WKT khép vòng, GPX wpt trước trk + track khép, GeoJSON đúng chiều RFC 7946
// =====================================================================
const square = (cw) => {
    const r = [{ lng: 0, lat: 0 }, { lng: 1, lat: 0 }, { lng: 1, lat: 1 }, { lng: 0, lat: 1 }];
    return cw ? r.reverse() : r;
};
test('BĐ2: WKT POLYGON tự khép vòng (cả vòng ngoài và lỗ)', () => {
    const hole = [{ lng: 0.2, lat: 0.2 }, { lng: 0.4, lat: 0.2 }, { lng: 0.4, lat: 0.4 }];
    const w = GisIO.toWktText([{ kind: 'polygon', rings: [square(false), hole] }], { precision: 2, names: false }).trim();
    assert.strictEqual(w, 'POLYGON ((0 0, 1 0, 1 1, 0 1, 0 0), (0.2 0.2, 0.4 0.2, 0.4 0.4, 0.2 0.2))');
    const already = GisIO.toWktText([{ kind: 'polygon', rings: [square(false).concat([{ lng: 0, lat: 0 }])] }], { precision: 2, names: false }).trim();
    assert.strictEqual(already, 'POLYGON ((0 0, 1 0, 1 1, 0 1, 0 0))', 'vòng đã khép không bị thêm đỉnh lần nữa');
    const rt = GisIO.read(w, 'rt.wkt');
    assert.ok(rt.ok && rt.features[0].kind === 'polygon', 'round-trip WKT đọc lại thành polygon');
});

test('BĐ13: GPX ghi toàn bộ wpt trước trk; track của polygon khép, của tuyến để mở', () => {
    const feats = [
        { kind: 'polygon', name: 'Thửa', rings: [square(false)] },
        { kind: 'point', name: 'P1', rings: [[{ lng: 5, lat: 5 }]] },
        { kind: 'line', name: 'Tuyến', rings: [[{ lng: 0, lat: 0 }, { lng: 2, lat: 2 }]] },
        { kind: 'point', name: 'P2', rings: [[{ lng: 6, lat: 6 }]] }
    ];
    const gpx = GisIO.toGpxText(feats);
    const order = [...gpx.matchAll(/<(wpt|trk)[ >]/g)].map(m => m[1]).join(',');
    assert.strictEqual(order, 'wpt,wpt,trk,trk', 'thứ tự theo xsd:sequence của GPX 1.1');
    const trks = gpx.split('<trk>').slice(1);
    const pts = t => [...t.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map(m => m[1] + ',' + m[2]);
    const poly = pts(trks[0]);
    assert.strictEqual(poly.length, 5);
    assert.strictEqual(poly[0], poly[4], 'track ranh thửa khép (điểm cuối = điểm đầu)');
    assert.strictEqual(pts(trks[1]).length, 2, 'tuyến không bị khép');
    const rt = GisIO.read(gpx, 'rt.gpx');
    assert.ok(rt.ok && rt.counts.points === 2, 'round-trip GPX đọc lại đủ 2 waypoint');
});

test('BĐ13: GeoJSON vòng ngoài ngược chiều kim đồng hồ, lỗ cùng chiều kim đồng hồ (RFC 7946 §3.1.6)', () => {
    const holeCcw = [{ lng: 0.2, lat: 0.2 }, { lng: 0.4, lat: 0.2 }, { lng: 0.4, lat: 0.4 }, { lng: 0.2, lat: 0.4 }];
    for (const cw of [true, false]) {
        const gj = JSON.parse(GisIO.toGeoJsonText([{ kind: 'polygon', name: 'T', rings: [square(cw), holeCcw] }]));
        const [outer, hole] = gj.features[0].geometry.coordinates;
        assert.ok(signedArea(outer) > 0, 'vòng ngoài CCW (đầu vào ' + (cw ? 'CW' : 'CCW') + ')');
        assert.ok(signedArea(hole) < 0, 'lỗ CW');
        assert.deepStrictEqual(outer[0], outer[outer.length - 1], 'vòng khép');
    }
    const rt = GisIO.read(GisIO.toGeoJsonText([{ kind: 'polygon', name: 'T', rings: [square(true)] }]), 'rt.geojson');
    assert.ok(rt.ok && rt.features[0].kind === 'polygon', 'round-trip GeoJSON');
});

// =====================================================================
// 3. [BĐ3] KML MiniCAD: đúng kiểu hình học, thoát ký tự XML, không <extrude>
// =====================================================================
test('BĐ3: GisIO.toKmlText — polygon→Polygon khép vòng, polyline→LineString, point→Point, tên được thoát XML', () => {
    const feats = [
        { kind: 'polygon', name: 'Thửa <12> & 13', rings: [square(false)], description: 'Diện tích: 1 m²' },
        { kind: 'line', name: 'Đường đi', rings: [[{ lng: 0, lat: 0 }, { lng: 1, lat: 0 }, { lng: 1, lat: 1 }]] },
        { kind: 'point', name: 'Mốc lẻ', rings: [[{ lng: 2, lat: 2, h: 1.5 }]] }
    ];
    const kml = GisIO.toKmlText(feats, { name: 'A & B' });
    assert.ok(kml.includes('<name>Thửa &lt;12&gt; &amp; 13</name>') && kml.includes('<name>A &amp; B</name>'), 'tên được escapeXml');
    assert.ok(!/<extrude>/.test(kml), 'bỏ <extrude>');
    const pms = kml.split('<Placemark>').slice(1);
    assert.ok(/<Polygon>/.test(pms[0]) && /<LineString>/.test(pms[1]) && /<Point>/.test(pms[2]), 'đúng kiểu hình học từng khối');
    assert.ok(!/<Polygon>/.test(pms[1]) && !/<Polygon>/.test(pms[2]), 'tuyến và điểm rời không bị ghi thành Polygon');
    const ring = pms[0].match(/<coordinates>([^<]+)<\/coordinates>/)[1].trim().split(/\s+/);
    assert.strictEqual(ring.length, 5); assert.strictEqual(ring[0], ring[4], 'LinearRing khép, ≥ 4 tọa độ');
    const rt = GisIO.read(kml, 'rt.kml');
    assert.ok(rt.ok && rt.counts.polygons === 1 && rt.counts.lines === 1 && rt.counts.points === 1, 'round-trip KML');
});

test('BĐ3: appCadTool.exportKml dùng featuresFromShapes + GisIO.toKmlText (không tự ghép chuỗi Polygon)', () => {
    const src = extractMethod('exportKml', appJs.indexOf('const appCadTool = {'));
    assert.ok(/appGis\.featuresFromShapes\(/.test(src) && /GisIO\.toKmlText\(/.test(src));
    assert.ok(!/<Polygon>|<extrude>/.test(src));
});

// =====================================================================
// 4. [BĐ4] Bản in PDF/PNG/SVG: cắt nét/nhãn theo khung bản đồ trong; cảnh báo khi ranh vượt khung
// 11. [BĐ15 phần SVG] SVG giữ 2 số lẻ tọa độ, không Math.round
// =====================================================================
function cadMethod(name) { return extractMethod(name, appJs.indexOf('const appCadTool = {')); }

test('BĐ4: exportPdf mở vùng cắt khung bản đồ trước bước 7 và khôi phục trước bảng/khung tên (bước 8)', () => {
    const src = cadMethod('exportPdf');
    const i7 = src.indexOf('// 7. Vẽ các thửa đất'), i8 = src.indexOf('// 8. Bảng Kê Bên Phải');
    const iClip = src.indexOf('ctx.clip();', i7), iRestore = src.indexOf('ctx.restore();   // hết vùng cắt khung bản đồ');
    assert.ok(i7 > 0 && i8 > i7, 'có đủ bước 7 và 8');
    assert.ok(iClip > i7 && iClip < src.indexOf('selectedShapes.forEach((shape, shapeIdx)', i7), 'clip trước khi vẽ thửa');
    assert.ok(/ctx\.rect\(inX0, inY0, panelLineX - inX0, inH\);\s*ctx\.clip\(\);/.test(src), 'vùng cắt = khung trong, trừ cột bảng bên phải');
    assert.ok(iRestore > iClip && iRestore < i8, 'restore trước khi vẽ bảng kê & khung tên');
    assert.ok(/if \(!L\.fits && !opts\.basemap && target !== 'preview'\)/.test(src) && /phần ngoài khung sẽ bị cắt/.test(src),
        'L.fits === false → cảnh báo người dùng');
});

test('BĐ4: vùng cắt hoạt động thật — nét vượt khung không còn tô ra ngoài (canvas giả lập)', () => {
    // Mô phỏng tối thiểu: bộ ghi lệnh vẽ có clip hình chữ nhật, kiểm tra hành vi save/clip/restore của đoạn mã thật
    const src = cadMethod('exportPdf');
    const block = src.slice(src.indexOf('ctx.save();\n        ctx.beginPath();\n        ctx.rect(inX0'), src.indexOf('ctx.clip();') + 'ctx.clip();'.length);
    const log = [];
    const ctx = { save: () => log.push('save'), beginPath: () => log.push('begin'), rect: (...a) => log.push('rect:' + a.join(',')), clip: () => log.push('clip') };
    new Function('ctx', 'inX0', 'inY0', 'panelLineX', 'inH', block)(ctx, 236, 118, 2680, 2244);
    assert.deepStrictEqual(log, ['save', 'begin', 'rect:236,118,2444,2244', 'clip']);
});

test('BĐ15: SVG ghi tọa độ 2 số lẻ (không làm tròn số nguyên); PNG/PDF giữ làm tròn điểm ảnh', () => {
    const src = cadMethod('exportPdf');
    assert.ok(src.includes("const cvRound = (target === 'svg') ? (v => Math.round(v * 100) / 100) : Math.round;"));
    assert.ok(src.includes('const toCvX = (cadX) => cvRound((cadX - L.X0) * pxPerMeter);'));
    assert.ok(!src.includes('const toCvX = (cadX) => Math.round('));
    const cvRound = v => Math.round(v * 100) / 100;
    assert.strictEqual(cvRound(58.7149), 58.71);
});

// =====================================================================
// 5. [BĐ6 + AC8] Tỷ lệ "Tự động" chỉ trong dãy địa chính; lưới luôn 100 mm trên giấy (PDF/PNG/SVG/DXF dùng chung)
// =====================================================================
function layoutFn() {
    const src = cadMethod('_calculatePaperLayout');
    const m = src.match(/const standardScales = (\[[^\]]+\]);/);
    assert.ok(m, 'dãy tỷ lệ tự động khai báo ngay trong _calculatePaperLayout (hàm tự chứa, không phụ thuộc hằng toàn cục)');
    const scales = JSON.parse(m[1]);
    const obj = new Function('AppState', 'convertWgsToVn2k', `return ({ ${src} });`)({ kttVal: 105.75, scaleFactor: 0.9999 }, () => ({}));
    return { L: (spanE, spanN, paperW, paperH, scaleVal) => obj._calculatePaperLayout([{ vertices: [
        { x: 1191800, y: 603700 }, { x: 1191800 + spanN, y: 603700 + spanE }] }], { paperW, paperH, scaleVal: scaleVal || null }), scales };
}

test('BĐ6/AC8: dãy tỷ lệ tự động = 1:200, 500, 1000, 2000, 5000, 10000 (+25000, 50000)', () => {
    const { scales } = layoutFn();
    assert.deepStrictEqual(scales, [200, 500, 1000, 2000, 5000, 10000, 25000, 50000]);
});

test('BĐ6/AC8: tự động không còn ra tỷ lệ lẻ (dự án mẫu 109×111 m: A4 1:750 → 1:1000, A2 1:400 → 1:500, Thửa 12 A4 1:250 → 1:500)', () => {
    const { L, scales } = layoutFn();
    assert.strictEqual(L(109.2, 111.0, 297, 210).scaleVal, 1000);
    assert.strictEqual(L(109.2, 111.0, 594, 420).scaleVal, 500);
    assert.strictEqual(L(43.75, 33.19, 297, 210).scaleVal, 500);
    assert.strictEqual(L(5, 5, 297, 210).scaleVal, 200, 'thửa rất nhỏ → 1:200 (đầu dãy)');
    assert.strictEqual(L(3000, 3000, 297, 210).scaleVal, 25000);
    for (const span of [1, 30, 70, 150, 400, 900, 1800, 4000, 9000]) {
        const lay = L(span, span * 0.8, 297, 210);
        assert.ok(scales.includes(lay.scaleVal), `span ${span} m → 1:${lay.scaleVal} thuộc dãy địa chính`);
        assert.ok(lay.isAuto && lay.isStandardScale);
    }
});

test('BĐ6/AC8: lưới luôn 100 mm trên giấy, kể cả tỷ lệ tùy chỉnh (1:750 → 75 m)', () => {
    const { L } = layoutFn();
    for (const sc of [200, 500, 750, 1000, 1200, 2000, 5000, 10000, 25000, 50000]) {
        const lay = L(50, 50, 297, 210, sc);
        assert.strictEqual(lay.scaleVal, sc, 'tỷ lệ người dùng chọn được giữ nguyên');
        assert.strictEqual(lay.gridInterval / lay.S, 100, `1:${sc}: lưới ${lay.gridInterval} m = 100 mm`);
    }
    assert.strictEqual(L(50, 50, 297, 210, 200).gridInterval, 20, 'không sai số dấu phẩy động (0.1·200)');
    assert.strictEqual(L(50, 50, 297, 210, 750).isStandardScale, false, 'tỷ lệ lẻ được đánh dấu ngoài dãy');
});

test('BĐ6: nhãn chế độ Tự động không còn ghi "Chuẩn kỹ thuật"; tỷ lệ tùy chỉnh ngoài dãy có cảnh báo', () => {
    const src = cadMethod('checkScalePaperFit');
    assert.ok(!src.includes('Chuẩn kỹ thuật'));
    assert.ok(src.includes('Dãy tỷ lệ địa chính · lưới 10 cm trên giấy'));
    assert.ok(src.includes('Tỷ lệ tùy chỉnh ngoài dãy địa chính'));
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.ok(html.includes('<option value="auto" selected>⚡ Tự động (dãy tỷ lệ địa chính 1:200 – 1:10.000)</option>'));
    assert.ok(appJs.includes('"⚡ Tự động (dãy tỷ lệ địa chính 1:200 – 1:10.000)": "⚡ Auto (cadastral scale series 1:200 – 1:10,000)"'), 'khóa dịch tiếng Anh đồng bộ');
});

// =====================================================================
// 6. [BĐ5 một phần + ĐĐ15] Số thửa trên bản in/DXF lấy từ ký hiệu khối hoặc tên; diện tích bản in làm tròn 0.1 m²
// =====================================================================
function topFn(name) {
    const i = appJs.indexOf('function ' + name + '(');
    assert.ok(i >= 0, 'có hàm ' + name);
    const j = appJs.indexOf('\n}\n', i);
    return new Function(appJs.slice(i, j + 2) + '\nreturn ' + name + ';')();
}

test('BĐ5: cadParcelNumber — ký hiệu khối trước, rồi số trong tên ("Thửa 12" → 12), cuối cùng mới số thứ tự', () => {
    const f = topFn('cadParcelNumber');
    assert.strictEqual(f({ name: 'Thửa 12' }, 0), '12');
    assert.strictEqual(f({ name: 'THỬA 13' }, 1), '13');
    assert.strictEqual(f({ name: 'Thửa đất số 7a' }, 0), '7a');
    assert.strictEqual(f({ name: 'thua so 45' }, 0), '45');
    assert.strictEqual(f({ name: 'Khu A - Thửa 9' }, 0), '9');
    assert.strictEqual(f({ name: 'Thửa 3 (chủ A)' }, 0), '3');
    assert.strictEqual(f({ name: '15' }, 0), '15');
    assert.strictEqual(f({ name: 'Thửa 12', symbol: 'A1' }, 0), 'A1', 'ký hiệu người dùng đặt được ưu tiên');
    assert.strictEqual(f({ name: 'Đường đi' }, 2), '3', 'không có số thửa → số thứ tự');
    assert.strictEqual(f({ name: 'Thửa 1.250 m2' }, 4), '5', 'số có dấu chấm (diện tích) không bị hiểu là số thửa');
    assert.strictEqual(f({ name: 'Thửa 12'.normalize('NFD') }, 0), '12', 'tên dạng NFD vẫn nhận');
});

test('ĐĐ15: cadArea01 làm tròn 0.1 m², 0.05 lên đúng', () => {
    const f = topFn('cadArea01');
    assert.strictEqual(f(1451.82), '1451.8');
    assert.strictEqual(f(1451.85), '1451.9');
    assert.strictEqual(f(1.45), '1.5');
    assert.strictEqual(f(2.25), '2.3');
    assert.strictEqual(f(0), '0.0');
});

test('BĐ5: nguồn ký hiệu khối (MiniCAD + Xuất dữ liệu) và nhãn tâm thửa bản in dùng cadParcelNumber', () => {
    assert.ok(appJs.includes('symbol: s.symbol || cadParcelNumber(s, idx),'), '_getAllExportShapes: ký hiệu mặc định = số thửa trong tên (DXF/DGN/bảng dùng chung)');
    assert.ok(!appJs.includes('symbol: s.symbol || String(idx + 1),'));
    const payload = extractMethod('_cadExportPayload', appJs.indexOf('const appData = {'));
    assert.ok(payload.includes('if (!sh.symbol) sh.symbol = cadParcelNumber(sh, i);'), 'Xuất dữ liệu → bản vẽ cũng mang số thửa');
    const pdf = cadMethod('exportPdf');
    assert.ok(pdf.includes('const blockSymbol = cadParcelNumber(shape, shapeIdx);'));
    assert.ok(!pdf.includes('String(shapeIdx + 1)'), 'bản in không còn tự đánh số thứ tự thay số thửa');
});

test('ĐĐ15: bảng diện tích & nhãn S trên bản in làm tròn 0.1 m²; dòng tổng = tổng các số đã in', () => {
    const pdf = cadMethod('exportPdf');
    assert.ok(pdf.includes("isPoly ? cadArea01(area) : '--'"));
    assert.ok(pdf.includes('S = ${cadArea01(stats.area)} m²'));
    assert.ok(pdf.includes("const totRow = ['--', 'TỔNG CỘNG', cadArea01(printedTotalArea), totalPctVal];"));
    assert.ok(!pdf.includes('area.toFixed(2)') && !pdf.includes('measuredTotalArea.toFixed(2)'));
    const f = topFn('cadArea01');
    const areas = [10.04, 10.04, 10.04];   // tổng thật 30.12 → tổng các dòng in 10.0 × 3 = 30.0
    assert.strictEqual(f(areas.reduce((t, a) => t + Number(f(a)), 0)), '30.0');
});

// =====================================================================
// 7. [BĐ8] Huy hiệu tỷ lệ khi zoom: tính thật từ bản đồ (mét/điểm ảnh ở tâm, 96 dpi), không bảng cứng
// =====================================================================
function zoomIndicator() {
    const i = appJs.indexOf('const appMapZoomIndicator = {');
    const j = appJs.indexOf('    attach(map, containerOrId) {', i);
    return new Function('return (' + appJs.slice(i + 'const appMapZoomIndicator = '.length, j) + '});')();
}

test('BĐ8: tỷ lệ màn hình theo vĩ độ 10.78°, 96 dpi khớp bảng đối chiếu (z21 ≈1:280 … z12 ≈1:140.000)', () => {
    const zi = zoomIndicator();
    assert.ok(!/scaleTable/.test(appJs.slice(appJs.indexOf('const appMapZoomIndicator = {'), appJs.indexOf('    attach(map, containerOrId) {'))), 'bỏ bảng gán cứng');
    const expect = { 21: '≈1:280', 20: '≈1:550', 18: '≈1:2.200', 15: '≈1:18.000', 12: '≈1:140.000' };
    for (const [z, txt] of Object.entries(expect)) assert.strictEqual(zi.getScaleRatioText(Number(z), 10.78), txt, 'z' + z);
});

test('BĐ8: có map thì đo map.distance giữa 2 điểm ảnh cách 100 px ở tâm khung nhìn', () => {
    const zi = zoomIndicator();
    const calls = [];
    const fakeMap = {
        getSize: () => ({ x: 800, y: 600 }),
        containerPointToLatLng: (pt) => { calls.push(pt); return { px: pt[0] }; },
        distance: (a, b) => (b.px - a.px) * 0.25           // 0.25 m / px
    };
    // 0.25 m/px ÷ (0.0254/96 m/px) = 944.9 → 2 chữ số có nghĩa → 1:940
    assert.strictEqual(zi.getScaleRatioText(19, fakeMap), '≈1:940');
    assert.deepStrictEqual(calls, [[350, 300], [450, 300]], 'lấy mẫu ở tâm khung nhìn');
    const attach = extractMethod('attach', appJs.indexOf('const appMapZoomIndicator = {'));
    assert.ok(attach.includes('this.getScaleRatioText(currentZoom, map)'), 'huy hiệu truyền map vào để tính thật');
});

// =====================================================================
// 8. [BĐ9 một phần] Bản đồ Dự án: thước tỷ lệ mét; hộp đo 2 mốc ghi góc định hướng lưới từ ΔX, ΔY
// =====================================================================
test('BĐ9: initMap thêm L.control.scale (mét, không dặm/feet)', () => {
    const src = extractMethod('initMap', appJs.indexOf('const appMap = {'));
    assert.ok(/L\.control\.scale\(\{ metric: true, imperial: false[^}]*\}\)\.addTo\(map\)/.test(src));
});

function runMeasure(pA, pB) {
    const src = extractMethod('showPointMeasurement', appJs.indexOf('const appMap = {'));
    const els = { mapPointMeasureBox: { style: {} }, measureDetails: { innerHTML: '' } };
    const doc = { getElementById: id => els[id] };
    const Lstub = { polyline: () => ({ addTo: () => ({}) }) };
    const AppState = { leafletMap: { hasLayer: () => false, removeLayer() {} } };
    const geoStub = () => ({ distance: 33.2, azimuth: 0.0 });
    const esc = s => String(s).replace(/</g, '&lt;');
    const obj = new Function('AppState', 'L', 'document', 'calcGeoDistanceAndAzimuth', 'escapeHtml', `return ({ ${src} });`)(AppState, Lstub, doc, geoStub, esc);
    obj.showPointMeasurement(pA, pB);
    return els.measureDetails.innerHTML.replace(/<[^>]+>/g, '');
}

test('BĐ9: hộp đo M1→M2 ghi "Góc định hướng (lưới)" = atan2(ΔY, ΔX), không dùng phương vị trắc địa', () => {
    const M1 = { name: 'M1', lat: 10.776, lng: 106.7, x: 1191842.445, y: 603699.135, ktt: "105°45'" };
    const M2 = { name: 'M2', lat: 10.7763, lng: 106.7, x: 1191875.627, y: 603699.031, ktt: "105°45'" };
    const t = runMeasure(M1, M2);
    // α = atan2(-0.104, 33.182) = 359.82042° = 359°49'13.5" → 359°49'14"
    assert.ok(t.includes(`Góc định hướng (lưới): 359°49'14"`), t);
    assert.ok(t.includes('ΔX: +33.18 m') && t.includes('ΔY: -0.10 m'));
    assert.ok(!t.includes('Góc phương vị'), 'không còn nhãn "Góc phương vị" (WGS-84) đặt cạnh ΔX/ΔY lưới');
    assert.ok(t.includes('Cự ly lưới (mặt phẳng chiếu VN-2000): 33.18 m'));
});

test('BĐ9: 2 mốc khác KTT → không trộn ΔX/ΔY khác lưới, ghi rõ phương vị mặt cầu gần đúng', () => {
    const A = { name: 'A', lat: 10.776, lng: 106.7, x: 1191842.445, y: 603699.135, ktt: "105°45'" };
    const B = { name: 'B', lat: 10.7763, lng: 106.7, x: 1191875.6, y: 576000.0, ktt: "105°00'" };
    const t = runMeasure(A, B);
    assert.ok(t.includes('Phương vị trên mặt cầu (gần đúng)') && !t.includes('ΔX:'), t);
});

// =====================================================================
// 9. [BĐ14] Khung tên bản in: hệ tọa độ đủ KTT/múi/k0; ngày dd/mm/yyyy; viện dẫn TT 26/2024/TT-BTNMT
// =====================================================================
test('BĐ14: fmtDateVN thống nhất ngày dd/mm/yyyy (ô chọn ngày yyyy-mm-dd, toLocaleDateString d/m/yyyy)', () => {
    const f = topFn('fmtDateVN');
    assert.strictEqual(f('2026-12-02'), '02/12/2026');
    assert.strictEqual(f('2/12/2026'), '02/12/2026');
    assert.strictEqual(f('02.12.2026'), '02/12/2026');
    assert.strictEqual(f('Tháng 12/2026'), 'Tháng 12/2026', 'chữ tự do giữ nguyên');
    assert.match(f(''), /^\d{2}\/\d{2}\/\d{4}$/, 'trống → hôm nay dạng dd/mm/yyyy');
});

function crsLabelWith(state, ecm) {
    const i = appJs.indexOf('function printCrsLabel(');
    const src = appJs.slice(i, appJs.indexOf('\n}\n', i) + 2);
    return new Function('AppState', 'effectiveCentralMeridian', src + '\nreturn printCrsLabel();')(state, ecm);
}

test('BĐ14: dòng hệ tọa độ khung tên "Hệ tọa độ VN-2000, KTT 105°45\', múi 3°, k0 = 0.9999" theo múi đang dùng', () => {
    assert.strictEqual(crsLabelWith({ muiVal: 3, kttVal: 105.75 }), "Hệ tọa độ VN-2000, KTT 105°45', múi 3°, k0 = 0.9999");
    assert.strictEqual(crsLabelWith({ muiVal: 3, kttDeg: 104, kttMin: 30 }), "Hệ tọa độ VN-2000, KTT 104°30', múi 3°, k0 = 0.9999");
    // Múi 6°: dùng kinh tuyến giữa thực sự (hàm chung của nhóm Đo đạc, nếu đã có), k0 = 0.9996
    assert.strictEqual(crsLabelWith({ muiVal: 6, kttVal: 106.25 }, (k, m) => (m === 6 ? 105 : k)), "Hệ tọa độ VN-2000, KTT 105°00', múi 6°, k0 = 0.9996");
});

test('BĐ14: khung tên bản in dùng printCrsLabel + fmtDateVN; nguồn ngày MiniCAD và Xuất dữ liệu đã chuẩn hóa', () => {
    const pdf = cadMethod('exportPdf');
    assert.ok(pdf.includes('fillTextFit(ctx, printCrsLabel(), pX + Math.round(2.5 * pxPerMm), startY4 + Math.round(3.2 * pxPerMm), pW - Math.round(5 * pxPerMm));'),
        'dòng hệ tọa độ trải hết bề rộng khung tên (không bị nén ngang trong nửa cột)');
    assert.ok(pdf.includes('`Ngày lập: ${fmtDateVN(meta.drawingDate)}`'));
    assert.ok(!pdf.includes('`Hệ VN-2000 ('), 'bỏ dòng cũ thiếu múi/k0');
    assert.ok(cadMethod('_getExportMeta').includes("const drawingDate = fmtDateVN(document.getElementById('cadExportDate')?.value);"));
    assert.ok(extractMethod('_cadExportPayload', appJs.indexOf('const appData = {')).includes('drawingDate: fmtDateVN(o.meta.drawingDate)'));
});

test('BĐ14: viện dẫn quy phạm bản đồ địa chính cập nhật TT 26/2024/TT-BTNMT, khóa dịch đồng bộ', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const left = html.split('\n').filter(l => l.includes('25/2014'));
    assert.deepStrictEqual(left.map(l => l.trim()), ['đo đạc lập bản đồ địa chính (hiệu lực từ 15/01/2025, thay Thông tư 25/2014/TT-BTNMT).</div>'],
        'index.html chỉ còn nhắc TT 25/2014 ở câu "thay Thông tư 25/2014"');
    for (const key of [
        'Quản lý Lớp (Layer) chuẩn Thông tư 26/2024/TT-BTNMT: Bật/Tắt, Khóa/Mở, Màu sắc',
        'Lớp vẽ hiện hành (Chuẩn TT 26/2024/TT-BTNMT) - Nhấp để chuyển hoặc quản lý lớp',
        '📑 Quản Lý Lớp (Layer) Chuẩn TT 26/2024/TT-BTNMT',
        'Thông tư số 26/2024/TT-BTNMT:',
        'Ngày 26/11/2024 của Bộ Tài nguyên và Môi trường quy định kỹ thuật về đo đạc lập bản đồ địa chính (hiệu lực từ 15/01/2025, thay Thông tư 25/2014/TT-BTNMT).'
    ]) {
        assert.ok(appJs.includes(JSON.stringify(key) + ':'), 'có khóa dịch: ' + key);
        assert.ok(html.replace(/\s+/g, ' ').includes(key), 'index.html có đúng chuỗi: ' + key);
    }
    assert.ok(!appJs.includes('"Thông tư số 25/2014/TT-BTNMT:"') && !appJs.includes('Ngày 19/05/2014 của Bộ'), 'bỏ khóa dịch cũ');
});

// =====================================================================
// 10. [BĐ11] Nắn ảnh georef: câu thông báo theo phương pháp; σ0 = √(Σv²/(2n−6)) khi n ≥ 4
// =====================================================================
const Georef = require('../src/core/georef.js');
const GP = [{ u: 0, v: 0, y: 600000, x: 1200000 }, { u: 1000, v: 0, y: 600500, x: 1200000 },
    { u: 0, v: 800, y: 600000, x: 1199600 }, { u: 1000, v: 800, y: 600503, x: 1199598 }];

test('BĐ11: fitAffine trả σ0 với số dư 2n − 6 (affine) — 4 điểm: RMS 0.90 m, σ0 1.27 m', () => {
    const cps = n => GP.slice(0, n).map(p => ({ u: p.u, v: p.v, e: p.y, n: p.x }));
    const f4 = Georef.fitAffine(cps(4));
    assert.strictEqual(f4.redundancy, 2);
    assert.ok(Math.abs(f4.rms - 0.9014) < 1e-3, String(f4.rms));
    assert.ok(Math.abs(f4.sigma0 - 1.2748) < 1e-3, String(f4.sigma0));
    const vv = f4.residuals.reduce((s, r) => s + r * r, 0);
    assert.ok(Math.abs(f4.sigma0 - Math.sqrt(vv / (2 * 4 - 6))) < 1e-12);
    assert.strictEqual(Georef.fitAffine(cps(3)).sigma0, null, '3 điểm affine: vừa đủ, không có σ0');
    assert.strictEqual(Georef.fitAffine(cps(2)).sigma0, null, '2 điểm Helmert: vừa đủ, không có σ0');
});

function renderFitText(n) {
    const src = extractMethod('_renderFit', appJs.indexOf('const appPlanOverlay = {'));
    const ctl = extractMethod('_controlPoints', appJs.indexOf('const appPlanOverlay = {'));
    const info = { textContent: '', style: {} };
    const doc = { getElementById: id => (id === 'planOvFitInfo' ? info : (id === 'planOvApply' ? { disabled: true } : null)) };
    const obj = new Function('document', 'Georef', `return ({ ${ctl}, ${src} });`)(doc, Georef);
    obj._draft = { points: GP.slice(0, n).map(p => Object.assign({}, p)) };
    obj._renderFit();
    return info.textContent;
}

test('BĐ11: thông báo nắn ảnh đúng theo số điểm/phương pháp (không còn "Thêm điểm thứ 3" khi đã có 3 điểm)', () => {
    const t2 = renderFitText(2), t3 = renderFitText(3), t4 = renderFitText(4);
    assert.ok(t2.startsWith('2 điểm (dời + xoay + tỉ lệ đều) vừa đủ, chưa có số dư') && t2.includes('Cần ≥ 4 điểm'), t2);
    assert.ok(t3.startsWith('3 điểm (affine) vừa đủ, chưa có số dư để kiểm tra') && t3.includes('Cần ≥ 4 điểm'), t3);
    assert.ok(!t3.includes('2 điểm') && !t3.includes('Thêm điểm thứ 3'), 'câu 3 điểm không còn mô tả nhầm 2 điểm');
    assert.ok(t4.includes('σ0 = ±1.27 m (số dư 2)') && t4.includes('RMS ±0.90 m'), t4);
});
