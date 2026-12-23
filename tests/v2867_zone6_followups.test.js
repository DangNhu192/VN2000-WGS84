// v2.8.67 — Việc còn lại sau QC độc lập v2.8.66 (T1–T7):
//  T4 chọn rõ múi UTM 48/49/50 khi múi 6°; T5 phát hiện & tính lại mốc múi 6° lưu trước v2.8.66;
//  T1 nhãn KTT khi múi 6°; T2 "Góc định hướng" thay "Phương vị" cho góc lưới; T3 Hoàng Sa / Trường Sa xa KTT;
//  T6 tùy chọn nối mốc sổ đo thành ranh khi xuất GIS; T7 sai số RTK 2 số lẻ.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const g = require('../geodesy.js');
const CadGeo = require('../src/core/cad_geometry.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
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
function extractTopFn(name) {
    const start = APP_SRC.indexOf(`\nfunction ${name}(`);
    if (start < 0) throw new Error('Không tìm thấy hàm ' + name);
    const open = APP_SRC.indexOf('{', APP_SRC.indexOf(')', start));
    let depth = 0;
    for (let j = open; j < APP_SRC.length; j++) {
        if (APP_SRC[j] === '{') depth++;
        else if (APP_SRC[j] === '}') { depth--; if (depth === 0) return APP_SRC.slice(start + 1, j + 1); }
    }
    throw new Error('Ngoặc nhọn không cân bằng: ' + name);
}

// Mốc múi 6° kiểu cũ: X,Y chiếu theo KTT tỉnh (k0 0.9996) — đúng như bản ≤ v2.8.65 đã lưu
function legacyXY(lat, lng, ktt) {
    const a = g.ModCS.Ellipsoid_WGS84;
    const c = new g.CoordLatLong(lat, lng, 0, g.ModCS.Datum_WGS84);
    c.toVN2000();
    const p = new g.ProjTransverseMercator(a.SemiMajorAxis, a.SemiMinorAxis, 0.9996, ktt, 0, 0, 500000).forward(c.lat, c.lng);
    return { x: p.X, y: p.Y };
}

function makeAppData(store, state = {}) {
    const AppState = Object.assign({ projectsList: Object.keys(store).map(k => k.replace('vn2k_pts_', '')), currentProject: 'A' }, state);
    const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
    const safeStorage = { setItem: (k, v) => { store[k] = String(v); return true; } };
    const methods = ['savePoints', '_kttOfPoint', 'stampZone6', 'scanLegacyZone6', 'recomputeLegacyZone6'];
    const src = methods.map(m => extractMethod('appData', m)).join(',\n');
    const names = ['AppState', 'localStorage', 'safeStorage', 'sanitizeUserFields', 'effectiveCentralMeridian', 'zone6LegacyCheck'];
    const vals = [AppState, localStorage, safeStorage, () => {}, g.effectiveCentralMeridian, g.zone6LegacyCheck];
    const obj = new Function(...names, `const appData = ({ ${src} }); return appData;`)(...vals);
    return { appData: obj, AppState, store };
}

// ---------------------------------------------------------------- T4
test('T4: múi 6° — chọn rõ múi 48/49/50; KTT đã là kinh tuyến giữa múi thì không bị lựa chọn đè', () => {
    try {
        assert.equal(g.effectiveCentralMeridian(107.75, 6), 105, 'tự động: Đà Nẵng KTT 107°45\' → múi 48');
        assert.equal(g.setZone6CentralMeridian(111), 111);
        assert.equal(g.getZone6CentralMeridian(), 111);
        assert.equal(g.effectiveCentralMeridian(107.75, 6), 111, 'chọn múi 49');
        assert.equal(g.zoneDisplayLabel(107.75, 6), 'Múi 49 (KTT 111°)');
        assert.equal(g.effectiveCentralMeridian(105, 6), 105, 'mốc đã ghi KTT múi 105° giữ nguyên');
        assert.equal(g.effectiveCentralMeridian(117, 6), 117);
        assert.equal(g.effectiveCentralMeridian(107.75, 3), 107.75, 'múi 3° không bị ảnh hưởng');
        // Phép đổi thật theo múi đã chọn: Đà Nẵng (16.05°B, 108.2°Đ) ở múi 49 cách KTT 2.8°, múi 48 cách 3.2°
        const z49 = g.convertWgsToVn2k(16.05, 108.2, 107.75, 0.9996);
        const ref49 = g.convertWgsToVn2k(16.05, 108.2, 111, 0.9996);
        assert.ok(Math.abs(z49.Y - ref49.Y) < 1e-6 && Math.abs(z49.X - ref49.X) < 1e-6);
        assert.ok(z49.Y < 500000, 'phía Tây KTT 111° → Y < 500 km');
        assert.equal(g.setZone6CentralMeridian(110), null, 'giá trị lạ → về tự động');
    } finally {
        g.setZone6CentralMeridian(null);
    }
    // Giao diện: 3 ô "Múi UTM" (thẻ chuyển đổi, bảng trượt bản đồ, Cài đặt), lưu trong cài đặt
    const html = read('index.html');
    assert.equal((html.match(/class="[^"]*sel-zone6/g) || []).length, 3);
    ['105', '111', '117'].forEach(v => assert.ok(html.includes(`<option value="${v}">Múi ${({ 105: 48, 111: 49, 117: 50 })[v]}`)));
    assert.ok(APP_SRC.includes('zone6Cm: AppState.zone6Cm,'), 'lưu lựa chọn múi');
    assert.ok(/setZone6CentralMeridian\(AppState\.zone6Cm\)/.test(APP_SRC), 'nạp lựa chọn khi mở app');
});

// ---------------------------------------------------------------- T5
test('T5: nhận diện mốc múi 6° cũ bằng chính lat/lng (khớp phép chiếu cũ < 5 cm), mốc mới không bị nhầm', () => {
    const lat = 16.05, lng = 108.2, ktt = 107.75;
    const old = legacyXY(lat, lng, ktt);
    const chkOld = g.zone6LegacyCheck({ mui: 6, x: old.x, y: old.y, lat, lng }, ktt);
    assert.equal(chkOld.legacy, true);
    assert.equal(chkOld.newCm, 105);
    const now = g.convertWgsToVn2k(lat, lng, ktt, 0.9996);
    assert.equal(g.zone6LegacyCheck({ mui: 6, x: now.X, y: now.Y, lat, lng }, ktt).legacy, false, 'mốc lưu từ v2.8.66');
    assert.equal(g.zone6LegacyCheck({ mui: 3, x: old.x, y: old.y, lat, lng }, ktt), null, 'múi 3° bỏ qua');
    assert.equal(g.zone6LegacyCheck({ mui: 6, x: old.x, y: old.y, lat, lng }, 105), null, 'KTT 105° trùng KTT múi: cũ = mới');
    assert.equal(g.zone6LegacyCheck({ mui: 6, x: old.x, y: old.y, lat: 0, lng: 0 }, ktt), null, 'thiếu lat/lng');
});

test('T5: quét một lần đánh dấu mốc cũ, đóng dấu KTT múi cho mốc mới; tính lại X,Y từ lat/lng, giữ X,Y cũ', () => {
    const lat = 16.05, lng = 108.2;
    const old = legacyXY(lat, lng, 107.75);
    const now = g.convertWgsToVn2k(16.06, 108.21, 107.75, 0.9996);
    const store = {
        vn2k_pts_A: JSON.stringify([
            { id: 1, name: 'CŨ', x: old.x.toFixed(3), y: old.y.toFixed(3), lat, lng, mui: 6, ktt: "107°45'" },
            { id: 2, name: 'MỚI', x: now.X.toFixed(3), y: now.Y.toFixed(3), lat: 16.06, lng: 108.21, mui: 6, ktt: "107°45'" },
            { id: 3, name: 'M3', x: '1191842.445', y: '603699.135', lat: 10.776, lng: 106.7, mui: 3, ktt: "105°45'" }
        ])
    };
    const { appData } = makeAppData(store);
    const r = appData.scanLegacyZone6();
    assert.deepEqual(r, { total: 1, byProject: { A: 1 } });
    let pts = JSON.parse(store.vn2k_pts_A);
    assert.equal(pts[0].zone6Legacy, true);
    assert.equal(pts[0].cm6, undefined, 'mốc cũ chưa đóng dấu cho tới khi tính lại');
    assert.equal(pts[1].cm6, 105);
    assert.equal(pts[1].ktt, "105°00'", 'mốc mới ghi KTT múi');
    assert.equal(pts[1].kttTinh, "107°45'");
    assert.equal(pts[2].cm6, undefined, 'múi 3° không đụng');
    // Quét lại không đếm trùng / không đổi mốc
    assert.deepEqual(appData.scanLegacyZone6(), { total: 1, byProject: { A: 1 } });

    const out = appData.recomputeLegacyZone6();
    assert.deepEqual(out, { done: 1, skipped: 0 });
    pts = JSON.parse(store.vn2k_pts_A);
    const exp = g.convertWgsToVn2k(lat, lng, 105, 0.9996);
    assert.ok(Math.abs(Number(pts[0].x) - exp.X) < 0.001 && Math.abs(Number(pts[0].y) - exp.Y) < 0.001, `${pts[0].x}, ${pts[0].y}`);
    assert.equal(pts[0].xOld, old.x.toFixed(3));
    assert.equal(pts[0].zone6Legacy, undefined);
    assert.equal(pts[0].cm6, 105);
    assert.equal(pts[0].ktt, "105°00'");
    assert.match(pts[0].note, /Tính lại X,Y theo múi 6° KTT 105°/);
    // X,Y mới đổi ngược ra đúng lat/lng đã lưu (đọc bằng KTT ghi trên mốc)
    const back = g.convertVn2kToWgs(Number(pts[0].x), Number(pts[0].y), 105, 0.9996);
    assert.ok(Math.abs(back.lat - lat) < 1e-7 && Math.abs(back.lng - lng) < 1e-7);
    assert.deepEqual(appData.scanLegacyZone6(), { total: 0, byProject: {} });
});

test('T5: lưu mốc múi 6° qua savePoints luôn ghi KTT múi đã dùng (đổi lựa chọn múi sau này không đọc sai)', () => {
    const store = { vn2k_pts_A: '[]' };
    const { appData } = makeAppData(store);
    try {
        g.setZone6CentralMeridian(111);
        appData.savePoints('A', [{ id: 9, name: 'P', x: '1', y: '2', lat: 16, lng: 108.3, mui: 6, ktt: "107°45'" }]);
        g.setZone6CentralMeridian(null);
        const p = JSON.parse(store.vn2k_pts_A)[0];
        assert.equal(p.cm6, 111);
        assert.equal(p.ktt, "111°00'");
        assert.equal(g.effectiveCentralMeridian(appData._kttOfPoint(p), 6), 111, 'về tự động vẫn đọc mốc theo 111°');
    } finally {
        g.setZone6CentralMeridian(null);
    }
    assert.ok(/appData\.checkLegacyZone6\(\)/.test(APP_SRC), 'khởi động app có hỏi tính lại');
});

// ---------------------------------------------------------------- T3
test('T3: Hoàng Sa / Trường Sa xa KTT được đổi (kèm cảnh báo); số sai dấu ngăn nghìn vẫn bị chặn', () => {
    // Trường Sa (9.5°B, 114°Đ) theo KTT Khánh Hòa 108°15' múi 3°: Y > 1 000 000 m
    const ts = g.convertWgsToVn2k(9.5, 114.0, 108.25, 0.9999);
    assert.ok(ts.Y > 1000000 && ts.X < 1100000, `Y=${ts.Y}`);
    let r = g.checkVn2kInput(ts.X, ts.Y, 108.25, 0.9999);
    assert.equal(r.ok, true);
    assert.match(r.warn, /xa KTT/);
    // Miền thường gặp: không cảnh báo
    r = g.checkVn2kInput(1191842.445, 603699.135, 105.75, 0.9999);
    assert.deepEqual(r, { ok: true });
    // Dấu chấm thập phân nhầm ngăn nghìn: X = 1191.842 → chặn
    r = g.checkVn2kInput(1191.842, 603699.135, 105.75, 0.9999);
    assert.equal(r.ok, false);
    assert.match(r.err, /ngoài miền hợp lệ/);
    // Hợp miền thô nhưng đổi ra ngoài Việt Nam (Y 1 400 000 ở KTT 105°45' → ~ 114°Đ… 25°B) → chặn
    r = g.checkVn2kInput(2900000, 1400000, 105.75, 0.9999);
    assert.equal(r.ok, false);
    // Đảo X/Y tự động không còn áp cho Trường Sa
    assert.ok(/x < 1000000 && y > 1000000 && !checkVn2kInput\(/.test(APP_SRC));
});

// ---------------------------------------------------------------- T1
test('T1: múi 6° — nhãn / ghi chú / văn bản chép ghi kinh tuyến giữa múi, không ghi KTT tỉnh', () => {
    const src = extractTopFn('currentKttLabel');
    const run = st => new Function('AppState', 'effectiveCentralMeridian', 'utmZoneNumber', `${src}; return currentKttLabel();`)(st, g.effectiveCentralMeridian, g.utmZoneNumber);
    assert.equal(run({ muiVal: 6, kttVal: 105.75, kttDeg: 105, kttMin: 45 }), "105°00' (Múi 48)");
    assert.equal(run({ muiVal: 6, kttVal: 108.25, kttDeg: 108, kttMin: 15 }), "111°00' (Múi 49)");
    assert.equal(run({ muiVal: 3, kttVal: 105.75, kttDeg: 105, kttMin: 45 }), "105°45'");
    assert.ok(/Kinh tuyến trục: \$\{currentKttLabel\(\)\}/.test(APP_SRC), 'báo cáo bài toán trắc địa');
    assert.ok((APP_SRC.match(/currentKttLabel\(\)/g) || []).length >= 20);
});

// ---------------------------------------------------------------- T2
test('T2: góc tính từ ΔX, ΔY trên lưới ghi "Góc định hướng", không còn "Phương vị (Az)"', () => {
    const html = read('index.html');
    [/Phương [Vv]ị \(Az\)/, /PHƯƠNG VỊ/, /Bắn Đỉnh Theo Cự Ly & Phương Vị/, /"Ph\.vị"/].forEach(re => {
        assert.ok(!re.test(APP_SRC) && !re.test(html), String(re));
    });
    assert.ok(html.includes('Cự ly &amp; góc định hướng (A → B)') && html.includes('Tính cự ly &amp; góc định hướng'));
    assert.ok(APP_SRC.includes('"📐 TÍNH CỰ LY & GÓC ĐỊNH HƯỚNG": "📐 COMPUTE DISTANCE & GRID BEARING"'), 'khóa dịch đi cùng');
    assert.ok(APP_SRC.includes('Góc định hướng (α)'));
});

// ---------------------------------------------------------------- T6
test('T6: tùy chọn nối mốc chưa gắn thửa thành 1 ranh khép kín theo thứ tự sổ đo; ranh tự cắt có cảnh báo', () => {
    const fn = extractMethod('appData', 'joinedRanhShape');
    const obj = new Function('CadGeometryEngine', `return ({ ${fn} });`)(CadGeo);
    const P = (name, x, y, lat, lng, extra = {}) => Object.assign({ name, x, y, lat, lng }, extra);
    const sq = [P('A', 0, 0, 10.0, 106.0), P('B', 10, 0, 10.0001, 106.0), P('C', 10, 10, 10.0001, 106.0001), P('D', 0, 10, 10.0, 106.0001),
        P('T1', 5, 5, 10.5, 106.5, { shapeName: 'Thửa 12' })];
    let r = obj.joinedRanhShape(sq);
    assert.equal(r.shape.mode, 'polygon');
    assert.deepEqual(r.shape.vertices.map(v => v.name), ['A', 'B', 'C', 'D'], 'mốc đã gắn thửa không nối vào');
    assert.equal(r.warning, '');
    // Thứ tự sổ đo chéo nhau → hình nơ → cảnh báo tự cắt
    r = obj.joinedRanhShape([sq[0], sq[2], sq[1], sq[3]]);
    assert.ok(r.shape);
    assert.match(r.warning, /TỰ CẮT/);
    r = obj.joinedRanhShape([sq[0], sq[1]]);
    assert.equal(r.shape, null);
    assert.match(r.warning, /ít nhất 3 mốc/);
    const html = read('index.html');
    assert.ok(html.includes('id="chkExportJoinRanh"'));
    assert.ok(/joinWrap\.style\.display = \['kml', 'geojson', 'gpx', 'wkt'\]\.includes\(fmt\)/.test(APP_SRC), 'chỉ hiện với định dạng GIS');
});

// ---------------------------------------------------------------- T7
test('T7: sai số GPS dưới 0.1 m (RTK) ghi 2 số lẻ, không ra "±0.0 m"', () => {
    assert.ok(APP_SRC.includes("accEl.innerText = accOk ? `±${acc.toFixed(acc < 0.1 ? 2 : 1)}m` : '±?';"));
    assert.ok(!/±\$\{acc\.toFixed\(1\)\}/.test(APP_SRC));
});
