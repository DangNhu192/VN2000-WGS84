// v2.8.66 — NHÓM ĐO ĐẠC: các lỗi chuyên môn trắc địa theo báo cáo soát xét (ĐĐ1…ĐĐ14).
// Số liệu đối chiếu: PROJ 9.8.1 / pyproj 3.8.0 (EPSG:6960 cho 7 tham số VN-2000 → WGS-84).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const g = require('../geodesy.js');
const rz = require('../vn2000-rezone.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---------------------------------------------------------------- ĐĐ1
test('ĐĐ1: Đổi KTT/Múi trả lat/lng là WGS-84 thật, không phải B,L VN-2000 (lệch ~225 m)', () => {
    // X=1 191 842,445; Y=603 699,135 theo KTT 105°45' múi 3° ⇔ WGS-84 (10.776, 106.700)
    const res = rz.convertAll([{ name: 'M1', x: 1191842.445, y: 603699.135 }],
        { ktt: 105.75, zone: 3 }, { ktt: 107.75, zone: 3 }, g.convertVn2kToVn2k);
    const r = res[0];
    assert.equal(r.ok, true);
    assert.ok(Math.abs(r.lat - 10.776) < 1e-7, `lat=${r.lat}`);
    assert.ok(Math.abs(r.lng - 106.700) < 1e-7, `lng=${r.lng}`);
    // B,L VN-2000 vẫn giữ ở trường riêng để không ai nhầm là WGS-84
    assert.ok(Math.abs(r.bVn2000 - 10.7770185) < 1e-6, `bVn2000=${r.bVn2000}`);
    assert.ok(Math.abs(r.lVn2000 - 106.6982138) < 1e-6, `lVn2000=${r.lVn2000}`);
    // Lệch giữa B,L VN-2000 và WGS-84 cỡ 225 m — chính là sai số cũ
    const dN = (r.bVn2000 - r.lat) * 110574, dE = (r.lVn2000 - r.lng) * 111320 * Math.cos(r.lat * Math.PI / 180);
    assert.ok(Math.hypot(dN, dE) > 200, 'B,L VN-2000 khác WGS-84 hàng trăm mét');
});

test('ĐĐ1: đổi sang múi 6° cũng trả WGS-84 thật (theo KTT/múi đích)', () => {
    const a = g.convertWgsToVn2k(21.0285, 105.8542, 105.0, 0.9999);
    const [r] = rz.convertAll([{ name: 'HN', x: a.X, y: a.Y }], { ktt: 105.0, zone: 3 }, { ktt: 105.0, zone: 6 }, g.convertVn2kToVn2k);
    assert.ok(Math.abs(r.lat - 21.0285) < 1e-7 && Math.abs(r.lng - 105.8542) < 1e-7, `${r.lat}, ${r.lng}`);
});

// ---------------------------------------------------------------- ĐĐ2
test('ĐĐ2: effectiveCentralMeridian — múi 3° giữ KTT tỉnh, múi 6° về 105°/111°/117°', () => {
    assert.equal(g.effectiveCentralMeridian(105.75, 3), 105.75);
    assert.equal(g.effectiveCentralMeridian(105.75, 6), 105);
    assert.equal(g.effectiveCentralMeridian(107.75, 6), 105);
    assert.equal(g.effectiveCentralMeridian(108.25, 6), 111);
    assert.equal(g.effectiveCentralMeridian(113.99, 6), 111);
    assert.equal(g.effectiveCentralMeridian(114, 6), 117);
    assert.equal(g.utmZoneNumber(105), 48);
    assert.equal(g.utmZoneNumber(111), 49);
    assert.equal(g.utmZoneNumber(117), 50);
    assert.equal(g.zoneDisplayLabel(105.75, 6), 'Múi 48 (KTT 105°)');
    assert.equal(g.zoneDisplayLabel(108.5, 6), 'Múi 49 (KTT 111°)');
    assert.equal(g.zoneDisplayLabel(105.75, 3), "Múi 3° (KTT 105°45')");
});

test('ĐĐ2: TP.HCM (10.776, 106.70) múi 6° với KTT tỉnh 105°45\' → chiếu theo 105° (khớp PROJ ±0.01 m)', () => {
    // PROJ: +proj=tmerc +lon_0=105 +k=0.9996 +x_0=500000 + towgs84 (coordinate frame) → E 685 682.894, N 1 191 839.101
    const v = g.convertWgsToVn2k(10.776, 106.70, 105.75, 0.9996);
    assert.ok(Math.abs(v.Y - 685682.894) < 0.01, `Y=${v.Y}`);
    assert.ok(Math.abs(v.X - 1191839.101) < 0.01, `X=${v.X}`);
    // Trước đây (KTT 105°45' + k0 0.9996) ra Y=603 668.022 — lệch ΔY ≈ 82 km so với chuẩn
    assert.ok(Math.abs(v.Y - 603668.022) > 80000);
    // Đi ngược về đúng điểm
    const w = g.convertVn2kToWgs(v.X, v.Y, 105.75, 0.9996);
    assert.ok(Math.abs(w.lat - 10.776) < 1e-8 && Math.abs(w.lng - 106.70) < 1e-8);
    // Lớp tương thích VN2000.wgs84ToVn2000(..., mui 6) cũng dùng cùng kinh tuyến giữa
    const legacy = g.convertWgsToVn2k(10.776, 106.70, 105, 0.9996);
    assert.ok(Math.abs(legacy.X - v.X) < 1e-6 && Math.abs(legacy.Y - v.Y) < 1e-6);
});

test('ĐĐ2: đổi KTT/múi sang múi 6° dùng 105°, và normalizeSurveyPoints (xuất file) cũng vậy', () => {
    const a = g.convertWgsToVn2k(10.776, 106.70, 105.75, 0.9999);
    const r = g.convertVn2kToVn2k(a.X, a.Y, 105.75, 0.9999, 105.75, 0.9996);
    assert.ok(Math.abs(r.Y - 685682.894) < 0.01 && Math.abs(r.X - 1191839.101) < 0.01, `${r.X} ${r.Y}`);
    const [p] = g.normalizeSurveyPoints([{ name: 'A', lat: 10.776, lng: 106.70 }], { ktt: 105.75, mui: 6 });
    assert.ok(Math.abs(p.y - 685682.894) < 0.01 && Math.abs(p.x - 1191839.101) < 0.01);
});

test('ĐĐ2: giao diện hiển thị "Múi 48 (KTT 105°)" khi chọn múi 6°; rezone đọc múi 6° theo 105°/111°', () => {
    const app = read('app.js');
    assert.match(app, /zone6Lbl = \(AppState\.muiVal === 6 && typeof zoneDisplayLabel === 'function'\)/);
    assert.match(app, /Đã chọn \$\{zoneDisplayLabel\(AppState\.kttVal, 6\)\}/);
    assert.match(read('vn2000-rezone.js'), /zone === 6 && Number\.isFinite\(ktt\) && typeof root\.effectiveCentralMeridian === 'function'/);
});

// ---------------------------------------------------------------- ĐĐ3
const CadGeo = require('../src/core/cad_geometry.js');
const P = arr => arr.map(([x, y]) => ({ x, y }));

test('ĐĐ3: tách thửa chữ U (700 m²) bằng đường X=20 cắt ranh 4 lần → TỪ CHỐI, không ra 100 + 600 m²', () => {
    const U = P([[30, 0], [0, 0], [0, 30], [30, 30], [30, 20], [10, 20], [10, 10], [30, 10]]);
    assert.equal(CadGeo.calculateArea(U), 700);
    const r = CadGeo.splitPolygon(U, { x: 20, y: -5 }, { x: 20, y: 40 });
    assert.equal(r.success, false);
    assert.equal(r.code, 'MULTI_CROSSING');
    assert.equal(r.intersections.length, 4);
    assert.match(r.error, /cắt ranh thửa nhiều lần \(4 giao điểm\) — tách từng phần/);
});

test('ĐĐ3: thửa chữ U cắt đúng 2 điểm (X=5) vẫn tách được, ΣS_con = S_mẹ = 700 m²', () => {
    const U = P([[30, 0], [0, 0], [0, 30], [30, 30], [30, 20], [10, 20], [10, 10], [30, 10]]);
    const r = CadGeo.splitPolygon(U, { x: 5, y: -5 }, { x: 5, y: 40 });
    assert.equal(r.success, true);
    assert.deepEqual([r.areaA, r.areaB].sort((a, b) => a - b), [150, 550]);
    assert.equal(CadGeo.findSelfIntersection(r.polygonA), null);
    assert.equal(CadGeo.findSelfIntersection(r.polygonB), null);
    assert.equal(r.intersections[0].rawX, undefined, 'không rò trường nội bộ ra kết quả');
});

test('ĐĐ3: đường cắt xiên trên tọa độ VN-2000 thật — làm tròn giao điểm 1 mm không gây báo lỗi giả', () => {
    const X0 = 1191800, Y0 = 603700;
    const R = P([[X0, Y0], [X0, Y0 + 30], [X0 + 40, Y0 + 30], [X0 + 40, Y0]]);
    const r = CadGeo.splitPolygon(R, { x: X0 + 12.34567, y: Y0 - 5 }, { x: X0 + 17.88881, y: Y0 + 40 });
    assert.equal(r.success, true, r.error);
    assert.ok(Math.abs(r.areaA + r.areaB - 1200) < 0.01, `${r.areaA + r.areaB}`);
});

test('ĐĐ3: findSelfIntersection bắt hình số 8 và trường hợp chạm thẳng hàng', () => {
    assert.deepEqual(CadGeo.findSelfIntersection(P([[0, 0], [10, 10], [10, 0], [0, 10]])), [0, 2]);
    // Đỉnh (5,0) chạm vào giữa cạnh khác (thẳng hàng, không cắt chéo "thật")
    assert.ok(CadGeo.findSelfIntersection(P([[0, 0], [10, 0], [10, 10], [5, 0.0], [0, 10]])));
    assert.equal(CadGeo.findSelfIntersection(P([[0, 0], [10, 0], [10, 10], [0, 10]])), null);
});
