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
