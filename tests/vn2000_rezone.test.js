// Đổi tọa độ VN-2000 giữa các KTT / múi chiếu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const g = require('../geodesy.js');
const rz = require('../vn2000-rezone.js');

const mm = (a, b) => Math.abs(a - b) * 1000;

test('đổi KTT khớp với chuyển trực tiếp từ WGS-84 (sai khác < 0.1 mm)', () => {
    for (const [lat, lng, src, dst, ks, kd] of [
        [10.77, 106.70, 105.75, 107.75, 0.9999, 0.9999],
        [21.03, 105.85, 105.0, 105.5, 0.9999, 0.9999],
        [16.05, 108.20, 107.75, 108.0, 0.9999, 0.9999],
        [10.77, 106.70, 105.75, 105.0, 0.9999, 0.9996]
    ]) {
        const a = g.convertWgsToVn2k(lat, lng, src, ks);
        const b = g.convertWgsToVn2k(lat, lng, dst, kd);
        const r = g.convertVn2kToVn2k(a.X, a.Y, src, ks, dst, kd);
        assert.ok(mm(r.X, b.X) < 0.1 && mm(r.Y, b.Y) < 0.1, `${src}→${dst}: ${mm(r.X, b.X)} / ${mm(r.Y, b.Y)} mm`);
        const back = g.convertVn2kToVn2k(r.X, r.Y, dst, kd, src, ks);
        assert.ok(mm(back.X, a.X) < 0.2 && mm(back.Y, a.Y) < 0.2, 'Đổi đi đổi lại phải về đúng điểm cũ');
    }
});

test('cùng KTT và múi thì giữ nguyên tọa độ; đầu vào sai trả về null', () => {
    const r = g.convertVn2kToVn2k(1191900.123, 603800.456, 105.75, 0.9999, 105.75, 0.9999);
    assert.ok(mm(r.X, 1191900.123) < 0.1 && mm(r.Y, 603800.456) < 0.1);
    assert.equal(g.convertVn2kToVn2k(NaN, 1, 105, 0.9999, 106, 0.9999), null);
    assert.equal(g.convertVn2kToVn2k(1, 1, 105, 0, 106, 0.9999), null);
});

test('đọc dữ liệu dán: tab/khoảng trắng/chấm phẩy/phẩy, dấu phẩy thập phân, STT, đảo X⇄Y', () => {
    const { points, errors } = rz.parseLines([
        'M1\t1191900.123\t603800.456',
        'M2 1191900,5 603800,25',
        'M3;1.191.900,123;603.800,456',
        'M4,1191900.1,603800.2',
        '7 1191900.1 603800.2',
        '603800.2 1191900.1',
        '# ghi chú',
        'dòng hỏng'
    ].join('\n'));
    assert.deepEqual(points.map(p => [p.name, p.x, p.y]), [
        ['M1', 1191900.123, 603800.456], ['M2', 1191900.5, 603800.25], ['M3', 1191900.123, 603800.456],
        ['M4', 1191900.1, 603800.2], ['7', 1191900.1, 603800.2], ['Đ6', 1191900.1, 603800.2]
    ]);
    assert.equal(points[5].swapped, true);
    assert.equal(errors.length, 1);
});

test('kết quả: cảnh báo khi xa KTT, CSV có BOM, 3 số lẻ và thoát dấu ngoặc kép', () => {
    const src = { ktt: 105.75, zone: 3 }, dst = { ktt: 108.5, zone: 3 };
    const a = g.convertWgsToVn2k(10.77, 106.70, 105.75, 0.9999);
    const res = rz.convertAll([{ name: 'Mốc "A"', x: a.X, y: a.Y }], src, dst, g.convertVn2kToVn2k);
    assert.equal(res[0].ok, true);
    assert.equal(res[0].far, false);
    const far = rz.convertAll([{ name: 'B', x: a.X, y: a.Y }], src, { ktt: 102, zone: 3 }, g.convertVn2kToVn2k);
    assert.equal(far[0].far, true);
    const csv = rz.toCsv(res, src, dst);
    assert.ok(csv.startsWith('﻿"Tên Điểm"'));
    assert.match(csv, /"Mốc ""A"""/);
    assert.match(csv, /"\d+\.\d{3}","\d+\.\d{3}","\d+\.\d{3}","\d+\.\d{3}","105°45'","3°","108°30'"/);
});

test('danh sách KTT gom theo tỉnh từ bảng 63 tỉnh, không trùng', () => {
    const opts = rz.kttOptions(g.VN_PROVINCES);
    assert.equal(new Set(opts.map(o => o.ktt)).size, opts.length);
    assert.ok(opts.find(o => o.ktt === 105.75).label.includes('Hồ Chí Minh'));
    assert.equal(rz.kttLabel(104.75), "104°45'");
});

test('giao diện: tab nằm trong màn Chuyển đổi, không gọi bản đồ dự án; script được nạp và precache', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    const src = fs.readFileSync(path.join(__dirname, '..', 'vn2000-rezone.js'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    const tf = html.slice(html.indexOf('id="screen-transform"'), html.indexOf('id="screen-transform-map"'));
    assert.ok(tf.includes('id="tabTransRezone"') && tf.includes('id="panelTransRezone"'));
    assert.ok(tf.includes('id="rzViewMap"'), 'Có nút Xem Bản Đồ trong bảng kết quả Đổi KTT/múi');
    assert.ok(tf.includes('id="rzSave"'), 'Có nút Lưu Điểm #rzSave trong thẻ kết quả');
    assert.ok(html.includes('id="modalRzSavePoints"'), 'Có hộp thoại #modalRzSavePoints');
    assert.ok(html.includes('id="rzSaveProject"'), 'Có chọn dự án lưu #rzSaveProject');
    assert.ok(html.includes('id="rzSaveNamingStrategy"'), 'Có chọn quy tắc đặt tên #rzSaveNamingStrategy');
    assert.ok(html.includes('id="rzSaveTableBody"'), 'Có bảng xem trước các điểm sẽ lưu #rzSaveTableBody');
    assert.ok(html.includes('id="rzConfirmSave"'), 'Có nút xác nhận lưu #rzConfirmSave');
    assert.ok(html.includes('src="vn2000-rezone.js'));
    assert.ok(sw.includes("'./vn2000-rezone.js'"));
    assert.ok(!/openProjectMap|mapProjectBar|appCadTool/.test(src), 'Không gọi chéo phân hệ khác');
    assert.ok(app.includes('rezonePoints') && app.includes('rezone-converted-pin'), 'appTransformMap hỗ trợ render các điểm kết quả đổi KTT');
});

test('logic: hàm đặt tên và lưu điểm kết quả chuyển đổi lưu đủ tọa độ, múi, KTT vào dự án', () => {
    assert.equal(typeof rz.saveResultsToProject, 'function', 'rz có hàm saveResultsToProject');
    assert.equal(typeof rz.openSaveModal, 'function', 'rz có hàm openSaveModal');
    assert.equal(typeof rz.closeSaveModal, 'function', 'rz có hàm closeSaveModal');

    // 1. Khi chưa có kết quả đổi tọa độ
    rz.setLast(null);
    const resNoLast = rz.saveResultsToProject('DuAnMau.csv');
    assert.equal(resNoLast.success, false);

    // 2. Thiết lập mock môi trường dự án
    const mockStorage = {};
    global.localStorage = {
        getItem: (k) => mockStorage[k] || null,
        setItem: (k, v) => { mockStorage[k] = String(v); },
        removeItem: (k) => { delete mockStorage[k]; }
    };
    global.AppState = { projectsList: ['DuAnMau.csv'], currentProject: 'DuAnMau.csv' };
    global.appData = {
        getPoints: (p) => {
            const raw = mockStorage[`vn2k_pts_${p}`];
            return raw ? JSON.parse(raw) : [];
        },
        savePoints: (p, pts) => {
            mockStorage[`vn2k_pts_${p}`] = JSON.stringify(pts);
        },
        saveProjectsList: () => {}
    };

    // 3. Giả lập kết quả đổi tọa độ
    const src = { ktt: 105.75, zone: 3 };
    const dst = { ktt: 108.5, zone: 3 };
    const a = g.convertWgsToVn2k(10.77, 106.70, 105.75, 0.9999);
    const b = g.convertWgsToVn2k(10.78, 106.71, 105.75, 0.9999);
    const converted = rz.convertAll([
        { name: 'M1', x: a.X, y: a.Y },
        { name: 'M2', x: b.X, y: b.Y }
    ], src, dst, g.convertVn2kToVn2k);

    rz.setLast({ results: converted, src, dst });

    // 4. Lưu mốc với tên đặt mới
    const saveRes = rz.saveResultsToProject('DuAnMau.csv', ['MocA_DoiKTT', 'MocB_DoiKTT']);
    assert.equal(saveRes.success, true);
    assert.equal(saveRes.count, 2);
    assert.equal(saveRes.project, 'DuAnMau.csv');

    // 5. Kiểm tra dữ liệu được lưu trong cơ sở dữ liệu
    const savedPoints = global.appData.getPoints('DuAnMau.csv');
    assert.equal(savedPoints.length, 2);

    // Điểm 1
    const p1 = savedPoints[0];
    assert.equal(p1.name, 'MocA_DoiKTT', 'Tên điểm mới được đặt chính xác');
    assert.equal(p1.x, parseFloat(converted[0].X.toFixed(3)), 'Tọa độ X mới (Bắc) chuẩn xác');
    assert.equal(p1.y, parseFloat(converted[0].Y.toFixed(3)), 'Tọa độ Y mới (Đông) chuẩn xác');
    assert.equal(p1.mui, 3, 'Múi chiếu đích là múi 3°');
    assert.equal(p1.ktt, "108°30'", 'Kinh tuyến trục đích là 108°30');
    // v2.8.66 (ĐĐ1): test cũ so p1.lat với converted[0].lat — khi đó là B,L trắc địa VN-2000 (lệch ~225 m
    // so với WGS-84) nên khóa hành vi SAI. Nay lat/lng lưu vào dự án phải là WGS-84 thật của điểm (X,Y theo KTT đích).
    const wTrue = g.convertVn2kToWgs(converted[0].X, converted[0].Y, 108.5, 0.9999);
    assert.ok(Math.abs(p1.lat - wTrue.lat) < 1e-6, 'WGS-84 Lat chuẩn xác (7 tham số, KTT đích)');
    assert.ok(Math.abs(p1.lng - wTrue.lng) < 1e-6, 'WGS-84 Lng chuẩn xác (7 tham số, KTT đích)');
    assert.ok(Math.abs(p1.lat - 10.77) < 1e-6 && Math.abs(p1.lng - 106.70) < 1e-6, 'Về đúng điểm WGS-84 gốc (10.77, 106.70)');
    assert.ok(p1.note.includes('Đổi KTT: 105°45\''), 'Ghi chú lưu vết chuyển đổi');

    // Điểm 2
    const p2 = savedPoints[1];
    assert.equal(p2.name, 'MocB_DoiKTT');
    assert.equal(p2.x, parseFloat(converted[1].X.toFixed(3)));
    assert.equal(p2.y, parseFloat(converted[1].Y.toFixed(3)));

    // Dọn dẹp mock
    rz.setLast(null);
});

test('mốc KTT nhanh khớp đúng bảng 34 tỉnh hiện hành (không gắn nhầm tỉnh)', () => {
    const norm = n => n.replace(/^TP\.\s*/, '').replace('Hồ Chí Minh', 'TP.HCM');
    for (const p of g.VN_PROVINCES_2025) {
        const preset = g.COMMON_KTT_PRESETS.find(k => k.decimal === p.ktt);
        assert.ok(preset && preset.provinces.split(', ').includes(norm(p.name)), `${p.name} phải nằm ở mốc ${p.ktt}`);
    }
    for (const k of g.COMMON_KTT_PRESETS) {
        assert.equal(k.deg + k.min / 60, k.decimal);
    }
});

test('menu: mục 1.3 Đổi KTT / Múi mở đúng tab trong màn Chuyển đổi', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    assert.match(html, /id="drawerItem_rezone" onclick="appNav\.navigateTo\('rezone'\)"/);
    assert.ok(app.includes("appNav.openTransformCoordScreen('rezone');"));
});

test('34 tỉnh từ 01/07/2025: nối sau 63 tỉnh cũ, đủ mã, tỉnh không sáp nhập giữ KTT cũ', () => {
    assert.equal(g.VN_PROVINCES_2025.length, 34);
    assert.equal(g.VN_PROVINCES_OLD_COUNT, 63);
    assert.equal(g.VN_PROVINCES.length, 97);
    assert.equal(g.VN_PROVINCES[0].name, 'TP. Hồ Chí Minh', 'Chỉ số cũ đã lưu không đổi');
    assert.equal(new Set(g.VN_PROVINCES_2025.map(p => p.code)).size, 34);
    const old = Object.fromEntries(g.VN_PROVINCES.slice(0, 63).map(p => [p.name.replace(/^TP\.\s*/, '').normalize('NFC'), p.ktt]));
    // 11 tỉnh, thành không sáp nhập.
    for (const n of ['Hà Nội', 'Huế', 'Lai Châu', 'Điện Biên', 'Sơn La', 'Lạng Sơn', 'Quảng Ninh', 'Thanh Hóa', 'Nghệ An', 'Hà Tĩnh', 'Cao Bằng']) {
        const now = g.VN_PROVINCES_2025.find(p => p.name.replace(/^TP\.\s*/, '') === n);
        const before = old[n] ?? old[n.replace('Thanh Hóa', 'Thanh Hoá')];
        assert.ok(now, n);
        assert.equal(now.ktt, before, `${n} không sáp nhập nên giữ KTT cũ`);
    }
    assert.deepEqual(g.VN_PROVINCES_2025.filter(p => p.verify).map(p => p.name).sort(), ['Lai Châu', 'Ninh Bình', 'Phú Thọ']);
});
