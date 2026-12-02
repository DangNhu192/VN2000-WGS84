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
