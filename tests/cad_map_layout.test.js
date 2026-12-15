/**
 * KIỂM THỬ TÍNH NĂNG "TÙY CHỌN TRÌNH BÀY BẢN ĐỒ (MAP LAYOUT & EXPORT SETTINGS)" TRONG MINICAD
 * Chạy: node --test tests/cad_map_layout.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const geodesy = require(path.join(root, 'geodesy.js'));

// Cung cấp hàm toán trắc địa thật cho module map_layout.js trong môi trường Node
global.convertWgsToVn2k = geodesy.convertWgsToVn2k;
global.convertVn2kToWgs = geodesy.convertVn2kToWgs;
global.AppState = {
    mapMode: 'cad',
    kttVal: 105.0,
    scaleFactor: 0.9999,
    provinceName: 'Hà Nội',
    currentProject: 'DuAn_Test',
    is34ProvVisible: true,
    isDtCommunesVisible: false,
    surveyPoints: [
        { name: 'M1', lat: 21.0285, lng: 105.8542, x: 2326120.5, y: 588750.2, project: 'DuAn_Test' },
        { name: 'M2', lat: 21.0315, lng: 105.8590, x: 2326452.1, y: 589250.8, project: 'DuAn_Test' }
    ]
};
global.appCadTool = {
    layersList: [
        { id: 'ranh_thua', name: 'Ranh thửa đất', color: '#0284c7' },
        { id: 'tuyen_duong', name: 'Tim tuyến khảo sát', color: '#f59e0b' }
    ],
    annotations: [{ type: 'rect', label: 'Nhà điều hành' }],
    _getAllExportShapes() {
        return [
            {
                id: 'sh1',
                name: 'Thửa A1',
                mode: 'polygon',
                layerId: 'ranh_thua',
                color: '#0284c7',
                selected: true,
                vertices: [
                    { name: 'Đ1', lat: 21.0280, lng: 105.8520 },
                    { name: 'Đ2', lat: 21.0280, lng: 105.8560 },
                    { name: 'Đ3', lat: 21.0310, lng: 105.8560 }
                ]
            },
            {
                id: 'sh2',
                name: 'Tuyến 1',
                mode: 'polyline',
                layerId: 'tuyen_duong',
                color: '#f59e0b',
                selected: true,
                vertices: [
                    { name: 'T1', lat: 21.0270, lng: 105.8510 },
                    { name: 'T2', lat: 21.0320, lng: 105.8580 }
                ]
            }
        ];
    }
};

const appMapLayout = require(path.join(root, 'src', 'core', 'map_layout.js'));

test('1. JSON Schema & validateState: đủ 5 nhóm cấu hình và chặn giá trị bất hợp lệ', () => {
    const schema = appMapLayout.SCHEMA;
    assert.equal(schema.type, 'object');
    ['version', 'preset', 'paper', 'titleBlock', 'grid', 'legend', 'scaleBar', 'northArrow', 'export'].forEach(k => {
        assert.ok(schema.required.includes(k), `Schema thiếu khóa bắt buộc ${k}`);
        assert.ok(schema.properties[k], `Schema thiếu properties.${k}`);
    });

    const sanitized = appMapLayout.validateState({
        paper: { size: 'B9', orientation: 'diagonal', dpi: 999, marginMm: 100 },
        titleBlock: { fontFamily: 'Comic Sans', position: 'mars', fontSize: 99 },
        grid: { crs: 'MARS', ktt: 200, zone: 99, interval: -50 },
        scaleBar: { segments: 99 },
        northArrow: { style: 'alien', size: 'xxl' }
    });
    assert.equal(sanitized.paper.size, 'A3');
    assert.equal(sanitized.paper.orientation, 'landscape');
    assert.equal(sanitized.paper.dpi, 300);
    assert.equal(sanitized.paper.marginMm, 25);
    assert.equal(sanitized.titleBlock.fontFamily, 'Times New Roman');
    assert.equal(sanitized.titleBlock.position, 'top-banner');
    assert.equal(sanitized.titleBlock.fontSize, 28);
    assert.equal(sanitized.grid.crs, 'VN2000');
    assert.equal(sanitized.grid.ktt, 112);
    assert.equal(sanitized.grid.zone, 3);
    assert.equal(sanitized.grid.interval, 10);
    assert.equal(sanitized.scaleBar.segments, 4);
    assert.equal(sanitized.northArrow.style, 'classic');
});

test('2. 3 Mẫu bố cục có sẵn (Presets) cấu hình đúng từng phong cách GIS', () => {
    const st = appMapLayout.createDefaultState();

    appMapLayout.PRESETS.technical_site.apply(st);
    assert.equal(st.preset, 'technical_site');
    assert.equal(st.paper.size, 'A3');
    assert.equal(st.titleBlock.position, 'top-banner');
    assert.equal(st.titleBlock.fontFamily, 'Times New Roman');
    assert.equal(st.grid.enabled, true);
    assert.equal(st.grid.interval, 500);
    assert.equal(st.legend.coordTable.enabled, true);
    assert.equal(st.northArrow.style, 'classic');

    appMapLayout.PRESETS.admin_status.apply(st);
    assert.equal(st.preset, 'admin_status');
    assert.equal(st.titleBlock.position, 'top-left');
    assert.equal(st.grid.interval, 1000);
    assert.equal(st.northArrow.style, 'compass');

    appMapLayout.PRESETS.minimal_clean.apply(st);
    assert.equal(st.preset, 'minimal_clean');
    assert.equal(st.paper.size, 'A4');
    assert.equal(st.titleBlock.fontFamily, 'Arial');
    assert.equal(st.grid.enabled, false);
    assert.equal(st.legend.coordTable.enabled, false);
    assert.equal(st.northArrow.style, 'minimal');
});

test('3. Lưới tọa độ vuông góc VN-2000 (KTT 105° múi 3°) & WGS-84 sinh đủ đường lưới và nhãn 4 cạnh', () => {
    const bounds = { north: 21.040, south: 21.020, west: 105.840, east: 105.870 };
    const rect = { x: 40, y: 40, w: 800, h: 560 };
    const mSW = appMapLayout.latLngToMercator(bounds.south, bounds.west);
    const mNE = appMapLayout.latLngToMercator(bounds.north, bounds.east);
    const project = (lat, lng) => {
        const m = appMapLayout.latLngToMercator(lat, lng);
        return {
            x: rect.x + ((m.x - mSW.x) / (mNE.x - mSW.x)) * rect.w,
            y: rect.y + ((mNE.y - m.y) / (mNE.y - mSW.y)) * rect.h
        };
    };

    // VN-2000 bước 500m
    const vnGrid = appMapLayout.computeGridLines(bounds, rect, project, {
        crs: 'VN2000', ktt: 105.0, zone: 3, interval: 500, style: 'lines'
    });
    assert.equal(vnGrid.effectiveStep, 500);
    assert.equal(vnGrid.autoAdjusted, false);
    assert.ok(vnGrid.lines.length >= 6, 'Phải sinh đủ các đường lưới X & Y VN-2000');
    assert.ok(vnGrid.ticks.top.length > 0 && vnGrid.ticks.bottom.length > 0, 'Phải có nhãn tọa độ cạnh trên và cạnh dưới');
    assert.ok(vnGrid.ticks.left.length > 0 && vnGrid.ticks.right.length > 0, 'Phải có nhãn tọa độ cạnh trái và cạnh phải');
    assert.ok(vnGrid.ticks.left[0].label.startsWith('X='), 'Cạnh trái hiển thị nhãn X=...');
    assert.ok(vnGrid.ticks.top[0].label.startsWith('Y='), 'Cạnh trên hiển thị nhãn Y=...');

    // WGS-84 bước 0.005°
    const wgsGrid = appMapLayout.computeGridLines(bounds, rect, project, {
        crs: 'WGS84', wgsIntervalDeg: 0.005, style: 'lines'
    });
    assert.ok(wgsGrid.lines.length >= 6, 'Phải sinh đủ đường lưới WGS-84');
    assert.ok(wgsGrid.ticks.left[0].label.includes('N'), 'Nhãn cạnh trái WGS-84 hiển thị vĩ độ Bắc (N)');
    assert.ok(wgsGrid.ticks.top[0].label.includes('E'), 'Nhãn cạnh trên WGS-84 hiển thị kinh độ Đông (E)');

    // Chống treo trình duyệt khi bước lưới quá nhỏ so với vùng rộng (bước 10m trên vùng >3km)
    const denseGuard = appMapLayout.computeGridLines(bounds, rect, project, {
        crs: 'VN2000', ktt: 105.0, zone: 3, interval: 10, style: 'lines'
    });
    assert.equal(denseGuard.autoAdjusted, true, 'Phải tự giãn bước lưới khi mật độ vượt ngưỡng');
    assert.ok(denseGuard.lines.length <= 50, 'Không sinh quá nhiều đường lưới gây treo');
});

test('4. Thước tỷ lệ đen-trắng (Scale Bar) tự động tính lại theo độ zoom & Mũi tên Bắc đủ 4 kiểu', () => {
    const zoomedIn = appMapLayout.computeScaleBarMetrics(0.5, 160, 4, 3.78);
    const zoomedOut = appMapLayout.computeScaleBarMetrics(25.0, 160, 4, 3.78);
    assert.ok(zoomedOut.totalMeters > zoomedIn.totalMeters * 10, 'Khi zoom ra, tổng chiều dài thước tỷ lệ phải tăng tương ứng');
    assert.ok(zoomedOut.scaleRatio > zoomedIn.scaleRatio * 10, 'Tỷ lệ số 1:N phải tự cập nhật theo zoom');
    assert.equal(zoomedIn.labels.length, 5, '4 đoạn chia phải có 5 mốc nhãn (0..4)');
    assert.equal(zoomedOut.unit, 'km', 'Thước dài >= 2000m tự chuyển đơn vị km');

    ['classic', 'compass', 'minimal', 'circle'].forEach(st => {
        const svg = appMapLayout.renderNorthArrowSvg(st, 48);
        assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `Thiếu SVG cho mũi tên Bắc kiểu ${st}`);
    });
});

test('5. Bảng chú thích động (Dynamic Legend) tự sinh từ lớp/mốc, bảo toàn tùy chỉnh & Bảng tọa độ X, Y', () => {
    const autoItems = appMapLayout.collectMapLegendItems();
    assert.ok(autoItems.some(it => it.sourceType === 'shape' && it.symbol === 'polygon'), 'Tự sinh lớp đa giác MiniCAD');
    assert.ok(autoItems.some(it => it.sourceType === 'shape' && it.symbol === 'line'), 'Tự sinh lớp tuyến MiniCAD');
    assert.ok(autoItems.some(it => it.id === 'project_markers'), 'Tự sinh lớp mốc dự án');
    assert.ok(autoItems.some(it => it.id === 'overlay_prov34'), 'Tự sinh lớp phủ ranh giới đang bật');

    // Người dùng sửa tên, biểu tượng thành ngôi sao, đổi màu + thêm mục tùy chỉnh
    const edited = JSON.parse(JSON.stringify(autoItems));
    const mk = edited.find(it => it.id === 'project_markers');
    mk.label = 'Mốc công trình trọng điểm';
    mk.symbol = 'star';
    mk.color = '#9333ea';
    edited.push({ id: 'custom_1', sourceType: 'custom', sourceId: '', label: 'Trạm biến áp', symbol: 'diamond', color: '#16a34a', fillColor: '#16a34a', visible: true, custom: true });

    const merged = appMapLayout.mergeLegendItems(edited, appMapLayout.collectMapLegendItems());
    const mkAfter = merged.find(it => it.id === 'project_markers');
    assert.equal(mkAfter.label, 'Mốc công trình trọng điểm');
    assert.equal(mkAfter.symbol, 'star');
    assert.equal(mkAfter.color, '#9333ea');
    assert.ok(merged.some(it => it.id === 'custom_1' && it.custom), 'Giữ nguyên ký hiệu tự thêm sau khi đồng bộ');

    // Bảng tọa độ VN-2000 và WGS-84
    const vnPts = appMapLayout.collectImportantPoints({ crs: 'VN2000', ktt: 105.0, zone: 3 }, 10);
    assert.ok(vnPts.rows.length >= 5, 'Gom đủ đỉnh CAD và mốc dự án');
    assert.ok(vnPts.rows[0].x > 2000000 && vnPts.rows[0].y > 500000, 'Tọa độ VN-2000 chính xác vùng Hà Nội');

    const wgsPts = appMapLayout.collectImportantPoints({ crs: 'WGS84' }, 3);
    assert.equal(wgsPts.rows.length, 3, 'Tôn trọng giới hạn maxRows');
    assert.equal(wgsPts.truncated, true);
    assert.ok(wgsPts.rows[0].x > 20 && wgsPts.rows[0].y > 105, 'Tọa độ WGS-84 đúng vĩ độ/kinh độ');
});

test('6. Xử lý CORS Proxy khi xuất bản đồ nền & Cách ly giao diện MiniCAD (AGENTS.md §2) + Offline PWA', () => {
    // Giả lập window.location HTTPS để kiểm tra bọc proxy CORS
    global.window = { location: { protocol: 'https:' } };
    const googleUrl = 'https://mt1.google.com/vt/lyrs=y&x=100&y=200&z=15';
    const proxied = appMapLayout.buildCorsTileUrl(googleUrl, false);
    assert.ok(proxied.startsWith('/api/tile-proxy?url='), 'Tile Google bắt buộc đi qua /api/tile-proxy để không bị taint Canvas');

    const esriUrl = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/15/200/100';
    assert.equal(appMapLayout.buildCorsTileUrl(esriUrl, false), esriUrl, 'Tile Esri có CORS đi trực tiếp trước');
    assert.ok(appMapLayout.buildCorsTileUrl(esriUrl, true).startsWith('/api/tile-proxy?url='), 'Khi fallback ưu tiên proxy phải bọc /api/tile-proxy');
    delete global.window;

    // Kiểm tra tích hợp index.html, app.js (UI Isolation) & sw.js (Offline precache)
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
    const swJs = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

    assert.ok(html.includes('id="btnCadMapLayout"'), 'Toolbar MiniCAD phải có nút Trình bày bản đồ');
    assert.ok(html.includes('id="cadMapLayoutOverlay"') && html.includes('id="cadMapLayoutSidebar"'), 'index.html gắn đủ overlay & sidebar Map Layout');
    assert.ok(html.includes('src/core/map_layout.js') && html.includes('src/ui/map_layout.css'), 'index.html nạp đủ JS & CSS của Map Layout');
    assert.ok(appJs.includes("'cadMapLayoutSidebar', 'cadMapLayoutOverlay'"), 'closeCadWindows & resetMapChrome phải đóng sạch Map Layout khi rời MiniCAD (AGENTS.md §2)');
    assert.ok(swJs.includes("'./src/core/map_layout.js'") && swJs.includes("'./src/ui/map_layout.css'"), 'sw.js phải lưu đệm offline cả map_layout.js & map_layout.css');
});
