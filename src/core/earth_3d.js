/**
 * VN2000 Earth Studio (src/core/earth_3d.js) — v2.8.66
 * Động cơ Địa cầu & Địa hình 3D chuẩn Google Earth Pro cho phân hệ Bản đồ Dự án:
 *  1. Địa cầu 3D & Địa hình DEM thật (MapLibre GL JS v5 Globe + AWS Terrarium DEM + Nghiêng/Xoay 360° + La bàn 3D)
 *  2. Ảnh vệ tinh lịch sử theo năm 2014–2026 (Esri World Imagery Wayback — chạy đồng bộ cả 2D và 3D)
 *  3. Thanh tìm kiếm toàn năng kiểu Google Earth (VN-2000 X/Y, WGS-84 thập phân & DMS, mốc dự án, 34 tỉnh/xã offline & địa danh online)
 *  4. Thanh thông số trực tiếp chân trang (VN-2000 X/Y, WGS-84, cao độ mặt đất DEM thật & độ cao góc nhìn Eye Alt)
 *  5. Chế độ bay xoay 360° quanh dự án (3D Orbit Tour)
 *
 * Nguyên tắc cách ly giao diện (AGENTS.md §2):
 *  - Chỉ kích hoạt trong Bản đồ Dự án (`AppState.mapMode === 'project'`).
 *  - Tự động tắt sạch khi chuyển sang MiniCAD, Bản đồ Chuyển đổi hoặc màn hình khác.
 */
(function (globalScope) {
    'use strict';

    const MAPLIBRE_JS_URLS = [
        'https://unpkg.com/maplibre-gl@5.1.0/dist/maplibre-gl.js',
        'https://cdn.jsdelivr.net/npm/maplibre-gl@5.1.0/dist/maplibre-gl.js'
    ];
    const MAPLIBRE_CSS_URLS = [
        'https://unpkg.com/maplibre-gl@5.1.0/dist/maplibre-gl.css',
        'https://cdn.jsdelivr.net/npm/maplibre-gl@5.1.0/dist/maplibre-gl.css'
    ];
    const TERRARIUM_TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
    const WAYBACK_CONFIG_URL = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';

    // Bộ mốc Ảnh vệ tinh lịch sử Esri World Imagery Wayback (2014 → 2026) đã kiểm chứng
    const DEFAULT_WAYBACK_RELEASES = [
        { id: 10,    date: '2014-02-20', year: 2014, label: '02/2014' },
        { id: 522,   date: '2015-05-06', year: 2015, label: '05/2015' },
        { id: 1034,  date: '2016-06-29', year: 2016, label: '06/2016' },
        { id: 3515,  date: '2017-07-12', year: 2017, label: '07/2017' },
        { id: 7110,  date: '2018-06-20', year: 2018, label: '06/2018' },
        { id: 11135, date: '2019-06-26', year: 2019, label: '06/2019' },
        { id: 16453, date: '2020-07-15', year: 2020, label: '07/2020' },
        { id: 23001, date: '2021-06-30', year: 2021, label: '06/2021' },
        { id: 31144, date: '2022-06-29', year: 2022, label: '06/2022' },
        { id: 41468, date: '2023-07-19', year: 2023, label: '07/2023' },
        { id: 53650, date: '2024-06-27', year: 2024, label: '06/2024' },
        { id: 64598, date: '2025-02-27', year: 2025, label: '02/2025' },
        { id: 64776, date: '2025-11-12', year: 2025, label: '11/2025' }
    ];

    const BASEMAP_3D_DEFS = {
        google_hybrid: {
            name: 'Vệ tinh Google',
            tiles: [
                'https://mt0.google.com/vt/lyrs=y&hl=vi&x={x}&y={y}&z={z}',
                'https://mt1.google.com/vt/lyrs=y&hl=vi&x={x}&y={y}&z={z}',
                'https://mt2.google.com/vt/lyrs=y&hl=vi&x={x}&y={y}&z={z}',
                'https://mt3.google.com/vt/lyrs=y&hl=vi&x={x}&y={y}&z={z}'
            ],
            maxzoom: 20
        },
        esri_satellite: {
            name: 'Vệ tinh Esri',
            tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
            maxzoom: 19
        },
        google_streets: {
            name: 'Đường phố Google',
            tiles: [
                'https://mt0.google.com/vt/lyrs=m&hl=vi&x={x}&y={y}&z={z}',
                'https://mt1.google.com/vt/lyrs=m&hl=vi&x={x}&y={y}&z={z}'
            ],
            maxzoom: 20
        },
        opentopomap: {
            name: 'Địa hình Topo',
            tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
            maxzoom: 17
        }
    };

    // ============================== PURE MATH & PARSING HELPERS ==============================

    const WAYBACK_STEP_OPTIONS = [
        { id: '1m',  label: '1 tháng', months: 1 },
        { id: '3m',  label: '3 tháng (Quý)', months: 3 },
        { id: '6m',  label: '6 tháng', months: 6 },
        { id: '1y',  label: '1 năm', months: 12 },
        { id: '2y',  label: '2 năm', months: 24 },
        { id: '3y',  label: '3 năm', months: 36 },
        { id: 'all', label: 'Tất cả mốc có ảnh', months: 0 }
    ];

    function buildWaybackTileUrl(releaseId) {
        const id = Number(releaseId) || DEFAULT_WAYBACK_RELEASES[DEFAULT_WAYBACK_RELEASES.length - 1].id;
        return `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${id}/{z}/{y}/{x}`;
    }

    function buildWaybackTilemapUrl(releaseId, z, y, x) {
        const id = Number(releaseId) || DEFAULT_WAYBACK_RELEASES[DEFAULT_WAYBACK_RELEASES.length - 1].id;
        return `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap/${id}/${z}/${y}/${x}`;
    }

    function latLngToTileXY(lat, lng, zoom) {
        const z = Math.max(0, Math.min(18, Math.round(Number(zoom) || 14)));
        const n = Math.pow(2, z);
        const clampedLat = Math.max(-85.0511, Math.min(85.0511, Number(lat) || 10.7769));
        const rad = clampedLat * Math.PI / 180;
        const x = Math.max(0, Math.min(n - 1, Math.floor(((Number(lng) || 106.7009) + 180) / 360 * n)));
        const y = Math.max(0, Math.min(n - 1, Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n)));
        return { z, x, y };
    }

    function _parseReleaseMonthIndex(dateStr) {
        const m = String(dateStr || '').match(/^(\d{4})-(\d{2})/);
        if (!m) return null;
        const year = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        return { year, month, ym: year * 12 + (month - 1) };
    }

    /**
     * Xây dựng danh sách mốc thời gian hiển thị theo bước tùy chọn ('1m', '3m', '6m', '1y', '2y', '3y', 'all').
     * Giai đoạn nào không có đợt phát hành ảnh trong danh mục sẽ được gắn cờ `hasData: false` kèm `fallbackRelease`
     * để giao diện hiển thị cảnh báo rõ ràng, chống nhầm lẫn mốc thời gian.
     */
    function buildWaybackTimelineSlots(allReleases, stepKey = '1y', opts = {}) {
        const seen = new Map();
        (Array.isArray(allReleases) && allReleases.length ? allReleases : DEFAULT_WAYBACK_RELEASES).forEach(r => {
            if (!r || !r.id || !r.date) return;
            const parsed = _parseReleaseMonthIndex(r.date);
            if (!parsed) return;
            seen.set(Number(r.id), {
                id: Number(r.id),
                date: String(r.date),
                year: parsed.year,
                month: parsed.month,
                ym: parsed.ym,
                label: r.label || `${String(parsed.month).padStart(2, '0')}/${parsed.year}`
            });
        });
        const sorted = Array.from(seen.values()).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
        if (!sorted.length) return [];

        const stepDef = WAYBACK_STEP_OPTIONS.find(s => s.id === stepKey) || WAYBACK_STEP_OPTIONS.find(s => s.id === '1y');
        if (stepDef.id === 'all' || !stepDef.months) {
            return sorted.map(r => ({
                id: r.id,
                date: r.date,
                year: r.year,
                month: r.month,
                label: r.label,
                periodLabel: r.label,
                hasData: true,
                release: r,
                fallbackRelease: r,
                reason: 'available'
            }));
        }

        const stepMonths = stepDef.months;
        const minYear = sorted[0].year;
        const maxReleaseYear = sorted[sorted.length - 1].year;
        const currentYear = Number(opts.endYear) || Math.max(maxReleaseYear, 2026);

        let startYm, endYm;
        if (stepMonths === 1) {
            startYm = sorted[0].ym;
            endYm = Math.max(sorted[sorted.length - 1].ym, currentYear * 12 + (opts.endMonth ? Number(opts.endMonth) - 1 : 0));
        } else if (stepMonths === 3) {
            startYm = minYear * 12;
            endYm = currentYear * 12 + 9;
        } else if (stepMonths === 6) {
            startYm = minYear * 12;
            endYm = currentYear * 12 + 6;
        } else {
            startYm = minYear * 12;
            endYm = currentYear * 12;
        }

        const slots = [];
        for (let ym = startYm; ym <= endYm; ym += stepMonths) {
            const pYear = Math.floor(ym / 12);
            const pMonth = (ym % 12) + 1;
            const spanEndYm = ym + stepMonths - 1;
            const endYear = Math.floor(spanEndYm / 12);

            let periodLabel = '';
            if (stepMonths === 1) {
                periodLabel = `${String(pMonth).padStart(2, '0')}/${pYear}`;
            } else if (stepMonths === 3) {
                const q = Math.floor((pMonth - 1) / 3) + 1;
                periodLabel = `Q${q}/${pYear}`;
            } else if (stepMonths === 6) {
                const half = pMonth <= 6 ? '6T đầu' : '6T cuối';
                periodLabel = `${half} ${pYear}`;
            } else if (stepMonths === 12) {
                periodLabel = `Năm ${pYear}`;
            } else {
                periodLabel = `${pYear}–${endYear}`;
            }

            // Tìm các đợt phát hành nằm trong khoảng [ym, spanEndYm]
            const inPeriod = sorted.filter(r => r.ym >= ym && r.ym <= spanEndYm);
            if (inPeriod.length > 0) {
                const pick = inPeriod[inPeriod.length - 1]; // ưu tiên đợt mới nhất trong giai đoạn
                slots.push({
                    id: pick.id,
                    date: pick.date,
                    year: pick.year,
                    month: pick.month,
                    label: pick.label,
                    periodLabel,
                    hasData: true,
                    release: pick,
                    fallbackRelease: pick,
                    reason: 'available'
                });
            } else {
                // Không có đợt phát hành nào trong giai đoạn này → tìm ảnh gần nhất trước đó để tham chiếu rõ ràng
                let prevRel = null;
                for (let i = sorted.length - 1; i >= 0; i--) {
                    if (sorted[i].ym < ym) { prevRel = sorted[i]; break; }
                }
                const nextRel = sorted.find(r => r.ym > spanEndYm) || null;
                const fallback = prevRel || nextRel;
                const padM = String(pMonth).padStart(2, '0');
                slots.push({
                    id: null,
                    date: `${pYear}-${padM}-01`,
                    year: pYear,
                    month: pMonth,
                    label: periodLabel,
                    periodLabel,
                    hasData: false,
                    release: null,
                    fallbackRelease: fallback,
                    reason: 'no_release'
                });
            }
        }
        return slots;
    }

    /**
     * Đánh giá trạng thái sẵn có của ảnh vệ tinh tại vị trí hiện tại dựa vào slot thời gian & phản hồi Esri tilemap.
     */
    function evaluateWaybackTilemapResponse(slot, tilemapData, catalogById) {
        if (!slot) {
            return { state: 'no_tile', title: 'Chưa có dữ liệu', message: 'Chưa có mốc ảnh vệ tinh lịch sử được chọn.' };
        }
        if (!slot.hasData || !slot.release) {
            const fb = slot.fallbackRelease;
            const fbText = fb ? `đang giữ ảnh gần nhất từ ${fb.label} (${fb.date})` : 'chưa có ảnh thay thế';
            return {
                state: 'no_release',
                actualRelease: fb || null,
                message: `Giai đoạn ${slot.periodLabel} chưa có đợt phát hành ảnh vệ tinh mới — ${fbText} (không phải ảnh chụp của ${slot.periodLabel}).`
            };
        }
        if (tilemapData && Array.isArray(tilemapData.data) && Number(tilemapData.data[0]) === 0) {
            return {
                state: 'no_tile',
                actualRelease: null,
                message: `Giai đoạn ${slot.periodLabel} (${slot.date}) chưa có ảnh vệ tinh tại vị trí hoặc mức phóng đại hiện tại. Hãy thu nhỏ bản đồ hoặc chọn mốc khác.`
            };
        }
        if (tilemapData && Array.isArray(tilemapData.select) && tilemapData.select.length > 0) {
            const actualId = Number(tilemapData.select[0]);
            if (actualId && actualId !== Number(slot.release.id)) {
                const actualRel = (catalogById && catalogById.get) ? catalogById.get(actualId) : null;
                const actualDesc = actualRel ? `${actualRel.label} (${actualRel.date})` : `mốc cũ hơn (#${actualId})`;
                return {
                    state: 'reused_older',
                    actualRelease: actualRel || null,
                    message: `Khu vực đang xem chưa có ảnh chụp mới ở giai đoạn ${slot.periodLabel} — Esri đang hiển thị lại ảnh từ ${actualDesc} (tránh nhầm mốc thời gian).`
                };
            }
        }
        return {
            state: 'available',
            actualRelease: slot.release,
            message: `Có ảnh vệ tinh giai đoạn ${slot.periodLabel} • Phát hành: ${slot.release.date}`
        };
    }

    /** Giải mã cao độ (mét) từ điểm ảnh RGB chuẩn Mapzen/AWS Terrarium */
    function decodeTerrariumRgb(r, g, b) {
        return (Number(r) * 256 + Number(g) + Number(b) / 256) - 32768;
    }

    /** Tính độ cao góc nhìn camera (Eye Altitude, mét) theo vĩ độ, zoom và góc nghiêng */
    function computeEyeAltitude(lat, zoom, pitchDeg = 0) {
        const latRad = Math.max(-85, Math.min(85, Number(lat) || 10.77)) * Math.PI / 180;
        const z = Math.max(0, Math.min(24, Number(zoom) || 12));
        const metersPerPixel = (156543.03392 * Math.cos(latRad)) / Math.pow(2, z);
        // Với góc nhìn dọc ~45° và chiều cao khung chuẩn ~750px
        const verticalSpanMeters = metersPerPixel * 750;
        const pitchRad = Math.max(0, Math.min(82, Number(pitchDeg) || 0)) * Math.PI / 180;
        const eyeAlt = (verticalSpanMeters * 0.85) * Math.max(0.22, Math.cos(pitchRad * 0.72));
        return Math.max(12, eyeAlt);
    }

    function formatEyeAltitude(meters) {
        const m = Number(meters);
        if (!isFinite(m) || m <= 0) return '--';
        if (m >= 100000) return `${Math.round(m / 1000).toLocaleString('vi-VN')} km`;
        if (m >= 1000) return `${(m / 1000).toFixed(2).replace('.', ',')} km`;
        return `${Math.round(m)} m`;
    }

    function normalizeVi(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .toLowerCase()
            .trim();
    }

    function parseDmsPart(token) {
        const m = String(token || '').trim().match(/^(-?\d+(?:\.\d+)?)\s*[°d]\s*(\d+(?:\.\d+)?)?\s*['’m]?\s*(\d+(?:\.\d+)?)?\s*["”s]?\s*([NSEW])?$/i);
        if (!m) return null;
        const deg = parseFloat(m[1]);
        const min = m[2] ? parseFloat(m[2]) : 0;
        const sec = m[3] ? parseFloat(m[3]) : 0;
        const hemi = (m[4] || '').toUpperCase();
        if (!isFinite(deg) || !isFinite(min) || !isFinite(sec)) return null;
        const sign = (deg < 0 || hemi === 'S' || hemi === 'W') ? -1 : 1;
        return sign * (Math.abs(deg) + min / 60 + sec / 3600);
    }

    /**
     * Phân tích chuỗi tìm kiếm kiểu Google Earth:
     *  - VN-2000 X, Y (VD: "1191997.82 603862.71" hoặc "X=1191997.82, Y=603862.71")
     *  - WGS-84 thập phân (VD: "10.7769, 106.7009")
     *  - WGS-84 DMS (VD: "10°46'36.8\"N 106°42'03.2\"E")
     *  - Ngược lại trả về { type: 'text', query } để lọc mốc/địa giới/Nominatim
     */
    function parseSearchInput(raw, opts = {}) {
        const q = String(raw || '').trim();
        if (!q) return null;

        // 1. DMS pair: 10°46'36.8"N 106°42'03.2"E
        const dmsMatches = q.match(/-?\d+(?:\.\d+)?\s*[°d]\s*\d*(?:\.\d+)?\s*['’m]?\s*\d*(?:\.\d+)?\s*["”s]?\s*[NSEW]?/gi);
        if (dmsMatches && dmsMatches.length >= 2) {
            const a = parseDmsPart(dmsMatches[0]);
            const b = parseDmsPart(dmsMatches[1]);
            if (isFinite(a) && isFinite(b)) {
                const lat = (Math.abs(a) <= 90 && Math.abs(b) > 25) ? a : b;
                const lng = lat === a ? b : a;
                if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                    return { type: 'wgs84', lat, lng, label: `${lat.toFixed(6)}, ${lng.toFixed(6)}`, zoom: 17 };
                }
            }
        }

        // 2. Pair of numbers (VN-2000 X/Y hoặc WGS-84 Lat/Lng)
        const cleaned = q
            .replace(/\b[xy]\s*[:=]\s*/gi, ' ')
            .replace(/\b(lat|lng|lon|b|l)\s*[:=]\s*/gi, ' ')
            .replace(/[;|/]+/g, ' ')
            .trim();
        const nums = cleaned.match(/-?\d+(?:[.,]\d+)?/g);
        if (nums && nums.length === 2 && !/[a-zA-ZÀ-ỹ]{3,}/.test(cleaned)) {
            const n1 = parseFloat(nums[0].replace(',', '.'));
            const n2 = parseFloat(nums[1].replace(',', '.'));
            if (isFinite(n1) && isFinite(n2)) {
                // WGS-84 Việt Nam & toàn cầu
                if (Math.abs(n1) <= 90 && Math.abs(n2) <= 180 && (Math.abs(n1) < 90 || Math.abs(n2) < 180)) {
                    // Nếu người dùng nhập (106.70, 10.77) ở Việt Nam thì tự đảo lại cho đúng
                    const lat = (n1 >= 95 && n1 <= 120 && n2 >= 4 && n2 <= 25) ? n2 : n1;
                    const lng = (lat === n2) ? n1 : n2;
                    return { type: 'wgs84', lat, lng, label: `${lat.toFixed(6)}, ${lng.toFixed(6)}`, zoom: 17 };
                }
                // VN-2000 (X Bắc ~ 800.000–2.650.000, Y Đông ~ 100.000–1.000.000)
                let x = n1, y = n2;
                if (n1 < 950000 && n2 > 950000) { x = n2; y = n1; }
                if (x >= 700000 && x <= 2700000 && y >= 50000 && y <= 1200000) {
                    const conv = opts.convertVn2kToWgs
                        || (typeof convertVn2kToWgs === 'function' ? convertVn2kToWgs : null)
                        || (globalScope && typeof globalScope.convertVn2kToWgs === 'function' ? globalScope.convertVn2kToWgs : null);
                    const ktt = Number(opts.ktt) || (globalScope.AppState && globalScope.AppState.kttVal) || 105.75;
                    const k0 = Number(opts.k0) || (globalScope.AppState && globalScope.AppState.scaleFactor) || 0.9999;
                    if (conv) {
                        const res = conv(x, y, ktt, k0);
                        const lat = parseFloat(res && res.lat);
                        const lng = parseFloat(res && res.lng);
                        if (isFinite(lat) && isFinite(lng)) {
                            return {
                                type: 'vn2000',
                                lat,
                                lng,
                                x,
                                y,
                                label: `VN-2000 X=${x.toFixed(2)}, Y=${y.toFixed(2)}`,
                                zoom: 18
                            };
                        }
                    }
                    return { type: 'vn2000_raw', x, y, label: `VN-2000 X=${x.toFixed(2)}, Y=${y.toFixed(2)}` };
                }
            }
        }

        return { type: 'text', query: q };
    }

    /** Chuyển mốc dự án + các khối MiniCAD thành GeoJSON chuẩn để dựng trực tiếp trên địa hình 3D */
    function buildProjectGeoJson(points = [], cadShapes = []) {
        const pointFeatures = [];
        const shapeFeatures = [];

        (points || []).forEach((pt, idx) => {
            const lat = parseFloat(pt.lat);
            const lng = parseFloat(pt.lng);
            if (!isFinite(lat) || !isFinite(lng)) return;
            pointFeatures.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [lng, lat] },
                properties: {
                    idx: idx + 1,
                    name: String(pt.name || `M${idx + 1}`),
                    x: pt.x != null ? String(pt.x) : '',
                    y: pt.y != null ? String(pt.y) : '',
                    h: pt.h != null ? String(pt.h) : '',
                    note: String(pt.note || '')
                }
            });
        });

        (cadShapes || []).forEach((sh, idx) => {
            const verts = (sh && sh.vertices) || [];
            const coords = verts
                .map(v => [parseFloat(v.lng), parseFloat(v.lat)])
                .filter(c => isFinite(c[0]) && isFinite(c[1]));
            if (coords.length < 2) return;
            const isPoly = sh.mode === 'polygon' && coords.length >= 3;
            const ring = coords.slice();
            if (isPoly) {
                const f = ring[0], l = ring[ring.length - 1];
                if (f[0] !== l[0] || f[1] !== l[1]) ring.push(f.slice());
            }
            shapeFeatures.push({
                type: 'Feature',
                geometry: isPoly
                    ? { type: 'Polygon', coordinates: [ring] }
                    : { type: 'LineString', coordinates: coords },
                properties: {
                    name: String(sh.name || sh.shortName || `Khối ${idx + 1}`),
                    color: String(sh.color || '#38bdf8'),
                    mode: isPoly ? 'polygon' : 'polyline',
                    area: sh.stats && sh.stats.areaFormatted ? String(sh.stats.areaFormatted) : ''
                }
            });
        });

        return {
            points: { type: 'FeatureCollection', features: pointFeatures },
            shapes: { type: 'FeatureCollection', features: shapeFeatures }
        };
    }

    function escapeHtmlSafe(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // ============================== APP EARTH STUDIO ENGINE ==============================

    const INITIAL_WAYBACK_SLOTS = buildWaybackTimelineSlots(DEFAULT_WAYBACK_RELEASES, '1y');
    const INITIAL_LAST_VALID_IDX = (() => {
        for (let i = INITIAL_WAYBACK_SLOTS.length - 1; i >= 0; i--) {
            if (INITIAL_WAYBACK_SLOTS[i].hasData) return i;
        }
        return Math.max(0, INITIAL_WAYBACK_SLOTS.length - 1);
    })();

    const appEarth = {
        // Pure helpers exported for unit testing
        WAYBACK_RELEASES: INITIAL_WAYBACK_SLOTS,
        WAYBACK_STEP_OPTIONS,
        BASEMAP_3D_DEFS,
        buildWaybackTileUrl,
        buildWaybackTilemapUrl,
        latLngToTileXY,
        buildWaybackTimelineSlots,
        evaluateWaybackTilemapResponse,
        decodeTerrariumRgb,
        computeEyeAltitude,
        formatEyeAltitude,
        parseSearchInput,
        buildProjectGeoJson,

        // Danh sách các phân hệ bản đồ được tích hợp Google Earth Studio
        EARTH_HOST_IDS: ['main', 'transform_map', 'routing', 'live_map', 'stakeout'],
        EARTH_OVERLAY_IDS: ['earth3dCanvas', 'earthSearchBox', 'earthCompassHud', 'earthTimelineBar', 'earthTelemetryBar'],

        // Runtime state
        activeHostId: 'main',
        _activeMainMode: 'project',
        _searchOpen: false,
        is3DActive: false,
        isGlobe: true,
        terrainEnabled: true,
        terrainExaggeration: 1.4,
        basemap3d: 'google_hybrid',
        map3d: null,
        _libPromise: null,
        _waybackFetched: false,
        _allWaybackReleases: DEFAULT_WAYBACK_RELEASES.slice(),
        _waybackCatalogById: new Map(DEFAULT_WAYBACK_RELEASES.map(r => [Number(r.id), r])),

        // Timeline state (Historical Satellite Imagery)
        timelineOpen: false,
        waybackStep: '1y',
        waybackIndex: INITIAL_LAST_VALID_IDX,
        waybackOpacity: 1.0,
        timelinePlaying: false,
        _timelineTimer: null,
        _leafletWaybackLayer: null,
        _leafletWaybackHostMap: null,
        _waybackTilemapCache: new Map(),
        _waybackCheckTimer: null,
        _waybackCheckReqId: 0,
        _waybackTileErrorCount: 0,
        _waybackAvailState: null,
        _waybackMoveHandler: null,
        _waybackMonitorMap: null,

        // Orbit Tour state
        orbitActive: false,
        orbitSpeed: 1.0,
        _orbitRaf: null,
        _orbitLastTs: 0,

        // Search & Pin state
        _searchDebounce: null,
        _searchAbort: null,
        _searchResults: [],
        _searchPinLeaflet: null,
        _searchPinHostMap: null,
        _searchPin3d: null,
        _lastSearchPin: null,

        // Telemetry & 2D DEM elevation sampler
        _leafletTelemetryBound: false,
        _telemetryBoundMaps: typeof WeakSet !== 'undefined' ? new WeakSet() : null,
        _overlayEventsProtected: typeof WeakSet !== 'undefined' ? new WeakSet() : null,
        _elevTileCache: new Map(),
        _elevTimer: null,
        _lastTelemetry: { lat: 10.7769, lng: 106.7009, zoom: 15, pitch: 0, elev: null },

        // ---------- 0. MULTI-HOST ADAPTER (TÍCH HỢP GOOGLE EARTH CHO MỌI BẢN ĐỒ) ----------

        _getHostConfig(hostId) {
            const id = hostId || this.activeHostId || 'main';
            const doc = typeof document !== 'undefined' ? document : null;
            if (id === 'transform_map') {
                return {
                    id: 'transform_map',
                    label: 'Bản đồ Chuyển đổi tọa độ',
                    getMap: () => globalScope.appTransformMap && globalScope.appTransformMap.map,
                    getContainer: () => doc && doc.getElementById('leaflet-transform-map'),
                    btn3dId: 'btnTfMap3D',
                    btnWaybackId: 'btnTfMapWayback',
                    btnSearchId: 'btnTfMapSearch',
                    btn3dLabel2D: '<span class="earth-fab-badge">3D</span>',
                    btn3dLabel3D: '<span class="earth-fab-badge">2D</span>',
                    isHtml3dBtn: true,
                    hostClass: 'earth-host-transform-map',
                    isLeafletChild: true
                };
            }
            if (id === 'routing') {
                return {
                    id: 'routing',
                    label: 'Bản đồ Lộ trình & Chỉ đường',
                    getMap: () => globalScope.appRouting && globalScope.appRouting.map,
                    getContainer: () => doc && doc.getElementById('leaflet-routing-map'),
                    btn3dId: 'btnRoutingMap3D',
                    btnWaybackId: 'btnRoutingMapWayback',
                    btnSearchId: 'btnRoutingMapSearch',
                    btn3dLabel2D: '<span class="earth-fab-badge">3D</span>',
                    btn3dLabel3D: '<span class="earth-fab-badge">2D</span>',
                    isHtml3dBtn: true,
                    hostClass: 'earth-host-routing',
                    isLeafletChild: true
                };
            }
            if (id === 'live_map') {
                return {
                    id: 'live_map',
                    label: 'Live Map Chuyển đổi',
                    getMap: () => globalScope.appTransform && globalScope.appTransform._liveMap,
                    getContainer: () => doc && (doc.getElementById('transformLiveMapBody') || doc.querySelector('.transform-live-map-body')),
                    btn3dId: 'btnLiveMap3D',
                    btnWaybackId: 'btnLiveMapWayback',
                    btnSearchId: 'btnLiveMapSearch',
                    btn3dLabel2D: '🌍 3D',
                    btn3dLabel3D: '🗺️ 2D',
                    hostClass: 'earth-host-live-map',
                    isLeafletChild: false
                };
            }
            if (id === 'stakeout') {
                return {
                    id: 'stakeout',
                    label: 'Bản đồ Cắm mốc thực địa',
                    getMap: () => globalScope.appStakeout && globalScope.appStakeout.miniMap,
                    getContainer: () => doc && doc.getElementById('stakeoutLiveMap'),
                    btn3dId: 'btnStakeoutMap3D',
                    btnWaybackId: 'btnStakeoutMapWayback',
                    btnSearchId: null,
                    btn3dLabel2D: '🌍 3D',
                    btn3dLabel3D: '🗺️ 2D',
                    hostClass: 'earth-host-stakeout',
                    isLeafletChild: true
                };
            }
            const mainMode = (globalScope.AppState && globalScope.AppState.mapMode) || this._activeMainMode || 'project';
            return {
                id: 'main',
                label: mainMode === 'cad' ? 'MiniCAD' : (mainMode === 'live_gps' ? 'Bản đồ GPS Thực địa' : 'Bản đồ Dự án'),
                getMap: () => globalScope.AppState && globalScope.AppState.leafletMap,
                getContainer: () => doc && doc.getElementById('map-view-container'),
                btn3dId: 'btnMapFab3D',
                btnWaybackId: 'btnMapFabWayback',
                btnSearchId: 'btnMapFabEarthSearch',
                btn3dLabel2D: '<span class="earth-fab-badge">3D</span>',
                btn3dLabel3D: '<span class="earth-fab-badge">2D</span>',
                isHtml3dBtn: true,
                hostClass: mainMode === 'cad' ? 'earth-host-cad' : 'earth-host-main',
                isLeafletChild: false
            };
        },

        _getActiveLeafletMap() {
            const cfg = this._getHostConfig(this.activeHostId);
            return cfg && typeof cfg.getMap === 'function' ? cfg.getMap() : null;
        },

        _getActiveHostContainer() {
            const cfg = this._getHostConfig(this.activeHostId);
            return cfg && typeof cfg.getContainer === 'function' ? cfg.getContainer() : null;
        },

        _clearHostClasses() {
            if (typeof document === 'undefined') return;
            const classes = [
                'earth-3d-active', 'earth-host-main', 'earth-host-cad',
                'earth-host-transform-map', 'earth-host-routing',
                'earth-host-live-map', 'earth-host-stakeout'
            ];
            document.querySelectorAll('.earth-3d-active, .earth-host-main, .earth-host-cad, .earth-host-transform-map, .earth-host-routing, .earth-host-live-map, .earth-host-stakeout')
                .forEach(el => classes.forEach(c => el.classList.remove(c)));
        },

        _protectOverlayEvents(el, is3dCanvas = false) {
            if (!el) return;
            if (this._overlayEventsProtected && this._overlayEventsProtected.has(el)) return;
            if (this._overlayEventsProtected) this._overlayEventsProtected.add(el);
            if (typeof L !== 'undefined' && L.DomEvent) {
                try {
                    L.DomEvent.disableClickPropagation(el);
                    L.DomEvent.disableScrollPropagation(el);
                } catch (_) {}
            }
            if (is3dCanvas && typeof el.addEventListener === 'function') {
                // Ngăn thao tác kéo/xoay/phóng trên MapLibre 3D lan xuống Leaflet bên dưới
                ['mousedown', 'touchstart', 'pointerdown', 'wheel', 'dblclick'].forEach(ev => {
                    el.addEventListener(ev, (e) => {
                        if (this.is3DActive) e.stopPropagation();
                    }, { passive: ev === 'wheel' || ev === 'touchstart' });
                });
            }
        },

        attachHost(hostId = 'main') {
            const targetId = this.EARTH_HOST_IDS.includes(hostId) ? hostId : 'main';
            const prevId = this.activeHostId;
            const cfg = this._getHostConfig(targetId);

            // Nếu đổi phân hệ bản đồ, dọn sạch trạng thái 3D / Wayback / SearchPin của phân hệ cũ
            if (prevId && prevId !== targetId) {
                this.stopOrbitTour();
                this.stopTimelinePlay();
                if (this.timelineOpen) this.closeTimeline(true);
                if (this.is3DActive) this.exit3D({ silent: true });
                this.clearSearchPin();
                this._searchOpen = false;
                if (typeof document !== 'undefined') {
                    const sb = document.getElementById('earthSearchBox');
                    const dd = document.getElementById('earthSearchDropdown');
                    const tel = document.getElementById('earthTelemetryBar');
                    if (sb) sb.style.display = 'none';
                    if (dd) dd.style.display = 'none';
                    if (tel) tel.style.display = 'none';
                }
            }

            this.activeHostId = targetId;

            if (typeof document !== 'undefined') {
                const container = cfg.getContainer();
                this._clearHostClasses();
                if (container) {
                    container.classList.add(cfg.hostClass);
                    this.EARTH_OVERLAY_IDS.forEach(oid => {
                        const el = document.getElementById(oid);
                        if (el) {
                            if (el.parentElement !== container) {
                                container.appendChild(el);
                            }
                            this._protectOverlayEvents(el, oid === 'earth3dCanvas');
                        }
                    });
                }
            }

            const map = cfg.getMap();
            if (map) this.bindLeafletTelemetry(map);
            if (!this._waybackFetched) this.refreshWaybackCatalog();
            this.syncFabButtons();
            return cfg;
        },

        toggle3DForHost(hostId) {
            const targetId = hostId || this.activeHostId || 'main';
            if (targetId === 'live_map' && globalScope.appTransform && !globalScope.appTransform._liveMap && typeof globalScope.appTransform.initDesktopLiveMap === 'function') {
                globalScope.appTransform.initDesktopLiveMap();
            }
            if (targetId === 'stakeout' && globalScope.appStakeout) {
                if (!globalScope.appStakeout.miniMap && typeof globalScope.appStakeout.initStakeoutMiniMap === 'function') {
                    globalScope.appStakeout.initStakeoutMiniMap();
                }
                if (!this.is3DActive && !globalScope.appStakeout.isMiniMapExpanded && typeof globalScope.appStakeout.toggleMiniMap === 'function') {
                    globalScope.appStakeout.toggleMiniMap();
                }
            }
            if (this.activeHostId !== targetId) {
                this.attachHost(targetId);
            }
            return this.toggle3D();
        },

        toggleTimelineForHost(hostId) {
            const targetId = hostId || this.activeHostId || 'main';
            if (targetId === 'live_map' && globalScope.appTransform && !globalScope.appTransform._liveMap && typeof globalScope.appTransform.initDesktopLiveMap === 'function') {
                globalScope.appTransform.initDesktopLiveMap();
            }
            if (targetId === 'stakeout' && globalScope.appStakeout) {
                if (!globalScope.appStakeout.miniMap && typeof globalScope.appStakeout.initStakeoutMiniMap === 'function') {
                    globalScope.appStakeout.initStakeoutMiniMap();
                }
                if (!this.timelineOpen && !globalScope.appStakeout.isMiniMapExpanded && typeof globalScope.appStakeout.toggleMiniMap === 'function') {
                    globalScope.appStakeout.toggleMiniMap();
                }
            }
            if (this.activeHostId !== targetId) {
                this.attachHost(targetId);
            }
            return this.toggleTimeline();
        },

        toggleSearchForHost(hostId) {
            const targetId = hostId || this.activeHostId || 'main';
            if (targetId === 'live_map' && globalScope.appTransform && !globalScope.appTransform._liveMap && typeof globalScope.appTransform.initDesktopLiveMap === 'function') {
                globalScope.appTransform.initDesktopLiveMap();
            }
            if (this.activeHostId !== targetId) {
                this.attachHost(targetId);
            }
            if (typeof document === 'undefined') return;
            const box = document.getElementById('earthSearchBox');
            if (!box) return;
            const isVisible = box.style.display === 'flex';
            if (isVisible) {
                box.style.display = 'none';
                this._hideSearchDropdown();
                this._searchOpen = false;
            } else {
                box.style.display = 'flex';
                this._searchOpen = true;
                const inp = document.getElementById('txtEarthSearch');
                if (inp) setTimeout(() => { try { inp.focus(); } catch (_) {} }, 30);
            }
            this.syncFabButtons();
        },

        buildHostGeoJson(hostId = null) {
            const id = hostId || this.activeHostId || 'main';
            if (id === 'transform_map') {
                const tm = globalScope.appTransformMap || {};
                const pts = [];
                if (tm.pickedSinglePoint && isFinite(parseFloat(tm.pickedSinglePoint.lat))) {
                    pts.push({ ...tm.pickedSinglePoint, name: tm.pickedSinglePoint.name || 'Điểm chấm' });
                }
                if (Array.isArray(tm.pickedMultiPoints)) {
                    tm.pickedMultiPoints.forEach((p, idx) => pts.push({ ...p, name: p.name || `Đ${idx + 1}` }));
                }
                if (tm.viewSinglePoint && isFinite(parseFloat(tm.viewSinglePoint.lat))) {
                    pts.push({ ...tm.viewSinglePoint, name: tm.viewSinglePoint.name || 'Kết quả chuyển đổi' });
                }
                if (Array.isArray(tm.multiConvertedResults)) {
                    tm.multiConvertedResults.forEach((p, idx) => pts.push({ ...p, name: p.name || `KQ-${idx + 1}` }));
                }
                if (Array.isArray(tm.rezonePoints)) {
                    tm.rezonePoints.forEach((p, idx) => pts.push({ ...p, name: p.name || `Đổi múi ${idx + 1}` }));
                }
                return buildProjectGeoJson(pts, []);
            }
            if (id === 'routing') {
                const rt = globalScope.appRouting || {};
                const pts = Array.isArray(rt.points) ? rt.points.map((p, idx) => ({
                    ...p,
                    name: `${idx + 1}. ${p.name || 'Điểm dừng'}`
                })) : [];
                const geo = buildProjectGeoJson(pts, []);
                const routeCoords = rt.optimizedRoute && rt.optimizedRoute.geometry && Array.isArray(rt.optimizedRoute.geometry.coordinates)
                    ? rt.optimizedRoute.geometry.coordinates
                    : (pts.length >= 2 ? pts.map(p => [parseFloat(p.lng), parseFloat(p.lat)]).filter(c => isFinite(c[0]) && isFinite(c[1])) : []);
                if (routeCoords.length >= 2) {
                    geo.shapes.features.push({
                        type: 'Feature',
                        properties: { name: 'Lộ trình tối ưu', color: '#38bdf8', type: 'polyline' },
                        geometry: { type: 'LineString', coordinates: routeCoords }
                    });
                }
                return geo;
            }
            if (id === 'live_map') {
                const st = globalScope.AppState || {};
                const pts = [];
                if (st.lastConvertedPoint && isFinite(parseFloat(st.lastConvertedPoint.lat))) {
                    pts.push({ ...st.lastConvertedPoint, name: st.lastConvertedPoint.name || 'Điểm chuyển đổi' });
                }
                if (Array.isArray(st.multiConvertedResults)) {
                    st.multiConvertedResults.forEach((p, idx) => pts.push({ ...p, name: p.name || `P${idx + 1}` }));
                }
                return buildProjectGeoJson(pts, []);
            }
            if (id === 'stakeout') {
                const so = globalScope.appStakeout || {};
                const st = globalScope.AppState || {};
                const pts = [];
                const lineCoords = [];
                if (so.selectedPoint && isFinite(parseFloat(so.selectedPoint.lat)) && isFinite(parseFloat(so.selectedPoint.lng))) {
                    pts.push({
                        ...so.selectedPoint,
                        name: `🚩 ${so.selectedPoint.name || 'Mốc mục tiêu'}`
                    });
                    lineCoords.push([parseFloat(so.selectedPoint.lng), parseFloat(so.selectedPoint.lat)]);
                }
                if (st.lastGps && isFinite(parseFloat(st.lastGps.lat)) && isFinite(parseFloat(st.lastGps.lng))) {
                    pts.push({
                        name: '🔵 Vị trí GPS của bạn',
                        lat: st.lastGps.lat,
                        lng: st.lastGps.lng,
                        x: '',
                        y: ''
                    });
                    lineCoords.push([parseFloat(st.lastGps.lng), parseFloat(st.lastGps.lat)]);
                }
                const geo = buildProjectGeoJson(pts, []);
                if (lineCoords.length === 2) {
                    geo.shapes.features.push({
                        type: 'Feature',
                        properties: { name: 'Đường dẫn hướng cắm mốc', color: '#facc15', type: 'polyline' },
                        geometry: { type: 'LineString', coordinates: lineCoords }
                    });
                }
                return geo;
            }
            // 'main' (project, cad, live_gps)
            const mainMode = (globalScope.AppState && globalScope.AppState.mapMode) || this._activeMainMode || 'project';
            if (mainMode === 'live_gps') {
                const gps = globalScope.AppState && globalScope.AppState.lastGps;
                const pts = (gps && isFinite(parseFloat(gps.lat)) && isFinite(parseFloat(gps.lng)))
                    ? [{ name: '🛰️ Vị trí GPS hiện tại', lat: gps.lat, lng: gps.lng, x: '', y: '' }]
                    : [];
                return buildProjectGeoJson(pts, []);
            }
            const points = (globalScope.AppState && globalScope.AppState.savedPoints) || [];
            const shapes = (globalScope.appCadTool && globalScope.appCadTool.savedShapes) || [];
            return buildProjectGeoJson(points, shapes);
        },

        // ---------- 1. MOUNT / UNMOUNT CHROME (UI ISOLATION - AGENTS.md §2) ----------

        mountMapChrome(mode = 'project') {
            this._activeMainMode = mode || 'project';
            this.attachHost('main');
            if (typeof document === 'undefined') return;

            const isCad = (this._activeMainMode === 'cad');
            const searchBox = document.getElementById('earthSearchBox');
            const telemetry = document.getElementById('earthTelemetryBar');

            // Trong MiniCAD: thanh tìm kiếm bật/tắt gọn qua nút FAB 🔎 để không che thanh công cụ MiniCAD,
            // và thanh Telemetry ẩn nhường không gian cho #cadStatusHud.
            if (searchBox) {
                searchBox.style.display = isCad ? 'none' : 'flex';
                this._searchOpen = !isCad;
            }
            if (telemetry) {
                telemetry.style.display = isCad ? 'none' : 'flex';
            }
            this.bindLeafletTelemetry(this._getActiveLeafletMap());
            if (!isCad) this.updateProjectTelemetryFromCenter();
            this.syncFabButtons();
            if (!this._waybackFetched) this.refreshWaybackCatalog();
        },

        mountProjectChrome() {
            this.mountMapChrome('project');
        },

        unmountAllChrome() {
            this.stopOrbitTour();
            this.stopTimelinePlay();
            if (this.timelineOpen) this.closeTimeline(true);
            if (this.is3DActive) this.exit3D({ silent: true });
            this.clearSearchPin();
            this._searchOpen = false;
            if (typeof document !== 'undefined') {
                [
                    'earthSearchBox', 'earthTelemetryBar', 'earthTimelineBar',
                    'earthCompassHud', 'earth3dCanvas', 'earthSearchDropdown'
                ].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.style.display = 'none';
                });
                // Đưa các overlay về lại #map-view-container gốc để tránh mất DOM khi ẩn screen khác
                const mainContainer = document.getElementById('map-view-container');
                if (mainContainer) {
                    this.EARTH_OVERLAY_IDS.forEach(oid => {
                        const el = document.getElementById(oid);
                        if (el && el.parentElement !== mainContainer) {
                            mainContainer.appendChild(el);
                        }
                    });
                }
                this._clearHostClasses();
            }
            this.activeHostId = 'main';
            this.syncFabButtons();
        },

        syncFabButtons() {
            if (typeof document === 'undefined') return;
            // Đồng bộ trạng thái nút trên TẤT CẢ các phân hệ bản đồ (chỉ phân hệ đang kích hoạt mới sáng active)
            this.EARTH_HOST_IDS.forEach(hid => {
                const cfg = this._getHostConfig(hid);
                const isCurrent = (this.activeHostId === hid);
                const active3D = isCurrent && this.is3DActive;
                const activeWb = isCurrent && this.timelineOpen;
                const activeSearch = isCurrent && this._searchOpen;

                if (cfg.btn3dId) {
                    const b3 = document.getElementById(cfg.btn3dId);
                    if (b3) {
                        b3.classList.toggle('active', active3D);
                        if (cfg.isHtml3dBtn) {
                            b3.innerHTML = active3D ? cfg.btn3dLabel3D : cfg.btn3dLabel2D;
                        } else {
                            b3.textContent = active3D ? cfg.btn3dLabel3D : cfg.btn3dLabel2D;
                        }
                        b3.title = active3D
                            ? 'Quay lại Bản đồ 2D chuẩn Leaflet'
                            : 'Chuyển sang Địa cầu & Địa hình 3D (Google Earth Mode)';
                    }
                }
                if (cfg.btnWaybackId) {
                    const bw = document.getElementById(cfg.btnWaybackId);
                    if (bw) bw.classList.toggle('active', activeWb);
                }
                if (cfg.btnSearchId) {
                    const bs = document.getElementById(cfg.btnSearchId);
                    if (bs) bs.classList.toggle('active', activeSearch);
                }
            });

            const btnOrbit = document.getElementById('btnEarthOrbitTour');
            if (btnOrbit) btnOrbit.classList.toggle('active', this.orbitActive);
            const btnGlobe = document.getElementById('btnEarthGlobeToggle');
            if (btnGlobe) {
                btnGlobe.classList.toggle('active', this.isGlobe);
                btnGlobe.textContent = this.isGlobe ? '🌐 Địa cầu' : '🗺️ Phẳng 3D';
            }
            const btnTerrain = document.getElementById('btnEarthTerrainToggle');
            if (btnTerrain) {
                btnTerrain.classList.toggle('active', this.terrainEnabled);
                btnTerrain.textContent = this.terrainEnabled ? `⛰️ Đồi ${this.terrainExaggeration.toFixed(1)}×` : '⛰️ Đồi Tắt';
            }
        },

        // ---------- 2. LAZY LOAD MAPLIBRE GL JS v5 ----------

        loadMapLibre() {
            if (typeof window === 'undefined') return Promise.reject(new Error('NO_WINDOW'));
            if (window.maplibregl && typeof window.maplibregl.Map === 'function') {
                return Promise.resolve(window.maplibregl);
            }
            if (this._libPromise) return this._libPromise;

            // Load CSS (non-blocking)
            if (!document.getElementById('maplibreGlCss')) {
                const link = document.createElement('link');
                link.id = 'maplibreGlCss';
                link.rel = 'stylesheet';
                link.href = MAPLIBRE_CSS_URLS[0];
                link.onerror = () => { link.href = MAPLIBRE_CSS_URLS[1]; };
                document.head.appendChild(link);
            }

            const tryLoadScript = (idx) => new Promise((resolve, reject) => {
                if (idx >= MAPLIBRE_JS_URLS.length) {
                    reject(new Error('Không thể tải động cơ Địa cầu 3D (cần kết nối mạng lần đầu)'));
                    return;
                }
                const s = document.createElement('script');
                s.src = MAPLIBRE_JS_URLS[idx];
                s.async = true;
                s.onload = () => {
                    if (window.maplibregl) resolve(window.maplibregl);
                    else tryLoadScript(idx + 1).then(resolve, reject);
                };
                s.onerror = () => {
                    s.remove();
                    tryLoadScript(idx + 1).then(resolve, reject);
                };
                document.head.appendChild(s);
            });

            this._libPromise = tryLoadScript(0).catch(err => {
                this._libPromise = null;
                throw err;
            });
            return this._libPromise;
        },

        // ---------- 3. TRUE 3D GLOBE & TERRAIN MODE ----------

        toggle3D() {
            if (this.is3DActive) this.exit3D();
            else this.enter3D();
        },

        async enter3D() {
            if (typeof document === 'undefined') return;
            const host = document.getElementById('earth3dCanvas');
            const mapView = this._getActiveHostContainer();
            if (!host || !mapView) return;

            // Đảm bảo các lớp phủ đang nằm đúng trong container bản đồ hiện tại
            if (host.parentElement !== mapView) {
                this.attachHost(this.activeHostId);
            }

            if (typeof showToast === 'function') showToast('🌍 Đang khởi tạo Địa cầu & Địa hình 3D...');

            let maplibregl;
            try {
                maplibregl = await this.loadMapLibre();
            } catch (err) {
                if (typeof showToast === 'function') showToast('⚠️ Không tải được động cơ 3D (cần mạng lần đầu). Giữ chế độ 2D.', true);
                return;
            }

            // Kiểm tra hỗ trợ WebGL an toàn
            let hasWebGL = false;
            try {
                const c = document.createElement('canvas');
                hasWebGL = !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
            } catch (_) { hasWebGL = false; }
            if (!hasWebGL) {
                if (typeof showToast === 'function') showToast('⚠️ Thiết bị / trình duyệt chưa bật WebGL cho 3D. Đang dùng Bản đồ 2D.', true);
                return;
            }

            // Lấy tâm & mức zoom hiện tại của Leaflet 2D thuộc phân hệ đang mở
            let center = [106.7009, 10.7769];
            let zoom = 14.5;
            const activeMap = this._getActiveLeafletMap();
            if (activeMap && typeof activeMap.getCenter === 'function') {
                const c = activeMap.getCenter();
                if (c && isFinite(c.lat) && isFinite(c.lng)) center = [c.lng, c.lat];
                const z = activeMap.getZoom();
                if (isFinite(z)) zoom = Math.max(2, Math.min(18.5, z - 0.5));
            }

            host.style.display = 'block';
            mapView.classList.add('earth-3d-active');
            this.is3DActive = true;

            const compassHud = document.getElementById('earthCompassHud');
            if (compassHud) compassHud.style.display = 'flex';
            this.syncFabButtons();

            if (!this.map3d) {
                const styleObj = this._buildMapLibreStyle();
                try {
                    this.map3d = new maplibregl.Map({
                        container: host,
                        style: styleObj,
                        center,
                        zoom,
                        pitch: 0,
                        bearing: 0,
                        maxPitch: 82,
                        antialias: true,
                        attributionControl: false
                    });
                } catch (err) {
                    this.exit3D({ silent: true });
                    if (typeof showToast === 'function') showToast('⚠️ Không khởi tạo được khung WebGL 3D trên thiết bị này.', true);
                    return;
                }

                this.map3d.on('style.load', () => {
                    this._applyGlobeAndTerrain();
                    this._ensure3dProjectLayers();
                    this.syncProjectDataTo3D();
                    if (this.timelineOpen) this._applyWayback3D();
                });

                this.map3d.on('load', () => {
                    // Bay nghiêng 3D chuẩn Google Earth ngay khi mở
                    try {
                        this.map3d.easeTo({ pitch: 58, bearing: -12, duration: 950 });
                    } catch (_) {}
                });

                this.map3d.on('mousemove', (e) => {
                    if (e && e.lngLat) {
                        this._updateTelemetryFrom3D(e.lngLat.lat, e.lngLat.lng);
                    }
                });

                this.map3d.on('move', () => {
                    this._syncCompassNeedle();
                    const c = this.map3d.getCenter();
                    if (c) this._updateTelemetryFrom3D(c.lat, c.lng);
                });

                // Khi người dùng chạm kéo thì tự dừng Orbit Tour để không giật camera
                ['mousedown', 'touchstart', 'wheel'].forEach(ev => {
                    this.map3d.on(ev, () => {
                        if (this.orbitActive) this.stopOrbitTour();
                    });
                });

                // Bấm vào mốc 3D mở popup chi tiết VN-2000 + WGS-84
                this.map3d.on('click', 'earth-project-points-circle', (e) => {
                    const feat = e && e.features && e.features[0];
                    if (!feat || !window.maplibregl) return;
                    const p = feat.properties || {};
                    const [lng, lat] = feat.geometry.coordinates;
                    const elev = this._query3dElevation(lng, lat);
                    const html = `
                        <div class="earth-popup-card">
                            <div class="earth-popup-title">📍 ${escapeHtmlSafe(p.name || 'Mốc tọa độ')}</div>
                            <div class="earth-popup-row"><span>VN-2000:</span> <b>X=${escapeHtmlSafe(p.x || '--')} • Y=${escapeHtmlSafe(p.y || '--')}</b></div>
                            <div class="earth-popup-row"><span>WGS-84:</span> <b>${lat.toFixed(6)}, ${lng.toFixed(6)}</b></div>
                            ${elev != null ? `<div class="earth-popup-row"><span>Cao độ DEM:</span> <b>${elev.toFixed(1)} m</b></div>` : ''}
                            ${p.note ? `<div class="earth-popup-note">${escapeHtmlSafe(p.note)}</div>` : ''}
                        </div>`;
                    new window.maplibregl.Popup({ offset: 14, closeButton: true })
                        .setLngLat([lng, lat])
                        .setHTML(html)
                        .addTo(this.map3d);
                });
                this.map3d.on('mouseenter', 'earth-project-points-circle', () => {
                    if (this.map3d) this.map3d.getCanvas().style.cursor = 'pointer';
                });
                this.map3d.on('mouseleave', 'earth-project-points-circle', () => {
                    if (this.map3d) this.map3d.getCanvas().style.cursor = '';
                });
            } else {
                this.map3d.resize();
                this.map3d.jumpTo({ center, zoom, pitch: 0, bearing: 0 });
                this.syncProjectDataTo3D();
                if (this.timelineOpen) this._applyWayback3D();
                try {
                    this.map3d.easeTo({ pitch: 58, bearing: -12, duration: 800 });
                } catch (_) {}
            }

            if (typeof showToast === 'function') {
                showToast('🌍 Đã bật Địa cầu & Địa hình 3D • Giữ chuột phải / 2 ngón để nghiêng & xoay 360°');
            }
        },

        exit3D(opts = {}) {
            this.stopOrbitTour();
            const wasActive = this.is3DActive;
            this.is3DActive = false;

            // Đồng bộ ngược vị trí từ 3D về Leaflet 2D của phân hệ đang hoạt động
            const activeMap = this._getActiveLeafletMap();
            if (wasActive && this.map3d && activeMap && typeof activeMap.setView === 'function') {
                try {
                    const c = this.map3d.getCenter();
                    const z = Math.max(3, Math.min(20, Math.round(this.map3d.getZoom() + 0.5)));
                    if (c && isFinite(c.lat) && isFinite(c.lng)) {
                        activeMap.setView([c.lat, c.lng], z, { animate: false });
                    }
                } catch (_) {}
            }

            if (typeof document !== 'undefined') {
                const host = document.getElementById('earth3dCanvas');
                if (host) host.style.display = 'none';
                const compassHud = document.getElementById('earthCompassHud');
                if (compassHud) compassHud.style.display = 'none';
                document.querySelectorAll('.earth-3d-active').forEach(el => el.classList.remove('earth-3d-active'));
            }
            if (activeMap && typeof activeMap.invalidateSize === 'function') {
                try { activeMap.invalidateSize(); } catch (_) {}
            }
            this.syncFabButtons();
            if (wasActive && !opts.silent && typeof showToast === 'function') {
                showToast('🗺️ Đã chuyển về Bản đồ 2D siêu nét');
            }
        },

        _buildMapLibreStyle() {
            const def = BASEMAP_3D_DEFS[this.basemap3d] || BASEMAP_3D_DEFS.google_hybrid;
            return {
                version: 8,
                glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
                sources: {
                    'earth-base': {
                        type: 'raster',
                        tiles: def.tiles,
                        tileSize: 256,
                        maxzoom: def.maxzoom || 19
                    },
                    'earth-dem': {
                        type: 'raster-dem',
                        tiles: [TERRARIUM_TILE_URL],
                        tileSize: 256,
                        encoding: 'terrarium',
                        maxzoom: 15
                    }
                },
                layers: [
                    {
                        id: 'earth-base-layer',
                        type: 'raster',
                        source: 'earth-base',
                        minzoom: 0,
                        maxzoom: 22
                    },
                    {
                        id: 'earth-hillshade',
                        type: 'hillshade',
                        source: 'earth-dem',
                        layout: { visibility: this.terrainEnabled ? 'visible' : 'none' },
                        paint: {
                            'hillshade-exaggeration': 0.28,
                            'hillshade-shadow-color': '#0b1320',
                            'hillshade-highlight-color': '#ffffff',
                            'hillshade-accent-color': '#1e293b'
                        }
                    }
                ]
            };
        },

        _applyGlobeAndTerrain() {
            if (!this.map3d) return;
            try {
                if (typeof this.map3d.setProjection === 'function') {
                    this.map3d.setProjection({ type: this.isGlobe ? 'globe' : 'mercator' });
                }
            } catch (_) {}
            try {
                if (this.terrainEnabled) {
                    this.map3d.setTerrain({ source: 'earth-dem', exaggeration: this.terrainExaggeration });
                } else {
                    this.map3d.setTerrain(null);
                }
                if (this.map3d.getLayer('earth-hillshade')) {
                    this.map3d.setLayoutProperty('earth-hillshade', 'visibility', this.terrainEnabled ? 'visible' : 'none');
                }
            } catch (_) {}
            try {
                if (typeof this.map3d.setSky === 'function') {
                    this.map3d.setSky({
                        'sky-color': '#0b1e3b',
                        'sky-horizon-blend': 0.45,
                        'horizon-color': '#4da6e8',
                        'horizon-fog-blend': 0.35,
                        'fog-color': '#1e3a5f',
                        'fog-ground-blend': 0.25
                    });
                }
            } catch (_) {}
        },

        _ensure3dProjectLayers() {
            if (!this.map3d) return;
            if (!this.map3d.getSource('earth-project-shapes')) {
                this.map3d.addSource('earth-project-shapes', {
                    type: 'geojson',
                    data: { type: 'FeatureCollection', features: [] }
                });
                this.map3d.addLayer({
                    id: 'earth-project-shapes-fill',
                    type: 'fill',
                    source: 'earth-project-shapes',
                    filter: ['==', ['geometry-type'], 'Polygon'],
                    paint: {
                        'fill-color': ['coalesce', ['get', 'color'], '#38bdf8'],
                        'fill-opacity': 0.26
                    }
                });
                this.map3d.addLayer({
                    id: 'earth-project-shapes-line',
                    type: 'line',
                    source: 'earth-project-shapes',
                    paint: {
                        'line-color': ['coalesce', ['get', 'color'], '#38bdf8'],
                        'line-width': 3,
                        'line-opacity': 0.95
                    }
                });
            }
            if (!this.map3d.getSource('earth-project-points')) {
                this.map3d.addSource('earth-project-points', {
                    type: 'geojson',
                    data: { type: 'FeatureCollection', features: [] }
                });
                this.map3d.addLayer({
                    id: 'earth-project-points-halo',
                    type: 'circle',
                    source: 'earth-project-points',
                    paint: {
                        'circle-radius': 11,
                        'circle-color': '#38bdf8',
                        'circle-opacity': 0.26
                    }
                });
                this.map3d.addLayer({
                    id: 'earth-project-points-circle',
                    type: 'circle',
                    source: 'earth-project-points',
                    paint: {
                        'circle-radius': 6.5,
                        'circle-color': '#facc15',
                        'circle-stroke-width': 2.2,
                        'circle-stroke-color': '#0f172a'
                    }
                });
                this.map3d.addLayer({
                    id: 'earth-project-points-label',
                    type: 'symbol',
                    source: 'earth-project-points',
                    layout: {
                        'text-field': ['get', 'name'],
                        'text-size': 12,
                        'text-offset': [0, -1.35],
                        'text-anchor': 'bottom'
                    },
                    paint: {
                        'text-color': '#ffffff',
                        'text-halo-color': '#0b1120',
                        'text-halo-width': 2
                    }
                });
            }
        },

        syncProjectDataTo3D() {
            if (!this.map3d) return;
            const geo = this.buildHostGeoJson(this.activeHostId);
            try {
                const ptSrc = this.map3d.getSource('earth-project-points');
                if (ptSrc) ptSrc.setData(geo.points);
                const shSrc = this.map3d.getSource('earth-project-shapes');
                if (shSrc) shSrc.setData(geo.shapes);
            } catch (_) {}
        },

        setBasemap3D(key) {
            if (!BASEMAP_3D_DEFS[key]) return;
            this.basemap3d = key;
            if (!this.map3d) return;
            try {
                const def = BASEMAP_3D_DEFS[key];
                if (this.map3d.getLayer('earth-base-layer')) this.map3d.removeLayer('earth-base-layer');
                if (this.map3d.getSource('earth-base')) this.map3d.removeSource('earth-base');
                this.map3d.addSource('earth-base', {
                    type: 'raster',
                    tiles: def.tiles,
                    tileSize: 256,
                    maxzoom: def.maxzoom || 19
                });
                const beforeId = this.map3d.getLayer('earth-hillshade') ? 'earth-hillshade' : undefined;
                this.map3d.addLayer({ id: 'earth-base-layer', type: 'raster', source: 'earth-base' }, beforeId);
                if (typeof showToast === 'function') showToast(`🛰️ Nền 3D: ${def.name}`);
            } catch (_) {}
        },

        toggleGlobeProjection() {
            this.isGlobe = !this.isGlobe;
            this._applyGlobeAndTerrain();
            this.syncFabButtons();
            if (typeof showToast === 'function') {
                showToast(this.isGlobe ? '🌐 Chế độ Địa cầu 3D (Globe)' : '🗺️ Chế độ Bản đồ 3D phẳng (Mercator)');
            }
        },

        toggleTerrain() {
            if (!this.terrainEnabled) {
                this.terrainEnabled = true;
                this.terrainExaggeration = 1.4;
            } else if (this.terrainExaggeration < 2.2) {
                this.terrainExaggeration = 2.5;
            } else {
                this.terrainEnabled = false;
            }
            this._applyGlobeAndTerrain();
            this.syncFabButtons();
            if (typeof showToast === 'function') {
                showToast(this.terrainEnabled
                    ? `⛰️ Địa hình 3D DEM: phóng đại ${this.terrainExaggeration.toFixed(1)}×`
                    : '⛰️ Đã tắt nổi khối địa hình 3D');
            }
        },

        setPitchPreset(deg) {
            if (!this.map3d) return;
            const p = Math.max(0, Math.min(82, Number(deg) || 0));
            this.map3d.easeTo({ pitch: p, duration: 550 });
        },

        resetNorth() {
            if (!this.map3d) return;
            this.map3d.easeTo({ bearing: 0, pitch: this.map3d.getPitch() > 5 ? 50 : 0, duration: 600 });
        },

        rotateStep(deltaDeg) {
            if (!this.map3d) return;
            this.map3d.easeTo({ bearing: (this.map3d.getBearing() || 0) + Number(deltaDeg || 0), duration: 350 });
        },

        zoomIn() {
            const activeMap = this._getActiveLeafletMap();
            if (this.is3DActive && this.map3d) this.map3d.zoomIn({ duration: 300 });
            else if (activeMap && typeof activeMap.zoomIn === 'function') activeMap.zoomIn();
        },

        zoomOut() {
            const activeMap = this._getActiveLeafletMap();
            if (this.is3DActive && this.map3d) this.map3d.zoomOut({ duration: 300 });
            else if (activeMap && typeof activeMap.zoomOut === 'function') activeMap.zoomOut();
        },

        fitProjectBounds3D() {
            if (!this.is3DActive || !this.map3d) return false;
            const geo = this.buildHostGeoJson(this.activeHostId);
            const coords = (geo.points.features || [])
                .map(f => f && f.geometry && f.geometry.coordinates)
                .filter(c => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]));
            if (!coords.length) return false;
            if (coords.length === 1) {
                this.map3d.flyTo({ center: coords[0], zoom: 17, pitch: 60, duration: 1100 });
                return true;
            }
            const lons = coords.map(c => c[0]), lats = coords.map(c => c[1]);
            this.map3d.fitBounds(
                [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
                { padding: 70, pitch: 58, maxZoom: 18, duration: 1100 }
            );
            return true;
        },

        _syncCompassNeedle() {
            if (typeof document === 'undefined' || !this.map3d) return;
            const needle = document.getElementById('earthCompassNeedle');
            if (needle) {
                const b = this.map3d.getBearing() || 0;
                needle.style.transform = `rotate(${-b}deg)`;
            }
            const pitchEl = document.getElementById('earthPitchVal');
            if (pitchEl) {
                pitchEl.textContent = `${Math.round(this.map3d.getPitch() || 0)}°`;
            }
        },

        // ---------- 4. 3D ORBIT TOUR (BAY XOAY 360° QUANH KHU VỰC) ----------

        toggleOrbitTour() {
            if (this.orbitActive) this.stopOrbitTour();
            else this.startOrbitTour();
        },

        startOrbitTour() {
            if (!this.is3DActive || !this.map3d) {
                this.enter3D().then(() => {
                    if (this.is3DActive && this.map3d) setTimeout(() => this.startOrbitTour(), 700);
                });
                return;
            }
            this.orbitActive = true;
            this._orbitLastTs = performance.now();
            this.syncFabButtons();

            // Bay vào trọng tâm các mốc của phân hệ đang mở nếu có
            const geo = this.buildHostGeoJson(this.activeHostId);
            const coords = (geo.points.features || [])
                .map(f => f && f.geometry && f.geometry.coordinates)
                .filter(c => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]));
            if (coords.length && !this._lastSearchPin) {
                const avgLng = coords.reduce((s, c) => s + c[0], 0) / coords.length;
                const avgLat = coords.reduce((s, c) => s + c[1], 0) / coords.length;
                try {
                    this.map3d.easeTo({ center: [avgLng, avgLat], pitch: 62, duration: 600 });
                } catch (_) {}
            } else if (this.map3d.getPitch() < 35) {
                try { this.map3d.easeTo({ pitch: 60, duration: 500 }); } catch (_) {}
            }

            if (typeof showToast === 'function') {
                showToast('🔄 Đang bay xoay 360° quanh khu vực (chạm bản đồ để dừng)');
            }

            const tick = (now) => {
                if (!this.orbitActive || !this.map3d) return;
                const dt = Math.min(0.1, Math.max(0.008, (now - this._orbitLastTs) / 1000));
                this._orbitLastTs = now;
                const nextBearing = (this.map3d.getBearing() + dt * 11 * this.orbitSpeed) % 360;
                try {
                    this.map3d.rotateTo(nextBearing, { duration: 0 });
                } catch (_) {}
                this._orbitRaf = requestAnimationFrame(tick);
            };
            this._orbitRaf = requestAnimationFrame(tick);
        },

        stopOrbitTour() {
            this.orbitActive = false;
            if (this._orbitRaf) {
                cancelAnimationFrame(this._orbitRaf);
                this._orbitRaf = null;
            }
            this.syncFabButtons();
        },

        // ---------- 5. HISTORICAL SATELLITE IMAGERY (ESRI WAYBACK 2014–2026) ----------

        async refreshWaybackCatalog() {
            this._waybackFetched = true;
            if (typeof fetch !== 'function') return;
            try {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const t = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
                const res = await fetch(WAYBACK_CONFIG_URL, ctrl ? { signal: ctrl.signal } : undefined);
                if (t) clearTimeout(t);
                if (!res || !res.ok) return;
                const data = await res.json();
                // Lưu toàn bộ các đợt phát hành thực tế (hỗ trợ bước 1 tháng / 3 tháng / 6 tháng / 1 năm / 2 năm / tất cả)
                const allList = [];
                Object.keys(data || {}).forEach(k => {
                    const item = data[k];
                    const title = String(item && item.itemTitle || '');
                    const m = title.match(/(\d{4})-(\d{2})-(\d{2})/);
                    if (!m) return;
                    const year = parseInt(m[1], 10);
                    const month = parseInt(m[2], 10);
                    const date = `${m[1]}-${m[2]}-${m[3]}`;
                    allList.push({ id: Number(k), date, year, month, label: `${m[2]}/${m[1]}` });
                });
                if (allList.length >= 5) {
                    allList.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
                    this._allWaybackReleases = allList;
                    this._waybackCatalogById = new Map(allList.map(r => [Number(r.id), r]));
                    const curSlot = this.WAYBACK_RELEASES[this.waybackIndex];
                    const keepDate = curSlot ? curSlot.date : null;
                    this._rebuildWaybackSlots(this.waybackStep, keepDate);
                    this._renderTimelineUi();
                    if (this.timelineOpen) this._applyWaybackLayer();
                }
            } catch (_) {
                // Giữ bộ mốc curated offline mặc định 2014–2025 (+ nhận diện thiếu mốc 2026)
            }
        },

        _rebuildWaybackSlots(stepKey, keepDate = null) {
            const validStep = WAYBACK_STEP_OPTIONS.some(s => s.id === stepKey) ? stepKey : '1y';
            this.waybackStep = validStep;
            const slots = buildWaybackTimelineSlots(this._allWaybackReleases, validStep);
            if (!slots.length) return;
            this.WAYBACK_RELEASES = slots;

            if (keepDate) {
                let bestIdx = 0;
                let bestDiff = Infinity;
                const targetTs = Date.parse(keepDate) || 0;
                slots.forEach((s, i) => {
                    const diff = Math.abs((Date.parse(s.date) || 0) - targetTs);
                    if (diff < bestDiff) {
                        bestDiff = diff;
                        bestIdx = i;
                    }
                });
                this.waybackIndex = bestIdx;
            } else {
                // Mặc định chọn mốc mới nhất có dữ liệu ảnh
                let lastValid = slots.length - 1;
                for (let i = slots.length - 1; i >= 0; i--) {
                    if (slots[i].hasData) { lastValid = i; break; }
                }
                this.waybackIndex = lastValid;
            }
        },

        setWaybackStep(stepKey) {
            const curSlot = this.WAYBACK_RELEASES[this.waybackIndex];
            const keepDate = curSlot ? curSlot.date : null;
            this._rebuildWaybackSlots(stepKey, keepDate);
            try {
                if (typeof localStorage !== 'undefined') localStorage.setItem('vn2k_earth_wayback_step', this.waybackStep);
            } catch (_) {}
            this._renderTimelineUi();
            if (this.timelineOpen) this._applyWaybackLayer();
            const stepMeta = WAYBACK_STEP_OPTIONS.find(s => s.id === this.waybackStep);
            if (typeof showToast === 'function' && stepMeta) {
                const availCount = this.WAYBACK_RELEASES.filter(s => s.hasData).length;
                const missingCount = this.WAYBACK_RELEASES.length - availCount;
                const extra = missingCount > 0 ? ` (${availCount} có ảnh, ${missingCount} giai đoạn chưa có ảnh riêng)` : ` (${availCount} mốc)`;
                showToast(`🕒 Bước thời gian: ${stepMeta.label}${extra}`);
            }
        },

        jumpToNearestAvailableWayback(preferDir = -1) {
            const slots = this.WAYBACK_RELEASES || [];
            if (!slots.length) return;
            const cur = this.waybackIndex;
            let bestIdx = -1;
            let bestDist = Infinity;
            for (let i = 0; i < slots.length; i++) {
                if (!slots[i].hasData || i === cur) continue;
                const dist = Math.abs(i - cur);
                const dirBias = (preferDir < 0 && i < cur) || (preferDir > 0 && i > cur) ? -0.1 : 0;
                if (dist + dirBias < bestDist) {
                    bestDist = dist + dirBias;
                    bestIdx = i;
                }
            }
            if (bestIdx >= 0) {
                this.setWaybackIndex(bestIdx);
            }
        },

        toggleTimeline() {
            if (this.timelineOpen) this.closeTimeline();
            else this.openTimeline();
        },

        openTimeline() {
            if (typeof document === 'undefined') return;
            // Khôi phục bước thời gian người dùng đã chọn trước đó (nếu có)
            try {
                if (typeof localStorage !== 'undefined') {
                    const savedStep = localStorage.getItem('vn2k_earth_wayback_step');
                    if (savedStep && savedStep !== this.waybackStep && WAYBACK_STEP_OPTIONS.some(s => s.id === savedStep)) {
                        this._rebuildWaybackSlots(savedStep, null);
                    }
                }
            } catch (_) {}
            this.timelineOpen = true;
            if (!this._waybackFetched) this.refreshWaybackCatalog();
            const bar = document.getElementById('earthTimelineBar');
            if (bar) bar.style.display = 'flex';
            this._bindWaybackViewportMonitor(true);
            this._renderTimelineUi();
            this._applyWaybackLayer();
            this.syncFabButtons();
            if (typeof showToast === 'function') {
                const slot = this.WAYBACK_RELEASES[this.waybackIndex];
                if (slot && !slot.hasData) {
                    showToast(`⚠️ Giai đoạn ${slot.periodLabel} chưa có ảnh vệ tinh riêng!`, true);
                } else {
                    showToast(`🕒 Ảnh vệ tinh lịch sử: ${slot ? (slot.periodLabel + ' • ' + slot.date) : ''}`);
                }
            }
        },

        closeTimeline(silent = false) {
            this.stopTimelinePlay();
            this.timelineOpen = false;
            this._bindWaybackViewportMonitor(false);
            if (this._waybackCheckTimer) {
                clearTimeout(this._waybackCheckTimer);
                this._waybackCheckTimer = null;
            }
            if (typeof document !== 'undefined') {
                const bar = document.getElementById('earthTimelineBar');
                if (bar) bar.style.display = 'none';
            }
            this._removeWaybackLayer();
            this.syncFabButtons();
            if (!silent && typeof showToast === 'function') {
                showToast('🛰️ Đã tắt Ảnh vệ tinh lịch sử, trở về ảnh vệ tinh hiện hành');
            }
        },

        _bindWaybackViewportMonitor(bind) {
            if (this._waybackMonitorMap && this._waybackMoveHandler) {
                try {
                    this._waybackMonitorMap.off('moveend', this._waybackMoveHandler);
                    this._waybackMonitorMap.off('zoomend', this._waybackMoveHandler);
                } catch (_) {}
                this._waybackMonitorMap = null;
            }
            const map = this._getActiveLeafletMap();
            if (!bind || !map || typeof map.on !== 'function') return;
            if (!this._waybackMoveHandler) {
                this._waybackMoveHandler = () => {
                    if (!this.timelineOpen) return;
                    this._scheduleWaybackAvailabilityCheck();
                };
            }
            map.off('moveend', this._waybackMoveHandler);
            map.off('zoomend', this._waybackMoveHandler);
            map.on('moveend', this._waybackMoveHandler);
            map.on('zoomend', this._waybackMoveHandler);
            this._waybackMonitorMap = map;
        },

        _scheduleWaybackAvailabilityCheck() {
            if (this._waybackCheckTimer) clearTimeout(this._waybackCheckTimer);
            this._waybackCheckTimer = setTimeout(() => {
                this._waybackCheckTimer = null;
                if (!this.timelineOpen) return;
                const slot = this.WAYBACK_RELEASES[this.waybackIndex];
                if (slot) this._checkWaybackLocalAvailability(slot);
            }, 420);
        },

        setWaybackIndex(idx) {
            const max = Math.max(0, this.WAYBACK_RELEASES.length - 1);
            this.waybackIndex = Math.max(0, Math.min(max, parseInt(idx, 10) || 0));
            this._renderTimelineUi();
            if (this.timelineOpen) this._applyWaybackLayer();
        },

        stepWayback(delta) {
            this.setWaybackIndex(this.waybackIndex + Number(delta || 0));
        },

        setWaybackOpacity(val) {
            this.waybackOpacity = Math.max(0.15, Math.min(1, parseFloat(val) || 1));
            const lbl = document.getElementById('earthTimelineOpacityVal');
            if (lbl) lbl.textContent = `${Math.round(this.waybackOpacity * 100)}%`;
            if (this._leafletWaybackLayer && this._leafletWaybackLayer.setOpacity) {
                this._leafletWaybackLayer.setOpacity(this.waybackOpacity);
            }
            if (this.map3d && this.map3d.getLayer('earth-wayback-layer')) {
                try { this.map3d.setPaintProperty('earth-wayback-layer', 'raster-opacity', this.waybackOpacity); } catch (_) {}
            }
        },

        toggleTimelinePlay() {
            if (this.timelinePlaying) this.stopTimelinePlay();
            else this.startTimelinePlay();
        },

        startTimelinePlay() {
            this.timelinePlaying = true;
            this._renderTimelineUi();
            if (this.waybackIndex >= this.WAYBACK_RELEASES.length - 1) this.waybackIndex = 0;
            this._applyWaybackLayer();
            this._timelineTimer = setInterval(() => {
                if (!this.timelineOpen || !this.timelinePlaying) {
                    this.stopTimelinePlay();
                    return;
                }
                const next = (this.waybackIndex + 1) % this.WAYBACK_RELEASES.length;
                this.setWaybackIndex(next);
            }, 1800);
        },

        stopTimelinePlay() {
            this.timelinePlaying = false;
            if (this._timelineTimer) {
                clearInterval(this._timelineTimer);
                this._timelineTimer = null;
            }
            this._renderTimelineUi();
        },

        _renderTimelineUi() {
            if (typeof document === 'undefined') return;
            const slot = this.WAYBACK_RELEASES[this.waybackIndex] || this.WAYBACK_RELEASES[0];
            const slider = document.getElementById('earthTimelineSlider');
            if (slider) {
                slider.min = '0';
                slider.max = String(Math.max(0, this.WAYBACK_RELEASES.length - 1));
                slider.value = String(this.waybackIndex);
            }
            const stepSel = document.getElementById('selEarthTimelineStep');
            if (stepSel && stepSel.value !== this.waybackStep) {
                stepSel.value = this.waybackStep;
            }
            const dateBadge = document.getElementById('earthTimelineDate');
            if (dateBadge && slot) {
                if (slot.hasData) {
                    dateBadge.textContent = `${slot.periodLabel || slot.label} (${slot.date})`;
                    dateBadge.classList.remove('is-warn', 'is-empty');
                } else {
                    dateBadge.textContent = `${slot.periodLabel || slot.label} • Chưa có ảnh`;
                    dateBadge.classList.add('is-warn');
                    dateBadge.classList.remove('is-empty');
                }
            }
            const minLbl = document.getElementById('earthTimelineMinYear');
            const maxLbl = document.getElementById('earthTimelineMaxYear');
            if (minLbl && this.WAYBACK_RELEASES[0]) minLbl.textContent = String(this.WAYBACK_RELEASES[0].year);
            if (maxLbl && this.WAYBACK_RELEASES.length) maxLbl.textContent = String(this.WAYBACK_RELEASES[this.WAYBACK_RELEASES.length - 1].year);
            const btnPlay = document.getElementById('btnEarthTimelinePlay');
            if (btnPlay) {
                btnPlay.textContent = this.timelinePlaying ? '⏸' : '▶';
                btnPlay.classList.toggle('active', this.timelinePlaying);
            }
        },

        _renderWaybackStatus(evalRes, slot) {
            this._waybackAvailState = evalRes;
            if (typeof document === 'undefined') return;
            const statusEl = document.getElementById('earthTimelineStatus');
            const dateBadge = document.getElementById('earthTimelineDate');
            if (dateBadge && evalRes) {
                dateBadge.classList.toggle('is-warn', evalRes.state === 'no_release' || evalRes.state === 'reused_older');
                dateBadge.classList.toggle('is-empty', evalRes.state === 'no_tile');
                if (slot && slot.hasData && evalRes.state === 'reused_older' && evalRes.actualRelease) {
                    dateBadge.textContent = `${slot.periodLabel} (Ảnh ${evalRes.actualRelease.label})`;
                } else if (slot && slot.hasData && evalRes.state === 'no_tile') {
                    dateBadge.textContent = `${slot.periodLabel} • Không có ảnh`;
                }
            }
            if (!statusEl || !evalRes) return;

            statusEl.className = 'earth-timeline-status';
            if (evalRes.state === 'available') {
                statusEl.classList.add('is-ok');
                statusEl.innerHTML = `<span class="earth-tl-status-txt">✅ ${escapeHtml(evalRes.message)}</span>`;
            } else if (evalRes.state === 'no_release' || evalRes.state === 'reused_older') {
                statusEl.classList.add('is-warn');
                const jumpBtn = evalRes.state === 'no_release'
                    ? `<button type="button" class="earth-tl-jump-btn" onclick="appEarth.jumpToNearestAvailableWayback(-1)" title="Chuyển nhanh tới mốc gần nhất có ảnh">⏭ Mốc có ảnh gần nhất</button>`
                    : '';
                statusEl.innerHTML = `<span class="earth-tl-status-txt">⚠️ ${escapeHtml(evalRes.message)}</span>${jumpBtn}`;
            } else {
                statusEl.classList.add('is-empty');
                statusEl.innerHTML = `<span class="earth-tl-status-txt">🚫 ${escapeHtml(evalRes.message)}</span><button type="button" class="earth-tl-jump-btn" onclick="appEarth.jumpToNearestAvailableWayback(-1)" title="Chuyển tới mốc có ảnh gần nhất">⏭ Mốc khác</button>`;
            }
        },

        _getActiveCenterZoom() {
            if (this.is3DActive && this.map3d && typeof this.map3d.getCenter === 'function') {
                const c = this.map3d.getCenter();
                return { lat: c.lat, lng: c.lng, zoom: Math.min(18, Math.round(this.map3d.getZoom() || 14)) };
            }
            const map = this._getActiveLeafletMap();
            if (map && typeof map.getCenter === 'function') {
                const c = map.getCenter();
                return { lat: c.lat, lng: c.lng, zoom: Math.min(18, Math.round(map.getZoom() || 14)) };
            }
            return { lat: 10.7769, lng: 106.7009, zoom: 14 };
        },

        async _checkWaybackLocalAvailability(slot) {
            if (!slot) return;
            // Nếu bản thân giai đoạn không có đợt phát hành nào → báo ngay không cần gọi mạng
            if (!slot.hasData || !slot.release) {
                this._renderWaybackStatus(evaluateWaybackTilemapResponse(slot, null, this._waybackCatalogById), slot);
                return;
            }
            // Hiển thị trạng thái khớp danh mục trước, rồi kiểm chứng tilemap theo vị trí thực tế
            const baseEval = evaluateWaybackTilemapResponse(slot, null, this._waybackCatalogById);
            this._renderWaybackStatus(baseEval, slot);

            if (typeof fetch !== 'function') return;
            const { lat, lng, zoom } = this._getActiveCenterZoom();
            const { z, x, y } = latLngToTileXY(lat, lng, zoom);
            const cacheKey = `${slot.release.id}/${z}/${y}/${x}`;
            if (this._waybackTilemapCache.has(cacheKey)) {
                const cached = this._waybackTilemapCache.get(cacheKey);
                this._renderWaybackStatus(evaluateWaybackTilemapResponse(slot, cached, this._waybackCatalogById), slot);
                return;
            }

            const reqId = ++this._waybackCheckReqId;
            try {
                const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
                const res = await fetch(buildWaybackTilemapUrl(slot.release.id, z, y, x), ctrl ? { signal: ctrl.signal } : undefined);
                if (timer) clearTimeout(timer);
                if (reqId !== this._waybackCheckReqId || !this.timelineOpen) return;
                if (!res || !res.ok) return;
                const data = await res.json();
                this._waybackTilemapCache.set(cacheKey, data);
                if (this._waybackTilemapCache.size > 240) {
                    const firstKey = this._waybackTilemapCache.keys().next().value;
                    this._waybackTilemapCache.delete(firstKey);
                }
                const checked = evaluateWaybackTilemapResponse(slot, data, this._waybackCatalogById);
                this._renderWaybackStatus(checked, slot);
            } catch (_) {
                // Mạng chặn CORS/offline → giữ trạng thái kiểm tra theo danh mục & tileerror thật
            }
        },

        _applyWaybackLayer() {
            const slot = this.WAYBACK_RELEASES[this.waybackIndex];
            if (!slot) return;
            this._waybackTileErrorCount = 0;

            const activeRelease = slot.hasData ? slot.release : slot.fallbackRelease;
            if (!activeRelease || !activeRelease.id) {
                this._removeWaybackLayer();
                this._renderWaybackStatus(evaluateWaybackTilemapResponse(slot, null, this._waybackCatalogById), slot);
                return;
            }

            const url = buildWaybackTileUrl(activeRelease.id);

            // 1. Áp lên Leaflet 2D của phân hệ bản đồ đang mở + lắng nghe lỗi tải gạch thật
            const activeMap = this._getActiveLeafletMap();
            if (activeMap && typeof L !== 'undefined') {
                if (this._leafletWaybackLayer && this._leafletWaybackHostMap) {
                    try { this._leafletWaybackHostMap.removeLayer(this._leafletWaybackLayer); } catch (_) {}
                }
                const layer = L.tileLayer(url, {
                    maxZoom: 22,
                    maxNativeZoom: 18,
                    opacity: this.waybackOpacity,
                    crossOrigin: 'anonymous',
                    zIndex: 215
                });
                layer.on('tileerror', () => {
                    if (this._leafletWaybackLayer !== layer || !this.timelineOpen) return;
                    this._waybackTileErrorCount++;
                    if (this._waybackTileErrorCount === 2 && slot.hasData) {
                        this._renderWaybackStatus({
                            state: 'no_tile',
                            actualRelease: null,
                            message: `Giai đoạn ${slot.periodLabel} (${slot.date}) chưa có dữ liệu ảnh ở vị trí/mức zoom hiện tại hoặc mất kết nối máy chủ Esri.`
                        }, slot);
                    }
                });
                this._leafletWaybackLayer = layer.addTo(activeMap);
                this._leafletWaybackHostMap = activeMap;
            }

            // 2. Áp lên MapLibre 3D (nếu đang khởi tạo)
            if (this.map3d) this._applyWayback3D();

            // 3. Kiểm tra và hiển thị thông báo rõ ràng về tình trạng ảnh của giai đoạn đang chọn
            this._checkWaybackLocalAvailability(slot);
        },

        _applyWayback3D() {
            if (!this.map3d || !this.timelineOpen) return;
            const slot = this.WAYBACK_RELEASES[this.waybackIndex];
            const activeRelease = slot ? (slot.hasData ? slot.release : slot.fallbackRelease) : null;
            if (!activeRelease || !activeRelease.id) return;
            const url = buildWaybackTileUrl(activeRelease.id);
            try {
                if (this.map3d.getLayer('earth-wayback-layer')) this.map3d.removeLayer('earth-wayback-layer');
                if (this.map3d.getSource('earth-wayback')) this.map3d.removeSource('earth-wayback');
                this.map3d.addSource('earth-wayback', {
                    type: 'raster',
                    tiles: [url],
                    tileSize: 256,
                    maxzoom: 18
                });
                const beforeId = this.map3d.getLayer('earth-hillshade') ? 'earth-hillshade' : undefined;
                this.map3d.addLayer({
                    id: 'earth-wayback-layer',
                    type: 'raster',
                    source: 'earth-wayback',
                    paint: { 'raster-opacity': this.waybackOpacity }
                }, beforeId);
            } catch (_) {}
        },

        _removeWaybackLayer() {
            if (this._leafletWaybackLayer) {
                const targetMap = this._leafletWaybackHostMap || this._getActiveLeafletMap();
                if (targetMap && typeof targetMap.removeLayer === 'function') {
                    try { targetMap.removeLayer(this._leafletWaybackLayer); } catch (_) {}
                }
                this._leafletWaybackLayer = null;
                this._leafletWaybackHostMap = null;
            }
            if (this.map3d) {
                try {
                    if (this.map3d.getLayer('earth-wayback-layer')) this.map3d.removeLayer('earth-wayback-layer');
                    if (this.map3d.getSource('earth-wayback')) this.map3d.removeSource('earth-wayback');
                } catch (_) {}
            }
        },

        // ---------- 6. OMNIBOX SEARCH (GOOGLE EARTH SEARCH BAR) ----------

        onSearchInput(val) {
            const q = String(val || '').trim();
            const clearBtn = document.getElementById('btnEarthSearchClear');
            if (clearBtn) clearBtn.style.display = q ? 'inline-flex' : 'none';
            if (!q) {
                this._hideSearchDropdown();
                return;
            }
            const parsed = parseSearchInput(q);
            const localItems = this._buildLocalSuggestions(q, parsed);
            this._renderSearchDropdown(localItems, parsed && parsed.type === 'text' && q.length >= 2);

            if (this._searchDebounce) clearTimeout(this._searchDebounce);
            if (parsed && parsed.type === 'text' && q.length >= 2) {
                this._searchDebounce = setTimeout(() => this._fetchOnlineGeocode(q, localItems), 320);
            }
        },

        onSearchKeydown(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.executeSearch();
            } else if (e.key === 'Escape') {
                this._hideSearchDropdown();
            }
        },

        executeSearch(rawQuery) {
            const input = document.getElementById('txtEarthSearch');
            const q = String(rawQuery != null ? rawQuery : (input ? input.value : '')).trim();
            if (!q) return;
            const parsed = parseSearchInput(q);
            if (parsed && (parsed.type === 'wgs84' || parsed.type === 'vn2000')) {
                this.flyToLocation(parsed.lat, parsed.lng, parsed.zoom || 17, parsed.label, parsed);
                this._hideSearchDropdown();
                return;
            }
            if (this._searchResults && this._searchResults.length > 0) {
                const top = this._searchResults[0];
                this.selectSearchResult(0);
                if (top) return;
            }
            this._fetchOnlineGeocode(q, [], true);
        },

        clearSearchInput() {
            const input = document.getElementById('txtEarthSearch');
            if (input) { input.value = ''; input.focus(); }
            const clearBtn = document.getElementById('btnEarthSearchClear');
            if (clearBtn) clearBtn.style.display = 'none';
            this._hideSearchDropdown();
            this.clearSearchPin();
        },

        _buildLocalSuggestions(q, parsed) {
            const items = [];
            if (parsed && (parsed.type === 'wgs84' || parsed.type === 'vn2000')) {
                items.push({
                    icon: '🎯',
                    title: parsed.label,
                    sub: parsed.type === 'vn2000'
                        ? `Bay tới tọa độ VN-2000 → WGS-84 (${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)})`
                        : 'Bay tới tọa độ WGS-84 trực tiếp',
                    lat: parsed.lat,
                    lng: parsed.lng,
                    zoom: parsed.zoom || 17,
                    kind: parsed.type
                });
                return items;
            }

            const nq = normalizeVi(q);
            // 1. Mốc trong dự án hiện tại (ưu tiên cao nhất, 0ms offline)
            const pts = (globalScope.AppState && globalScope.AppState.savedPoints) || [];
            pts.forEach(p => {
                const lat = parseFloat(p.lat), lng = parseFloat(p.lng);
                if (!isFinite(lat) || !isFinite(lng)) return;
                const hay = normalizeVi(`${p.name || ''} ${p.note || ''}`);
                if (hay.includes(nq)) {
                    items.push({
                        icon: '📍',
                        title: String(p.name || 'Mốc dự án'),
                        sub: `Mốc dự án • X=${p.x || '--'} Y=${p.y || '--'}${p.note ? ' • ' + p.note : ''}`,
                        lat,
                        lng,
                        zoom: 18,
                        kind: 'project_point'
                    });
                }
            });

            // 2. Địa giới 34 tỉnh/thành mới offline (nếu có VN_PROVINCES hoặc VN_ADMIN_2025)
            const provCenters = {
                'ha noi': [21.0285, 105.8542], 'tp ho chi minh': [10.7769, 106.7009], 'tp. ho chi minh': [10.7769, 106.7009],
                'da nang': [16.0544, 108.2022], 'hai phong': [20.8449, 106.6881], 'can tho': [10.0452, 105.7469],
                'dong thap': [10.4938, 105.6882], 'an giang': [10.3864, 105.4352], 'dong nai': [10.9574, 106.8427],
                'khanh hoa': [12.2388, 109.1967], 'lam dong': [11.9404, 108.4583], 'quang ninh': [20.9599, 107.0425],
                'hue': [16.4637, 107.5909], 'thanh hoa': [19.8067, 105.7852], 'nghe an': [18.6796, 105.6813],
                'binh duong': [10.9804, 106.6519], 'tay ninh': [11.3100, 106.0983], 'ca mau': [9.1768, 105.1524],
                'lao cai': [22.4809, 103.9755], 'dak lak': [12.6667, 108.0500], 'gia lai': [13.9833, 108.0000]
            };
            Object.keys(provCenters).forEach(k => {
                if (k.includes(nq) && items.length < 6) {
                    const [lat, lng] = provCenters[k];
                    items.push({
                        icon: '🏙️',
                        title: k.replace(/\b\w/g, c => c.toUpperCase()),
                        sub: 'Trung tâm hành chính Việt Nam (offline)',
                        lat,
                        lng,
                        zoom: 12,
                        kind: 'province'
                    });
                }
            });

            return items.slice(0, 8);
        },

        async _fetchOnlineGeocode(q, localItems = [], autoFlyFirst = false) {
            if (typeof fetch !== 'function') return;
            try {
                if (this._searchAbort) this._searchAbort.abort();
                this._searchAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=vn&accept-language=vi&q=${encodeURIComponent(q)}`;
                const res = await fetch(url, this._searchAbort ? { signal: this._searchAbort.signal } : undefined);
                if (!res || !res.ok) return;
                const rows = await res.json();
                const remote = (rows || []).map(r => {
                    const lat = parseFloat(r.lat), lng = parseFloat(r.lon);
                    const parts = String(r.display_name || '').split(',');
                    return {
                        icon: '🌍',
                        title: (parts[0] || q).trim(),
                        sub: parts.slice(1, 4).join(',').trim() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                        lat,
                        lng,
                        zoom: r.type === 'administrative' ? 13 : 16,
                        kind: 'geocode'
                    };
                }).filter(x => isFinite(x.lat) && isFinite(x.lng));

                const merged = [...localItems, ...remote].slice(0, 8);
                if (autoFlyFirst && merged.length > 0) {
                    this.flyToLocation(merged[0].lat, merged[0].lng, merged[0].zoom, merged[0].title, merged[0]);
                    this._hideSearchDropdown();
                    return;
                }
                this._renderSearchDropdown(merged, false);
            } catch (_) {
                // Offline hoặc hủy bỏ request cũ
            }
        },

        _renderSearchDropdown(items, isLoading) {
            if (typeof document === 'undefined') return;
            this._searchResults = items || [];
            const dd = document.getElementById('earthSearchDropdown');
            if (!dd) return;
            if (!this._searchResults.length && !isLoading) {
                dd.innerHTML = `<div class="earth-search-empty">Không tìm thấy địa điểm khớp • Thử nhập X Y (VN-2000) hoặc Lat, Lng</div>`;
                dd.style.display = 'block';
                return;
            }
            const rowsHtml = this._searchResults.map((it, i) => `
                <button type="button" class="earth-search-item" onclick="appEarth.selectSearchResult(${i})">
                    <span class="earth-search-item-ico">${it.icon || '📍'}</span>
                    <span class="earth-search-item-txt">
                        <b>${escapeHtmlSafe(it.title)}</b>
                        <small>${escapeHtmlSafe(it.sub || '')}</small>
                    </span>
                </button>`).join('');
            const loader = isLoading ? `<div class="earth-search-loading">🔍 Đang tìm địa danh trực tuyến...</div>` : '';
            dd.innerHTML = rowsHtml + loader;
            dd.style.display = 'block';
        },

        _hideSearchDropdown() {
            if (typeof document === 'undefined') return;
            const dd = document.getElementById('earthSearchDropdown');
            if (dd) dd.style.display = 'none';
        },

        selectSearchResult(idx) {
            const item = this._searchResults[idx];
            if (!item) return;
            this._hideSearchDropdown();
            const input = document.getElementById('txtEarthSearch');
            if (input) input.value = item.title;
            this.flyToLocation(item.lat, item.lng, item.zoom || 17, item.title, item);
        },

        flyToLocation(lat, lng, zoom = 17, label = 'Vị trí tìm kiếm', meta = {}) {
            if (!isFinite(lat) || !isFinite(lng)) return;
            this._lastSearchPin = { lat, lng, label, meta };

            const hostActionBtn = this.activeHostId === 'transform_map'
                ? `<button type="button" class="btn-sm btn-blue" style="flex:1;height:28px;font-size:11px;" onclick="appEarth.useSearchPinForHost()">🎯 Chọn điểm</button>`
                : (this.activeHostId === 'routing'
                    ? `<button type="button" class="btn-sm btn-blue" style="flex:1;height:28px;font-size:11px;" onclick="appEarth.useSearchPinForHost()">➕ Điểm dừng</button>`
                    : '');
            const hostActionBtn3d = this.activeHostId === 'transform_map'
                ? `<button type="button" onclick="appEarth.useSearchPinForHost()">🎯 Chọn điểm</button>`
                : (this.activeHostId === 'routing'
                    ? `<button type="button" onclick="appEarth.useSearchPinForHost()">➕ Điểm dừng</button>`
                    : '');

            // 1. Bay mượt trên 3D MapLibre nếu đang bật 3D
            if (this.is3DActive && this.map3d) {
                try {
                    this.map3d.flyTo({
                        center: [lng, lat],
                        zoom: Math.min(18.5, Math.max(4, zoom - 0.5)),
                        pitch: Math.max(52, this.map3d.getPitch()),
                        speed: 1.4,
                        curve: 1.45,
                        essential: true
                    });
                    if (this._searchPin3d) this._searchPin3d.remove();
                    if (window.maplibregl) {
                        const vn = this._toVn2000(lat, lng);
                        const html = `
                            <div class="earth-popup-card">
                                <div class="earth-popup-title">📍 ${escapeHtmlSafe(label)}</div>
                                <div class="earth-popup-row"><span>VN-2000:</span> <b>X=${vn.X} • Y=${vn.Y}</b></div>
                                <div class="earth-popup-row"><span>WGS-84:</span> <b>${lat.toFixed(6)}, ${lng.toFixed(6)}</b></div>
                                <div class="earth-popup-actions">
                                    ${hostActionBtn3d}
                                    <button type="button" onclick="appEarth.saveSearchPinToProject()">💾 Lưu mốc</button>
                                    <button type="button" onclick="appEarth.clearSearchPin()">✕</button>
                                </div>
                            </div>`;
                        this._searchPin3d = new window.maplibregl.Marker({ color: '#38bdf8' })
                            .setLngLat([lng, lat])
                            .setPopup(new window.maplibregl.Popup({ offset: 22 }).setHTML(html))
                            .addTo(this.map3d);
                        this._searchPin3d.togglePopup();
                    }
                } catch (_) {}
            }

            // 2. Đồng bộ bay mượt trên Leaflet 2D của phân hệ đang hoạt động
            const map = this._getActiveLeafletMap();
            if (map && typeof L !== 'undefined') {
                try {
                    map.flyTo([lat, lng], Math.min(20, zoom), { duration: 1.1 });
                } catch (_) {
                    map.setView([lat, lng], Math.min(20, zoom));
                }
                if (this._searchPinLeaflet && this._searchPinHostMap) {
                    try { this._searchPinHostMap.removeLayer(this._searchPinLeaflet); } catch (_) {}
                }
                const vn = this._toVn2000(lat, lng);
                const popupHtml = `
                    <div style="min-width:215px;font-size:12px;line-height:1.5;">
                        <div style="font-weight:800;color:#38bdf8;margin-bottom:4px;">📍 ${escapeHtmlSafe(label)}</div>
                        <div>VN-2000: <b>X=${vn.X} • Y=${vn.Y}</b></div>
                        <div>WGS-84: <b>${lat.toFixed(6)}, ${lng.toFixed(6)}</b></div>
                        <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
                            ${hostActionBtn}
                            <button type="button" class="btn-sm btn-green" style="flex:1;height:28px;font-size:11px;" onclick="appEarth.saveSearchPinToProject()">💾 Lưu mốc</button>
                            <button type="button" class="btn-sm btn-red" style="height:28px;padding:0 8px;font-size:11px;" onclick="appEarth.clearSearchPin()">✕</button>
                        </div>
                    </div>`;
                const pinIcon = L.divIcon({
                    className: 'earth-search-pin-wrap',
                    html: '<div class="earth-search-pin-dot"></div>',
                    iconSize: [24, 24],
                    iconAnchor: [12, 12],
                    popupAnchor: [0, -14]
                });
                this._searchPinLeaflet = L.marker([lat, lng], { icon: pinIcon }).addTo(map).bindPopup(popupHtml).openPopup();
                this._searchPinHostMap = map;
            }

            this._updateTelemetry(lat, lng, zoom, this.is3DActive && this.map3d ? this.map3d.getPitch() : 0, null);
            this._schedule2dElevationSample(lat, lng);
        },

        useSearchPinForHost() {
            const pin = this._lastSearchPin;
            if (!pin) return;
            if (this.activeHostId === 'transform_map' && globalScope.appTransformMap) {
                const tm = globalScope.appTransformMap;
                if (tm.mode === 'pick' && tm.pickSubMode === 'multi' && typeof tm.addMultiPoint === 'function') {
                    tm.addMultiPoint(pin.lat, pin.lng);
                } else if (typeof tm.setSinglePoint === 'function') {
                    tm.setSinglePoint(pin.lat, pin.lng);
                }
                if (typeof showToast === 'function') showToast(`🎯 Đã chọn vị trí "${pin.label}" cho Chuyển đổi tọa độ`);
                return;
            }
            if (this.activeHostId === 'routing' && globalScope.appRouting && typeof globalScope.appRouting.addPoint === 'function') {
                globalScope.appRouting.addPoint(pin.lat, pin.lng, pin.label);
                this.syncProjectDataTo3D();
                if (typeof showToast === 'function') showToast(`➕ Đã thêm "${pin.label}" vào lộ trình`);
            }
        },

        clearSearchPin() {
            this._lastSearchPin = null;
            if (this._searchPinLeaflet) {
                const targetMap = this._searchPinHostMap || this._getActiveLeafletMap();
                if (targetMap && typeof targetMap.removeLayer === 'function') {
                    try { targetMap.removeLayer(this._searchPinLeaflet); } catch (_) {}
                }
                this._searchPinLeaflet = null;
                this._searchPinHostMap = null;
            }
            if (this._searchPin3d) {
                try { this._searchPin3d.remove(); } catch (_) {}
                this._searchPin3d = null;
            }
        },

        saveSearchPinToProject() {
            const pin = this._lastSearchPin;
            if (!pin || !globalScope.AppState) return;
            const vn = this._toVn2000(pin.lat, pin.lng);
            const pt = {
                id: 'pt_' + Date.now(),
                name: String(pin.label || 'Điểm tìm kiếm').slice(0, 32),
                x: parseFloat(vn.X),
                y: parseFloat(vn.Y),
                h: isFinite(this._lastTelemetry.elev) ? Number(this._lastTelemetry.elev.toFixed(2)) : 0,
                lat: parseFloat(pin.lat.toFixed(7)),
                lng: parseFloat(pin.lng.toFixed(7)),
                ktt: globalScope.AppState.kttVal,
                mui: globalScope.AppState.muiVal || 3,
                note: 'Ghim từ Earth Search',
                time: new Date().toLocaleString('vi-VN')
            };
            globalScope.AppState.savedPoints = globalScope.AppState.savedPoints || [];
            globalScope.AppState.savedPoints.push(pt);
            if (globalScope.appData && globalScope.appData.saveCurrentProject) globalScope.appData.saveCurrentProject();
            if (globalScope.appMap && globalScope.appMap.loadProjectMarkers) globalScope.appMap.loadProjectMarkers();
            this.syncProjectDataTo3D();
            if (typeof showToast === 'function') showToast(`💾 Đã lưu mốc "${pt.name}" vào dự án hiện tại`);
        },

        // ---------- 7. LIVE GOOGLE EARTH TELEMETRY BAR (VN-2000 + WGS-84 + DEM + EYE ALT) ----------

        bindLeafletTelemetry(targetMap = null) {
            const map = targetMap || this._getActiveLeafletMap();
            if (!map || typeof map.on !== 'function') return;
            if (this._telemetryBoundMaps) {
                if (this._telemetryBoundMaps.has(map)) return;
                this._telemetryBoundMaps.add(map);
            } else {
                if (this._leafletTelemetryBound) return;
            }
            this._leafletTelemetryBound = true;

            map.on('mousemove', (e) => {
                if (this.is3DActive || this._getActiveLeafletMap() !== map) return;
                if (e && e.latlng) {
                    this._updateTelemetry(e.latlng.lat, e.latlng.lng, map.getZoom(), 0, this._lastTelemetry.elev);
                    this._schedule2dElevationSample(e.latlng.lat, e.latlng.lng);
                }
            });
            map.on('moveend zoomend', () => {
                if (this.is3DActive || this._getActiveLeafletMap() !== map) return;
                this.updateProjectTelemetryFromCenter();
            });
        },

        updateProjectTelemetryFromCenter() {
            const map = this._getActiveLeafletMap();
            if (!map || typeof map.getCenter !== 'function') return;
            const c = map.getCenter();
            if (!c || !isFinite(c.lat) || !isFinite(c.lng)) return;
            this._updateTelemetry(c.lat, c.lng, map.getZoom(), 0, this._lastTelemetry.elev);
            this._schedule2dElevationSample(c.lat, c.lng);
        },

        _query3dElevation(lng, lat) {
            if (!this.map3d || typeof this.map3d.queryTerrainElevation !== 'function') return null;
            try {
                const raw = this.map3d.queryTerrainElevation([lng, lat], { exaggerated: false });
                return isFinite(raw) ? raw : null;
            } catch (_) { return null; }
        },

        _updateTelemetryFrom3D(lat, lng) {
            if (!this.map3d) return;
            const elev = this._query3dElevation(lng, lat);
            this._updateTelemetry(lat, lng, this.map3d.getZoom() + 0.5, this.map3d.getPitch(), elev);
        },

        _toVn2000(lat, lng) {
            const conv = typeof convertWgsToVn2k === 'function'
                ? convertWgsToVn2k
                : (globalScope && typeof globalScope.convertWgsToVn2k === 'function' ? globalScope.convertWgsToVn2k : null);
            const ktt = (globalScope.AppState && globalScope.AppState.kttVal) || 105.75;
            const k0 = (globalScope.AppState && globalScope.AppState.scaleFactor) || 0.9999;
            if (!conv) return { X: '--', Y: '--' };
            try {
                const r = conv(lat, lng, ktt, k0);
                return { X: Number(r.X).toFixed(2), Y: Number(r.Y).toFixed(2) };
            } catch (_) {
                return { X: '--', Y: '--' };
            }
        },

        _updateTelemetry(lat, lng, zoom, pitch, elev) {
            this._lastTelemetry = { lat, lng, zoom, pitch, elev };
            if (typeof document === 'undefined') return;
            const elVn = document.getElementById('earthTelVn2k');
            const elWgs = document.getElementById('earthTelWgs');
            const elElev = document.getElementById('earthTelElev');
            const elEye = document.getElementById('earthTelEyeAlt');
            if (!elVn && !elWgs && !elElev && !elEye) return;

            const vn = this._toVn2000(lat, lng);
            if (elVn) elVn.textContent = `X: ${vn.X}  Y: ${vn.Y}`;
            if (elWgs) elWgs.textContent = `${lat.toFixed(5)}°, ${lng.toFixed(5)}°`;
            if (elElev) elElev.textContent = (elev != null && isFinite(elev)) ? `${Math.round(elev)} m` : '-- m';
            if (elEye) elEye.textContent = formatEyeAltitude(computeEyeAltitude(lat, zoom, pitch));
        },

        _schedule2dElevationSample(lat, lng) {
            if (this._elevTimer) clearTimeout(this._elevTimer);
            this._elevTimer = setTimeout(() => {
                this.sampleTerrariumElevation(lat, lng).then(elev => {
                    if (elev != null && isFinite(elev)) {
                        this._lastTelemetry.elev = elev;
                        const elElev = typeof document !== 'undefined' ? document.getElementById('earthTelElev') : null;
                        if (elElev) elElev.textContent = `${Math.round(elev)} m`;
                    }
                }).catch(() => {});
            }, 220);
        },

        async sampleTerrariumElevation(lat, lng) {
            if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
            const z = 11;
            const n = Math.pow(2, z);
            const xFloat = ((lng + 180) / 360) * n;
            const latRad = lat * Math.PI / 180;
            const yFloat = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
            const tx = Math.floor(xFloat), ty = Math.floor(yFloat);
            const px = Math.max(0, Math.min(255, Math.floor((xFloat - tx) * 256)));
            const py = Math.max(0, Math.min(255, Math.floor((yFloat - ty) * 256)));
            const key = `${z}/${tx}/${ty}`;

            let ctx = this._elevTileCache.get(key);
            if (!ctx) {
                const directUrl = TERRARIUM_TILE_URL.replace('{z}', z).replace('{x}', tx).replace('{y}', ty);
                const img = await new Promise((resolve, reject) => {
                    const im = new Image();
                    im.crossOrigin = 'anonymous';
                    im.onload = () => resolve(im);
                    im.onerror = () => {
                        const im2 = new Image();
                        im2.crossOrigin = 'anonymous';
                        im2.onload = () => resolve(im2);
                        im2.onerror = reject;
                        im2.src = `/api/tile-proxy?url=${encodeURIComponent(directUrl)}`;
                    };
                    im.src = directUrl;
                });
                const canvas = document.createElement('canvas');
                canvas.width = 256; canvas.height = 256;
                ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(img, 0, 0);
                if (this._elevTileCache.size > 24) {
                    const oldest = this._elevTileCache.keys().next().value;
                    this._elevTileCache.delete(oldest);
                }
                this._elevTileCache.set(key, ctx);
            }
            const d = ctx.getImageData(px, py, 1, 1).data;
            return decodeTerrariumRgb(d[0], d[1], d[2]);
        }
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = appEarth;
    }
    if (globalScope) {
        globalScope.appEarth = appEarth;
    }
})(typeof window !== 'undefined' ? window : globalThis);
