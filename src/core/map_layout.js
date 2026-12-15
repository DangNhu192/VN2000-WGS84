/**
 * ============================================================================
 * MINICAD — MAP LAYOUT & EXPORT SETTINGS (TRÌNH BÀY BẢN ĐỒ CHUẨN GIS)
 * Tương đương bố cục chuyên ngành MapInfo / ArcGIS / TCVN ngay trong MiniCAD:
 *  1. Khung tên & Tiêu đề (Title Block: vị trí linh hoạt, Times New Roman / Arial)
 *  2. Lưới tọa độ vuông góc (VN-2000 KTT tùy chọn / WGS-84) + Nhãn 4 cạnh khung
 *  3. Bảng chú thích động (Dynamic Legend: sửa tên, chọn biểu tượng, màu) + Bảng tọa độ X, Y
 *  4. Thước tỷ lệ đen-trắng tự tính khi zoom (Scale Bar) & 4 kiểu Mũi tên Bắc (North Arrow)
 *  5. 3 Mẫu bố cục sẵn (Presets) + Xuất PNG 300 DPI & PDF A4/A3 (Ngang/Dọc) an toàn CORS
 * ============================================================================
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.appMapLayout = api;
    }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (global) {
    'use strict';

    const STORE_KEY = 'vn2k_cad_map_layout_v1';

    // ------------------------------------------------------------------------
    // 1. JSON SCHEMA QUẢN LÝ TRẠNG THÁI TRÌNH BÀY BẢN ĐỒ (Draft-07)
    // ------------------------------------------------------------------------
    const MAP_LAYOUT_SCHEMA = {
        $schema: 'http://json-schema.org/draft-07/schema#',
        title: 'MiniCadMapLayoutSettings',
        type: 'object',
        required: ['version', 'preset', 'paper', 'titleBlock', 'grid', 'legend', 'scaleBar', 'northArrow', 'export'],
        properties: {
            version: { type: 'integer', const: 1 },
            preset: { type: 'string', enum: ['technical_site', 'admin_status', 'minimal_clean', 'custom'] },
            paper: {
                type: 'object',
                required: ['size', 'orientation', 'dpi'],
                properties: {
                    size: { type: 'string', enum: ['A4', 'A3'] },
                    orientation: { type: 'string', enum: ['landscape', 'portrait'] },
                    dpi: { type: 'integer', enum: [150, 300] },
                    marginMm: { type: 'number', minimum: 4, maximum: 25 },
                    frameBorder: { type: 'string', enum: ['double', 'single', 'none'] }
                }
            },
            titleBlock: {
                type: 'object',
                required: ['enabled', 'title', 'position', 'fontFamily'],
                properties: {
                    enabled: { type: 'boolean' },
                    title: { type: 'string', maxLength: 180 },
                    subtitle: { type: 'string', maxLength: 180 },
                    location: { type: 'string', maxLength: 180 },
                    techSpecs: { type: 'string', maxLength: 220 },
                    organization: { type: 'string', maxLength: 160 },
                    surveyor: { type: 'string', maxLength: 120 },
                    date: { type: 'string', maxLength: 40 },
                    position: { type: 'string', enum: ['top-banner', 'top-left', 'top-right', 'top-center'] },
                    fontFamily: { type: 'string', enum: ['Times New Roman', 'Arial', 'Tahoma'] },
                    fontSize: { type: 'integer', minimum: 12, maximum: 28 },
                    showTechBox: { type: 'boolean' }
                }
            },
            grid: {
                type: 'object',
                required: ['enabled', 'crs', 'ktt', 'zone', 'interval', 'showEdgeLabels'],
                properties: {
                    enabled: { type: 'boolean' },
                    crs: { type: 'string', enum: ['VN2000', 'WGS84'] },
                    ktt: { type: 'number', minimum: 100, maximum: 112 },
                    zone: { type: 'integer', enum: [3, 6] },
                    interval: { type: 'number', minimum: 10, maximum: 100000 },
                    wgsIntervalDeg: { type: 'number', minimum: 0.0001, maximum: 5 },
                    style: { type: 'string', enum: ['lines', 'dashed', 'cross'] },
                    color: { type: 'string' },
                    opacity: { type: 'number', minimum: 0.1, maximum: 1 },
                    showEdgeLabels: { type: 'boolean' },
                    labelEdges: {
                        type: 'object',
                        properties: {
                            top: { type: 'boolean' },
                            bottom: { type: 'boolean' },
                            left: { type: 'boolean' },
                            right: { type: 'boolean' }
                        }
                    }
                }
            },
            legend: {
                type: 'object',
                required: ['enabled', 'title', 'position', 'items', 'coordTable'],
                properties: {
                    enabled: { type: 'boolean' },
                    title: { type: 'string', maxLength: 80 },
                    position: { type: 'string', enum: ['bottom-right', 'bottom-left', 'top-right', 'top-left'] },
                    autoSync: { type: 'boolean' },
                    items: {
                        type: 'array',
                        items: {
                            type: 'object',
                            required: ['id', 'label', 'symbol', 'color', 'visible'],
                            properties: {
                                id: { type: 'string' },
                                sourceType: { type: 'string', enum: ['shape', 'layer', 'marker', 'overlay', 'annotation', 'custom'] },
                                sourceId: { type: 'string' },
                                label: { type: 'string' },
                                symbol: { type: 'string', enum: ['polygon', 'line', 'circle', 'star', 'triangle', 'square', 'diamond', 'pin'] },
                                color: { type: 'string' },
                                fillColor: { type: 'string' },
                                visible: { type: 'boolean' },
                                custom: { type: 'boolean' }
                            }
                        }
                    },
                    coordTable: {
                        type: 'object',
                        required: ['enabled', 'title', 'crs', 'maxRows'],
                        properties: {
                            enabled: { type: 'boolean' },
                            title: { type: 'string', maxLength: 80 },
                            crs: { type: 'string', enum: ['VN2000', 'WGS84'] },
                            maxRows: { type: 'integer', minimum: 3, maximum: 40 },
                            showElevation: { type: 'boolean' }
                        }
                    }
                }
            },
            scaleBar: {
                type: 'object',
                required: ['enabled', 'position', 'segments', 'showNumericRatio'],
                properties: {
                    enabled: { type: 'boolean' },
                    position: { type: 'string', enum: ['bottom-left', 'bottom-right', 'bottom-center'] },
                    segments: { type: 'integer', enum: [2, 4, 5] },
                    showNumericRatio: { type: 'boolean' }
                }
            },
            northArrow: {
                type: 'object',
                required: ['enabled', 'position', 'style', 'size'],
                properties: {
                    enabled: { type: 'boolean' },
                    position: { type: 'string', enum: ['top-right', 'top-left', 'bottom-right', 'bottom-left'] },
                    style: { type: 'string', enum: ['classic', 'compass', 'minimal', 'circle'] },
                    size: { type: 'string', enum: ['sm', 'md', 'lg'] }
                }
            },
            export: {
                type: 'object',
                properties: {
                    includeBasemap: { type: 'boolean' },
                    includeOverlays: { type: 'boolean' },
                    includeCadVectors: { type: 'boolean' },
                    includeProjectMarkers: { type: 'boolean' },
                    includeAnnotations: { type: 'boolean' },
                    includePlanOverlays: { type: 'boolean' },
                    printFrameMask: { type: 'boolean' }
                }
            }
        }
    };

    const PAPER_MM = {
        A4: { landscape: { w: 297, h: 210 }, portrait: { w: 210, h: 297 } },
        A3: { landscape: { w: 420, h: 297 }, portrait: { w: 297, h: 420 } }
    };

    const FONT_FAMILIES = [
        { id: 'Times New Roman', label: 'Times New Roman (Chuẩn hành chính)', css: "'Times New Roman', Times, Georgia, serif" },
        { id: 'Arial', label: 'Arial (Chuẩn kỹ thuật GIS)', css: "Arial, Helvetica, 'Liberation Sans', sans-serif" },
        { id: 'Tahoma', label: 'Tahoma (Gọn rõ khi in nhỏ)', css: "Tahoma, Verdana, Geneva, sans-serif" }
    ];

    const LEGEND_SYMBOLS = [
        { id: 'polygon', label: '▰ Vùng / Thửa' },
        { id: 'line', label: '━ Đường / Tuyến' },
        { id: 'star', label: '★ Ngôi sao' },
        { id: 'circle', label: '● Hình tròn' },
        { id: 'triangle', label: '▲ Tam giác' },
        { id: 'square', label: '■ Hình vuông' },
        { id: 'diamond', label: '◆ Hình thoi' },
        { id: 'pin', label: '📍 Ghim mốc' }
    ];

    const NORTH_STYLES = [
        { id: 'classic', label: 'Địa chính (Cổ điển)' },
        { id: 'compass', label: 'Hoa gió La bàn' },
        { id: 'minimal', label: 'Tối giản hiện đại' },
        { id: 'circle', label: 'Vòng tròn TCVN' }
    ];

    const NICE_STEPS_METERS = [
        1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500,
        1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 500000
    ];

    const NICE_STEPS_DEG = [
        0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01,
        0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5
    ];

    // Proxy-first domains (không gửi header Access-Control-Allow-Origin: *)
    const PROXY_FIRST_HOSTS = /(?:google\.com|googleapis\.com|vcdn\.cloud|cmctelecom\.vn|cmccloud\.com\.vn|fptcloud\.com|digitaloceanspaces\.com|guland\.vn)/i;
    const PROXY_ALLOWED_HOSTS = /(?:vcdn\.cloud|cmctelecom\.vn|cmccloud\.com\.vn|fptcloud\.com|digitaloceanspaces\.com|guland\.vn|openstreetmap\.org|opentopomap\.org|arcgisonline\.com|terrascope\.be|eox\.at|google\.com|googleapis\.com)/i;

    function deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function escHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function todayVn() {
        try {
            const d = (typeof global.getAppEffectiveDate === 'function') ? global.getAppEffectiveDate() : new Date();
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            return `${dd}/${mm}/${d.getFullYear()}`;
        } catch {
            return '';
        }
    }

    function getActiveAppKtt() {
        const A = global.AppState;
        if (A && isFinite(A.kttVal) && A.kttVal >= 100 && A.kttVal <= 112) {
            return {
                ktt: Number(A.kttVal),
                zone: (A.scaleFactor && Math.abs(A.scaleFactor - 0.9996) < 0.0001) ? 6 : 3,
                provinceName: A.provinceName || ''
            };
        }
        return { ktt: 105.0, zone: 3, provinceName: '' };
    }

    function formatKttDms(kttDeg) {
        const deg = Math.floor(kttDeg);
        const min = Math.round((kttDeg - deg) * 60);
        return `${deg}°${String(min).padStart(2, '0')}'`;
    }

    function createDefaultState() {
        const cur = getActiveAppKtt();
        const kttText = formatKttDms(cur.ktt);
        return {
            version: 1,
            preset: 'technical_site',
            paper: {
                size: 'A3',
                orientation: 'landscape',
                dpi: 300,
                marginMm: 10,
                frameBorder: 'double'
            },
            titleBlock: {
                enabled: true,
                title: 'SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH',
                subtitle: 'Bản đồ hiện trạng mặt bằng & tọa độ ranh giới',
                location: cur.provinceName ? `Tỉnh/TP: ${cur.provinceName}` : 'Địa điểm: Khu vực khảo sát thực địa',
                techSpecs: `Hệ tọa độ VN-2000 • KTT ${kttText} • Múi ${cur.zone}°`,
                organization: '',
                surveyor: '',
                date: todayVn(),
                position: 'top-banner',
                fontFamily: 'Times New Roman',
                fontSize: 18,
                showTechBox: true
            },
            grid: {
                enabled: true,
                crs: 'VN2000',
                ktt: cur.ktt,
                zone: cur.zone,
                interval: 500,
                wgsIntervalDeg: 0.005,
                style: 'lines',
                color: '#334155',
                opacity: 0.55,
                showEdgeLabels: true,
                labelEdges: { top: true, bottom: true, left: true, right: true }
            },
            legend: {
                enabled: true,
                title: 'CHÚ GIẢI',
                position: 'bottom-right',
                autoSync: true,
                items: [],
                coordTable: {
                    enabled: true,
                    title: 'BẢNG TỌA ĐỘ CÁC ĐIỂM',
                    crs: 'VN2000',
                    maxRows: 10,
                    showElevation: false
                }
            },
            scaleBar: {
                enabled: true,
                position: 'bottom-left',
                segments: 4,
                showNumericRatio: true
            },
            northArrow: {
                enabled: true,
                position: 'top-right',
                style: 'classic',
                size: 'md'
            },
            export: {
                includeBasemap: true,
                includeOverlays: true,
                includeCadVectors: true,
                includeProjectMarkers: true,
                includeAnnotations: true,
                includePlanOverlays: true,
                printFrameMask: true
            }
        };
    }

    // ------------------------------------------------------------------------
    // 2. 3 MẪU BỐ CỤC CÓ SẴN (LAYOUT PRESETS)
    // ------------------------------------------------------------------------
    const PRESETS = {
        technical_site: {
            id: 'technical_site',
            name: 'Mẫu 1: Sơ đồ vị trí công trình',
            badge: 'Kỹ thuật • A3',
            desc: 'Tiêu đề phía trên, lưới VN-2000 500m 4 cạnh, chú giải + bảng tọa độ, thước tỷ lệ, kim Bắc cổ điển.',
            apply(st) {
                const cur = getActiveAppKtt();
                st.preset = 'technical_site';
                st.paper = { size: 'A3', orientation: 'landscape', dpi: 300, marginMm: 10, frameBorder: 'double' };
                st.titleBlock.enabled = true;
                st.titleBlock.position = 'top-banner';
                st.titleBlock.fontFamily = 'Times New Roman';
                st.titleBlock.fontSize = 18;
                st.titleBlock.showTechBox = true;
                if (!st.titleBlock.title || st.titleBlock.title === 'BẢN ĐỒ HIỆN TRẠNG HÀNH CHÍNH' || st.titleBlock.title === 'BẢN ĐỒ VỊ TRÍ') {
                    st.titleBlock.title = 'SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH';
                }
                st.titleBlock.techSpecs = `Hệ tọa độ VN-2000 • KTT ${formatKttDms(st.grid.ktt || cur.ktt)} • Múi ${st.grid.zone || cur.zone}°`;
                st.grid.enabled = true;
                st.grid.crs = 'VN2000';
                st.grid.interval = 500;
                st.grid.style = 'lines';
                st.grid.showEdgeLabels = true;
                st.grid.labelEdges = { top: true, bottom: true, left: true, right: true };
                st.legend.enabled = true;
                st.legend.title = 'CHÚ GIẢI';
                st.legend.position = 'bottom-right';
                st.legend.coordTable.enabled = true;
                st.legend.coordTable.crs = 'VN2000';
                st.legend.coordTable.maxRows = 10;
                st.scaleBar = { enabled: true, position: 'bottom-left', segments: 4, showNumericRatio: true };
                st.northArrow = { enabled: true, position: 'top-right', style: 'classic', size: 'md' };
            }
        },
        admin_status: {
            id: 'admin_status',
            name: 'Mẫu 2: Bản đồ hiện trạng hành chính',
            badge: 'Hành chính • A3',
            desc: 'Khung tên góc trên trái chuẩn hành chính, lưới VN-2000 1000m, hoa gió la bàn, bảng chú giải & tọa độ đầy đủ.',
            apply(st) {
                const cur = getActiveAppKtt();
                st.preset = 'admin_status';
                st.paper = { size: 'A3', orientation: 'landscape', dpi: 300, marginMm: 10, frameBorder: 'double' };
                st.titleBlock.enabled = true;
                st.titleBlock.position = 'top-left';
                st.titleBlock.fontFamily = 'Times New Roman';
                st.titleBlock.fontSize = 17;
                st.titleBlock.showTechBox = true;
                if (!st.titleBlock.title || st.titleBlock.title === 'SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH' || st.titleBlock.title === 'BẢN ĐỒ VỊ TRÍ') {
                    st.titleBlock.title = 'BẢN ĐỒ HIỆN TRẠNG HÀNH CHÍNH';
                }
                st.titleBlock.techSpecs = `VN-2000 (${formatKttDms(st.grid.ktt || cur.ktt)} • Múi ${st.grid.zone || cur.zone}°) • Chuẩn TCVN`;
                st.grid.enabled = true;
                st.grid.crs = 'VN2000';
                st.grid.interval = 1000;
                st.grid.style = 'lines';
                st.grid.showEdgeLabels = true;
                st.grid.labelEdges = { top: true, bottom: true, left: true, right: true };
                st.legend.enabled = true;
                st.legend.title = 'CHÚ GIẢI BẢN ĐỒ';
                st.legend.position = 'bottom-right';
                st.legend.coordTable.enabled = true;
                st.legend.coordTable.crs = 'VN2000';
                st.legend.coordTable.maxRows = 12;
                st.scaleBar = { enabled: true, position: 'bottom-left', segments: 4, showNumericRatio: true };
                st.northArrow = { enabled: true, position: 'top-right', style: 'compass', size: 'md' };
            }
        },
        minimal_clean: {
            id: 'minimal_clean',
            name: 'Mẫu 3: Bản đồ tối giản',
            badge: 'Tối giản • A4',
            desc: 'Tối ưu diện tích ảnh nền vệ tinh, tiêu đề Arial góc trái, tắt lưới & bảng tọa độ, giữ chú giải gọn + tỷ lệ + kim Bắc.',
            apply(st) {
                st.preset = 'minimal_clean';
                st.paper = { size: 'A4', orientation: 'landscape', dpi: 300, marginMm: 8, frameBorder: 'single' };
                st.titleBlock.enabled = true;
                st.titleBlock.position = 'top-left';
                st.titleBlock.fontFamily = 'Arial';
                st.titleBlock.fontSize = 15;
                st.titleBlock.showTechBox = false;
                if (!st.titleBlock.title || st.titleBlock.title === 'SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH' || st.titleBlock.title === 'BẢN ĐỒ HIỆN TRẠNG HÀNH CHÍNH') {
                    st.titleBlock.title = 'BẢN ĐỒ VỊ TRÍ';
                }
                st.grid.enabled = false;
                st.grid.showEdgeLabels = false;
                st.legend.enabled = true;
                st.legend.title = 'CHÚ GIẢI';
                st.legend.position = 'bottom-right';
                st.legend.coordTable.enabled = false;
                st.scaleBar = { enabled: true, position: 'bottom-left', segments: 4, showNumericRatio: true };
                st.northArrow = { enabled: true, position: 'top-right', style: 'minimal', size: 'sm' };
            }
        }
    };

    function validateState(raw) {
        const def = createDefaultState();
        if (!raw || typeof raw !== 'object') return def;
        const merge = (base, src) => {
            const out = deepClone(base);
            if (!src || typeof src !== 'object') return out;
            Object.keys(base).forEach(k => {
                if (src[k] === undefined) return;
                if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
                    out[k] = merge(base[k], src[k]);
                } else {
                    out[k] = src[k];
                }
            });
            return out;
        };
        const st = merge(def, raw);
        // Ràng buộc giá trị hợp lệ theo Schema
        if (!PAPER_MM[st.paper.size]) st.paper.size = 'A3';
        if (st.paper.orientation !== 'portrait' && st.paper.orientation !== 'landscape') st.paper.orientation = 'landscape';
        st.paper.dpi = (Number(st.paper.dpi) === 150) ? 150 : 300;
        st.paper.marginMm = Math.max(4, Math.min(25, Number(st.paper.marginMm) || 10));
        if (!['double', 'single', 'none'].includes(st.paper.frameBorder)) st.paper.frameBorder = 'double';

        if (!['top-banner', 'top-left', 'top-right', 'top-center'].includes(st.titleBlock.position)) st.titleBlock.position = 'top-banner';
        if (!FONT_FAMILIES.some(f => f.id === st.titleBlock.fontFamily)) st.titleBlock.fontFamily = 'Times New Roman';
        st.titleBlock.fontSize = Math.max(12, Math.min(28, parseInt(st.titleBlock.fontSize, 10) || 18));

        if (st.grid.crs !== 'WGS84') st.grid.crs = 'VN2000';
        st.grid.ktt = Math.max(100, Math.min(112, Number(st.grid.ktt) || 105.0));
        st.grid.zone = (Number(st.grid.zone) === 6) ? 6 : 3;
        st.grid.interval = Math.max(10, Math.min(100000, Number(st.grid.interval) || 500));
        st.grid.wgsIntervalDeg = Math.max(0.0001, Math.min(5, Number(st.grid.wgsIntervalDeg) || 0.005));
        if (!['lines', 'dashed', 'cross'].includes(st.grid.style)) st.grid.style = 'lines';
        st.grid.opacity = Math.max(0.1, Math.min(1, Number(st.grid.opacity) || 0.55));

        if (!['bottom-right', 'bottom-left', 'top-right', 'top-left'].includes(st.legend.position)) st.legend.position = 'bottom-right';
        if (!Array.isArray(st.legend.items)) st.legend.items = [];
        st.legend.items = st.legend.items.filter(it => it && typeof it === 'object' && it.id).map(it => ({
            id: String(it.id),
            sourceType: it.sourceType || 'custom',
            sourceId: String(it.sourceId || ''),
            label: String(it.label || 'Lớp dữ liệu'),
            symbol: LEGEND_SYMBOLS.some(s => s.id === it.symbol) ? it.symbol : 'circle',
            color: String(it.color || '#0284c7'),
            fillColor: String(it.fillColor || ''),
            visible: it.visible !== false,
            custom: !!it.custom
        }));
        if (st.legend.coordTable.crs !== 'WGS84') st.legend.coordTable.crs = 'VN2000';
        st.legend.coordTable.maxRows = Math.max(3, Math.min(40, parseInt(st.legend.coordTable.maxRows, 10) || 10));

        if (![2, 4, 5].includes(Number(st.scaleBar.segments))) st.scaleBar.segments = 4;
        if (!['bottom-left', 'bottom-right', 'bottom-center'].includes(st.scaleBar.position)) st.scaleBar.position = 'bottom-left';
        if (!NORTH_STYLES.some(n => n.id === st.northArrow.style)) st.northArrow.style = 'classic';
        if (!['top-right', 'top-left', 'bottom-right', 'bottom-left'].includes(st.northArrow.position)) st.northArrow.position = 'top-right';
        if (!['sm', 'md', 'lg'].includes(st.northArrow.size)) st.northArrow.size = 'md';

        return st;
    }

    function getPaperDimensionsMm(paper) {
        const size = (paper && PAPER_MM[paper.size]) ? paper.size : 'A3';
        const orient = (paper && paper.orientation === 'portrait') ? 'portrait' : 'landscape';
        const d = PAPER_MM[size][orient];
        return { size, orientation: orient, w: d.w, h: d.h, label: `${size} ${orient === 'portrait' ? 'Dọc' : 'Ngang'} (${d.w}×${d.h}mm)` };
    }

    function getFontCss(fontId) {
        const found = FONT_FAMILIES.find(f => f.id === fontId);
        return found ? found.css : FONT_FAMILIES[0].css;
    }

    // ------------------------------------------------------------------------
    // 3. TOÁN BẢN ĐỒ HỌC (LƯỚI TỌA ĐỘ VN-2000/WGS-84, THƯỚC TỶ LỆ, MERCATOR)
    // ------------------------------------------------------------------------
    const MERC_R = 6378137.0;
    const MERC_MAX_LAT = 85.0511287798;

    function latLngToMercator(lat, lng) {
        const clampedLat = Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, Number(lat) || 0));
        const rad = clampedLat * Math.PI / 180;
        return {
            x: MERC_R * (Number(lng) || 0) * Math.PI / 180,
            y: MERC_R * Math.log(Math.tan(Math.PI / 4 + rad / 2))
        };
    }

    function mercatorToLatLng(mx, my) {
        return {
            lat: (2 * Math.atan(Math.exp(my / MERC_R)) - Math.PI / 2) * 180 / Math.PI,
            lng: (mx / MERC_R) * 180 / Math.PI
        };
    }

    function getK0(zone) {
        return (Number(zone) === 6) ? 0.9996 : 0.9999;
    }

    function wgsToGrid(lat, lng, gridCfg) {
        if (gridCfg && gridCfg.crs === 'WGS84') {
            return { x: Number(lat), y: Number(lng) };
        }
        const fn = global.convertWgsToVn2k;
        if (typeof fn === 'function') {
            const ktt = Number(gridCfg && gridCfg.ktt) || 105.0;
            const k0 = getK0(gridCfg && gridCfg.zone);
            const r = fn(Number(lat), Number(lng), ktt, k0);
            if (r && isFinite(r.X) && isFinite(r.Y)) return { x: r.X, y: r.Y };
        }
        return null;
    }

    function gridToWgs(x, y, gridCfg) {
        if (gridCfg && gridCfg.crs === 'WGS84') {
            return { lat: Number(x), lng: Number(y) };
        }
        const fn = global.convertVn2kToWgs;
        if (typeof fn === 'function') {
            const ktt = Number(gridCfg && gridCfg.ktt) || 105.0;
            const k0 = getK0(gridCfg && gridCfg.zone);
            const r = fn(Number(x), Number(y), ktt, k0);
            if (r && isFinite(r.lat) && isFinite(r.lng)) return { lat: r.lat, lng: r.lng };
        }
        return null;
    }

    function formatDegDms(val, isLat, stepDeg) {
        const abs = Math.abs(val);
        const hemi = isLat ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
        if (stepDeg >= 0.1) {
            return `${abs.toFixed(2)}°${hemi}`;
        }
        const d = Math.floor(abs);
        const minFloat = (abs - d) * 60;
        const m = Math.floor(minFloat);
        const s = Math.round((minFloat - m) * 60);
        if (s === 60) {
            return `${d}°${String(m + 1).padStart(2, '0')}'00"${hemi}`;
        }
        return `${d}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${hemi}`;
    }

    function formatGridLabel(val, axis, crs, step) {
        if (crs === 'WGS84') {
            return formatDegDms(val, axis === 'X', step || 0.005);
        }
        const rounded = Math.round(val);
        return `${axis}=${rounded}`;
    }

    /**
     * Cắt đoạn thẳng (p1→p2) theo hình chữ nhật [rx, ry, rx+rw, ry+rh] (Liang-Barsky)
     * Trả về { a, b, edges: [edgeNameA, edgeNameB] } hoặc null nếu nằm ngoài hoàn toàn.
     */
    function clipSegmentToRect(p1, p2, rect) {
        const xMin = rect.x, xMax = rect.x + rect.w;
        const yMin = rect.y, yMax = rect.y + rect.h;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        let t0 = 0, t1 = 1;
        let edge0 = null, edge1 = null;

        const checks = [
            [-dx, p1.x - xMin, 'left'],
            [dx, xMax - p1.x, 'right'],
            [-dy, p1.y - yMin, 'top'],
            [dy, yMax - p1.y, 'bottom']
        ];
        for (let i = 0; i < checks.length; i++) {
            const p = checks[i][0], q = checks[i][1], edge = checks[i][2];
            if (Math.abs(p) < 1e-9) {
                if (q < 0) return null;
            } else {
                const r = q / p;
                if (p < 0) {
                    if (r > t1) return null;
                    if (r > t0) { t0 = r; edge0 = edge; }
                } else {
                    if (r < t0) return null;
                    if (r < t1) { t1 = r; edge1 = edge; }
                }
            }
        }
        if (t1 <= t0) return null;
        return {
            a: { x: p1.x + t0 * dx, y: p1.y + t0 * dy, edge: edge0 },
            b: { x: p1.x + t1 * dx, y: p1.y + t1 * dy, edge: edge1 }
        };
    }

    /**
     * Tính toán lưới tọa độ (VN-2000 hoặc WGS-84) và các nhãn 4 cạnh khung bản đồ.
     * - bounds: { north, south, east, west } (WGS-84)
     * - rect: { x, y, w, h } (px trên overlay hoặc canvas xuất)
     * - project(lat, lng) => { x, y }
     */
    function computeGridLines(bounds, rect, project, gridCfg) {
        const empty = { lines: [], crosses: [], ticks: { top: [], bottom: [], left: [], right: [] }, effectiveStep: 0, autoAdjusted: false };
        if (!bounds || !rect || rect.w <= 10 || rect.h <= 10 || typeof project !== 'function') return empty;
        const crs = (gridCfg && gridCfg.crs === 'WGS84') ? 'WGS84' : 'VN2000';
        const cornersLatLng = [
            { lat: bounds.north, lng: bounds.west },
            { lat: bounds.north, lng: bounds.east },
            { lat: bounds.south, lng: bounds.west },
            { lat: bounds.south, lng: bounds.east },
            { lat: (bounds.north + bounds.south) / 2, lng: (bounds.west + bounds.east) / 2 }
        ];
        const cornerGrid = cornersLatLng.map(c => wgsToGrid(c.lat, c.lng, gridCfg)).filter(Boolean);
        if (cornerGrid.length < 4) return empty;

        const xs = cornerGrid.map(c => c.x);
        const ys = cornerGrid.map(c => c.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const spanX = Math.abs(maxX - minX);
        const spanY = Math.abs(maxY - minY);
        if (!(spanX > 0) || !(spanY > 0)) return empty;

        const reqStep = crs === 'WGS84'
            ? Math.max(0.0001, Number(gridCfg.wgsIntervalDeg) || 0.005)
            : Math.max(10, Number(gridCfg.interval) || 500);
        let step = reqStep;
        let autoAdjusted = false;
        const maxLines = 22;
        const maxSpan = Math.max(spanX, spanY);
        if (maxSpan / step > maxLines) {
            const ladder = crs === 'WGS84' ? NICE_STEPS_DEG : NICE_STEPS_METERS;
            const picked = ladder.find(v => v >= step && (maxSpan / v) <= maxLines);
            step = picked || (maxSpan / 10);
            autoAdjusted = true;
        }

        const startX = Math.floor(minX / step) * step;
        const endX = Math.ceil(maxX / step) * step;
        const startY = Math.floor(minY / step) * step;
        const endY = Math.ceil(maxY / step) * step;

        const lines = [];
        const ticks = { top: [], bottom: [], left: [], right: [] };

        // Các đường X = const (hướng Đông-Tây, chạm cạnh Trái/Phải)
        const padY = spanY * 0.15;
        for (let gx = startX; gx <= endX + step * 0.001; gx += step) {
            const w1 = gridToWgs(gx, minY - padY, gridCfg);
            const w2 = gridToWgs(gx, maxY + padY, gridCfg);
            if (!w1 || !w2) continue;
            const p1 = project(w1.lat, w1.lng);
            const p2 = project(w2.lat, w2.lng);
            if (!p1 || !p2) continue;
            const clipped = clipSegmentToRect(p1, p2, rect);
            if (!clipped) continue;
            const label = formatGridLabel(gx, 'X', crs, step);
            lines.push({ axis: 'X', value: gx, label, x1: clipped.a.x, y1: clipped.a.y, x2: clipped.b.x, y2: clipped.b.y });
            if (clipped.a.edge && ticks[clipped.a.edge]) {
                ticks[clipped.a.edge].push({ axis: 'X', value: gx, label, x: clipped.a.x, y: clipped.a.y });
            }
            if (clipped.b.edge && ticks[clipped.b.edge]) {
                ticks[clipped.b.edge].push({ axis: 'X', value: gx, label, x: clipped.b.x, y: clipped.b.y });
            }
        }

        // Các đường Y = const (hướng Bắc-Nam, chạm cạnh Trên/Dưới)
        const padX = spanX * 0.15;
        for (let gy = startY; gy <= endY + step * 0.001; gy += step) {
            const w1 = gridToWgs(minX - padX, gy, gridCfg);
            const w2 = gridToWgs(maxX + padX, gy, gridCfg);
            if (!w1 || !w2) continue;
            const p1 = project(w1.lat, w1.lng);
            const p2 = project(w2.lat, w2.lng);
            if (!p1 || !p2) continue;
            const clipped = clipSegmentToRect(p1, p2, rect);
            if (!clipped) continue;
            const label = formatGridLabel(gy, 'Y', crs, step);
            lines.push({ axis: 'Y', value: gy, label, x1: clipped.a.x, y1: clipped.a.y, x2: clipped.b.x, y2: clipped.b.y });
            if (clipped.a.edge && ticks[clipped.a.edge]) {
                ticks[clipped.a.edge].push({ axis: 'Y', value: gy, label, x: clipped.a.x, y: clipped.a.y });
            }
            if (clipped.b.edge && ticks[clipped.b.edge]) {
                ticks[clipped.b.edge].push({ axis: 'Y', value: gy, label, x: clipped.b.x, y: clipped.b.y });
            }
        }

        // Các giao điểm chữ thập (+) nếu chọn style === 'cross'
        const crosses = [];
        if (gridCfg && gridCfg.style === 'cross') {
            for (let gx = startX; gx <= endX + step * 0.001; gx += step) {
                for (let gy = startY; gy <= endY + step * 0.001; gy += step) {
                    const w = gridToWgs(gx, gy, gridCfg);
                    if (!w) continue;
                    const p = project(w.lat, w.lng);
                    if (p && p.x >= rect.x + 6 && p.x <= rect.x + rect.w - 6 && p.y >= rect.y + 6 && p.y <= rect.y + rect.h - 6) {
                        crosses.push({ x: p.x, y: p.y, gx, gy });
                    }
                }
            }
        }

        // Lọc chống chồng chữ trên từng cạnh
        const minGapH = Math.max(48, rect.w * 0.075);
        const minGapV = Math.max(36, rect.h * 0.075);
        const filterEdge = (arr, key, gap) => {
            arr.sort((a, b) => a[key] - b[key]);
            const out = [];
            let last = -Infinity;
            arr.forEach(item => {
                if (item[key] - last >= gap) {
                    out.push(item);
                    last = item[key];
                }
            });
            return out;
        };
        ticks.top = filterEdge(ticks.top, 'x', minGapH);
        ticks.bottom = filterEdge(ticks.bottom, 'x', minGapH);
        ticks.left = filterEdge(ticks.left, 'y', minGapV);
        ticks.right = filterEdge(ticks.right, 'y', minGapV);

        return { lines, crosses, ticks, effectiveStep: step, autoAdjusted };
    }

    /**
     * Tính thông số Thước tỷ lệ dạng thanh chia vạch đen-trắng (Scale Bar).
     * - metersPerPx: số mét thực địa ứng với 1 pixel trên khung bản đồ (overlay hoặc giấy 300 DPI)
     * - targetWidthPx: chiều rộng mong muốn (px) cho toàn thanh thước
     * - segments: số đoạn (2, 4, 5)
     * - pxPerMmPaper: số px ứng với 1mm trên giấy in (hoặc 96/25.4 trên màn hình) để tính tỷ lệ 1:N
     */
    function computeScaleBarMetrics(metersPerPx, targetWidthPx = 140, segments = 4, pxPerMmPaper = (96 / 25.4)) {
        const mpp = Math.max(1e-4, Number(metersPerPx) || 1);
        const segCount = Math.max(2, Math.min(5, parseInt(segments, 10) || 4));
        const rawSegMeters = (Math.max(40, targetWidthPx) * mpp) / segCount;

        // Chọn bước tròn đẹp gần nhất
        let segMeters = NICE_STEPS_METERS[0];
        for (let i = 0; i < NICE_STEPS_METERS.length; i++) {
            segMeters = NICE_STEPS_METERS[i];
            if (segMeters >= rawSegMeters * 0.72) break;
        }
        const totalMeters = segMeters * segCount;
        const segmentPx = segMeters / mpp;
        const totalPx = segmentPx * segCount;

        const useKm = totalMeters >= 2000 && (segMeters % 100 === 0);
        const unit = useKm ? 'km' : 'm';
        const labels = [];
        for (let i = 0; i <= segCount; i++) {
            const val = segMeters * i;
            if (useKm) {
                const kmVal = val / 1000;
                labels.push(Number.isInteger(kmVal) ? String(kmVal) : kmVal.toFixed(1));
            } else {
                labels.push(String(val));
            }
        }
        // Tỷ lệ bản đồ 1 : N = (mét thực địa trên 1m giấy) = mpp * (pxPerMmPaper * 1000)
        const rawRatio = mpp * pxPerMmPaper * 1000;
        const scaleRatio = Math.max(10, Math.round(rawRatio / 10) * 10);

        return {
            segmentMeters: segMeters,
            totalMeters,
            segmentPx,
            totalPx,
            segments: segCount,
            unit,
            labels,
            scaleRatio,
            ratioText: `1 : ${scaleRatio.toLocaleString('vi-VN')}`
        };
    }

    // ------------------------------------------------------------------------
    // 4. ĐỒNG BỘ CHÚ THÍCH ĐỘNG (DYNAMIC LEGEND) & BẢNG TỌA ĐỘ
    // ------------------------------------------------------------------------
    function collectMapLegendItems() {
        const items = [];
        const cad = global.appCadTool;
        const A = global.AppState || {};

        // 1. Các khối / lớp từ MiniCAD
        if (cad && typeof cad._getAllExportShapes === 'function') {
            const shapes = cad._getAllExportShapes().filter(s => s && s.selected !== false && (s.vertices || []).length > 0);
            const byLayer = new Map();
            shapes.forEach((sh) => {
                const mode = sh.mode || 'polygon';
                const layerKey = sh.layerId || sh.layer || mode;
                const layerDef = (Array.isArray(cad.layersList) ? cad.layersList.find(l => l.id === layerKey || l.name === layerKey) : null);
                const id = `cad_${mode}_${layerKey}`;
                if (byLayer.has(id)) return;

                let symbol = 'polygon';
                let defaultLabel = 'Ranh giới thửa đất';
                let color = (layerDef && layerDef.color) || sh.color || '#0284c7';
                let fillColor = 'rgba(14, 165, 233, 0.22)';

                if (mode === 'polyline') {
                    symbol = 'line';
                    defaultLabel = (layerDef && layerDef.name) || 'Tuyến khảo sát / Bờ ranh';
                    color = (layerDef && layerDef.color) || sh.color || '#f59e0b';
                    fillColor = '';
                } else if (mode === 'point') {
                    symbol = (sh.pointStyle === 'star' || sh.pointStyle === 'triangle' || sh.pointStyle === 'square' || sh.pointStyle === 'diamond' || sh.pointStyle === 'pin')
                        ? sh.pointStyle : 'circle';
                    defaultLabel = sh.name || (layerDef && layerDef.name) || 'Điểm mốc rời';
                    color = sh.pointColor || (layerDef && layerDef.color) || '#ef4444';
                    fillColor = color;
                } else {
                    defaultLabel = (layerDef && layerDef.name) || (shapes.length === 1 && sh.name ? sh.name : 'Ranh giới thửa / Khu vực');
                }
                byLayer.set(id, {
                    id,
                    sourceType: 'shape',
                    sourceId: String(layerKey),
                    label: defaultLabel,
                    symbol,
                    color,
                    fillColor,
                    visible: true,
                    custom: false
                });
            });
            byLayer.forEach(v => items.push(v));
        }

        // 2. Chú thích / công trình phụ trên MiniCAD
        if (cad && Array.isArray(cad.annotations) && cad.annotations.length > 0) {
            const hasBuild = cad.annotations.some(a => a && (a.type === 'rect' || a.type === 'circle'));
            if (hasBuild) {
                items.push({
                    id: 'cad_annotations_struct',
                    sourceType: 'annotation',
                    sourceId: 'annotations',
                    label: 'Công trình / Vùng đệm',
                    symbol: 'square',
                    color: '#d97706',
                    fillColor: 'rgba(245, 158, 11, 0.2)',
                    visible: true,
                    custom: false
                });
            }
        }

        // 3. Mốc tọa độ của dự án hiện tại
        const curProj = A.currentProject || '';
        const pts = Array.isArray(A.surveyPoints)
            ? A.surveyPoints.filter(p => p && (!curProj || !p.project || p.project === curProj))
            : [];
        if (pts.length > 0) {
            items.push({
                id: 'project_markers',
                sourceType: 'marker',
                sourceId: curProj || 'default',
                label: `Mốc khảo sát dự án (${pts.length} mốc)`,
                symbol: 'triangle',
                color: '#dc2626',
                fillColor: '#dc2626',
                visible: true,
                custom: false
            });
        }

        // 4. Các lớp phủ bản đồ đang bật
        if (A.is34ProvVisible) {
            items.push({
                id: 'overlay_prov34',
                sourceType: 'overlay',
                sourceId: 'prov34',
                label: 'Ranh giới hành chính tỉnh',
                symbol: 'line',
                color: '#e11d48',
                fillColor: '',
                visible: true,
                custom: false
            });
        }
        if (A.isDtCommunesVisible) {
            items.push({
                id: 'overlay_communes',
                sourceType: 'overlay',
                sourceId: 'dongthap',
                label: 'Ranh giới hành chính xã/phường',
                symbol: 'line',
                color: '#059669',
                fillColor: '',
                visible: true,
                custom: false
            });
        }
        const planning = global.appPlanning;
        if (planning && planning.state && planning.state.enabled) {
            const prov = (typeof planning.getProvince === 'function' && planning.state.provinceSlug)
                ? planning.getProvince(planning.state.provinceSlug) : null;
            items.push({
                id: 'overlay_guland',
                sourceType: 'overlay',
                sourceId: 'guland',
                label: prov ? `Quy hoạch SDĐ 2030 (${prov.name})` : 'Quy hoạch sử dụng đất 2030',
                symbol: 'polygon',
                color: '#ca8a04',
                fillColor: 'rgba(234, 179, 8, 0.25)',
                visible: true,
                custom: false
            });
        }
        const planOv = global.appPlanOverlay;
        if (planOv && typeof planOv.visibleItems === 'function' && planOv.visibleItems().length > 0) {
            items.push({
                id: 'overlay_plan_pdf',
                sourceType: 'overlay',
                sourceId: 'plan_pdf',
                label: 'Bản đồ nền quy hoạch (PDF/Ảnh)',
                symbol: 'polygon',
                color: '#7c3aed',
                fillColor: 'rgba(124, 58, 237, 0.16)',
                visible: true,
                custom: false
            });
        }

        // Fallback mẫu nếu bản đồ chưa có đối tượng vẽ nào
        if (items.length === 0) {
            items.push({
                id: 'default_site_marker',
                sourceType: 'custom',
                sourceId: 'site',
                label: 'Vị trí công trình / Mốc chính',
                symbol: 'star',
                color: '#dc2626',
                fillColor: '#dc2626',
                visible: true,
                custom: false
            });
            items.push({
                id: 'default_boundary',
                sourceType: 'custom',
                sourceId: 'boundary',
                label: 'Ranh giới khu vực nghiên cứu',
                symbol: 'polygon',
                color: '#0284c7',
                fillColor: 'rgba(14, 165, 233, 0.18)',
                visible: true,
                custom: false
            });
        }
        return items;
    }

    function mergeLegendItems(existingItems, autoItems) {
        const prevMap = new Map();
        (Array.isArray(existingItems) ? existingItems : []).forEach(it => {
            if (it && it.id) prevMap.set(it.id, it);
        });
        const merged = autoItems.map(autoIt => {
            const old = prevMap.get(autoIt.id);
            if (!old) return autoIt;
            // Giữ nguyên tùy chỉnh của người dùng (tên, biểu tượng, màu, bật/tắt)
            return Object.assign({}, autoIt, {
                label: old.label || autoIt.label,
                symbol: old.symbol || autoIt.symbol,
                color: old.color || autoIt.color,
                fillColor: old.fillColor !== undefined ? old.fillColor : autoIt.fillColor,
                visible: old.visible !== false
            });
        });
        // Giữ lại các mục tự thêm (custom: true)
        (Array.isArray(existingItems) ? existingItems : []).forEach(old => {
            if (old && old.custom && !merged.some(m => m.id === old.id)) {
                merged.push(deepClone(old));
            }
        });
        return merged;
    }

    function collectImportantPoints(gridCfg, maxRows = 10) {
        const raw = [];
        const seen = new Set();
        const cad = global.appCadTool;
        const A = global.AppState || {};
        const appKtt = (A && isFinite(A.kttVal)) ? A.kttVal : 105.0;
        const appK0 = (A && isFinite(A.scaleFactor)) ? A.scaleFactor : 0.9999;

        const pushPoint = (name, lat, lng, rawX, rawY, h) => {
            let ll = (isFinite(lat) && isFinite(lng)) ? { lat: Number(lat), lng: Number(lng) } : null;
            if (!ll && isFinite(rawX) && isFinite(rawY) && rawX > 1000 && typeof global.convertVn2kToWgs === 'function') {
                ll = global.convertVn2kToWgs(Number(rawX), Number(rawY), appKtt, appK0);
            }
            let outX = rawX, outY = rawY;
            if (ll) {
                const g = wgsToGrid(ll.lat, ll.lng, gridCfg);
                if (g) { outX = g.x; outY = g.y; }
            }
            if (!isFinite(outX) || !isFinite(outY)) return;
            const key = `${String(name || '').trim().toLowerCase()}|${outX.toFixed(gridCfg.crs === 'WGS84' ? 5 : 2)}|${outY.toFixed(gridCfg.crs === 'WGS84' ? 5 : 2)}`;
            if (seen.has(key)) return;
            seen.add(key);
            raw.push({
                name: String(name || `Đ${raw.length + 1}`).trim(),
                x: Number(outX),
                y: Number(outY),
                h: isFinite(Number(h)) ? Number(h) : null,
                lat: ll ? ll.lat : null,
                lng: ll ? ll.lng : null
            });
        };

        // Ưu tiên 1: Các đỉnh / điểm từ khối MiniCAD đang chọn
        if (cad && typeof cad._getAllExportShapes === 'function') {
            const shapes = cad._getAllExportShapes().filter(s => s && s.selected !== false);
            shapes.forEach(sh => {
                (sh.vertices || []).forEach((v, idx) => {
                    const nv = (typeof cad._normalizeVertex === 'function') ? cad._normalizeVertex(v, idx) : v;
                    if (!nv) return;
                    pushPoint(nv.name || `Đ${idx + 1}`, nv.lat, nv.lng, Number(nv.x), Number(nv.y), nv.h ?? nv.z);
                });
            });
        }

        // Ưu tiên 2: Mốc khảo sát của dự án hiện tại
        const curProj = A.currentProject || '';
        if (Array.isArray(A.surveyPoints)) {
            A.surveyPoints.forEach((p, idx) => {
                if (!p) return;
                if (curProj && p.project && p.project !== curProj) return;
                pushPoint(p.name || `M${idx + 1}`, p.lat, p.lng, Number(p.x ?? p.X), Number(p.y ?? p.Y), p.h ?? p.z);
            });
        }

        const totalCount = raw.length;
        const limit = Math.max(1, parseInt(maxRows, 10) || 10);
        const rows = raw.slice(0, limit).map((r, i) => Object.assign({ stt: i + 1 }, r));
        return { rows, totalCount, truncated: totalCount > rows.length };
    }

    // ------------------------------------------------------------------------
    // 5. VẼ BIỂU TƯỢNG CHÚ THÍCH & MŨI TÊN CHỈ BẮC (SVG + CANVAS 2D)
    // ------------------------------------------------------------------------
    function renderLegendSymbolSvg(symbol, color, fillColor) {
        const c = escHtml(color || '#0284c7');
        const f = escHtml(fillColor || color || '#0284c7');
        switch (symbol) {
            case 'polygon':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><polygon points="2,13 5,3 20,2 22,12 12,14" fill="${escHtml(fillColor || 'rgba(2,132,199,0.22)')}" stroke="${c}" stroke-width="1.8"/></svg>`;
            case 'line':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><polyline points="2,12 9,5 15,10 22,3" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
            case 'star':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><polygon points="12,1 14.3,5.8 19.6,6.5 15.7,10.2 16.7,15.3 12,12.8 7.3,15.3 8.3,10.2 4.4,6.5 9.7,5.8" fill="${c}" stroke="#111827" stroke-width="0.7"/></svg>`;
            case 'triangle':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><polygon points="12,2 20,14 4,14" fill="${c}" stroke="#111827" stroke-width="0.9"/></svg>`;
            case 'square':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><rect x="6" y="2" width="12" height="12" fill="${escHtml(fillColor || c)}" stroke="${c}" stroke-width="1.5"/></svg>`;
            case 'diamond':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><polygon points="12,1.5 19,8 12,14.5 5,8" fill="${c}" stroke="#111827" stroke-width="0.9"/></svg>`;
            case 'pin':
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><path d="M12 1.5C8.9 1.5 6.5 3.9 6.5 6.9c0 3.7 5.5 7.9 5.5 7.9s5.5-4.2 5.5-7.9c0-3-2.4-5.4-5.5-5.4z" fill="${c}" stroke="#111827" stroke-width="0.8"/><circle cx="12" cy="6.8" r="2.1" fill="#ffffff"/></svg>`;
            case 'circle':
            default:
                return `<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><circle cx="12" cy="8" r="5.5" fill="${f}" stroke="#111827" stroke-width="1"/></svg>`;
        }
    }

    function drawLegendSymbolCanvas(ctx, symbol, color, fillColor, x, y, w, h) {
        const cx = x + w / 2;
        const cy = y + h / 2;
        const r = Math.min(w, h) * 0.42;
        ctx.save();
        ctx.strokeStyle = color || '#0284c7';
        ctx.fillStyle = fillColor || color || '#0284c7';
        ctx.lineWidth = Math.max(1.2, h * 0.11);

        if (symbol === 'polygon') {
            ctx.fillStyle = fillColor || 'rgba(2, 132, 199, 0.22)';
            ctx.beginPath();
            ctx.moveTo(x + w * 0.08, y + h * 0.82);
            ctx.lineTo(x + w * 0.22, y + h * 0.18);
            ctx.lineTo(x + w * 0.86, y + h * 0.12);
            ctx.lineTo(x + w * 0.94, y + h * 0.78);
            ctx.lineTo(x + w * 0.48, y + h * 0.9);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (symbol === 'line') {
            ctx.lineWidth = Math.max(1.8, h * 0.16);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(x + w * 0.08, y + h * 0.78);
            ctx.lineTo(x + w * 0.38, y + h * 0.3);
            ctx.lineTo(x + w * 0.65, y + h * 0.65);
            ctx.lineTo(x + w * 0.92, y + h * 0.2);
            ctx.stroke();
        } else if (symbol === 'star') {
            ctx.fillStyle = color || '#dc2626';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.8, h * 0.06);
            ctx.beginPath();
            for (let i = 0; i < 10; i++) {
                const rad = (i * Math.PI) / 5 - Math.PI / 2;
                const rr = i % 2 === 0 ? r * 1.15 : r * 0.48;
                const px = cx + Math.cos(rad) * rr;
                const py = cy + Math.sin(rad) * rr;
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (symbol === 'triangle') {
            ctx.fillStyle = color || '#dc2626';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.8, h * 0.07);
            ctx.beginPath();
            ctx.moveTo(cx, cy - r);
            ctx.lineTo(cx + r * 1.05, cy + r * 0.85);
            ctx.lineTo(cx - r * 1.05, cy + r * 0.85);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (symbol === 'square') {
            const s = r * 1.7;
            ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
            ctx.strokeRect(cx - s / 2, cy - s / 2, s, s);
        } else if (symbol === 'diamond') {
            ctx.fillStyle = color || '#0284c7';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.8, h * 0.07);
            ctx.beginPath();
            ctx.moveTo(cx, cy - r * 1.08);
            ctx.lineTo(cx + r * 1.08, cy);
            ctx.lineTo(cx, cy + r * 1.08);
            ctx.lineTo(cx - r * 1.08, cy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (symbol === 'pin') {
            ctx.fillStyle = color || '#dc2626';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.8, h * 0.06);
            ctx.beginPath();
            ctx.arc(cx, cy - r * 0.25, r * 0.72, Math.PI, 0, false);
            ctx.lineTo(cx, cy + r * 1.05);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(cx, cy - r * 0.25, r * 0.28, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.fillStyle = color || '#0284c7';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.9, h * 0.07);
            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }

    function renderNorthArrowSvg(style, sizePx = 46) {
        const s = Math.max(28, Number(sizePx) || 46);
        if (style === 'compass') {
            return `<svg viewBox="0 0 64 64" width="${s}" height="${s}" aria-label="Hoa gió hướng Bắc">
                <circle cx="32" cy="34" r="21" fill="none" stroke="#0f172a" stroke-width="1.3"/>
                <circle cx="32" cy="34" r="17" fill="none" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2,2"/>
                <polygon points="32,12 37,34 32,30" fill="#0f172a"/>
                <polygon points="32,12 27,34 32,30" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>
                <polygon points="32,56 37,34 32,38" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>
                <polygon points="32,56 27,34 32,38" fill="#0f172a"/>
                <polygon points="54,34 32,29 36,34" fill="#0f172a"/>
                <polygon points="54,34 32,39 36,34" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>
                <polygon points="10,34 32,29 28,34" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>
                <polygon points="10,34 32,39 28,34" fill="#0f172a"/>
                <text x="32" y="10" text-anchor="middle" font-size="11" font-weight="900" font-family="Times New Roman, serif" fill="#0f172a">B</text>
                <text x="59" y="37" text-anchor="middle" font-size="8.5" font-weight="700" font-family="Times New Roman, serif" fill="#334155">Đ</text>
                <text x="5" y="37" text-anchor="middle" font-size="8.5" font-weight="700" font-family="Times New Roman, serif" fill="#334155">T</text>
                <text x="32" y="63" text-anchor="middle" font-size="8.5" font-weight="700" font-family="Times New Roman, serif" fill="#334155">N</text>
            </svg>`;
        }
        if (style === 'minimal') {
            return `<svg viewBox="0 0 48 64" width="${Math.round(s * 0.78)}" height="${s}" aria-label="Mũi tên Bắc tối giản">
                <text x="24" y="13" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial, sans-serif" fill="#0f172a">N</text>
                <line x1="24" y1="18" x2="24" y2="58" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round"/>
                <polygon points="24,16 14,34 24,29 34,34" fill="#0f172a"/>
                <line x1="16" y1="45" x2="32" y2="45" stroke="#0f172a" stroke-width="1.4"/>
            </svg>`;
        }
        if (style === 'circle') {
            return `<svg viewBox="0 0 60 64" width="${Math.round(s * 0.94)}" height="${s}" aria-label="Kim Bắc TCVN">
                <text x="30" y="12" text-anchor="middle" font-size="12" font-weight="900" font-family="Times New Roman, serif" fill="#0284c7">B</text>
                <circle cx="30" cy="40" r="14" fill="none" stroke="#0284c7" stroke-width="1.8"/>
                <polygon points="30,15 39,40 30,40" fill="#0284c7"/>
                <polygon points="30,15 21,40 30,40" fill="#ffffff" stroke="#0284c7" stroke-width="1.4"/>
                <line x1="30" y1="40" x2="30" y2="58" stroke="#0284c7" stroke-width="1.4"/>
            </svg>`;
        }
        // classic (MapInfo split black-white)
        return `<svg viewBox="0 0 48 64" width="${Math.round(s * 0.78)}" height="${s}" aria-label="Mũi tên hướng Bắc">
            <text x="24" y="13" text-anchor="middle" font-size="13" font-weight="900" font-family="Times New Roman, serif" fill="#0f172a">B</text>
            <polygon points="24,16 37,56 24,47" fill="#0f172a" stroke="#0f172a" stroke-width="1.1"/>
            <polygon points="24,16 11,56 24,47" fill="#ffffff" stroke="#0f172a" stroke-width="1.2"/>
        </svg>`;
    }

    function drawNorthArrowCanvas(ctx, style, cx, cy, sizePx) {
        const s = Math.max(24, sizePx);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Nền trắng mờ giúp đọc rõ kể cả trên ảnh vệ tinh tối
        const padR = s * 0.58;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
        ctx.lineWidth = Math.max(1, s * 0.025);
        ctx.beginPath();
        ctx.arc(0, 0, padR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const lw = Math.max(1, s * 0.028);
        if (style === 'compass') {
            const r = s * 0.34;
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.arc(0, s * 0.04, r, 0, Math.PI * 2);
            ctx.stroke();

            const arm = s * 0.36;
            const half = s * 0.085;
            const oy = s * 0.04;
            const drawArm = (angleRad, darkLeft) => {
                ctx.save();
                ctx.translate(0, oy);
                ctx.rotate(angleRad);
                ctx.beginPath();
                ctx.moveTo(0, -arm); ctx.lineTo(half, 0); ctx.lineTo(0, -half * 0.5); ctx.closePath();
                ctx.fillStyle = darkLeft ? '#ffffff' : '#0f172a';
                ctx.fill(); ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, -arm); ctx.lineTo(-half, 0); ctx.lineTo(0, -half * 0.5); ctx.closePath();
                ctx.fillStyle = darkLeft ? '#0f172a' : '#ffffff';
                ctx.fill(); ctx.stroke();
                ctx.restore();
            };
            drawArm(0, false);
            drawArm(Math.PI / 2, false);
            drawArm(Math.PI, true);
            drawArm(-Math.PI / 2, true);

            ctx.fillStyle = '#0f172a';
            ctx.font = `900 ${Math.round(s * 0.21)}px 'Times New Roman', serif`;
            ctx.fillText('B', 0, -s * 0.42);
            ctx.font = `700 ${Math.round(s * 0.14)}px 'Times New Roman', serif`;
            ctx.fillText('Đ', s * 0.44, oy);
            ctx.fillText('T', -s * 0.44, oy);
            ctx.fillText('N', 0, s * 0.48);
        } else if (style === 'minimal') {
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = '#0f172a';
            ctx.font = `800 ${Math.round(s * 0.22)}px Arial, sans-serif`;
            ctx.fillText('N', 0, -s * 0.38);
            ctx.lineWidth = lw * 1.4;
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.22);
            ctx.lineTo(0, s * 0.42);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.25);
            ctx.lineTo(-s * 0.18, s * 0.04);
            ctx.lineTo(0, -s * 0.04);
            ctx.lineTo(s * 0.18, s * 0.04);
            ctx.closePath();
            ctx.fill();
        } else if (style === 'circle') {
            const col = '#0284c7';
            ctx.fillStyle = col;
            ctx.strokeStyle = col;
            ctx.lineWidth = lw * 1.2;
            ctx.font = `900 ${Math.round(s * 0.22)}px 'Times New Roman', serif`;
            ctx.fillText('B', 0, -s * 0.4);
            ctx.beginPath();
            ctx.arc(0, s * 0.12, s * 0.24, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.26); ctx.lineTo(s * 0.16, s * 0.12); ctx.lineTo(0, s * 0.12); ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.26); ctx.lineTo(-s * 0.16, s * 0.12); ctx.lineTo(0, s * 0.12); ctx.closePath();
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.stroke();
        } else {
            // classic
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = lw;
            ctx.font = `900 ${Math.round(s * 0.23)}px 'Times New Roman', serif`;
            ctx.fillText('B', 0, -s * 0.4);
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.26); ctx.lineTo(s * 0.22, s * 0.42); ctx.lineTo(0, s * 0.26); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.26); ctx.lineTo(-s * 0.22, s * 0.42); ctx.lineTo(0, s * 0.26); ctx.closePath();
            ctx.fillStyle = '#ffffff';
            ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }

    // ------------------------------------------------------------------------
    // 6. CORS-SAFE TILE LOADER CHO BẢN ĐỒ NỀN & LỚP PHỦ
    // ------------------------------------------------------------------------
    function buildCorsTileUrl(rawUrl, preferProxy) {
        if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
        if (rawUrl.startsWith('/api/tile-proxy?') || rawUrl.startsWith('/api/proxy-tile?')) return rawUrl;
        const canProxy = typeof window !== 'undefined' && window.location && /^https?:/i.test(window.location.protocol);
        if (!canProxy) return rawUrl;
        if (preferProxy && PROXY_ALLOWED_HOSTS.test(rawUrl)) {
            return `/api/tile-proxy?url=${encodeURIComponent(rawUrl)}`;
        }
        if (PROXY_FIRST_HOSTS.test(rawUrl)) {
            return `/api/tile-proxy?url=${encodeURIComponent(rawUrl)}`;
        }
        return rawUrl;
    }

    function loadTileImageCorsSafe(rawUrl, fallbackUrl, opts = {}) {
        const ImageCtor = opts.Image || (typeof Image !== 'undefined' ? Image : null);
        if (!ImageCtor || !rawUrl) return Promise.resolve(null);
        const timeoutMs = opts.timeoutMs || 10000;
        const canProxy = typeof window !== 'undefined' && window.location && /^https?:/i.test(window.location.protocol);

        // Chuỗi URL thử lần lượt (ưu tiên proxy với host chặn CORS, thử direct + cache-bust rồi proxy với host khác)
        const candidates = [];
        const addCand = (u) => { if (u && !candidates.includes(u)) candidates.push(u); };
        const first = buildCorsTileUrl(rawUrl, false);
        addCand(first);
        if (first === rawUrl) {
            // Host có hỗ trợ CORS: thêm cache-bust tránh bản opaque trong cache trình duyệt, sau đó fallback qua proxy
            addCand(rawUrl + (rawUrl.includes('?') ? '&' : '?') + '_vn2k=layout');
            if (canProxy && PROXY_ALLOWED_HOSTS.test(rawUrl)) {
                addCand(`/api/tile-proxy?url=${encodeURIComponent(rawUrl)}`);
            }
        } else {
            // Proxy-first: nếu chạy môi trường không có proxy (static server), thử direct CORS
            addCand(rawUrl + (rawUrl.includes('?') ? '&' : '?') + '_vn2k=layout');
        }
        if (fallbackUrl) {
            addCand(buildCorsTileUrl(fallbackUrl, true));
            addCand(fallbackUrl);
        }

        return new Promise((resolve) => {
            let idx = 0;
            let settled = false;
            const img = new ImageCtor();
            const timer = setTimeout(() => {
                if (!settled) { settled = true; resolve(null); }
            }, timeoutMs);

            const finish = (ok) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(ok ? img : null);
            };
            const tryNext = () => {
                if (settled) return;
                if (idx >= candidates.length) { finish(false); return; }
                const u = candidates[idx++];
                img.crossOrigin = 'anonymous';
                img.src = u;
            };
            img.onload = () => finish(true);
            img.onerror = () => tryNext();
            tryNext();
        });
    }

    function _tileCoordFromLatLng(lat, lng, z) {
        const n = Math.pow(2, z);
        const latR = Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, lat)) * Math.PI / 180;
        return {
            x: ((lng + 180) / 360) * n,
            y: ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n
        };
    }

    function _latLngFromTileCoord(tx, ty, z) {
        const n = Math.pow(2, z);
        const lng = (tx / n) * 360 - 180;
        const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180 / Math.PI;
        return { lat, lng };
    }

    function _formatSourceTileUrl(src, z, x, y) {
        if (src.wms) {
            const R = 20037508.342789244;
            const size = (2 * R) / Math.pow(2, z);
            const minx = -R + x * size;
            const maxx = minx + size;
            const maxy = R - y * size;
            const miny = maxy - size;
            const sep = src.url.includes('?') ? '&' : '?';
            return `${src.url}${sep}SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=${encodeURIComponent(src.layersParam || '')}&STYLES=&FORMAT=image/png&TRANSPARENT=true&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${minx},${miny},${maxx},${maxy}`;
        }
        const subs = src.subdomains;
        const sub = subs && subs.length ? subs[Math.abs(x + y) % subs.length] : '';
        return String(src.url).replace('{s}', sub).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    }

    function planTileLayerForBounds(src, bounds, targetWidthPx, maxTiles = 140) {
        if (!src || !src.url || !bounds) return null;
        const midLat = (bounds.north + bounds.south) / 2;
        const m0 = latLngToMercator(bounds.south, bounds.west);
        const m1 = latLngToMercator(bounds.north, bounds.east);
        const groundW = Math.max(1, Math.abs(m1.x - m0.x) * Math.cos(midLat * Math.PI / 180));
        const targetRes = groundW / Math.max(256, targetWidthPx);
        let z = Math.ceil(Math.log2((156543.03392 * Math.cos(midLat * Math.PI / 180)) / targetRes));
        z = Math.max(1, Math.min(src.maxZoom || 19, z));

        let range;
        for (; z >= 1; z--) {
            const a = _tileCoordFromLatLng(bounds.north, bounds.west, z);
            const b = _tileCoordFromLatLng(bounds.south, bounds.east, z);
            range = { x0: Math.floor(a.x), x1: Math.floor(b.x), y0: Math.floor(a.y), y1: Math.floor(b.y) };
            if ((range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1) <= maxTiles) break;
        }
        const n = Math.pow(2, z);
        const tiles = [];
        for (let ty = range.y0; ty <= range.y1; ty++) {
            if (ty < 0 || ty >= n) continue;
            for (let tx = range.x0; tx <= range.x1; tx++) {
                const wx = ((tx % n) + n) % n;
                tiles.push({
                    x: tx,
                    y: ty,
                    url: _formatSourceTileUrl(src, z, wx, ty),
                    fallbackUrl: src.fallback ? String(src.fallback).replace('{z}', z).replace('{x}', wx).replace('{y}', ty) : null
                });
            }
        }
        return { z, tiles, alpha: src.alpha || 1, credit: src.credit || '', label: src.label || '' };
    }

    async function loadTilePlanCorsSafe(plan, concurrency = 8) {
        if (!plan || !plan.tiles || !plan.tiles.length) return { tiles: [], loaded: 0, failed: 0 };
        const queue = plan.tiles.slice();
        const worker = async () => {
            while (queue.length) {
                const t = queue.shift();
                t.img = await loadTileImageCorsSafe(t.url, t.fallbackUrl);
                if (!t.img) t.failed = true;
            }
        };
        await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
        const loaded = plan.tiles.filter(t => t.img).length;
        return Object.assign({}, plan, { loaded, failed: plan.tiles.length - loaded });
    }

    // ------------------------------------------------------------------------
    // 7. CONTROLLER CHÍNH: appMapLayout
    // ------------------------------------------------------------------------
    const appMapLayout = {
        SCHEMA: MAP_LAYOUT_SCHEMA,
        PRESETS,
        PAPER_MM,
        FONT_FAMILIES,
        LEGEND_SYMBOLS,
        NORTH_STYLES,

        state: null,
        isOpen: false,
        activeTab: 'layout',
        _rafId: null,
        _mapBound: false,
        _exportBusy: false,
        _sidebarDragInit: false,
        _resizeHandler: null,
        _mapMoveHandler: null,

        // Pure exports cho kiểm thử đơn vị
        createDefaultState,
        validateState,
        getPaperDimensionsMm,
        computeGridLines,
        computeScaleBarMetrics,
        collectMapLegendItems,
        mergeLegendItems,
        collectImportantPoints,
        buildCorsTileUrl,
        latLngToMercator,
        mercatorToLatLng,
        renderNorthArrowSvg,
        renderLegendSymbolSvg,

        loadState() {
            if (this.state) return this.state;
            let raw = null;
            try {
                if (typeof localStorage !== 'undefined') {
                    raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
                }
            } catch { raw = null; }
            this.state = validateState(raw);
            if (!raw) {
                const cur = getActiveAppKtt();
                this.state.grid.ktt = cur.ktt;
                this.state.grid.zone = cur.zone;
                try {
                    const cadMeta = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem('vn2k_cad_meta_saved')) || 'null');
                    if (cadMeta && typeof cadMeta === 'object') {
                        if (cadMeta.drawingName) this.state.titleBlock.title = String(cadMeta.drawingName).trim();
                        if (cadMeta.surveyor) this.state.titleBlock.surveyor = String(cadMeta.surveyor).trim();
                        if (cadMeta.organization) this.state.titleBlock.organization = String(cadMeta.organization).trim();
                    }
                } catch {}
            }
            return this.state;
        },

        saveState() {
            if (!this.state) return;
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(STORE_KEY, JSON.stringify(this.state));
                }
            } catch { /* bỏ qua nếu quota đầy */ }
        },

        open() {
            const A = global.AppState;
            if (A && A.mapMode !== 'cad') {
                if (typeof global.showToast === 'function') {
                    global.showToast('⚠️ Trình bày bản đồ chỉ hoạt động trong phân hệ MiniCAD.', true);
                }
                return false;
            }
            this.loadState();
            if (this.state.legend.autoSync || !this.state.legend.items.length) {
                this.syncLegendFromMap(false);
            }
            // Cập nhật tên dự án nếu tiêu đề phụ chưa sửa thủ công
            this.isOpen = true;

            const sidebar = document.getElementById('cadMapLayoutSidebar');
            const overlay = document.getElementById('cadMapLayoutOverlay');
            const mapContainer = document.getElementById('map-view-container');
            if (mapContainer) mapContainer.classList.add('cad-layout-active');
            if (sidebar) {
                sidebar.style.display = 'flex';
                sidebar.classList.add('active');
            }
            if (overlay) {
                overlay.style.display = 'block';
                overlay.classList.add('active');
                overlay.setAttribute('aria-hidden', 'false');
            }
            const btn = document.getElementById('btnCadMapLayout');
            if (btn) btn.classList.add('active');

            // Thu gọn thanh công cụ CAD khi vào chế độ bố cục để tăng diện tích khung xem bản đồ
            if (global.appCadTool && typeof global.appCadTool.setToolbarCollapsed === 'function') {
                global.appCadTool.setToolbarCollapsed(true);
            }

            this.renderSidebar();
            this.initSidebarDrag();
            this._bindMapEvents();
            this.scheduleOverlayRender();
            return true;
        },

        close(silent = false) {
            this.isOpen = false;
            this._unbindMapEvents();
            const sidebar = document.getElementById('cadMapLayoutSidebar');
            const overlay = document.getElementById('cadMapLayoutOverlay');
            const mapContainer = document.getElementById('map-view-container');
            if (mapContainer) mapContainer.classList.remove('cad-layout-active');
            if (sidebar) {
                sidebar.classList.remove('active', 'is-peek');
                sidebar.style.display = 'none';
                sidebar.style.height = '';
            }
            if (overlay) {
                overlay.classList.remove('active');
                overlay.style.display = 'none';
                overlay.setAttribute('aria-hidden', 'true');
                overlay.innerHTML = '';
            }
            const btn = document.getElementById('btnCadMapLayout');
            if (btn) btn.classList.remove('active');
            if (!silent && typeof global.showToast === 'function') {
                global.showToast('Đã đóng chế độ Trình bày bản đồ.');
            }
        },

        toggle() {
            if (this.isOpen) this.close();
            else this.open();
        },

        _bindMapEvents() {
            const map = global.AppState && global.AppState.leafletMap;
            if (!this._mapMoveHandler) {
                this._mapMoveHandler = () => this.scheduleOverlayRender();
            }
            if (!this._resizeHandler) {
                this._resizeHandler = () => this.scheduleOverlayRender();
            }
            if (map && typeof map.on === 'function' && !this._mapBound) {
                map.on('move zoomend resize', this._mapMoveHandler);
                this._mapBound = true;
            }
            if (typeof window !== 'undefined') {
                window.addEventListener('resize', this._resizeHandler);
            }
        },

        _unbindMapEvents() {
            const map = global.AppState && global.AppState.leafletMap;
            if (map && typeof map.off === 'function' && this._mapBound && this._mapMoveHandler) {
                map.off('move zoomend resize', this._mapMoveHandler);
                this._mapBound = false;
            }
            if (typeof window !== 'undefined' && this._resizeHandler) {
                window.removeEventListener('resize', this._resizeHandler);
            }
            if (this._rafId && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(this._rafId);
                this._rafId = null;
            }
        },

        scheduleOverlayRender() {
            if (!this.isOpen) return;
            if (typeof requestAnimationFrame !== 'function') {
                this.renderOverlay();
                return;
            }
            if (this._rafId) cancelAnimationFrame(this._rafId);
            this._rafId = requestAnimationFrame(() => {
                this._rafId = null;
                this.renderOverlay();
            });
        },

        // ---------- CẬP NHẬT STATE & PRESET ----------
        applyPreset(presetId) {
            const st = this.loadState();
            const preset = PRESETS[presetId];
            if (!preset) return;
            preset.apply(st);
            this.saveState();
            this.renderSidebar();
            this.scheduleOverlayRender();
            if (typeof global.showToast === 'function') {
                global.showToast(`✓ Đã áp dụng ${preset.name}`);
            }
        },

        resetDefaults() {
            this.state = createDefaultState();
            this.syncLegendFromMap(false);
            this.saveState();
            this.renderSidebar();
            this.scheduleOverlayRender();
            if (typeof global.showToast === 'function') {
                global.showToast('↺ Đã đặt lại cấu hình trình bày mặc định.');
            }
        },

        setTab(tabId) {
            this.activeTab = tabId;
            this.renderSidebar();
        },

        updatePath(pathStr, value, rerenderSidebar = false) {
            const st = this.loadState();
            const keys = String(pathStr).split('.');
            let ref = st;
            for (let i = 0; i < keys.length - 1; i++) {
                if (!ref[keys[i]] || typeof ref[keys[i]] !== 'object') ref[keys[i]] = {};
                ref = ref[keys[i]];
            }
            ref[keys[keys.length - 1]] = value;
            if (pathStr === 'grid.ktt' || pathStr === 'grid.zone' || pathStr === 'grid.crs') {
                if (st.grid.crs === 'VN2000') {
                    st.titleBlock.techSpecs = `Hệ tọa độ VN-2000 • KTT ${formatKttDms(st.grid.ktt)} • Múi ${st.grid.zone}°`;
                } else {
                    st.titleBlock.techSpecs = 'Hệ tọa độ quốc tế WGS-84 (Vĩ độ / Kinh độ)';
                }
            }
            this.state = validateState(st);
            this.saveState();
            if (rerenderSidebar) this.renderSidebar();
            this.scheduleOverlayRender();
        },

        syncLegendFromMap(notify = true) {
            const st = this.loadState();
            const autoItems = collectMapLegendItems();
            st.legend.items = mergeLegendItems(st.legend.items, autoItems);
            this.saveState();
            if (this.isOpen) {
                this.renderSidebar();
                this.scheduleOverlayRender();
            }
            if (notify && typeof global.showToast === 'function') {
                global.showToast(`↻ Đã đồng bộ ${st.legend.items.length} mục chú thích từ bản đồ.`);
            }
        },

        updateLegendItem(idx, field, value, rerender = false) {
            const st = this.loadState();
            const it = st.legend.items[idx];
            if (!it) return;
            it[field] = value;
            if (field === 'color' && it.symbol === 'polygon') {
                it.fillColor = this._hexToRgba(value, 0.22);
            }
            this.saveState();
            if (rerender) this.renderSidebar();
            this.scheduleOverlayRender();
        },

        addCustomLegendItem() {
            const st = this.loadState();
            st.legend.items.push({
                id: 'custom_' + Date.now().toString(36),
                sourceType: 'custom',
                sourceId: '',
                label: 'Ký hiệu tùy chỉnh',
                symbol: 'star',
                color: '#ef4444',
                fillColor: '#ef4444',
                visible: true,
                custom: true
            });
            this.saveState();
            this.renderSidebar();
            this.scheduleOverlayRender();
        },

        removeLegendItem(idx) {
            const st = this.loadState();
            if (idx < 0 || idx >= st.legend.items.length) return;
            st.legend.items.splice(idx, 1);
            this.saveState();
            this.renderSidebar();
            this.scheduleOverlayRender();
        },

        copySchemaJson() {
            const payload = JSON.stringify({ state: this.loadState(), schema: MAP_LAYOUT_SCHEMA }, null, 2);
            if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(payload).then(() => {
                    if (typeof global.showToast === 'function') global.showToast('📋 Đã chép cấu hình & JSON Schema trình bày bản đồ!');
                }).catch(() => {});
            }
            return payload;
        },

        _hexToRgba(hex, alpha = 0.22) {
            const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
            if (!m) return `rgba(2, 132, 199, ${alpha})`;
            const num = parseInt(m[1], 16);
            return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
        },

        // ---------- KÉO THẢ SHEET TRÊN MOBILE (TUÂN THỦ QUY TẮC DRAG HANDLE THẬT) ----------
        initSidebarDrag() {
            if (this._sidebarDragInit) return;
            const sidebar = document.getElementById('cadMapLayoutSidebar');
            if (!sidebar) return;
            this._sidebarDragInit = true;

            let dragging = false;
            let startY = 0;
            let startH = 0;
            let moved = false;

            sidebar.addEventListener('pointerdown', (e) => {
                const handle = e.target && e.target.closest ? e.target.closest('#cadMapLayoutDragHandle') : null;
                if (!handle) return;
                if (typeof window !== 'undefined' && window.innerWidth > 768) return;
                if (e.button && e.button > 0) return;
                dragging = true;
                moved = false;
                startY = e.clientY;
                startH = sidebar.getBoundingClientRect().height;
                sidebar.style.transition = 'none';
                try { handle.setPointerCapture(e.pointerId); } catch {}
            });

            sidebar.addEventListener('pointermove', (e) => {
                if (!dragging) return;
                const dy = e.clientY - startY;
                if (Math.abs(dy) > 4) moved = true;
                const vh = (typeof window !== 'undefined') ? window.innerHeight : 800;
                const nextH = Math.max(92, Math.min(Math.round(vh * 0.85), startH - dy));
                sidebar.style.height = `${nextH}px`;
                sidebar.classList.toggle('is-peek', nextH < 150);
                this.scheduleOverlayRender();
            });

            const finish = () => {
                if (!dragging) return;
                dragging = false;
                sidebar.style.transition = '';
                const curH = sidebar.getBoundingClientRect().height;
                if (!moved) {
                    const isPeek = sidebar.classList.toggle('is-peek');
                    sidebar.style.height = isPeek ? '96px' : '';
                } else if (curH < 145) {
                    sidebar.classList.add('is-peek');
                    sidebar.style.height = '96px';
                }
                this.scheduleOverlayRender();
            };
            sidebar.addEventListener('pointerup', finish);
            sidebar.addEventListener('pointercancel', finish);
        },

        // ------------------------------------------------------------------------
        // 8. COMPONENT BẢNG ĐIỀU KHIỂN (SIDEBAR UI)
        // ------------------------------------------------------------------------
        renderSidebar() {
            const host = document.getElementById('cadMapLayoutSidebar');
            if (!host) return;
            const st = this.loadState();
            const paper = getPaperDimensionsMm(st.paper);

            // Chặn sự kiện click/scroll xuyên xuống Leaflet
            if (!host._leafletGuarded && global.L && global.L.DomEvent) {
                try {
                    global.L.DomEvent.disableClickPropagation(host);
                    global.L.DomEvent.disableScrollPropagation(host);
                    host._leafletGuarded = true;
                } catch {}
            }

            const tabs = [
                { id: 'layout', icon: '📐', label: 'Bố cục' },
                { id: 'title', icon: '🏷️', label: 'Khung tên' },
                { id: 'grid', icon: '🌐', label: 'Lưới X/Y' },
                { id: 'legend', icon: '🗂️', label: 'Chú giải' },
                { id: 'scale', icon: '🧭', label: 'Tỷ lệ/Bắc' }
            ];

            let bodyHtml = '';
            if (this.activeTab === 'layout') {
                bodyHtml = this._renderTabLayout(st, paper);
            } else if (this.activeTab === 'title') {
                bodyHtml = this._renderTabTitle(st);
            } else if (this.activeTab === 'grid') {
                bodyHtml = this._renderTabGrid(st);
            } else if (this.activeTab === 'legend') {
                bodyHtml = this._renderTabLegend(st);
            } else {
                bodyHtml = this._renderTabScaleNorth(st);
            }

            host.innerHTML = `
                <div id="cadMapLayoutDragHandle" class="cad-ml-drag-handle" title="Kéo lên/xuống để thu gọn hoặc mở rộng bảng tùy chọn">
                    <span class="cad-ml-drag-pill" aria-hidden="true"></span>
                </div>
                <div class="cad-ml-header">
                    <div class="cad-ml-header-title">
                        <span class="cad-ml-icon">🗺️</span>
                        <div>
                            <div class="cad-ml-title">TRÌNH BÀY BẢN ĐỒ GIS</div>
                            <div class="cad-ml-sub">${escHtml(paper.label)} • ${st.paper.dpi} DPI</div>
                        </div>
                    </div>
                    <div class="cad-ml-header-actions">
                        <button type="button" id="btnCadLayoutToCadExport" class="cad-ml-icon-btn" onclick="appMapLayout.close(true); if(typeof appCadTool!=='undefined') appCadTool.openExportModal();" title="Chuyển sang Xuất Vector CAD (DXF / DGN / Excel)">📐</button>
                        <button type="button" class="cad-ml-icon-btn" onclick="appMapLayout.copySchemaJson()" title="Chép cấu hình JSON & Schema">📋</button>
                        <button type="button" class="cad-ml-icon-btn" onclick="appMapLayout.resetDefaults()" title="Đặt lại mặc định">↺</button>
                        <button type="button" class="cad-ml-icon-btn cad-ml-close" onclick="appMapLayout.close()" title="Đóng trình bày bản đồ">✕</button>
                    </div>
                </div>
                <div class="cad-ml-tabs" role="tablist">
                    ${tabs.map(t => `
                        <button type="button" role="tab" aria-selected="${this.activeTab === t.id}"
                            class="cad-ml-tab ${this.activeTab === t.id ? 'active' : ''}"
                            onclick="appMapLayout.setTab('${t.id}')">
                            <span>${t.icon}</span><span>${t.label}</span>
                        </button>
                    `).join('')}
                </div>
                <div class="cad-ml-body custom-scrollbar">
                    ${bodyHtml}
                </div>
                <div class="cad-ml-footer">
                    <button type="button" id="btnCadLayoutExportPng" class="cad-ml-btn cad-ml-btn-primary" onclick="appMapLayout.exportPng()">
                        🖼️ PNG ${st.paper.dpi} DPI
                    </button>
                    <button type="button" id="btnCadLayoutExportPdf" class="cad-ml-btn cad-ml-btn-pdf" onclick="appMapLayout.exportPdf()">
                        📄 PDF ${st.paper.size}
                    </button>
                    <button type="button" id="btnCadLayoutPrint" class="cad-ml-btn cad-ml-btn-ghost" onclick="appMapLayout.printLayout()" title="In bản đồ khổ ${st.paper.size}">
                        🖨️ In
                    </button>
                </div>
            `;
        },

        _renderTabLayout(st) {
            return `
                <div class="cad-ml-section">
                    <div class="cad-ml-sec-title">⚡ MẪU BỐ CỤC NHANH (PRESETS)</div>
                    <div class="cad-ml-preset-list">
                        ${Object.values(PRESETS).map(p => `
                            <button type="button" class="cad-ml-preset-card ${st.preset === p.id ? 'active' : ''}"
                                data-preset="${p.id}" onclick="appMapLayout.applyPreset('${p.id}')">
                                <div class="cad-ml-preset-head">
                                    <strong>${escHtml(p.name)}</strong>
                                    <span class="cad-ml-badge">${escHtml(p.badge)}</span>
                                </div>
                                <div class="cad-ml-preset-desc">${escHtml(p.desc)}</div>
                            </button>
                        `).join('')}
                    </div>
                </div>

                <div class="cad-ml-section">
                    <div class="cad-ml-sec-title">📄 KHỔ GIẤY, KHUNG VIỀN & ĐỘ NÉT</div>
                    <div class="cad-ml-grid-2">
                        <label class="cad-ml-field">
                            <span>Khổ giấy</span>
                            <select class="cad-ml-select" id="mlPaperSize" onchange="appMapLayout.updatePath('paper.size', this.value, true)">
                                <option value="A3" ${st.paper.size === 'A3' ? 'selected' : ''}>Khổ A3 (420×297 mm)</option>
                                <option value="A4" ${st.paper.size === 'A4' ? 'selected' : ''}>Khổ A4 (297×210 mm)</option>
                            </select>
                        </label>
                        <label class="cad-ml-field">
                            <span>Chiều giấy</span>
                            <select class="cad-ml-select" id="mlPaperOrient" onchange="appMapLayout.updatePath('paper.orientation', this.value, true)">
                                <option value="landscape" ${st.paper.orientation === 'landscape' ? 'selected' : ''}>Ngang (Landscape)</option>
                                <option value="portrait" ${st.paper.orientation === 'portrait' ? 'selected' : ''}>Dọc (Portrait)</option>
                            </select>
                        </label>
                        <label class="cad-ml-field">
                            <span>Độ nét xuất ảnh</span>
                            <select class="cad-ml-select" id="mlPaperDpi" onchange="appMapLayout.updatePath('paper.dpi', Number(this.value), true)">
                                <option value="300" ${st.paper.dpi === 300 ? 'selected' : ''}>300 DPI (Chuẩn in ấn GIS)</option>
                                <option value="150" ${st.paper.dpi === 150 ? 'selected' : ''}>150 DPI (Nhanh / Nhẹ file)</option>
                            </select>
                        </label>
                        <label class="cad-ml-field">
                            <span>Kiểu khung bản đồ</span>
                            <select class="cad-ml-select" id="mlFrameBorder" onchange="appMapLayout.updatePath('paper.frameBorder', this.value, false)">
                                <option value="double" ${st.paper.frameBorder === 'double' ? 'selected' : ''}>Khung đôi chuẩn bản đồ</option>
                                <option value="single" ${st.paper.frameBorder === 'single' ? 'selected' : ''}>Khung đơn mảnh</option>
                                <option value="none" ${st.paper.frameBorder === 'none' ? 'selected' : ''}>Không khung viền</option>
                            </select>
                        </label>
                    </div>
                </div>

                <div class="cad-ml-section">
                    <div class="cad-ml-sec-title">🧩 LỚP DỮ LIỆU KHI XUẤT (CHỐNG MẤT NỀN CORS)</div>
                    <div class="cad-ml-check-grid">
                        <label class="cad-ml-check"><input type="checkbox" ${st.export.includeBasemap ? 'checked' : ''} onchange="appMapLayout.updatePath('export.includeBasemap', this.checked)"><span>🗺️ Bản đồ nền hiện tại</span></label>
                        <label class="cad-ml-check"><input type="checkbox" ${st.export.includeOverlays ? 'checked' : ''} onchange="appMapLayout.updatePath('export.includeOverlays', this.checked)"><span>🏛️ Lớp phủ / Quy hoạch 2030</span></label>
                        <label class="cad-ml-check"><input type="checkbox" ${st.export.includeCadVectors ? 'checked' : ''} onchange="appMapLayout.updatePath('export.includeCadVectors', this.checked)"><span>📐 Ranh thửa & Tuyến MiniCAD</span></label>
                        <label class="cad-ml-check"><input type="checkbox" ${st.export.includeProjectMarkers ? 'checked' : ''} onchange="appMapLayout.updatePath('export.includeProjectMarkers', this.checked)"><span>📍 Mốc tọa độ dự án</span></label>
                        <label class="cad-ml-check"><input type="checkbox" ${st.export.includePlanOverlays ? 'checked' : ''} onchange="appMapLayout.updatePath('export.includePlanOverlays', this.checked)"><span>📄 Ảnh nền PDF nắn tọa độ</span></label>
                        <label class="cad-ml-check"><input type="checkbox" ${st.export.printFrameMask ? 'checked' : ''} onchange="appMapLayout.updatePath('export.printFrameMask', this.checked)"><span>🔲 Làm tối vùng ngoài khổ giấy</span></label>
                    </div>
                    <div class="cad-ml-hint">💡 Mẹo: Bạn vẫn có thể kéo & thu phóng trực tiếp bản đồ bên cạnh để căn đúng vùng cần in trước khi bấm Xuất PNG/PDF.</div>
                </div>
            `;
        },

        _renderTabTitle(st) {
            const tb = st.titleBlock;
            return `
                <div class="cad-ml-section">
                    <label class="cad-ml-toggle-row">
                        <span>🏷️ Hiển thị Khung tên & Tiêu đề</span>
                        <input type="checkbox" id="mlTitleEnabled" ${tb.enabled ? 'checked' : ''} onchange="appMapLayout.updatePath('titleBlock.enabled', this.checked, true)">
                    </label>
                </div>
                <div class="cad-ml-section ${tb.enabled ? '' : 'is-disabled'}">
                    <label class="cad-ml-field">
                        <span>Tiêu đề chính</span>
                        <input type="text" id="mlTitleMain" class="cad-ml-input" value="${escHtml(tb.title)}" placeholder="VD: SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH..." oninput="appMapLayout.updatePath('titleBlock.title', this.value)">
                    </label>
                    <label class="cad-ml-field">
                        <span>Tiêu đề phụ</span>
                        <input type="text" id="mlTitleSub" class="cad-ml-input" value="${escHtml(tb.subtitle)}" placeholder="VD: Mặt bằng hiện trạng & tọa độ ranh giới" oninput="appMapLayout.updatePath('titleBlock.subtitle', this.value)">
                    </label>
                    <label class="cad-ml-field">
                        <span>Địa điểm</span>
                        <input type="text" id="mlTitleLoc" class="cad-ml-input" value="${escHtml(tb.location)}" placeholder="VD: Xã ..., Huyện ..., Tỉnh ..." oninput="appMapLayout.updatePath('titleBlock.location', this.value)">
                    </label>
                    <label class="cad-ml-field">
                        <span>Thông số kỹ thuật đi kèm</span>
                        <input type="text" id="mlTitleSpecs" class="cad-ml-input" value="${escHtml(tb.techSpecs)}" placeholder="Hệ VN-2000 • KTT 105° • Múi 3°" oninput="appMapLayout.updatePath('titleBlock.techSpecs', this.value)">
                    </label>
                    <div class="cad-ml-grid-2">
                        <label class="cad-ml-field">
                            <span>Đơn vị lập</span>
                            <input type="text" class="cad-ml-input" value="${escHtml(tb.organization)}" placeholder="Tên cơ quan / Công ty" oninput="appMapLayout.updatePath('titleBlock.organization', this.value)">
                        </label>
                        <label class="cad-ml-field">
                            <span>Người lập & Ngày</span>
                            <input type="text" class="cad-ml-input" value="${escHtml(tb.surveyor || tb.date)}" placeholder="KS. Nguyễn Văn A" oninput="appMapLayout.updatePath('titleBlock.surveyor', this.value)">
                        </label>
                    </div>
                </div>
                <div class="cad-ml-section ${tb.enabled ? '' : 'is-disabled'}">
                    <div class="cad-ml-sec-title">🎨 VỊ TRÍ & FONT CHỮ HÀNH CHÍNH</div>
                    <div class="cad-ml-grid-2">
                        <label class="cad-ml-field">
                            <span>Vị trí đặt tiêu đề</span>
                            <select class="cad-ml-select" id="mlTitlePos" onchange="appMapLayout.updatePath('titleBlock.position', this.value)">
                                <option value="top-banner" ${tb.position === 'top-banner' ? 'selected' : ''}>Phía trên khung bản đồ</option>
                                <option value="top-center" ${tb.position === 'top-center' ? 'selected' : ''}>Giữa mép trên (nổi)</option>
                                <option value="top-left" ${tb.position === 'top-left' ? 'selected' : ''}>Góc trên bên trái</option>
                                <option value="top-right" ${tb.position === 'top-right' ? 'selected' : ''}>Góc trên bên phải</option>
                            </select>
                        </label>
                        <label class="cad-ml-field">
                            <span>Font chữ</span>
                            <select class="cad-ml-select" id="mlTitleFont" onchange="appMapLayout.updatePath('titleBlock.fontFamily', this.value)">
                                ${FONT_FAMILIES.map(f => `<option value="${f.id}" ${tb.fontFamily === f.id ? 'selected' : ''}>${escHtml(f.label)}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                    <div class="cad-ml-grid-2" style="margin-top: 6px; align-items: center;">
                        <label class="cad-ml-field">
                            <span>Cỡ tiêu đề (${tb.fontSize}pt)</span>
                            <input type="range" min="12" max="26" value="${tb.fontSize}" oninput="appMapLayout.updatePath('titleBlock.fontSize', Number(this.value), false); this.previousElementSibling.textContent='Cỡ tiêu đề ('+this.value+'pt)';">
                        </label>
                        <label class="cad-ml-check" style="margin-top: 12px;">
                            <input type="checkbox" ${tb.showTechBox ? 'checked' : ''} onchange="appMapLayout.updatePath('titleBlock.showTechBox', this.checked)">
                            <span>Kèm dòng thông số kỹ thuật</span>
                        </label>
                    </div>
                </div>
            `;
        },

        _renderTabGrid(st) {
            const g = st.grid;
            const kttPresets = [
                { v: 105.0, l: "105°00' (Hà Nội, Đồng Tháp, Vĩnh Long...)" },
                { v: 105.75, l: "105°45' (TP.HCM, Bình Dương, Đồng Nai...)" },
                { v: 105.5, l: "105°30' (Cần Thơ, Hậu Giang, Bạc Liêu...)" },
                { v: 104.5, l: "104°30' (Kiên Giang, Cà Mau)" },
                { v: 107.75, l: "107°45' (Đà Nẵng, Quảng Nam)" },
                { v: 108.25, l: "108°15' (Khánh Hòa, Phú Yên)" }
            ];
            return `
                <div class="cad-ml-section">
                    <label class="cad-ml-toggle-row">
                        <span>🌐 Bật Lưới tọa độ vuông góc</span>
                        <input type="checkbox" id="mlGridEnabled" ${g.enabled ? 'checked' : ''} onchange="appMapLayout.updatePath('grid.enabled', this.checked, true)">
                    </label>
                </div>
                <div class="cad-ml-section ${g.enabled ? '' : 'is-disabled'}">
                    <div class="cad-ml-grid-2">
                        <label class="cad-ml-field">
                            <span>Hệ tọa độ lưới</span>
                            <select class="cad-ml-select" id="mlGridCrs" onchange="appMapLayout.updatePath('grid.crs', this.value, true)">
                                <option value="VN2000" ${g.crs === 'VN2000' ? 'selected' : ''}>VN-2000 (Mét X, Y)</option>
                                <option value="WGS84" ${g.crs === 'WGS84' ? 'selected' : ''}>WGS-84 (Độ Lat, Lng)</option>
                            </select>
                        </label>
                        <label class="cad-ml-field">
                            <span>Kiểu hiển thị lưới</span>
                            <select class="cad-ml-select" id="mlGridStyle" onchange="appMapLayout.updatePath('grid.style', this.value)">
                                <option value="lines" ${g.style === 'lines' ? 'selected' : ''}>Đường lưới liền vuông góc</option>
                                <option value="dashed" ${g.style === 'dashed' ? 'selected' : ''}>Đường lưới nét đứt</option>
                                <option value="cross" ${g.style === 'cross' ? 'selected' : ''}>Chữ thập (+) tại nút lưới</option>
                            </select>
                        </label>
                    </div>

                    ${g.crs === 'VN2000' ? `
                        <div class="cad-ml-grid-2" style="margin-top: 8px;">
                            <label class="cad-ml-field">
                                <span>Kinh tuyến trục (Độ thập phân)</span>
                                <input type="number" id="mlGridKtt" class="cad-ml-input" step="0.25" min="100" max="112" value="${g.ktt}" oninput="appMapLayout.updatePath('grid.ktt', Number(this.value))">
                            </label>
                            <label class="cad-ml-field">
                                <span>Múi chiếu</span>
                                <select class="cad-ml-select" id="mlGridZone" onchange="appMapLayout.updatePath('grid.zone', Number(this.value))">
                                    <option value="3" ${g.zone === 3 ? 'selected' : ''}>Múi 3° (k₀ = 0.9999)</option>
                                    <option value="6" ${g.zone === 6 ? 'selected' : ''}>Múi 6° (k₀ = 0.9996)</option>
                                </select>
                            </label>
                        </div>
                        <label class="cad-ml-field" style="margin-top: 6px;">
                            <span>Chọn nhanh KTT phổ biến</span>
                            <select class="cad-ml-select" onchange="if(this.value) appMapLayout.updatePath('grid.ktt', Number(this.value), true)">
                                <option value="">— KTT hiện hành: ${escHtml(formatKttDms(g.ktt))} (${g.ktt}°) —</option>
                                ${kttPresets.map(k => `<option value="${k.v}" ${Math.abs(g.ktt - k.v) < 0.01 ? 'selected' : ''}>${escHtml(k.l)}</option>`).join('')}
                            </select>
                        </label>
                        <div class="cad-ml-field" style="margin-top: 8px;">
                            <span>Bước nhảy lưới VN-2000 (mét)</span>
                            <div class="cad-ml-step-row">
                                <input type="number" id="mlGridInterval" class="cad-ml-input" min="10" max="100000" step="50" value="${g.interval}" oninput="appMapLayout.updatePath('grid.interval', Number(this.value))">
                                <div class="cad-ml-chips">
                                    ${[100, 250, 500, 1000, 2000].map(v => `
                                        <button type="button" class="cad-ml-chip ${Number(g.interval) === v ? 'active' : ''}" onclick="appMapLayout.updatePath('grid.interval', ${v}, true)">${v >= 1000 ? (v / 1000) + 'km' : v + 'm'}</button>
                                    `).join('')}
                                </div>
                            </div>
                        </div>
                    ` : `
                        <div class="cad-ml-field" style="margin-top: 8px;">
                            <span>Bước nhảy lưới WGS-84 (Độ thập phân)</span>
                            <div class="cad-ml-step-row">
                                <input type="number" id="mlGridWgsStep" class="cad-ml-input" min="0.0005" max="5" step="0.001" value="${g.wgsIntervalDeg}" oninput="appMapLayout.updatePath('grid.wgsIntervalDeg', Number(this.value))">
                                <div class="cad-ml-chips">
                                    ${[
                                        { v: 0.001, l: "3.6\"" },
                                        { v: 0.005, l: "18\"" },
                                        { v: 0.01, l: "36\"" },
                                        { v: 0.05, l: "3'" },
                                        { v: 0.1, l: "6'" }
                                    ].map(c => `
                                        <button type="button" class="cad-ml-chip ${Math.abs(Number(g.wgsIntervalDeg) - c.v) < 1e-6 ? 'active' : ''}" onclick="appMapLayout.updatePath('grid.wgsIntervalDeg', ${c.v}, true)">${c.l}</button>
                                    `).join('')}
                                </div>
                            </div>
                        </div>
                    `}

                    <div class="cad-ml-grid-2" style="margin-top: 8px;">
                        <label class="cad-ml-field">
                            <span>Màu lưới</span>
                            <input type="color" class="cad-ml-color" value="${escHtml(g.color)}" oninput="appMapLayout.updatePath('grid.color', this.value)">
                        </label>
                        <label class="cad-ml-field">
                            <span>Độ đậm nét (${Math.round(g.opacity * 100)}%)</span>
                            <input type="range" min="15" max="100" value="${Math.round(g.opacity * 100)}" oninput="appMapLayout.updatePath('grid.opacity', Number(this.value)/100); this.previousElementSibling.textContent='Độ đậm nét ('+this.value+'%)';">
                        </label>
                    </div>

                    <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--ml-border);">
                        <label class="cad-ml-check">
                            <input type="checkbox" id="mlGridEdgeLabels" ${g.showEdgeLabels ? 'checked' : ''} onchange="appMapLayout.updatePath('grid.showEdgeLabels', this.checked, true)">
                            <span><b>Hiển thị nhãn tọa độ X, Y dọc 4 cạnh khung</b></span>
                        </label>
                        ${g.showEdgeLabels ? `
                            <div class="cad-ml-edge-grid">
                                <label class="cad-ml-check"><input type="checkbox" ${g.labelEdges.top ? 'checked' : ''} onchange="appMapLayout.updatePath('grid.labelEdges.top', this.checked)"><span>Cạnh trên</span></label>
                                <label class="cad-ml-check"><input type="checkbox" ${g.labelEdges.bottom ? 'checked' : ''} onchange="appMapLayout.updatePath('grid.labelEdges.bottom', this.checked)"><span>Cạnh dưới</span></label>
                                <label class="cad-ml-check"><input type="checkbox" ${g.labelEdges.left ? 'checked' : ''} onchange="appMapLayout.updatePath('grid.labelEdges.left', this.checked)"><span>Cạnh trái</span></label>
                                <label class="cad-ml-check"><input type="checkbox" ${g.labelEdges.right ? 'checked' : ''} onchange="appMapLayout.updatePath('grid.labelEdges.right', this.checked)"><span>Cạnh phải</span></label>
                            </div>
                        ` : ''}
                    </div>
                </div>
            `;
        },

        _renderTabLegend(st) {
            const lg = st.legend;
            const ct = lg.coordTable;
            return `
                <div class="cad-ml-section">
                    <label class="cad-ml-toggle-row">
                        <span>🗂️ Hiển thị Bảng Chú giải (Dynamic Legend)</span>
                        <input type="checkbox" id="mlLegendEnabled" ${lg.enabled ? 'checked' : ''} onchange="appMapLayout.updatePath('legend.enabled', this.checked, true)">
                    </label>
                </div>
                <div class="cad-ml-section ${lg.enabled ? '' : 'is-disabled'}">
                    <div class="cad-ml-grid-2">
                        <label class="cad-ml-field">
                            <span>Tiêu đề chú giải</span>
                            <input type="text" class="cad-ml-input" value="${escHtml(lg.title)}" oninput="appMapLayout.updatePath('legend.title', this.value)">
                        </label>
                        <label class="cad-ml-field">
                            <span>Vị trí đặt bảng</span>
                            <select class="cad-ml-select" onchange="appMapLayout.updatePath('legend.position', this.value)">
                                <option value="bottom-right" ${lg.position === 'bottom-right' ? 'selected' : ''}>Góc dưới bên phải</option>
                                <option value="bottom-left" ${lg.position === 'bottom-left' ? 'selected' : ''}>Góc dưới bên trái</option>
                                <option value="top-right" ${lg.position === 'top-right' ? 'selected' : ''}>Góc trên bên phải</option>
                                <option value="top-left" ${lg.position === 'top-left' ? 'selected' : ''}>Góc trên bên trái</option>
                            </select>
                        </label>
                    </div>

                    <div class="cad-ml-legend-toolbar">
                        <button type="button" class="cad-ml-mini-btn" onclick="appMapLayout.syncLegendFromMap(true)">↻ Đồng bộ lớp bản đồ</button>
                        <button type="button" class="cad-ml-mini-btn" onclick="appMapLayout.addCustomLegendItem()">➕ Thêm ký hiệu</button>
                    </div>

                    <div class="cad-ml-legend-items" id="mlLegendItemsEditor">
                        ${lg.items.map((it, idx) => `
                            <div class="cad-ml-legend-row" data-legend-idx="${idx}">
                                <input type="checkbox" ${it.visible ? 'checked' : ''} title="Bật/tắt mục chú giải" onchange="appMapLayout.updateLegendItem(${idx}, 'visible', this.checked)">
                                <input type="color" class="cad-ml-color-sm" value="${escHtml(it.color)}" title="Đổi màu ký hiệu" onchange="appMapLayout.updateLegendItem(${idx}, 'color', this.value)">
                                <select class="cad-ml-sym-select" title="Chọn biểu tượng" onchange="appMapLayout.updateLegendItem(${idx}, 'symbol', this.value)">
                                    ${LEGEND_SYMBOLS.map(s => `<option value="${s.id}" ${it.symbol === s.id ? 'selected' : ''}>${escHtml(s.label)}</option>`).join('')}
                                </select>
                                <input type="text" class="cad-ml-input cad-ml-legend-label-in" value="${escHtml(it.label)}" placeholder="Tên hiển thị..." oninput="appMapLayout.updateLegendItem(${idx}, 'label', this.value)">
                                <button type="button" class="cad-ml-del-btn" title="Xóa dòng" onclick="appMapLayout.removeLegendItem(${idx})">✕</button>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="cad-ml-section ${lg.enabled ? '' : 'is-disabled'}">
                    <label class="cad-ml-toggle-row">
                        <span>📋 Kèm Bảng tọa độ chi tiết (X, Y) dưới chú giải</span>
                        <input type="checkbox" id="mlCoordTableEnabled" ${ct.enabled ? 'checked' : ''} onchange="appMapLayout.updatePath('legend.coordTable.enabled', this.checked, true)">
                    </label>
                    ${ct.enabled ? `
                        <div class="cad-ml-grid-2" style="margin-top: 8px;">
                            <label class="cad-ml-field">
                                <span>Hệ tọa độ bảng</span>
                                <select class="cad-ml-select" onchange="appMapLayout.updatePath('legend.coordTable.crs', this.value)">
                                    <option value="VN2000" ${ct.crs === 'VN2000' ? 'selected' : ''}>VN-2000 (X, Y)</option>
                                    <option value="WGS84" ${ct.crs === 'WGS84' ? 'selected' : ''}>WGS-84 (Lat, Lng)</option>
                                </select>
                            </label>
                            <label class="cad-ml-field">
                                <span>Số điểm tối đa</span>
                                <input type="number" class="cad-ml-input" min="3" max="30" value="${ct.maxRows}" oninput="appMapLayout.updatePath('legend.coordTable.maxRows', Number(this.value))">
                            </label>
                        </div>
                        <label class="cad-ml-field" style="margin-top: 6px;">
                            <span>Tiêu đề bảng tọa độ</span>
                            <input type="text" class="cad-ml-input" value="${escHtml(ct.title)}" oninput="appMapLayout.updatePath('legend.coordTable.title', this.value)">
                        </label>
                    ` : ''}
                </div>
            `;
        },

        _renderTabScaleNorth(st) {
            const sb = st.scaleBar;
            const na = st.northArrow;
            return `
                <div class="cad-ml-section">
                    <label class="cad-ml-toggle-row">
                        <span>📏 Thước tỷ lệ đen-trắng (tự tính theo zoom)</span>
                        <input type="checkbox" id="mlScaleEnabled" ${sb.enabled ? 'checked' : ''} onchange="appMapLayout.updatePath('scaleBar.enabled', this.checked, true)">
                    </label>
                    ${sb.enabled ? `
                        <div class="cad-ml-grid-2" style="margin-top: 8px;">
                            <label class="cad-ml-field">
                                <span>Vị trí thước tỷ lệ</span>
                                <select class="cad-ml-select" onchange="appMapLayout.updatePath('scaleBar.position', this.value)">
                                    <option value="bottom-left" ${sb.position === 'bottom-left' ? 'selected' : ''}>Góc dưới trái</option>
                                    <option value="bottom-center" ${sb.position === 'bottom-center' ? 'selected' : ''}>Giữa cạnh dưới</option>
                                    <option value="bottom-right" ${sb.position === 'bottom-right' ? 'selected' : ''}>Góc dưới phải</option>
                                </select>
                            </label>
                            <label class="cad-ml-field">
                                <span>Số vạch chia</span>
                                <select class="cad-ml-select" onchange="appMapLayout.updatePath('scaleBar.segments', Number(this.value))">
                                    <option value="2" ${sb.segments === 2 ? 'selected' : ''}>2 đoạn</option>
                                    <option value="4" ${sb.segments === 4 ? 'selected' : ''}>4 đoạn (Chuẩn GIS)</option>
                                    <option value="5" ${sb.segments === 5 ? 'selected' : ''}>5 đoạn</option>
                                </select>
                            </label>
                        </div>
                        <label class="cad-ml-check" style="margin-top: 8px;">
                            <input type="checkbox" ${sb.showNumericRatio ? 'checked' : ''} onchange="appMapLayout.updatePath('scaleBar.showNumericRatio', this.checked)">
                            <span>Hiển thị kèm tỷ lệ số (VD: Tỷ lệ 1 : 2.000)</span>
                        </label>
                    ` : ''}
                </div>

                <div class="cad-ml-section">
                    <label class="cad-ml-toggle-row">
                        <span>🧭 Mũi tên chỉ hướng Bắc (North Arrow)</span>
                        <input type="checkbox" id="mlNorthEnabled" ${na.enabled ? 'checked' : ''} onchange="appMapLayout.updatePath('northArrow.enabled', this.checked, true)">
                    </label>
                    ${na.enabled ? `
                        <div class="cad-ml-grid-2" style="margin-top: 8px;">
                            <label class="cad-ml-field">
                                <span>Vị trí kim Bắc</span>
                                <select class="cad-ml-select" onchange="appMapLayout.updatePath('northArrow.position', this.value)">
                                    <option value="top-right" ${na.position === 'top-right' ? 'selected' : ''}>Góc trên phải</option>
                                    <option value="top-left" ${na.position === 'top-left' ? 'selected' : ''}>Góc trên trái</option>
                                    <option value="bottom-left" ${na.position === 'bottom-left' ? 'selected' : ''}>Góc dưới trái</option>
                                    <option value="bottom-right" ${na.position === 'bottom-right' ? 'selected' : ''}>Góc dưới phải</option>
                                </select>
                            </label>
                            <label class="cad-ml-field">
                                <span>Kích thước</span>
                                <select class="cad-ml-select" onchange="appMapLayout.updatePath('northArrow.size', this.value)">
                                    <option value="sm" ${na.size === 'sm' ? 'selected' : ''}>Nhỏ</option>
                                    <option value="md" ${na.size === 'md' ? 'selected' : ''}>Vừa (Chuẩn)</option>
                                    <option value="lg" ${na.size === 'lg' ? 'selected' : ''}>Lớn</option>
                                </select>
                            </label>
                        </div>
                        <div class="cad-ml-sec-title" style="margin-top: 10px;">CHỌN KIỂU MŨI TÊN CHỈ BẮC</div>
                        <div class="cad-ml-north-grid">
                            ${NORTH_STYLES.map(ns => `
                                <button type="button" class="cad-ml-north-card ${na.style === ns.id ? 'active' : ''}"
                                    data-north-style="${ns.id}" onclick="appMapLayout.updatePath('northArrow.style', '${ns.id}', true)">
                                    <div class="cad-ml-north-preview">${renderNorthArrowSvg(ns.id, 42)}</div>
                                    <span>${escHtml(ns.label)}</span>
                                </button>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
            `;
        },

        // ------------------------------------------------------------------------
        // 9. COMPONENT LỚP PHỦ TRỰC QUAN TRÊN BẢN ĐỒ (LIVE OVERLAY)
        // ------------------------------------------------------------------------
        _computeOverlayFrameRect(containerW, containerH, paper) {
            const isDesktop = (typeof window !== 'undefined') ? window.innerWidth > 768 : true;
            const sidebarEl = document.getElementById('cadMapLayoutSidebar');
            const sidebarW = (isDesktop && sidebarEl && sidebarEl.offsetWidth) ? sidebarEl.offsetWidth : 0;
            const sidebarH = (!isDesktop && sidebarEl && sidebarEl.offsetHeight) ? sidebarEl.offsetHeight : 0;

            const padTop = isDesktop ? 56 : 12;
            const padBottom = isDesktop ? 64 : Math.max(76, sidebarH + 74);
            const padLeft = isDesktop ? 18 : 8;
            const padRight = isDesktop ? (sidebarW + 18) : 8;

            const availW = Math.max(220, containerW - padLeft - padRight);
            const availH = Math.max(180, containerH - padTop - padBottom);
            const aspect = paper.w / paper.h;

            let fw = availW;
            let fh = fw / aspect;
            if (fh > availH) {
                fh = availH;
                fw = fh * aspect;
            }
            const fx = Math.round(padLeft + (availW - fw) / 2);
            const fy = Math.round(padTop + (availH - fh) / 2);
            return { x: fx, y: fy, w: Math.round(fw), h: Math.round(fh) };
        },

        renderOverlay() {
            const overlay = document.getElementById('cadMapLayoutOverlay');
            const mapView = document.getElementById('map-view-container');
            const map = global.AppState && global.AppState.leafletMap;
            if (!overlay || !mapView || !this.isOpen) return;

            const st = this.loadState();
            const paper = getPaperDimensionsMm(st.paper);
            const cw = mapView.clientWidth || 1000;
            const ch = mapView.clientHeight || 700;
            const frame = this._computeOverlayFrameRect(cw, ch, paper);

            const fontCss = getFontCss(st.titleBlock.fontFamily);
            const hasBanner = st.titleBlock.enabled && st.titleBlock.position === 'top-banner';
            const bannerH = hasBanner ? Math.max(54, Math.min(82, Math.round(frame.h * 0.13))) : 0;
            const collar = (st.grid.enabled && st.grid.showEdgeLabels) ? 26 : 10;

            const innerRect = {
                x: collar,
                y: bannerH + collar,
                w: Math.max(80, frame.w - collar * 2),
                h: Math.max(80, frame.h - bannerH - collar * 2)
            };

            // Tính tọa độ địa lý 4 góc của innerRect trên bản đồ Leaflet đang hiển thị
            let bounds = null;
            let metersPerPx = 1;
            let projectLocal = null;
            if (map && typeof map.containerPointToLatLng === 'function') {
                const mapEl = document.getElementById('leaflet-map');
                const viewRect = mapView.getBoundingClientRect();
                const mapRect = mapEl ? mapEl.getBoundingClientRect() : viewRect;
                const offX = viewRect.left - mapRect.left;
                const offY = viewRect.top - mapRect.top;

                const tlPt = [frame.x + innerRect.x + offX, frame.y + innerRect.y + offY];
                const brPt = [frame.x + innerRect.x + innerRect.w + offX, frame.y + innerRect.y + innerRect.h + offY];
                const tlLL = map.containerPointToLatLng(tlPt);
                const brLL = map.containerPointToLatLng(brPt);
                bounds = {
                    north: Math.max(tlLL.lat, brLL.lat),
                    south: Math.min(tlLL.lat, brLL.lat),
                    west: Math.min(tlLL.lng, brLL.lng),
                    east: Math.max(tlLL.lng, brLL.lng)
                };

                // Đo chính xác số mét trên 1 pixel ngay tại tâm khung bản đồ
                const midY = (tlPt[1] + brPt[1]) / 2;
                const midX = (tlPt[0] + brPt[0]) / 2;
                const pA = map.containerPointToLatLng([midX - 50, midY]);
                const pB = map.containerPointToLatLng([midX + 50, midY]);
                const dist100 = (pA && typeof pA.distanceTo === 'function') ? pA.distanceTo(pB) : 100;
                metersPerPx = Math.max(0.01, dist100 / 100);

                projectLocal = (lat, lng) => {
                    const cp = map.latLngToContainerPoint([lat, lng]);
                    return { x: cp.x - offX - frame.x, y: cp.y - offY - frame.y };
                };
            }

            // 1. SVG lưới tọa độ & nhãn 4 cạnh
            let gridSvg = '';
            let autoStepHint = '';
            if (st.grid.enabled && bounds && projectLocal) {
                const gridRes = computeGridLines(bounds, innerRect, projectLocal, st.grid);
                const dash = st.grid.style === 'dashed' ? ' stroke-dasharray="5,4"' : '';
                const gCol = escHtml(st.grid.color || '#334155');
                const gOp = Number(st.grid.opacity) || 0.55;

                if (st.grid.style === 'cross') {
                    gridSvg += `<g stroke="${gCol}" stroke-opacity="${gOp}" stroke-width="1">`;
                    gridRes.crosses.forEach(c => {
                        gridSvg += `<line x1="${(c.x - 5).toFixed(1)}" y1="${c.y.toFixed(1)}" x2="${(c.x + 5).toFixed(1)}" y2="${c.y.toFixed(1)}"/>`;
                        gridSvg += `<line x1="${c.x.toFixed(1)}" y1="${(c.y - 5).toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${(c.y + 5).toFixed(1)}"/>`;
                    });
                    gridSvg += `</g>`;
                } else {
                    gridSvg += `<g stroke="${gCol}" stroke-opacity="${gOp}" stroke-width="0.9"${dash}>`;
                    gridRes.lines.forEach(ln => {
                        gridSvg += `<line x1="${ln.x1.toFixed(1)}" y1="${ln.y1.toFixed(1)}" x2="${ln.x2.toFixed(1)}" y2="${ln.y2.toFixed(1)}"/>`;
                    });
                    gridSvg += `</g>`;
                }

                if (st.grid.showEdgeLabels) {
                    const edges = st.grid.labelEdges || { top: true, bottom: true, left: true, right: true };
                    gridSvg += `<g font-family="${escHtml(fontCss)}" font-size="9.5" font-weight="700" fill="#0f172a">`;
                    if (edges.top) {
                        gridRes.ticks.top.forEach(t => {
                            gridSvg += `<line x1="${t.x.toFixed(1)}" y1="${innerRect.y}" x2="${t.x.toFixed(1)}" y2="${innerRect.y - 4}" stroke="#0f172a" stroke-width="1"/>`;
                            gridSvg += `<text x="${t.x.toFixed(1)}" y="${innerRect.y - 7}" text-anchor="middle">${escHtml(t.label)}</text>`;
                        });
                    }
                    if (edges.bottom) {
                        const by = innerRect.y + innerRect.h;
                        gridRes.ticks.bottom.forEach(t => {
                            gridSvg += `<line x1="${t.x.toFixed(1)}" y1="${by}" x2="${t.x.toFixed(1)}" y2="${by + 4}" stroke="#0f172a" stroke-width="1"/>`;
                            gridSvg += `<text x="${t.x.toFixed(1)}" y="${by + 14}" text-anchor="middle">${escHtml(t.label)}</text>`;
                        });
                    }
                    if (edges.left) {
                        gridRes.ticks.left.forEach(t => {
                            gridSvg += `<line x1="${innerRect.x}" y1="${t.y.toFixed(1)}" x2="${innerRect.x - 4}" y2="${t.y.toFixed(1)}" stroke="#0f172a" stroke-width="1"/>`;
                            gridSvg += `<text x="${innerRect.x - 10}" y="${t.y.toFixed(1)}" text-anchor="middle" transform="rotate(-90 ${(innerRect.x - 10).toFixed(1)} ${t.y.toFixed(1)})">${escHtml(t.label)}</text>`;
                        });
                    }
                    if (edges.right) {
                        const rx = innerRect.x + innerRect.w;
                        gridRes.ticks.right.forEach(t => {
                            gridSvg += `<line x1="${rx}" y1="${t.y.toFixed(1)}" x2="${rx + 4}" y2="${t.y.toFixed(1)}" stroke="#0f172a" stroke-width="1"/>`;
                            gridSvg += `<text x="${rx + 12}" y="${t.y.toFixed(1)}" text-anchor="middle" transform="rotate(90 ${(rx + 12).toFixed(1)} ${t.y.toFixed(1)})">${escHtml(t.label)}</text>`;
                        });
                    }
                    gridSvg += `</g>`;
                }
                if (gridRes.autoAdjusted) {
                    const stLbl = st.grid.crs === 'WGS84' ? `${gridRes.effectiveStep}°` : `${gridRes.effectiveStep}m`;
                    autoStepHint = `<div class="cad-ml-step-badge">Lưới tự giãn: ${escHtml(stLbl)}</div>`;
                }
            }

            // 2. Title Block HTML
            let bannerHtml = '';
            let floatingTitleHtml = '';
            if (st.titleBlock.enabled) {
                const tb = st.titleBlock;
                const titleScale = Math.max(0.75, Math.min(1.1, frame.w / 760));
                const fsMain = Math.round(tb.fontSize * titleScale);
                const metaParts = [tb.location, tb.showTechBox ? tb.techSpecs : '', tb.organization, tb.surveyor ? `Người lập: ${tb.surveyor}` : ''].filter(Boolean);
                const innerTitle = `
                    <div class="cad-ml-tb-main" style="font-size: ${fsMain}px;">${escHtml(tb.title || 'SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH')}</div>
                    ${tb.subtitle ? `<div class="cad-ml-tb-sub">${escHtml(tb.subtitle)}</div>` : ''}
                    ${metaParts.length ? `<div class="cad-ml-tb-meta">${metaParts.map(p => `<span>${escHtml(p)}</span>`).join(' • ')}</div>` : ''}
                `;
                if (hasBanner) {
                    bannerHtml = `<div class="cad-ml-title-banner" style="height: ${bannerH}px; font-family: ${fontCss};">${innerTitle}</div>`;
                } else {
                    floatingTitleHtml = `<div class="cad-ml-title-float pos-${escHtml(tb.position)}" style="font-family: ${fontCss};">${innerTitle}</div>`;
                }
            }

            // 3. North Arrow HTML
            let northHtml = '';
            if (st.northArrow.enabled) {
                const sizeMap = { sm: 34, md: 46, lg: 58 };
                const nSize = sizeMap[st.northArrow.size] || 46;
                northHtml = `<div class="cad-ml-north-box pos-${escHtml(st.northArrow.position)}">${renderNorthArrowSvg(st.northArrow.style, nSize)}</div>`;
            }

            // 4. Scale Bar HTML (tự tính theo zoom Leaflet hiện tại)
            let scaleHtml = '';
            if (st.scaleBar.enabled) {
                const targetW = Math.max(100, Math.min(170, Math.round(innerRect.w * 0.24)));
                // Quy đổi tỷ lệ tương ứng với chiều rộng thực trên khổ giấy in
                const pxPerMmPreview = innerRect.w / Math.max(50, paper.w - st.paper.marginMm * 2);
                const sb = computeScaleBarMetrics(metersPerPx, targetW, st.scaleBar.segments, pxPerMmPreview);
                const segs = Array.from({ length: sb.segments }, (_, i) =>
                    `<span class="cad-ml-sb-seg ${i % 2 === 0 ? 'dark' : 'light'}" style="width: ${sb.segmentPx.toFixed(1)}px;"></span>`
                ).join('');
                const ticksHtml = sb.labels.map((lbl, i) => {
                    const left = (i * sb.segmentPx).toFixed(1);
                    const suffix = (i === sb.labels.length - 1) ? ` ${sb.unit}` : '';
                    return `<span class="cad-ml-sb-tick" style="left: ${left}px;">${escHtml(lbl + suffix)}</span>`;
                }).join('');
                scaleHtml = `
                    <div class="cad-ml-scale-box pos-${escHtml(st.scaleBar.position)}" style="font-family: ${fontCss};">
                        ${st.scaleBar.showNumericRatio ? `<div class="cad-ml-sb-ratio">Tỷ lệ ${escHtml(sb.ratioText)}</div>` : ''}
                        <div class="cad-ml-sb-ticks" style="width: ${sb.totalPx.toFixed(1)}px;">${ticksHtml}</div>
                        <div class="cad-ml-sb-bar" style="width: ${sb.totalPx.toFixed(1)}px;">${segs}</div>
                    </div>
                `;
            }

            // 5. Dynamic Legend + Coordinate Table HTML
            let legendHtml = '';
            if (st.legend.enabled) {
                const visItems = (st.legend.items || []).filter(it => it && it.visible);
                let coordHtml = '';
                if (st.legend.coordTable && st.legend.coordTable.enabled) {
                    const ctCfg = {
                        crs: st.legend.coordTable.crs,
                        ktt: st.grid.ktt,
                        zone: st.grid.zone
                    };
                    const maxPreviewRows = Math.min(st.legend.coordTable.maxRows, frame.h < 420 ? 5 : 8);
                    const ptData = collectImportantPoints(ctCfg, maxPreviewRows);
                    const isWgs = ctCfg.crs === 'WGS84';
                    const colX = isWgs ? 'Lat' : 'X (m)';
                    const colY = isWgs ? 'Lng' : 'Y (m)';
                    if (ptData.rows.length > 0) {
                        coordHtml = `
                            <div class="cad-ml-coord-box">
                                <div class="cad-ml-coord-title">${escHtml(st.legend.coordTable.title || 'BẢNG TỌA ĐỘ')}</div>
                                <table class="cad-ml-coord-tbl">
                                    <thead><tr><th>Điểm</th><th>${colX}</th><th>${colY}</th></tr></thead>
                                    <tbody>
                                        ${ptData.rows.map(r => `
                                            <tr>
                                                <td>${escHtml(r.name)}</td>
                                                <td>${isWgs ? r.x.toFixed(5) : r.x.toFixed(2)}</td>
                                                <td>${isWgs ? r.y.toFixed(5) : r.y.toFixed(2)}</td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                                ${ptData.truncated ? `<div class="cad-ml-coord-more">+${ptData.totalCount - ptData.rows.length} điểm khi xuất bản đồ</div>` : ''}
                            </div>
                        `;
                    }
                }
                legendHtml = `
                    <div class="cad-ml-legend-box pos-${escHtml(st.legend.position)}" style="font-family: ${fontCss};">
                        <div class="cad-ml-legend-title">${escHtml(st.legend.title || 'CHÚ GIẢI')}</div>
                        <div class="cad-ml-legend-list">
                            ${visItems.map(it => `
                                <div class="cad-ml-legend-item">
                                    <span class="cad-ml-legend-sym">${renderLegendSymbolSvg(it.symbol, it.color, it.fillColor)}</span>
                                    <span class="cad-ml-legend-txt">${escHtml(it.label)}</span>
                                </div>
                            `).join('')}
                        </div>
                        ${coordHtml}
                    </div>
                `;
            }

            // Vẽ 4 thanh nền trắng xung quanh innerRect tạo viền cổ giấy chuẩn bản đồ GIS
            const borderCls = `border-${st.paper.frameBorder}`;
            const maskCls = st.export.printFrameMask ? 'with-mask' : '';

            overlay.innerHTML = `
                <div id="cadMapLayoutPaper" class="cad-ml-paper ${borderCls} ${maskCls}"
                    style="left: ${frame.x}px; top: ${frame.y}px; width: ${frame.w}px; height: ${frame.h}px;">
                    ${bannerHtml}
                    <div class="cad-ml-collar-top" style="top: ${bannerH}px; height: ${collar}px;"></div>
                    <div class="cad-ml-collar-bottom" style="height: ${collar}px;"></div>
                    <div class="cad-ml-collar-left" style="top: ${bannerH}px; width: ${collar}px;"></div>
                    <div class="cad-ml-collar-right" style="top: ${bannerH}px; width: ${collar}px;"></div>
                    <svg class="cad-ml-grid-svg" viewBox="0 0 ${frame.w} ${frame.h}" width="${frame.w}" height="${frame.h}">
                        <rect x="${innerRect.x}" y="${innerRect.y}" width="${innerRect.w}" height="${innerRect.h}" fill="none" stroke="#0f172a" stroke-width="1.6"/>
                        ${st.paper.frameBorder === 'double' ? `<rect x="3" y="3" width="${frame.w - 6}" height="${frame.h - 6}" fill="none" stroke="#0f172a" stroke-width="1"/>` : ''}
                        ${gridSvg}
                    </svg>
                    <div id="cadMapLayoutFrameInner" class="cad-ml-inner"
                        style="left: ${innerRect.x}px; top: ${innerRect.y}px; width: ${innerRect.w}px; height: ${innerRect.h}px;">
                        ${floatingTitleHtml}
                        ${northHtml}
                        ${scaleHtml}
                        ${legendHtml}
                        ${autoStepHint}
                    </div>
                </div>
            `;
        },

        // ------------------------------------------------------------------------
        // 10. BỘ KẾT XUẤT ĐỘ PHÂN GIẢI CAO (PNG 300 DPI / PDF A4-A3 / IN) AN TOÀN CORS
        // ------------------------------------------------------------------------
        _getCurrentCaptureBounds() {
            const map = global.AppState && global.AppState.leafletMap;
            const innerEl = document.getElementById('cadMapLayoutFrameInner');
            const mapEl = document.getElementById('leaflet-map');
            if (map && innerEl && mapEl && typeof map.containerPointToLatLng === 'function') {
                const iRect = innerEl.getBoundingClientRect();
                const mRect = mapEl.getBoundingClientRect();
                if (iRect.width > 40 && iRect.height > 40) {
                    const tl = map.containerPointToLatLng([iRect.left - mRect.left, iRect.top - mRect.top]);
                    const br = map.containerPointToLatLng([iRect.right - mRect.left, iRect.bottom - mRect.top]);
                    return {
                        north: Math.max(tl.lat, br.lat),
                        south: Math.min(tl.lat, br.lat),
                        west: Math.min(tl.lng, br.lng),
                        east: Math.max(tl.lng, br.lng)
                    };
                }
            }
            if (map && typeof map.getBounds === 'function') {
                const b = map.getBounds();
                return { north: b.getNorth(), south: b.getSouth(), west: b.getWest(), east: b.getEast() };
            }
            // Fallback tọa độ mặc định TP.HCM
            return { north: 10.79, south: 10.76, west: 106.68, east: 106.72 };
        },

        async renderExportCanvas(overrideState) {
            const st = validateState(overrideState || this.loadState());
            const paper = getPaperDimensionsMm(st.paper);
            const dpi = st.paper.dpi || 300;
            let pxPerMm = dpi / 25.4; // 300 DPI = 11.811 px/mm

            // Bảo vệ RAM trên thiết bị di động nếu A3 300 DPI quá nặng (>18MP)
            const isMobile = (typeof window !== 'undefined') && window.innerWidth <= 768;
            const estW = Math.round(paper.w * pxPerMm);
            const estH = Math.round(paper.h * pxPerMm);
            if (isMobile && estW * estH > 12000000) {
                pxPerMm = Math.sqrt(12000000 / (paper.w * paper.h));
            }

            const W = Math.round(paper.w * pxPerMm);
            const H = Math.round(paper.h * pxPerMm);
            const canvas = document.createElement('canvas');
            canvas.width = W;
            canvas.height = H;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Không khởi tạo được Canvas 2D');

            const fontCss = getFontCss(st.titleBlock.fontFamily);
            const marginPx = Math.round(st.paper.marginMm * pxPerMm);
            const hasBanner = st.titleBlock.enabled && st.titleBlock.position === 'top-banner';
            const bannerH = hasBanner ? Math.round(24 * pxPerMm) : 0;
            const collarPx = (st.grid.enabled && st.grid.showEdgeLabels) ? Math.round(11 * pxPerMm) : Math.round(3 * pxPerMm);

            const outerRect = { x: marginPx, y: marginPx, w: W - marginPx * 2, h: H - marginPx * 2 };
            const innerRect = {
                x: outerRect.x + collarPx,
                y: outerRect.y + bannerH + collarPx,
                w: outerRect.w - collarPx * 2,
                h: outerRect.h - bannerH - collarPx * 2
            };

            // 1. Nền giấy trắng
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, W, H);

            // 2. Đồng bộ tỷ lệ khung địa lý Web Mercator với đúng tỷ lệ khung giấy innerRect (chống méo hình!)
            const rawBounds = this._getCurrentCaptureBounds();
            const mSW = latLngToMercator(rawBounds.south, rawBounds.west);
            const mNE = latLngToMercator(rawBounds.north, rawBounds.east);
            let cxM = (mSW.x + mNE.x) / 2;
            let cyM = (mSW.y + mNE.y) / 2;
            let spanMX = Math.max(20, Math.abs(mNE.x - mSW.x));
            let spanMY = Math.max(20, Math.abs(mNE.y - mSW.y));
            const targetAspect = innerRect.w / innerRect.h;
            if (spanMX / spanMY > targetAspect) {
                spanMY = spanMX / targetAspect;
            } else {
                spanMX = spanMY * targetAspect;
            }
            const mercMinX = cxM - spanMX / 2;
            const mercMaxX = cxM + spanMX / 2;
            const mercMinY = cyM - spanMY / 2;
            const mercMaxY = cyM + spanMY / 2;
            const llSW = mercatorToLatLng(mercMinX, mercMinY);
            const llNE = mercatorToLatLng(mercMaxX, mercMaxY);
            const bounds = { north: llNE.lat, south: llSW.lat, west: llSW.lng, east: llNE.lng };

            const project = (lat, lng) => {
                const m = latLngToMercator(lat, lng);
                return {
                    x: innerRect.x + ((m.x - mercMinX) / spanMX) * innerRect.w,
                    y: innerRect.y + ((mercMaxY - m.y) / spanMY) * innerRect.h
                };
            };

            // 3. Vẽ Bản đồ nền + Lớp phủ + Quy hoạch (an toàn CORS qua /api/tile-proxy)
            ctx.save();
            ctx.beginPath();
            ctx.rect(innerRect.x, innerRect.y, innerRect.w, innerRect.h);
            ctx.clip();

            const credits = [];
            const A = global.AppState || {};
            const drawTilePlan = (loadedPlan) => {
                if (!loadedPlan || !loadedPlan.tiles) return 0;
                let drawn = 0;
                ctx.save();
                ctx.globalAlpha = loadedPlan.alpha || 1;
                loadedPlan.tiles.forEach(t => {
                    if (!t.img) return;
                    const tlLL = _latLngFromTileCoord(t.x, t.y, loadedPlan.z);
                    const brLL = _latLngFromTileCoord(t.x + 1, t.y + 1, loadedPlan.z);
                    const p1 = project(tlLL.lat, tlLL.lng);
                    const p2 = project(brLL.lat, brLL.lng);
                    const tw = p2.x - p1.x;
                    const th = p2.y - p1.y;
                    if (!isFinite(tw) || !isFinite(th) || tw <= 0 || th <= 0) return;
                    try {
                        ctx.drawImage(t.img, p1.x - 0.5, p1.y - 0.5, tw + 1, th + 1);
                        drawn++;
                    } catch { /* bỏ qua ô lỗi */ }
                });
                ctx.restore();
                if (drawn > 0 && loadedPlan.credit) credits.push(loadedPlan.credit);
                return drawn;
            };

            const plansToLoad = [];
            if (st.export.includeBasemap && typeof global.exportMapSource === 'function') {
                const activeBase = A.activeBaseLayerId || 'google_hybrid';
                if (activeBase !== 'none') {
                    const src = global.exportMapSource(activeBase);
                    if (src) {
                        const pl = planTileLayerForBounds(src, bounds, innerRect.w, 130);
                        if (pl) plansToLoad.push(pl);
                    }
                }
            }
            if (st.export.includeOverlays && typeof global.appMapLayers !== 'undefined' && typeof global.exportMapSource === 'function') {
                const ovState = global.appMapLayers.load ? global.appMapLayers.load() : {};
                Object.keys(global.EXPORT_TILE_OVERLAYS || {}).forEach(id => {
                    if (ovState && ovState[id] && ovState[id].on) {
                        const src = global.exportMapSource(id);
                        if (src) {
                            const pl = planTileLayerForBounds(src, bounds, innerRect.w, 80);
                            if (pl) plansToLoad.push(pl);
                        }
                    }
                });
                if (global.appPlanning && global.appPlanning.state && global.appPlanning.state.enabled) {
                    const prov = global.appPlanning.getProvince && global.appPlanning.getProvince(global.appPlanning.state.provinceSlug);
                    if (prov && prov.url) {
                        const pl = planTileLayerForBounds({
                            url: prov.url,
                            fallback: prov.fallback,
                            maxZoom: prov.maxNativeZoom || 18,
                            alpha: global.appPlanning.state.opacity || 0.7,
                            credit: `Quy hoạch 2030 - ${prov.name}`
                        }, bounds, innerRect.w, 100);
                        if (pl) plansToLoad.push(pl);
                    }
                }
            }

            if (plansToLoad.length > 0) {
                const loadedAll = await Promise.all(plansToLoad.map(pl => loadTilePlanCorsSafe(pl, 8)));
                loadedAll.forEach(drawTilePlan);
            }

            // Lớp ranh giới hành chính vector (34 tỉnh / xã)
            if (st.export.includeOverlays && typeof global.drawExportVector === 'function' && global.EXPORT_VECTOR_OVERLAYS) {
                const toVn = (lat, lng) => {
                    const v = global.convertWgsToVn2k(lat, lng, A.kttVal || 105, A.scaleFactor || 0.9999);
                    return { e: v.Y, n: v.X };
                };
                const toCanvasRaw = (e, n) => {
                    const ll = global.convertVn2kToWgs(n, e, A.kttVal || 105, A.scaleFactor || 0.9999);
                    return project(ll.lat, ll.lng);
                };
                const vecBox = { latMin: bounds.south, latMax: bounds.north, lngMin: bounds.west, lngMax: bounds.east };
                if (A.is34ProvVisible && global.VIETNAM_34_PROVINCES) {
                    global.drawExportVector(ctx, global.VIETNAM_34_PROVINCES, innerRect, toCanvasRaw, toVn, vecBox, global.EXPORT_VECTOR_OVERLAYS.prov34);
                }
                if (A.isDtCommunesVisible && global.DONG_THAP_COMMUNES) {
                    global.drawExportVector(ctx, global.DONG_THAP_COMMUNES, innerRect, toCanvasRaw, toVn, vecBox, global.EXPORT_VECTOR_OVERLAYS.dongthap);
                }
            }

            // Lớp bản đồ PDF / Ảnh nắn tọa độ
            if (st.export.includePlanOverlays && global.appPlanOverlay && typeof global.appPlanOverlay.drawForExport === 'function') {
                const toCanvasRaw = (e, n) => {
                    const ll = global.convertVn2kToWgs(n, e, A.kttVal || 105, A.scaleFactor || 0.9999);
                    return project(ll.lat, ll.lng);
                };
                try { global.appPlanOverlay.drawForExport(ctx, innerRect, toCanvasRaw); } catch {}
            }

            // 4. Vẽ hình học MiniCAD (Thửa đất, Tuyến, Điểm, Nhãn)
            const cad = global.appCadTool;
            if (st.export.includeCadVectors && cad && typeof cad._getAllExportShapes === 'function') {
                const shapes = cad._getAllExportShapes().filter(s => s && s.selected !== false);
                shapes.forEach((sh, shIdx) => {
                    const pts = (sh.vertices || []).map((v, i) => {
                        const nv = cad._normalizeVertex ? cad._normalizeVertex(v, i) : v;
                        if (!nv) return null;
                        let lat = nv.lat, lng = nv.lng;
                        if ((!isFinite(lat) || !isFinite(lng)) && isFinite(nv.x) && isFinite(nv.y) && typeof global.convertVn2kToWgs === 'function') {
                            const ll = global.convertVn2kToWgs(nv.x, nv.y, A.kttVal || 105, A.scaleFactor || 0.9999);
                            lat = ll.lat; lng = ll.lng;
                        }
                        if (!isFinite(lat) || !isFinite(lng)) return null;
                        const cp = project(lat, lng);
                        return { name: nv.name || `Đ${i + 1}`, x: cp.x, y: cp.y, raw: nv };
                    }).filter(Boolean);
                    if (!pts.length) return;
                    const mode = sh.mode || 'polygon';
                    const isClosed = mode === 'polygon' && pts.length >= 3;
                    const strokeCol = sh.color || (mode === 'polyline' ? '#f59e0b' : '#0284c7');

                    if (isClosed) {
                        ctx.fillStyle = this._hexToRgba(strokeCol, 0.22);
                        ctx.beginPath();
                        ctx.moveTo(pts[0].x, pts[0].y);
                        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
                        ctx.closePath();
                        ctx.fill();
                    }
                    if (mode !== 'point' && pts.length >= 2) {
                        ctx.strokeStyle = strokeCol;
                        ctx.lineWidth = Math.max(1.5, 0.55 * pxPerMm);
                        ctx.beginPath();
                        ctx.moveTo(pts[0].x, pts[0].y);
                        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
                        if (isClosed) ctx.closePath();
                        ctx.stroke();
                    }
                    // Vẽ điểm mốc / đỉnh
                    const symSize = Math.round(3.6 * pxPerMm);
                    pts.forEach(p => {
                        const ptSym = mode === 'point' ? (sh.pointStyle || 'circle') : 'circle';
                        const ptCol = sh.pointColor || (mode === 'point' ? '#ef4444' : strokeCol);
                        drawLegendSymbolCanvas(ctx, ptSym, ptCol, ptCol, p.x - symSize / 2, p.y - symSize / 2, symSize, symSize);
                        ctx.font = `bold ${Math.round(2.4 * pxPerMm)}px ${fontCss}`;
                        ctx.lineWidth = Math.max(1.5, 0.45 * pxPerMm);
                        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
                        ctx.fillStyle = '#0f172a';
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'middle';
                        ctx.strokeText(p.name, p.x + symSize * 0.65, p.y - symSize * 0.35);
                        ctx.fillText(p.name, p.x + symSize * 0.65, p.y - symSize * 0.35);
                    });
                    // Nhãn tâm khối
                    if (isClosed) {
                        const cxP = pts.reduce((a, b) => a + b.x, 0) / pts.length;
                        const cyP = pts.reduce((a, b) => a + b.y, 0) / pts.length;
                        const label = sh.symbol || sh.name || String(shIdx + 1);
                        ctx.font = `bold ${Math.round(3.2 * pxPerMm)}px ${fontCss}`;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
                        ctx.lineWidth = Math.max(2, 0.7 * pxPerMm);
                        ctx.strokeText(label, cxP, cyP);
                        ctx.fillStyle = '#0369a1';
                        ctx.fillText(label, cxP, cyP);
                    }
                });
            }

            // 5. Vẽ Mốc tọa độ dự án (theo đúng biểu tượng & màu tùy chỉnh trong Chú giải nếu có)
            if (st.export.includeProjectMarkers && Array.isArray(A.surveyPoints)) {
                const curProj = A.currentProject || '';
                const mkLegend = st.legend.items.find(it => it.id === 'project_markers');
                const mkSym = (mkLegend && mkLegend.symbol) || 'triangle';
                const mkCol = (mkLegend && mkLegend.color) || '#dc2626';
                const sz = Math.round(4.4 * pxPerMm);
                A.surveyPoints.forEach((p, idx) => {
                    if (!p) return;
                    if (curProj && p.project && p.project !== curProj) return;
                    let lat = p.lat, lng = p.lng;
                    if ((!isFinite(lat) || !isFinite(lng)) && isFinite(p.x) && isFinite(p.y) && typeof global.convertVn2kToWgs === 'function') {
                        const ll = global.convertVn2kToWgs(p.x, p.y, A.kttVal || 105, A.scaleFactor || 0.9999);
                        lat = ll.lat; lng = ll.lng;
                    }
                    if (!isFinite(lat) || !isFinite(lng)) return;
                    const cp = project(lat, lng);
                    drawLegendSymbolCanvas(ctx, mkSym, mkCol, mkCol, cp.x - sz / 2, cp.y - sz / 2, sz, sz);
                    const lbl = p.name || `M${idx + 1}`;
                    ctx.font = `bold ${Math.round(2.5 * pxPerMm)}px ${fontCss}`;
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'middle';
                    ctx.strokeStyle = 'rgba(255,255,255,0.94)';
                    ctx.lineWidth = Math.max(2, 0.55 * pxPerMm);
                    ctx.strokeText(lbl, cp.x + sz * 0.6, cp.y - sz * 0.25);
                    ctx.fillStyle = '#0f172a';
                    ctx.fillText(lbl, cp.x + sz * 0.6, cp.y - sz * 0.25);
                });
            }

            // 6. Vẽ Lưới tọa độ bên trong innerRect (được clip gọn trong khung)
            let gridRes = null;
            if (st.grid.enabled) {
                gridRes = computeGridLines(bounds, innerRect, project, st.grid);
                ctx.save();
                ctx.strokeStyle = st.grid.color || '#334155';
                ctx.globalAlpha = st.grid.opacity || 0.55;
                ctx.lineWidth = Math.max(1, 0.22 * pxPerMm);
                if (st.grid.style === 'dashed') {
                    ctx.setLineDash([Math.round(2.2 * pxPerMm), Math.round(1.6 * pxPerMm)]);
                }
                if (st.grid.style === 'cross') {
                    const arm = Math.round(2.5 * pxPerMm);
                    gridRes.crosses.forEach(c => {
                        ctx.beginPath();
                        ctx.moveTo(c.x - arm, c.y); ctx.lineTo(c.x + arm, c.y);
                        ctx.moveTo(c.x, c.y - arm); ctx.lineTo(c.x, c.y + arm);
                        ctx.stroke();
                    });
                } else {
                    gridRes.lines.forEach(ln => {
                        ctx.beginPath();
                        ctx.moveTo(ln.x1, ln.y1);
                        ctx.lineTo(ln.x2, ln.y2);
                        ctx.stroke();
                    });
                }
                ctx.restore();
            }

            // Nguồn bản đồ ở góc dưới trong khung
            if (credits.length) {
                const crText = credits.filter((c, i) => credits.indexOf(c) === i).join(' · ');
                ctx.font = `${Math.round(1.9 * pxPerMm)}px Arial, sans-serif`;
                const tw = ctx.measureText(crText).width;
                const cx = innerRect.x + innerRect.w - tw - Math.round(2.5 * pxPerMm);
                const cy = innerRect.y + innerRect.h - Math.round(2 * pxPerMm);
                ctx.fillStyle = 'rgba(255,255,255,0.78)';
                ctx.fillRect(cx - 4, cy - Math.round(2.1 * pxPerMm), tw + 8, Math.round(2.7 * pxPerMm));
                ctx.fillStyle = '#334155';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'alphabetic';
                ctx.fillText(crText, cx, cy);
            }

            ctx.restore(); // Kết thúc clip innerRect

            // 7. Vẽ Khung viền ngoài & khung trong + Nhãn tọa độ 4 cạnh
            if (st.paper.frameBorder !== 'none') {
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = Math.max(1.5, 0.55 * pxPerMm);
                ctx.strokeRect(innerRect.x, innerRect.y, innerRect.w, innerRect.h);
                if (st.paper.frameBorder === 'double') {
                    ctx.lineWidth = Math.max(1.2, 0.4 * pxPerMm);
                    ctx.strokeRect(outerRect.x, outerRect.y, outerRect.w, outerRect.h);
                    const gap = Math.round(1.1 * pxPerMm);
                    ctx.lineWidth = Math.max(0.8, 0.18 * pxPerMm);
                    ctx.strokeRect(outerRect.x + gap, outerRect.y + gap, outerRect.w - gap * 2, outerRect.h - gap * 2);
                }
            }

            if (st.grid.enabled && st.grid.showEdgeLabels && gridRes) {
                const edges = st.grid.labelEdges || { top: true, bottom: true, left: true, right: true };
                const tickLen = Math.round(2.0 * pxPerMm);
                const lblFs = Math.round(2.3 * pxPerMm);
                ctx.save();
                ctx.strokeStyle = '#0f172a';
                ctx.fillStyle = '#0f172a';
                ctx.lineWidth = Math.max(1, 0.25 * pxPerMm);
                ctx.font = `bold ${lblFs}px ${fontCss}`;
                ctx.textAlign = 'center';

                if (edges.top) {
                    ctx.textBaseline = 'bottom';
                    gridRes.ticks.top.forEach(t => {
                        ctx.beginPath(); ctx.moveTo(t.x, innerRect.y); ctx.lineTo(t.x, innerRect.y - tickLen); ctx.stroke();
                        ctx.fillText(t.label, t.x, innerRect.y - tickLen - Math.round(1.0 * pxPerMm));
                    });
                }
                if (edges.bottom) {
                    const by = innerRect.y + innerRect.h;
                    ctx.textBaseline = 'top';
                    gridRes.ticks.bottom.forEach(t => {
                        ctx.beginPath(); ctx.moveTo(t.x, by); ctx.lineTo(t.x, by + tickLen); ctx.stroke();
                        ctx.fillText(t.label, t.x, by + tickLen + Math.round(1.0 * pxPerMm));
                    });
                }
                if (edges.left) {
                    ctx.textBaseline = 'middle';
                    gridRes.ticks.left.forEach(t => {
                        ctx.beginPath(); ctx.moveTo(innerRect.x, t.y); ctx.lineTo(innerRect.x - tickLen, t.y); ctx.stroke();
                        ctx.save();
                        ctx.translate(innerRect.x - tickLen - Math.round(2.8 * pxPerMm), t.y);
                        ctx.rotate(-Math.PI / 2);
                        ctx.fillText(t.label, 0, 0);
                        ctx.restore();
                    });
                }
                if (edges.right) {
                    const rx = innerRect.x + innerRect.w;
                    ctx.textBaseline = 'middle';
                    gridRes.ticks.right.forEach(t => {
                        ctx.beginPath(); ctx.moveTo(rx, t.y); ctx.lineTo(rx + tickLen, t.y); ctx.stroke();
                        ctx.save();
                        ctx.translate(rx + tickLen + Math.round(2.8 * pxPerMm), t.y);
                        ctx.rotate(Math.PI / 2);
                        ctx.fillText(t.label, 0, 0);
                        ctx.restore();
                    });
                }
                ctx.restore();
            }

            // 8. Khung tên & Tiêu đề (Title Block)
            if (st.titleBlock.enabled) {
                this._drawTitleBlockCanvas(ctx, st.titleBlock, outerRect, innerRect, bannerH, pxPerMm, fontCss);
            }

            // 9. Mũi tên hướng Bắc (North Arrow)
            if (st.northArrow.enabled) {
                const szMm = { sm: 13, md: 18, lg: 24 }[st.northArrow.size] || 18;
                const szPx = Math.round(szMm * pxPerMm);
                const pad = Math.round(6 * pxPerMm);
                let cx = innerRect.x + innerRect.w - pad - szPx * 0.6;
                let cy = innerRect.y + pad + szPx * 0.6;
                if (st.northArrow.position === 'top-left') cx = innerRect.x + pad + szPx * 0.6;
                if (st.northArrow.position === 'bottom-left') { cx = innerRect.x + pad + szPx * 0.6; cy = innerRect.y + innerRect.h - pad - szPx * 0.6; }
                if (st.northArrow.position === 'bottom-right') { cy = innerRect.y + innerRect.h - pad - szPx * 0.6; }
                // Tránh trùng tiêu đề góc nếu đặt cùng góc
                if (st.titleBlock.enabled && st.titleBlock.position === st.northArrow.position) {
                    cy += Math.round(32 * pxPerMm);
                }
                drawNorthArrowCanvas(ctx, st.northArrow.style, cx, cy, szPx);
            }

            // 10. Thước tỷ lệ đen-trắng (Scale Bar)
            if (st.scaleBar.enabled) {
                const midLat = (bounds.north + bounds.south) / 2;
                const realGroundWidthM = spanMX * Math.cos(midLat * Math.PI / 180);
                const metersPerPx = realGroundWidthM / innerRect.w;
                const sb = computeScaleBarMetrics(metersPerPx, Math.round(58 * pxPerMm), st.scaleBar.segments, pxPerMm);
                this._drawScaleBarCanvas(ctx, st.scaleBar, sb, innerRect, pxPerMm, fontCss);
            }

            // 11. Bảng chú thích động + Bảng tọa độ X, Y
            if (st.legend.enabled) {
                this._drawLegendAndCoordCanvas(ctx, st, innerRect, pxPerMm, fontCss);
            }

            return { canvas, width: W, height: H, paper, dpi: Math.round(pxPerMm * 25.4) };
        },

        _drawTitleBlockCanvas(ctx, tb, outerRect, innerRect, bannerH, pxPerMm, fontCss) {
            const metaParts = [tb.location, tb.showTechBox ? tb.techSpecs : '', tb.organization, tb.surveyor ? `Người lập: ${tb.surveyor}` : '', tb.date ? `Ngày: ${tb.date}` : ''].filter(Boolean);
            const titleText = String(tb.title || 'SƠ ĐỒ VỊ TRÍ CÔNG TRÌNH').toUpperCase();
            const mainFs = Math.round((tb.fontSize / 2.6) * pxPerMm);
            const subFs = Math.round(3.1 * pxPerMm);
            const metaFs = Math.round(2.4 * pxPerMm);

            ctx.save();
            if (tb.position === 'top-banner') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(outerRect.x + Math.round(1.5 * pxPerMm), outerRect.y + Math.round(1.5 * pxPerMm), outerRect.w - Math.round(3 * pxPerMm), bannerH - Math.round(1.5 * pxPerMm));
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = Math.max(1, 0.35 * pxPerMm);
                ctx.beginPath();
                ctx.moveTo(outerRect.x, outerRect.y + bannerH);
                ctx.lineTo(outerRect.x + outerRect.w, outerRect.y + bannerH);
                ctx.stroke();

                const cx = outerRect.x + outerRect.w / 2;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#0f172a';
                ctx.font = `bold ${mainFs}px ${fontCss}`;
                ctx.fillText(titleText, cx, outerRect.y + bannerH * 0.34, outerRect.w - Math.round(14 * pxPerMm));
                if (tb.subtitle) {
                    ctx.fillStyle = '#334155';
                    ctx.font = `italic ${subFs}px ${fontCss}`;
                    ctx.fillText(tb.subtitle, cx, outerRect.y + bannerH * 0.62, outerRect.w - Math.round(14 * pxPerMm));
                }
                if (metaParts.length) {
                    ctx.fillStyle = '#475569';
                    ctx.font = `${metaFs}px ${fontCss}`;
                    ctx.fillText(metaParts.join('  •  '), cx, outerRect.y + bannerH * 0.84, outerRect.w - Math.round(14 * pxPerMm));
                }
            } else {
                const pad = Math.round(4.5 * pxPerMm);
                const boxW = Math.min(Math.round(innerRect.w * 0.44), Math.round(132 * pxPerMm));
                const boxH = Math.round((tb.subtitle ? 22 : 16) * pxPerMm) + (metaParts.length ? Math.round(6 * pxPerMm) : 0);
                let bx = innerRect.x + pad;
                if (tb.position === 'top-right') bx = innerRect.x + innerRect.w - pad - boxW;
                if (tb.position === 'top-center') bx = innerRect.x + (innerRect.w - boxW) / 2;
                const by = innerRect.y + pad;

                ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = Math.max(1.2, 0.35 * pxPerMm);
                ctx.fillRect(bx, by, boxW, boxH);
                ctx.strokeRect(bx, by, boxW, boxH);

                const cx = bx + boxW / 2;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#0f172a';
                ctx.font = `bold ${Math.round(mainFs * 0.86)}px ${fontCss}`;
                ctx.fillText(titleText, cx, by + Math.round(6.5 * pxPerMm), boxW - Math.round(6 * pxPerMm));
                let curY = by + Math.round(12.5 * pxPerMm);
                if (tb.subtitle) {
                    ctx.fillStyle = '#334155';
                    ctx.font = `italic ${Math.round(subFs * 0.9)}px ${fontCss}`;
                    ctx.fillText(tb.subtitle, cx, curY, boxW - Math.round(6 * pxPerMm));
                    curY += Math.round(5.5 * pxPerMm);
                }
                if (metaParts.length) {
                    ctx.fillStyle = '#475569';
                    ctx.font = `${Math.round(metaFs * 0.9)}px ${fontCss}`;
                    ctx.fillText(metaParts.join(' • '), cx, curY, boxW - Math.round(6 * pxPerMm));
                }
            }
            ctx.restore();
        },

        _drawScaleBarCanvas(ctx, sbCfg, sb, innerRect, pxPerMm, fontCss) {
            const pad = Math.round(5 * pxPerMm);
            const boxPad = Math.round(3.5 * pxPerMm);
            const barH = Math.round(2.4 * pxPerMm);
            const ratioH = sbCfg.showNumericRatio ? Math.round(4.5 * pxPerMm) : 0;
            const lblH = Math.round(3.6 * pxPerMm);
            const boxW = sb.totalPx + boxPad * 2 + Math.round(14 * pxPerMm);
            const boxH = boxPad * 2 + ratioH + lblH + barH;

            let bx = innerRect.x + pad;
            if (sbCfg.position === 'bottom-center') bx = innerRect.x + (innerRect.w - boxW) / 2;
            if (sbCfg.position === 'bottom-right') bx = innerRect.x + innerRect.w - pad - boxW;
            const by = innerRect.y + innerRect.h - pad - boxH;

            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.93)';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(1, 0.25 * pxPerMm);
            ctx.fillRect(bx, by, boxW, boxH);
            ctx.strokeRect(bx, by, boxW, boxH);

            const startX = bx + boxPad + Math.round(4 * pxPerMm);
            let curY = by + boxPad;

            if (sbCfg.showNumericRatio) {
                ctx.fillStyle = '#0f172a';
                ctx.font = `bold ${Math.round(2.8 * pxPerMm)}px ${fontCss}`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillText(`Tỷ lệ ${sb.ratioText}`, bx + boxW / 2, curY);
                curY += ratioH;
            }

            ctx.fillStyle = '#0f172a';
            ctx.font = `bold ${Math.round(2.2 * pxPerMm)}px ${fontCss}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            for (let i = 0; i <= sb.segments; i++) {
                const tx = startX + i * sb.segmentPx;
                const txt = sb.labels[i] + (i === sb.segments ? ` ${sb.unit}` : '');
                ctx.fillText(txt, tx, curY + lblH - Math.round(0.6 * pxPerMm));
            }
            curY += lblH;

            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(1, 0.25 * pxPerMm);
            for (let i = 0; i < sb.segments; i++) {
                ctx.fillStyle = (i % 2 === 0) ? '#0f172a' : '#ffffff';
                ctx.fillRect(startX + i * sb.segmentPx, curY, sb.segmentPx, barH);
                ctx.strokeRect(startX + i * sb.segmentPx, curY, sb.segmentPx, barH);
            }
            ctx.restore();
        },

        _drawLegendAndCoordCanvas(ctx, st, innerRect, pxPerMm, fontCss) {
            const lg = st.legend;
            const visItems = (lg.items || []).filter(it => it && it.visible);
            const hasCoord = !!(lg.coordTable && lg.coordTable.enabled);
            const ctCfg = { crs: hasCoord ? lg.coordTable.crs : 'VN2000', ktt: st.grid.ktt, zone: st.grid.zone };
            const ptData = hasCoord ? collectImportantPoints(ctCfg, lg.coordTable.maxRows) : { rows: [], totalCount: 0, truncated: false };
            const showCoordRows = hasCoord && ptData.rows.length > 0;
            if (!visItems.length && !showCoordRows) return;

            const pad = Math.round(5 * pxPerMm);
            const boxPad = Math.round(3.5 * pxPerMm);
            const headerH = Math.round(6.2 * pxPerMm);
            const itemH = Math.round(5.4 * pxPerMm);
            const coordHeadH = showCoordRows ? Math.round(10.5 * pxPerMm) : 0;
            const coordRowH = Math.round(4.4 * pxPerMm);
            const moreH = (showCoordRows && ptData.truncated) ? Math.round(4.2 * pxPerMm) : 0;

            const boxW = Math.min(Math.round(innerRect.w * 0.34), Math.round(showCoordRows ? 82 * pxPerMm : 64 * pxPerMm));
            const maxBoxH = Math.round(innerRect.h * 0.72);
            const legendPartH = headerH + visItems.length * itemH + boxPad;
            const availCoordH = Math.max(0, maxBoxH - legendPartH - boxPad - coordHeadH - moreH);
            const fittedRows = showCoordRows ? ptData.rows.slice(0, Math.max(1, Math.floor(availCoordH / coordRowH))) : [];
            const boxH = boxPad + headerH + visItems.length * itemH
                + (fittedRows.length ? (Math.round(2.5 * pxPerMm) + coordHeadH + fittedRows.length * coordRowH + (ptData.totalCount > fittedRows.length ? Math.round(4.2 * pxPerMm) : 0)) : 0)
                + boxPad;

            let bx = innerRect.x + innerRect.w - pad - boxW;
            let by = innerRect.y + innerRect.h - pad - boxH;
            if (lg.position === 'bottom-left') bx = innerRect.x + pad;
            if (lg.position === 'top-right') by = innerRect.y + pad;
            if (lg.position === 'top-left') { bx = innerRect.x + pad; by = innerRect.y + pad; }

            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(1.2, 0.35 * pxPerMm);
            ctx.fillRect(bx, by, boxW, boxH);
            ctx.strokeRect(bx, by, boxW, boxH);

            // Header Chú giải
            ctx.fillStyle = '#f1f5f9';
            ctx.fillRect(bx, by, boxW, headerH);
            ctx.strokeRect(bx, by, boxW, headerH);
            ctx.fillStyle = '#0f172a';
            ctx.font = `bold ${Math.round(3.0 * pxPerMm)}px ${fontCss}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(lg.title || 'CHÚ GIẢI').toUpperCase(), bx + boxW / 2, by + headerH / 2);

            // Danh sách ký hiệu
            let curY = by + headerH + Math.round(1.5 * pxPerMm);
            const symW = Math.round(7.5 * pxPerMm);
            const symH = Math.round(4.4 * pxPerMm);
            ctx.font = `${Math.round(2.5 * pxPerMm)}px ${fontCss}`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            visItems.forEach(it => {
                drawLegendSymbolCanvas(ctx, it.symbol, it.color, it.fillColor, bx + boxPad, curY + (itemH - symH) / 2, symW, symH);
                ctx.fillStyle = '#0f172a';
                ctx.fillText(it.label, bx + boxPad + symW + Math.round(2.5 * pxPerMm), curY + itemH / 2, boxW - boxPad * 2 - symW - Math.round(3 * pxPerMm));
                curY += itemH;
            });

            // Bảng tọa độ chi tiết ngay dưới chú giải
            if (fittedRows.length > 0) {
                curY += Math.round(2.0 * pxPerMm);
                const tX = bx + boxPad;
                const tW = boxW - boxPad * 2;
                ctx.fillStyle = '#e2e8f0';
                ctx.fillRect(tX, curY, tW, Math.round(5.0 * pxPerMm));
                ctx.strokeStyle = '#334155';
                ctx.lineWidth = Math.max(0.8, 0.2 * pxPerMm);
                ctx.strokeRect(tX, curY, tW, Math.round(5.0 * pxPerMm));
                ctx.fillStyle = '#0f172a';
                ctx.font = `bold ${Math.round(2.3 * pxPerMm)}px ${fontCss}`;
                ctx.textAlign = 'center';
                ctx.fillText(String(lg.coordTable.title || 'BẢNG TỌA ĐỘ').toUpperCase(), tX + tW / 2, curY + Math.round(2.6 * pxPerMm), tW - 4);
                curY += Math.round(5.0 * pxPerMm);

                const isWgs = ctCfg.crs === 'WGS84';
                const cols = [tW * 0.14, tW * 0.24, tW * 0.31, tW * 0.31];
                const drawRow = (vals, isHead, bg) => {
                    ctx.fillStyle = bg;
                    ctx.fillRect(tX, curY, tW, coordRowH);
                    ctx.strokeStyle = '#64748b';
                    ctx.strokeRect(tX, curY, tW, coordRowH);
                    let cx = tX;
                    ctx.fillStyle = '#0f172a';
                    ctx.font = `${isHead ? 'bold ' : ''}${Math.round(2.0 * pxPerMm)}px ${fontCss}`;
                    vals.forEach((v, i) => {
                        if (i > 0) {
                            ctx.beginPath(); ctx.moveTo(cx, curY); ctx.lineTo(cx, curY + coordRowH); ctx.stroke();
                        }
                        ctx.textAlign = i >= 2 ? 'right' : 'center';
                        const tx = i >= 2 ? (cx + cols[i] - Math.round(1 * pxPerMm)) : (cx + cols[i] / 2);
                        ctx.fillText(String(v), tx, curY + coordRowH / 2, cols[i] - Math.round(1.5 * pxPerMm));
                        cx += cols[i];
                    });
                    curY += coordRowH;
                };
                drawRow(['TT', 'Điểm', isWgs ? 'Vĩ độ' : 'X (Bắc)', isWgs ? 'Kinh độ' : 'Y (Đông)'], true, '#f8fafc');
                fittedRows.forEach((r, idx) => {
                    drawRow([
                        r.stt,
                        r.name,
                        isWgs ? r.x.toFixed(6) : r.x.toFixed(3),
                        isWgs ? r.y.toFixed(6) : r.y.toFixed(3)
                    ], false, idx % 2 === 1 ? '#f8fafc' : '#ffffff');
                });
                if (ptData.totalCount > fittedRows.length) {
                    ctx.fillStyle = '#475569';
                    ctx.font = `italic ${Math.round(1.9 * pxPerMm)}px ${fontCss}`;
                    ctx.textAlign = 'center';
                    ctx.fillText(`… còn ${ptData.totalCount - fittedRows.length} điểm nữa`, tX + tW / 2, curY + Math.round(2.2 * pxPerMm));
                }
            }
            ctx.restore();
        },

        _exportBaseFilename(paper) {
            const proj = (global.AppState && global.AppState.currentProject)
                ? String(global.AppState.currentProject).replace(/\.[^/.]+$/, '').replace(/[^\w\-À-ỹ]+/g, '_')
                : 'BanDo_MiniCAD';
            return `${proj}_Layout_${paper.size}_${paper.orientation === 'portrait' ? 'Doc' : 'Ngang'}`;
        },

        async exportPng(opts = {}) {
            if (this._exportBusy) {
                if (typeof global.showToast === 'function') global.showToast('⏳ Đang kết xuất bản đồ, vui lòng chờ...');
                return null;
            }
            this._exportBusy = true;
            const st = this.loadState();
            const paper = getPaperDimensionsMm(st.paper);
            if (!opts.silent && typeof global.showToast === 'function') {
                global.showToast(`⏳ Đang kết xuất ảnh PNG ${st.paper.dpi} DPI (${paper.size})...`);
            }
            try {
                const res = await this.renderExportCanvas(st);
                if (opts.returnDataUrl) {
                    this._exportBusy = false;
                    return { dataUrl: res.canvas.toDataURL('image/png'), width: res.width, height: res.height, dpi: res.dpi };
                }
                const blob = await new Promise(resolve => res.canvas.toBlob(resolve, 'image/png'));
                const fileName = `${this._exportBaseFilename(res.paper)}_${res.dpi}DPI.png`;
                if (blob && !opts.noDownload) {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 4000);
                }
                if (!opts.silent && typeof global.showToast === 'function') {
                    global.showToast(`✓ Đã xuất ảnh ${fileName} (${res.width}×${res.height} px • ${res.dpi} DPI)`);
                }
                this._exportBusy = false;
                return { blob, fileName, width: res.width, height: res.height, dpi: res.dpi };
            } catch (err) {
                this._exportBusy = false;
                console.error('[MapLayout PNG Error]', err);
                if (typeof global.showToast === 'function') {
                    global.showToast('⚠️ Lỗi xuất PNG: ' + (err && err.message ? err.message : err), true);
                }
                return null;
            }
        },

        async exportPdf(opts = {}) {
            if (this._exportBusy) {
                if (typeof global.showToast === 'function') global.showToast('⏳ Đang kết xuất bản đồ, vui lòng chờ...');
                return null;
            }
            if (typeof global.needLib === 'function' && global.needLib('jspdf', () => this.exportPdf(opts))) {
                return null;
            }
            this._exportBusy = true;
            const st = this.loadState();
            const paper = getPaperDimensionsMm(st.paper);
            if (!opts.silent && typeof global.showToast === 'function') {
                global.showToast(`⏳ Đang kết xuất PDF khổ ${paper.size} (${paper.orientation === 'portrait' ? 'Dọc' : 'Ngang'})...`);
            }
            try {
                const res = await this.renderExportCanvas(st);
                const jsPDF = (typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF) ? window.jspdf.jsPDF : null;
                if (!jsPDF) throw new Error('Chưa tải xong thư viện jsPDF');
                const doc = new jsPDF({
                    orientation: res.paper.orientation,
                    unit: 'mm',
                    format: [res.paper.w, res.paper.h],
                    compress: true
                });
                const imgData = res.canvas.toDataURL('image/png');
                doc.addImage(imgData, 'PNG', 0, 0, res.paper.w, res.paper.h, undefined, 'FAST');
                const fileName = `${this._exportBaseFilename(res.paper)}.pdf`;
                if (opts.returnBlob) {
                    const blob = doc.output('blob');
                    this._exportBusy = false;
                    return { blob, fileName, width: res.width, height: res.height };
                }
                if (!opts.noDownload) doc.save(fileName);
                if (!opts.silent && typeof global.showToast === 'function') {
                    global.showToast(`✓ Đã xuất PDF chuẩn GIS: ${fileName} (${res.paper.w}×${res.paper.h}mm)`);
                }
                this._exportBusy = false;
                return { fileName, width: res.width, height: res.height };
            } catch (err) {
                this._exportBusy = false;
                console.error('[MapLayout PDF Error]', err);
                if (typeof global.showToast === 'function') {
                    global.showToast('⚠️ Lỗi xuất PDF: ' + (err && err.message ? err.message : err), true);
                }
                return null;
            }
        },

        async printLayout() {
            const out = await this.exportPng({ returnDataUrl: true, silent: true });
            if (!out || !out.dataUrl) return;
            const paper = getPaperDimensionsMm(this.loadState().paper);
            const win = window.open('', '_blank', 'width=1024,height=768');
            if (!win) {
                if (typeof global.showToast === 'function') {
                    global.showToast('⚠️ Trình duyệt chặn cửa sổ in — vui lòng dùng nút Xuất PDF để in.', true);
                }
                return;
            }
            win.document.write(`<!DOCTYPE html><html><head><title>In bản đồ GIS</title>
                <style>
                    @page { size: ${paper.size} ${paper.orientation}; margin: 0; }
                    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #fff; display: flex; align-items: center; justify-content: center; }
                    img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
                </style></head><body>
                <img src="${out.dataUrl}" onload="setTimeout(function(){ window.print(); }, 200);"/>
            </body></html>`);
            win.document.close();
        }
    };

    return appMapLayout;
});
