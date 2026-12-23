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

// ---------------------------------------------------------------- Nạp app.js trong Node (DOM giả lập)
let _app = null;
function loadApp() {
    if (_app) return _app;
    const ctx2d = new Proxy({}, { get: () => () => ({ width: 10 }) });
    const mkEl = () => ({
        value: '', innerText: '', innerHTML: '', textContent: '', style: {}, dataset: {},
        classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
        addEventListener() {}, removeEventListener() {}, appendChild() {}, setAttribute() {},
        querySelector: () => null, querySelectorAll: () => [], getContext: () => ctx2d
    });
    global.window = global.window || { addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
    global.document = global.document || {
        addEventListener() {}, removeEventListener() {}, body: { classList: { add() {}, remove() {} } },
        elements: {}, activeElement: null,
        getElementById(id) { return this.elements[id] || (this.elements[id] = mkEl()); },
        querySelector: () => null, querySelectorAll: () => [], createElement: () => mkEl()
    };
    global.triggerHaptic = () => {};
    global.toasts = [];
    global.showToast = (msg, isErr) => { global.toasts.push(String(msg)); };
    global.safeStorage = { setItem() {}, getItem: () => null };
    global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    Object.assign(global, g); // hàm geodesy toàn cục như trên trình duyệt
    _app = require('../app.js');
    return _app;
}
const el = id => global.document.getElementById(id);

// Cắt nguyên văn method của một object trong app.js (appCadTool… không được export) để chạy trong sandbox.
const APP_SRC = read('app.js');
function extractMethod(objName, name) {
    const from = APP_SRC.indexOf(`const ${objName} = {`);
    if (from < 0) throw new Error('Không tìm thấy ' + objName);
    const start = APP_SRC.indexOf('\n    ' + name + '(', from);
    if (start < 0) throw new Error('Không tìm thấy method: ' + name);
    let pd = 0, pc = -1;
    for (let j = APP_SRC.indexOf('(', start); j < APP_SRC.length; j++) {
        if (APP_SRC[j] === '(') pd++;
        else if (APP_SRC[j] === ')') { pd--; if (pd === 0) { pc = j; break; } }
    }
    const open = APP_SRC.indexOf('{', pc);
    let depth = 0;
    for (let j = open; j < APP_SRC.length; j++) {
        if (APP_SRC[j] === '{') depth++;
        else if (APP_SRC[j] === '}') { depth--; if (depth === 0) return APP_SRC.slice(start + 1, j + 1); }
    }
    throw new Error('Ngoặc nhọn không cân bằng: ' + name);
}
function sandboxObj(objName, methods, env = {}, extra = '') {
    const base = Object.assign({}, g, {
        AppState: { kttVal: 105.75, kttDeg: 105, kttMin: 45, muiVal: 3, scaleFactor: 0.9999, formatType: 0 },
        showToast: () => {}, triggerHaptic: () => {}, escapeHtml: s => String(s),
        document: { getElementById: () => null }
    }, env);
    const names = Object.keys(base);
    const src = methods.map(m => extractMethod(objName, m)).join(',\n');
    return new Function(...names, `return ({ ${src}${extra ? ',' + extra : ''} });`)(...names.map(n => base[n]));
}

// ---------------------------------------------------------------- ĐĐ4
function pitVolume(rectW, rectL, h, m) {
    const { appElevationProfile } = loadApp();
    // Đáy hình chữ nhật, cao độ tự nhiên = h, cao độ đáy thiết kế = 0
    appElevationProfile.pitPoints = [
        { name: 'A', x: 1000, y: 500, z: h }, { name: 'B', x: 1000 + rectL, y: 500, z: h },
        { name: 'C', x: 1000 + rectL, y: 500 + rectW, z: h }, { name: 'D', x: 1000, y: 500 + rectW, z: h }
    ];
    el('txtPitDesignH').value = '0';
    el('txtPitTalusM').value = String(m);
    el('txtPitSlopeAngleAlpha').value = '45';
    el('txtPitBulkingK').value = '1.25';
    el('txtPitTruckV').value = '10';
    appElevationProfile.calculateAndRenderPit();
    return appElevationProfile.lastPitStats;
}

test('ĐĐ4: khối lượng hố đào theo công thức lăng trụ với F_giữa thật (bảng báo cáo chuyên gia)', () => {
    // [đáy rộng, dài, h, m, V đúng]; V của app cũ (chóp cụt): 904.4 / 759.7 / 119.8 / 2050.7
    for (const [w, l, h, m, vOk] of [[10, 20, 3, 1, 906.0], [2, 50, 3, 1, 804.0], [1, 30, 2, 0.5, 124.7], [30, 30, 2, 1, 2050.7]]) {
        const st = pitVolume(w, l, h, m);
        // Kiểm chứng giải tích cho hình chữ nhật: V = F1·h + P1·m·h²/2 + 4·m²·h³/3
        const exact = w * l * h + 2 * (w + l) * m * h * h / 2 + 4 * m * m * h ** 3 / 3;
        assert.ok(Math.abs(st.vDao - exact) < 1e-6, `${w}x${l}: ${st.vDao} ≠ ${exact}`);
        assert.equal(st.vDao.toFixed(1), vOk.toFixed(1), `${w}x${l} h${h} m${m}`);
    }
    const ditch = pitVolume(2, 50, 3, 1);
    assert.equal(ditch.f2.toFixed(1), '448.0');
    assert.equal(ditch.fMid.toFixed(1), '265.0');
});

test('ĐĐ4: tự nhiên thấp hơn cao độ đáy (đắp) → không đào, V = 0 và báo rõ', () => {
    const { appElevationProfile } = loadApp();
    global.toasts.length = 0;
    appElevationProfile._pitNoCutWarned = false;
    appElevationProfile.pitPoints = [
        { x: 0, y: 0, z: 1 }, { x: 10, y: 0, z: 1 }, { x: 10, y: 10, z: 1 }, { x: 0, y: 10, z: 1 }
    ];
    el('txtPitDesignH').value = '2.0';
    el('txtPitTalusM').value = '1';
    appElevationProfile.calculateAndRenderPit();
    const st = appElevationProfile.lastPitStats;
    assert.equal(st.vDao, 0, 'không còn khối lượng đào giả (trước đây ép h = 0.1 m)');
    assert.equal(st.noCut, true);
    assert.equal(st.hBar, 0);
    assert.match(el('resPitInSituVol').innerText, /không đào/);
    assert.equal(appElevationProfile._pitNoCutWarned, true, 'đã báo "Không đào" (showToast nội bộ của app.js)');
    assert.match(read('app.js'), /showToast\(`⚠️ Không đào: cao độ tự nhiên TB/);
});

test('ĐĐ4: nhãn công thức là lăng trụ, không còn "Chóp cụt"', () => {
    const html = read('index.html');
    assert.ok(!/Chóp\s+cụt/.test(html.replace(/\s+/g, ' ')), 'index.html không còn nhãn Chóp cụt');
    assert.match(html, /Lăng trụ: V = h\/6·\(F₁\+F₂\+4F_giữa\)/);
});

// ---------------------------------------------------------------- ĐĐ5
function profileRun(vals) {
    const { appElevationProfile } = loadApp();
    // 2 cọc cách 10 m, tự nhiên 0.00 m; tuyến thiết kế bằng z0 (độ dốc 0) → chiều cao đắp h = z0
    appElevationProfile.alignPoints = [{ name: 'C1', x: 0, y: 0, z: 0 }, { name: 'C2', x: 10, y: 0, z: 0 }];
    el('txtProfileDesignZ0').value = vals.z0;
    el('txtProfileSlope').value = vals.slope ?? '0';
    el('txtProfileWidthB').value = vals.B;
    el('txtProfileTaluyM').value = vals.m;
    appElevationProfile.calculateAndRender();
    return appElevationProfile.profileData;
}

test('ĐĐ5: trắc dọc — m = 0 (tường đứng) và B = 0 (rãnh V) được dùng đúng, không bị thay bằng 1.0 / 6.0', () => {
    // h = 2: F = B·h + m·h²
    let d = profileRun({ z0: '2', B: '5', m: '0' });
    assert.equal(d[0].area, 10, 'm=0 → F = 5·2 = 10 m² (cũ: dùng m=1 → 14 m²)');
    d = profileRun({ z0: '2', B: '0', m: '1' });
    assert.equal(d[0].area, 4, 'B=0 → F = 1·2² = 4 m² (cũ: dùng B=6 → 16 m²)');
    assert.equal(d[1].fillVol, 40, 'V = (4+4)/2 · 10 = 40 m³');
});

test('ĐĐ5: cao độ thiết kế 0.00 m (hệ Hòn Dấu, ĐBSCL) là hợp lệ; ô rỗng mới dùng mặc định', () => {
    const { appElevationProfile } = loadApp();
    appElevationProfile.alignPoints = [{ name: 'C1', x: 0, y: 0, z: 1.5 }, { name: 'C2', x: 10, y: 0, z: 1.5 }];
    el('txtProfileDesignZ0').value = '0';
    el('txtProfileSlope').value = '0';
    el('txtProfileWidthB').value = '4';
    el('txtProfileTaluyM').value = '';
    appElevationProfile.calculateAndRender();
    const d = appElevationProfile.profileData;
    assert.equal(d[0].zDesign, 0, 'z0 = 0 giữ nguyên (cũ: thay bằng cao độ cọc 1 = 1.5)');
    assert.equal(d[0].deltaH, -1.5);
    assert.equal(d[0].area, 4 * 1.5 + 1.0 * 1.5 * 1.5, 'm rỗng → mặc định 1.0');
});

test('ĐĐ5: hố đào — m = 0 (vách đứng có cừ) không bị thay bằng 0.58', () => {
    const st = pitVolume(10, 20, 3, 0);
    assert.equal(st.m, 0);
    assert.equal(st.vDao.toFixed(3), (10 * 20 * 3).toFixed(3), 'V = F·h = 600 m³');
});

// ---------------------------------------------------------------- ĐĐ6 (+ĐĐ10, ĐĐ12)
test('ĐĐ6: formatLatLong làm tròn trên tổng số giây/phút (có nhớ), không ra 60″ / 60′', () => {
    assert.equal(g.formatLatLong(10.99999999999, 2), `11° 0' 0.0000"`);
    assert.equal(g.formatLatLong(10.99999999999, 1), `11° 0.000000'`);
    assert.equal(g.formatLatLong(105.74999999999, 2), `105° 45' 0.0000"`);
    assert.equal(g.formatLatLong(10.9999999, 2), `10° 59' 59.9996"`);  // cũ: 10° 59' 60.00"
    assert.equal(g.formatLatLong(10.9999999, 1), `10° 59.999994'`);    // cũ: 10° 60.0000'
    assert.equal(g.formatLatLong(10.776, 0), '10.77600000°');
    assert.equal(g.formatLatLong(-10.5, 2), `-10° 30' 0.0000"`);
    for (let i = 0; i < 5000; i++) {
        const v = 8 + Math.random() * 16;
        assert.ok(!/ 60\.0+'|' 60\.0+"/.test(g.formatLatLong(v, 1) + g.formatLatLong(v, 2)), String(v));
    }
});

test('ĐĐ6: đổi VN→WGS, định dạng, đọc lại, đổi WGS→VN — sai mặt bằng ≤ 5 mm ở cả 3 kiểu (cũ: 7.6 / 12.9 / 21.3 cm)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const worst = [0, 0, 0];
    for (let i = 0; i < 2000; i++) {
        const X = 950000 + rnd() * 1600000, Y = 350000 + rnd() * 300000, ktt = 103 + rnd() * 5;
        const w = g.convertVn2kToWgs(X, Y, ktt, 0.9999);
        for (const t of [0, 1, 2]) {
            const lat = g.parseCoordinateNumber(g.formatLatLong(w.lat, t));
            const lng = g.parseCoordinateNumber(g.formatLatLong(w.lng, t));
            const v = g.convertWgsToVn2k(lat, lng, ktt, 0.9999);
            worst[t] = Math.max(worst[t], Math.hypot(v.X - X, v.Y - Y));
        }
    }
    worst.forEach((e, t) => assert.ok(e < 0.005, `kiểu ${t}: sai ${(e * 1000).toFixed(1)} mm`));
});

test('ĐĐ12: góc định hướng có nhớ — geodesy.calculateDistanceAndAzimuth và bảng cạnh MiniCAD (azFormatted)', () => {
    const a = (45 + 59 / 60 + 59.97 / 3600) * Math.PI / 180;
    const r = g.calculateDistanceAndAzimuth(0, 0, 100 * Math.cos(a), 100 * Math.sin(a));
    assert.deepEqual([r.dDeg, r.dMin, r.dSec], [46, 0, 0], 'cũ: 45° 59\' 60.0"');
    const r2 = g.calculateDistanceAndAzimuth(0, 0, 100, -1e-9);
    assert.deepEqual([r2.dDeg, r2.dMin, r2.dSec], [0, 0, 0], '359°59\'59.99…" → 0°00\'00.0"');

    const appCadTool = sandboxObj('appCadTool', ['calculateAreaAndPerimeter', '_normalizeVertex']);
    const az = (45 + 59 / 60 + 59.7 / 3600) * Math.PI / 180;
    const A = { name: 'A', x: 1191800, y: 603700 };
    const B = { name: 'B', x: A.x + 100 * Math.cos(az), y: A.y + 100 * Math.sin(az) };
    const st = appCadTool.calculateAreaAndPerimeter([A, B], 'polyline');
    assert.equal(st.edges[0].azFormatted, `46°00'00"`, 'cũ: 45°59\'60"');

    const C = require('../assistant-core.js');
    assert.equal(C.fmtAzimuth(45 + 59 / 60 + 59.97 / 3600), `46°00'00.0"`);
});

// ---------------------------------------------------------------- ĐĐ11
test('ĐĐ11: checkPolygonSelfIntersection bắt hình số 8, đỉnh chạm cạnh, cạnh chồng thẳng hàng; bỏ qua vòng khép GIS', () => {
    const chk = pts => g.checkPolygonSelfIntersection(P(pts)).val;
    assert.equal(chk([[0, 0], [10, 10], [10, 0], [0, 10]]).hasSelfIntersection, true, 'hình số 8');
    // Đỉnh (5,0) chạm giữa cạnh 1-2 (bản cũ so sánh ">" nghiêm ngặt nên bỏ sót)
    const touch = chk([[0, 0], [10, 0], [10, 10], [5, 0], [0, 10]]);
    assert.equal(touch.hasSelfIntersection, true, 'đỉnh chạm cạnh');
    // Cạnh 4-5 chồng thẳng hàng lên cạnh 1-2
    assert.equal(chk([[0, 0], [10, 0], [10, 10], [6, 0], [3, 0], [0, 10]]).hasSelfIntersection, true, 'cạnh chồng');
    // Không báo nhầm: vòng khép kín (đỉnh cuối = đỉnh đầu) và đỉnh trùng liên tiếp
    assert.equal(chk([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]).hasSelfIntersection, false);
    assert.equal(chk([[0, 0], [10, 0], [10, 0], [10, 10], [0, 10]]).hasSelfIntersection, false);
    // Tọa độ VN-2000 thật (cỡ 1e6) cũng không báo nhầm
    assert.equal(chk([[1191800, 603700], [1191800.123, 603730.456], [1191840.789, 603730.001], [1191840.5, 603700.2]]).hasSelfIntersection, false);
    // Số thứ tự cạnh trong cảnh báo theo đỉnh gốc
    assert.match(chk([[0, 0], [10, 10], [10, 0], [0, 10], [0, 0]]).warning, /Cạnh \[1-2\] và cạnh \[3-4\]/);
});

test('ĐĐ11: Bài toán diện tích — ranh hình số 8 KHÔNG ra diện tích (cũ: S = 0.00 m²), báo cặp cạnh lỗi', () => {
    const els = { boxAreaResult: { style: {} }, resAreaContent: { innerHTML: '' } };
    const toasts = [];
    const AppState = { boundaryPoints: P([[0, 0], [10, 10], [10, 0], [0, 10]]).map(p => ({ X: p.x, Y: p.y })) };
    const geo = sandboxObj('appGeodesy', ['calcArea'], {
        AppState, document: { getElementById: id => els[id] || null }, showToast: m => toasts.push(m)
    });
    // Công thức Gauss cho 0 vì hai thùy 25 m² triệt tiêu — chính là lỗi cũ
    assert.equal(g.calculatePolygonAreaAndPerimeter(AppState.boundaryPoints).area, 0);
    geo.calcArea();
    assert.match(els.resAreaContent.innerHTML, /tự cắt — không tính diện tích/);
    assert.match(els.resAreaContent.innerHTML, /Cạnh \[1-2\] và cạnh \[3-4\]/);
    assert.ok(!/S = /.test(els.resAreaContent.innerHTML), 'không in diện tích');
    assert.ok(toasts.some(t => /Không tính diện tích/.test(t)));
    // Thửa hợp lệ vẫn tính bình thường
    AppState.boundaryPoints = [{ X: 0, Y: 0 }, { X: 0, Y: 10 }, { X: 10, Y: 10 }, { X: 10, Y: 0 }];
    geo.calcArea();
    assert.match(els.resAreaContent.innerHTML, /S = 100\.00 m²/);
});

test('ĐĐ11: MiniCAD cảnh báo khối tự cắt khi lưu và khi mở xuất bản vẽ (không chặn vẽ)', () => {
    const cad = sandboxObj('appCadTool', ['selfIntersectionReport']);
    const rep = cad.selfIntersectionReport([
        { name: 'Thửa 1', mode: 'polygon', vertices: P([[0, 0], [10, 10], [10, 0], [0, 10]]) },
        { name: 'Thửa 2', mode: 'polygon', vertices: P([[0, 0], [10, 0], [10, 10], [0, 10]]) },
        { name: 'Tuyến 1', mode: 'polyline', vertices: P([[0, 0], [10, 10], [10, 0], [0, 10]]) }
    ]);
    assert.deepEqual(rep.map(o => o.name), ['Thửa 1']);
    assert.match(rep[0].warning, /Cạnh \[1-2\] và cạnh \[3-4\]/);
    const save = extractMethod('appCadTool', 'saveAndStartNewShape');
    assert.match(save, /this\.selfIntersectionReport\(\[this\.savedShapes\[this\.savedShapes\.length - 1\]\]\)/);
    assert.match(save, /this\.savedShapes\.push\(/, 'vẫn lưu khối (không chặn)');
    assert.match(extractMethod('appCadTool', 'openExportModal'), /selfIntersectionReport\(allShapes\)/);
    // Nét vẽ đang vẽ dùng chung bộ kiểm tra geodesy (bắt cả chạm thẳng hàng)
    assert.match(extractMethod('appCadTool', 'checkSelfIntersection'), /checkPolygonSelfIntersection\(pts\)/);
});

// ---------------------------------------------------------------- ĐĐ8 (một phần)
function stakeoutSandbox(state) {
    const els = {};
    // Phần tử giả: classList gắn với className như DOM thật (gán className là xóa các lớp cũ)
    const mk = () => {
        const e = { innerText: '', className: '', style: {} };
        e.classList = { add: c => { e.className = (e.className + ' ' + c).trim(); }, contains: c => e.className.split(/\s+/).includes(c) };
        return e;
    };
    const ref = {};
    const AppState = Object.assign({ kttVal: 105.75, kttDeg: 105, kttMin: 45, muiVal: 3, scaleFactor: 0.9999 }, state);
    const obj = sandboxObj('appStakeout', ['stakeTarget', 'updateTargetCard', 'updateLiveNavigation', 'updatePointerRotation', 'initOrientationListener'], {
        AppState, appStakeout: ref, calcGeoDistanceAndAzimuth: geoDist,
        document: { getElementById: id => els[id] || (els[id] = mk()) }
    }, 'updateStakeoutMiniMap() {}, playBeepSound() {}, compassHeading: 0');
    Object.assign(ref, obj);
    return { st: ref, els, AppState };
}
// Bản sao calcGeoDistanceAndAzimuth (hàm toàn cục của app.js, mặt cầu R = 6 378 137 m)
const geoDist = new Function(`${APP_SRC.slice(APP_SRC.indexOf('function calcGeoDistanceAndAzimuth('), APP_SRC.indexOf('// Tính khoảng cách phẳng trắc địa giữa 2 mốc'))}; return calcGeoDistanceAndAzimuth;`)();

test('ĐĐ8: cự ly bố trí tính trên lưới VN-2000 — 50 m về hướng Bắc lưới hiển thị 50.00 m (haversine cũ: 50.318 m)', () => {
    const { st, els } = stakeoutSandbox();
    const cur = g.convertWgsToVn2k(10.8, 106.7, 105.75, 0.9999);
    const tgt = { x: cur.X + 50, y: cur.Y };
    const w = g.convertVn2kToWgs(tgt.x, tgt.y, 105.75, 0.9999);
    const gps = g.convertVn2kToWgs(cur.X, cur.Y, 105.75, 0.9999);
    const sphere = geoDist(gps.lat, gps.lng, w.lat, w.lng).distance;
    assert.ok(Math.abs(sphere - 50.318) < 0.01, `haversine = ${sphere}`); // 50 m lưới → 50.318 m trên mặt cầu (+0.6%)
    st.selectedPoint = { name: 'M1', x: tgt.x, y: tgt.y, lat: w.lat, lng: w.lng, kttVal: 105.75, mui: 3 };
    const s2 = stakeoutSandbox({ lastGps: { lat: gps.lat, lng: gps.lng, accuracy: 3 } });
    s2.st.selectedPoint = st.selectedPoint;
    s2.st.updateLiveNavigation();
    assert.match(s2.els.txtStakeoutDirectionPrompt.innerText, /Khoảng 50\.00m · α = 0°00'00"/);
    assert.equal(s2.els.txtStakeoutDeltaX.innerText, '+50.00m');
    assert.equal(s2.els.txtStakeoutDeltaY.innerText, '+0.00m');
    assert.equal(s2.els.txtStakeoutGpsAcc.innerText, '±3.0m');
});

test('ĐĐ8: "đã đến" chỉ khi S < max(0.5, 2·sai số GPS), ghi khoảng cách thật ±sai số (không còn "0.0 m … CHÍNH XÁC")', () => {
    const cur = g.convertWgsToVn2k(10.8, 106.7, 105.75, 0.9999);
    const gps = g.convertVn2kToWgs(cur.X, cur.Y, 105.75, 0.9999);
    const target = (dx) => {
        const w = g.convertVn2kToWgs(cur.X + dx, cur.Y, 105.75, 0.9999);
        return { name: 'M', x: cur.X + dx, y: cur.Y, lat: w.lat, lng: w.lng, kttVal: 105.75, mui: 3 };
    };
    // Sai số ±0.1 m (RTK): ngưỡng 0.5 m → 0.49 m là đã đến, hiện đúng 0.49 m
    let s = stakeoutSandbox({ lastGps: { lat: gps.lat, lng: gps.lng, accuracy: 0.1 } });
    s.st.selectedPoint = target(0.49);
    s.st.updateLiveNavigation();
    assert.ok(s.els.txtStakeoutDistance.classList.contains('arrived'));
    assert.match(s.els.txtStakeoutDistance.innerText, /🎯 0\.49 m \(±0\.1 m\)/);
    assert.ok(!/CHÍNH XÁC/.test(s.els.txtStakeoutDirectionPrompt.innerText));
    // Sai số ±3 m (điện thoại): ngưỡng 6 m — 5 m là "đã đến trong phạm vi sai số", 7 m thì chưa
    s = stakeoutSandbox({ lastGps: { lat: gps.lat, lng: gps.lng, accuracy: 3 } });
    s.st.selectedPoint = target(5);
    s.st.updateLiveNavigation();
    assert.equal(s.st.arriveTolerance, 6);
    assert.match(s.els.txtStakeoutDirectionPrompt.innerText, /Đã đến mốc trong phạm vi sai số GPS ±3\.0 m — còn 5\.00 m/);
    s.st.selectedPoint = target(7);
    s.st.updateLiveNavigation();
    assert.ok(!s.els.txtStakeoutDistance.classList.contains('arrived'));
    // Không có accuracy: không lỗi, ghi ±?
    s = stakeoutSandbox({ lastGps: { lat: gps.lat, lng: gps.lng } });
    s.st.selectedPoint = target(10);
    s.st.updateLiveNavigation();
    assert.equal(s.els.txtStakeoutGpsAcc.innerText, '±?');
});

test('ĐĐ8: mốc lưu theo KTT khác được đổi về KTT hiện hành trước khi tính ΔX/ΔY (cũ: lệch hàng km)', () => {
    const cur = g.convertWgsToVn2k(10.8, 106.7, 105.75, 0.9999);
    const gps = g.convertVn2kToWgs(cur.X, cur.Y, 105.75, 0.9999);
    // Mốc cách 20 m về hướng Đông, nhưng lưu theo KTT 104°30' (An Giang)
    const wT = g.convertVn2kToWgs(cur.X, cur.Y + 20, 105.75, 0.9999);
    const other = g.convertWgsToVn2k(wT.lat, wT.lng, 104.5, 0.9999);
    assert.ok(Math.abs(other.Y - (cur.Y + 20)) > 1000, 'cùng điểm nhưng Y theo KTT khác lệch > 1 km');
    const s = stakeoutSandbox({ lastGps: { lat: gps.lat, lng: gps.lng, accuracy: 0.05 } });
    s.st.selectedPoint = { name: 'AG', x: other.X, y: other.Y, lat: wT.lat, lng: wT.lng, ktt: "104°30'", mui: 3 };
    const T = s.st.stakeTarget(s.st.selectedPoint);
    assert.equal(T.converted, true);
    assert.ok(Math.abs(T.Y - (cur.Y + 20)) < 0.001 && Math.abs(T.X - cur.X) < 0.001, `${T.X} ${T.Y}`);
    s.st.updateLiveNavigation();
    assert.equal(s.els.txtStakeoutDeltaY.innerText, '+20.00m');
    assert.equal(s.els.txtStakeoutDeltaX.innerText, '+0.00m');
    s.st.updateTargetCard();
    assert.match(s.els.txtStakeoutTargetLatLng.innerText, /đổi từ KTT 104°30' về KTT hiện hành/);
    // Mốc chỉ có X,Y (không lat/lng) cùng KTT → tự tính lat/lng để chỉ hướng
    const T2 = s.st.stakeTarget({ x: cur.X + 5, y: cur.Y, kttVal: 105.75, mui: 3 });
    assert.ok(Number.isFinite(T2.lat) && Number.isFinite(T2.lng) && T2.converted === false);
});

test('ĐĐ8: la bàn Android chỉ dùng deviceorientationabsolute khi có; alpha tương đối bị bỏ qua', () => {
    const listeners = {};
    const win = { 'ondeviceorientationabsolute': null, addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); } };
    const holder = {};
    const obj = sandboxObj('appStakeout', ['initOrientationListener'], {
        window: win, DeviceOrientationEvent: function () {}, appStakeout: holder
    }, 'updatePointerRotation() {}, compassHeading: 0, hasOrientationListener: false');
    Object.assign(holder, obj);
    win.DeviceOrientationEvent = function () {};
    holder.initOrientationListener();
    assert.deepEqual(Object.keys(listeners), ['deviceorientationabsolute'], 'không đăng ký thêm deviceorientation (tương đối)');
    listeners.deviceorientationabsolute[0]({ type: 'deviceorientationabsolute', alpha: 90 });
    assert.equal(holder.compassHeading, 270);
    // Sự kiện tương đối (absolute=false) không ghi đè hướng
    listeners.deviceorientationabsolute[0]({ type: 'deviceorientation', alpha: 10, absolute: false });
    assert.equal(holder.compassHeading, 270);
});

// ---------------------------------------------------------------- ĐĐ13
test('ĐĐ13: parseCoordinateNumber đọc số kiểu Việt Nam như parseNum của Đổi KTT/Múi', () => {
    const cases = {
        '1.191.842,445': 1191842.445,   // cũ: 1.191
        '1191842,445': 1191842.445,
        '1,191,842.445': 1191842.445,
        '1.191.842': 1191842,
        '1 191 842,445': 1191842.445,   // khoảng trắng ngăn nghìn (cũ: hiểu là độ-phút-giây)
        '603.699,135': 603699.135,
        '603.699': 603.699,             // MỘT nhóm chấm là dấu thập phân
        '10.776': 10.776, '10,776': 10.776,
        '10.5°N': 10.5,                 // cũ: 0
        'N 10 30 15': 10 + 30 / 60 + 15 / 3600, // cũ: 0
        '106°42\'00"Đ': 106.7, 'Bắc 21.0285': 21.0285, '10.5 S': -10.5, 'W 106.7': -106.7,
        '10°46\'33,6"': 10.776, '105Đ45': 105.75, '-10 30 0': -10.5,
        'abc': 0, '': 0, '10 75': 0
    };
    for (const [str, want] of Object.entries(cases)) {
        assert.ok(Math.abs(g.parseCoordinateNumber(str) - want) < 1e-9, `${str} → ${g.parseCoordinateNumber(str)} (cần ${want})`);
    }
    // Cùng kết quả với parseNum của vn2000-rezone.js ở các mẫu chung
    for (const t of ['1.191.900,123', '1191900,5', '603800.456']) assert.equal(g.parseCoordinateNumber(t), rz.parseNum(t));
});

function transformSandbox(vals) {
    const els = {};
    const mk = v => ({ value: v === undefined ? '' : v, innerText: '', style: {}, scrollIntoView() {} });
    Object.entries(vals).forEach(([k, v]) => { els[k] = mk(v); });
    const toasts = [];
    const AppState = { kttVal: 105.75, muiVal: 3, scaleFactor: 0.9999, formatType: 0 };
    const tf = sandboxObj('appTransform', ['wgsToVn2000', 'vn2000ToWgs'], {
        AppState, document: { getElementById: id => els[id] || (els[id] = mk('')) },
        showToast: m => toasts.push(m), appTransform: { updateConvertedResultBox() {} }
    });
    return { tf, els, toasts, AppState };
}

test('ĐĐ13: VN-2000 → WGS-84 đọc "1.191.842,445" đúng; ngoài miền thì báo lỗi rõ, không đổi', () => {
    let s = transformSandbox({ txtVn2kX: '1.191.842,445', txtVn2kY: '603.699,135', txtSavePointName: 'A' });
    s.tf.vn2000ToWgs();
    assert.ok(Math.abs(s.AppState.lastConvertedPoint.lat - 10.776) < 1e-7, `lat=${s.AppState.lastConvertedPoint && s.AppState.lastConvertedPoint.lat}`);
    assert.ok(Math.abs(s.AppState.lastConvertedPoint.lng - 106.7) < 1e-7);
    // X đọc ra 1191.842 (dấu chấm thập phân) → ngoài miền → chặn với thông báo rõ
    s = transformSandbox({ txtVn2kX: '1191.842', txtVn2kY: '603699.135', txtSavePointName: 'A' });
    s.tf.vn2000ToWgs();
    assert.equal(s.AppState.lastConvertedPoint, undefined, 'không đổi');
    assert.ok(s.toasts.some(t => /Tọa độ VN-2000 ngoài miền hợp lệ: X = 1191\.842/.test(t)), s.toasts.join(' | '));
});

test('ĐĐ13: WGS-84 → VN-2000 đọc "10.5°N"/"N 10 30 15"; ngoài Việt Nam (gồm cả kiểm tra Hoàng Sa, Trường Sa) báo lỗi rõ', () => {
    let s = transformSandbox({ txtWgsLat: 'N 10 46 33,6', txtWgsLng: '106.7°E', txtSavePointName: 'B' });
    s.tf.wgsToVn2000();
    assert.equal(s.els.txtVn2kX.value, '1191842.445');
    assert.equal(s.els.txtVn2kY.value, '603699.135');
    s = transformSandbox({ txtWgsLat: '1.5', txtWgsLng: '106.7', txtSavePointName: 'B' });
    s.tf.wgsToVn2000();
    assert.equal(s.AppState.lastConvertedPoint, undefined);
    assert.ok(s.toasts.some(t => /Tọa độ WGS-84 ngoài miền hợp lệ/.test(t)));
    // Trường Sa (8.65°B, 111.92°Đ) và Hoàng Sa (16.5°B, 112°Đ) thuộc Việt Nam — không bị coi là ngoài miền
    assert.equal(g.validateWgsCoordinates(8.65, 111.92).val.isInsideVietnam, true);
    assert.equal(g.validateWgsCoordinates(16.5, 112.0).val.isInsideVietnam, true);
    assert.equal(g.validateWgsCoordinates(48.8566, 2.3522).val.isInsideVietnam, false);
});

// ---------------------------------------------------------------- ĐĐ14 (+ phần nhãn ĐĐ6/7/9)
test('ĐĐ14: thuật ngữ — giao hội cạnh, góc định hướng, cự ly lưới / mặt cầu, góc phần tư, KTT theo TT 973/2001, H (MSL)', () => {
    const app = read('app.js'), html = read('index.html'), geo = read('geodesy.js');
    // Giao hội từ 2 cạnh đo là giao hội CẠNH (trilateration); giao hội nghịch là đo góc từ ≥ 3 điểm đã biết
    assert.ok(!/Giao hội nghịch/.test(app + html), 'không còn "Giao hội nghịch"');
    assert.match(app, /sub: 'Giao hội cạnh từ 2 mốc chuẩn'/);
    assert.match(app, /\[\/Giao hội cạnh từ 2 mốc chuẩn\/gi, "Distance intersection \(trilateration\) from 2 control benchmarks"\]/);
    assert.ok(!/GPS Resection|COMPUTE RESECTION|RESECTION COMPUTED/.test(app), 'bản dịch tiếng Anh không còn gọi là Resection');
    // Bài toán cự ly: atan2(ΔY, ΔX) là góc định hướng; cự ly là cự ly lưới
    const calc = extractMethod('appGeodesy', 'calcDistAzimuth');
    assert.match(calc, /Cự ly trên mặt phẳng chiếu \(lưới\):/);
    assert.match(calc, /Góc định hướng:/);
    assert.ok(!/Cự ly ngang|Góc phương vị/.test(calc));
    assert.match(html, /Cự ly &amp; góc định hướng \(A → B\)/);
    assert.match(app, /"📏 Cự ly & góc định hướng \(A ➔ B\)": "📏 Distance & grid bearing \(A ➔ B\)"/, 'khóa dịch đổi theo chuỗi tiếng Việt');
    // MiniCAD tra cứu: "địa tĩnh" (geostationary) → mặt cầu (gần đúng)
    const inq = extractMethod('appCadTool', 'inquiryDistanceRows');
    assert.ok(!/địa tĩnh|Góc phương vị Az/.test(inq));
    assert.match(inq, /Cự ly trên mặt cầu WGS84 \(gần đúng\)/);
    // Góc phần tư theo quy ước trắc địa
    assert.equal(g.calculateDistanceAndAzimuth(0, 0, 1, 1).quarter, 'Góc phần tư I – Bắc Đông (BĐ)');
    assert.equal(g.calculateDistanceAndAzimuth(0, 0, -1, 1).quarter, 'Góc phần tư II – Nam Đông (NĐ)');
    assert.equal(g.calculateDistanceAndAzimuth(0, 0, -1, -1).quarter, 'Góc phần tư III – Nam Tây (NT)');
    assert.equal(g.calculateDistanceAndAzimuth(0, 0, 1, -1).quarter, 'Góc phần tư IV – Bắc Tây (BT)');
    // KTT viện dẫn TT 973/2001/TT-TCĐC (QĐ 05/2007 là văn bản 7 tham số)
    assert.match(geo, /Kinh Tuyến Trục theo Thông tư 973\/2001\/TT-TCĐC/);
    assert.ok(!/Kinh Tuyến Trục chuẩn Quyết định 05\/2007/.test(geo));
    // RTK: độ cao GGA là H (MSL) theo geoid của máy thu, không phải "Z"
    assert.match(app, /\| H \(MSL\): \$\{\(appBluetoothRtk\.rtkData\.alt \|\| 0\)\.toFixed\(3\)\}/);
    assert.match(html, /id="rtkVn2kCoord"[^>]*>X: -- \| Y: -- \| H \(MSL\): --</);
    assert.ok(!/\| Z: --/.test(app + html));
    // ĐĐ9 (phần nhãn): HRMS/VRMS = HDOP × hằng số là ước lượng, không phải sai số đo → ghi "≈" + chú thích
    assert.match(app, /hrmsEl\.innerText = appBluetoothRtk\.rtkData\.hrms \? `≈ ± /);
    assert.match(html, /id="rtkHrms" title="Ước lượng từ HDOP/);
});

// QC v2.8.66 (hồi quy N1): đường cắt đi qua ĐỈNH có sẵn (bắt điểm mốc ranh) phải tách được như bản cũ
test('[ĐĐ3 QC] Tách thửa qua đỉnh: đỉnh→đỉnh, đỉnh→cạnh, ngũ giác, tọa độ VN-2000 thật', () => {
    const P = a => a.map(([x, y]) => ({ x, y }));
    const SQ = () => P([[0, 0], [10, 0], [10, 10], [0, 10]]);
    const cases = [
        [SQ(), { x: 0, y: 0 }, { x: 10, y: 10 }, 50, 50],
        [SQ(), { x: -1, y: -1 }, { x: 11, y: 11 }, 50, 50],
        [SQ(), { x: 0, y: 0 }, { x: 10, y: 5 }, 75, 25],
        [P([[0, 0], [10, 0], [12, 6], [5, 10], [-2, 6]]), { x: 5, y: 10 }, { x: 5, y: -3 }, 50, 50],
    ];
    cases.forEach(([poly, a, b, sA, sB]) => {
        const r = CadGeo.splitPolygon(poly, a, b);
        assert.ok(r.success, r.error);
        assert.deepEqual([r.areaA, r.areaB].map(v => +v.toFixed(6)).sort((x, y) => x - y), [sA, sB].sort((x, y) => x - y));
        [r.polygonA, r.polygonB].forEach(pg => {
            for (let i = 0; i < pg.length; i++) {
                const q = pg[(i + 1) % pg.length];
                assert.ok(Math.hypot(pg[i].x - q.x, pg[i].y - q.y) >= 1e-3, 'không có cạnh dài 0 (đỉnh trùng)');
            }
            assert.equal(CadGeo.findSelfIntersection(pg), null);
        });
    });
    const real = P([[1191800.123, 603650.456], [1191850.789, 603652.111], [1191852.333, 603720.987], [1191801.444, 603718.222]]);
    const r = CadGeo.splitPolygon(real, real[0], real[2]);
    assert.ok(r.success, r.error);
    assert.ok(Math.abs(r.areaA + r.areaB - CadGeo.calculateArea(real)) < 0.01);
    // Đường cắt trùng cạnh ranh → từ chối, không tạo thửa suy biến
    const edge = CadGeo.splitPolygon(SQ(), { x: 0, y: 0 }, { x: 10, y: 0 });
    assert.equal(edge.success, false);
});
