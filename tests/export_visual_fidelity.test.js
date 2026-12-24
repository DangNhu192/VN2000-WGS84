/**
 * tests/export_visual_fidelity.test.js
 * End-to-end visual fidelity parity verification suite across all MiniCAD export formats
 * (KML, KMZ, GeoJSON, DXF, PDF/SVG/PNG Canvas2D, DGN V7, GPX, WKT, Sync round-trip),
 * plus Field Mode CSS specificity/contrast and semantic HTML checks (Milestone M3 — v2.9.1 / F-034).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const uiPolishCss = fs.readFileSync(path.join(ROOT, 'ui-polish.css'), 'utf8');
const uiSylvaCss = fs.readFileSync(path.join(ROOT, 'ui-sylva.css'), 'utf8');
const fwCss = fs.readFileSync(path.join(ROOT, 'field-workspace.css'), 'utf8');
const mapLayoutCss = fs.readFileSync(path.join(ROOT, 'src/ui/map_layout.css'), 'utf8');

const GisIO = require(path.join(ROOT, 'src/core/gis_io.js'));
const CadGeometryEngine = require(path.join(ROOT, 'src/core/cad_geometry.js'));
const DxfR2000 = require(path.join(ROOT, 'src/core/dxf_writer.js'));

function extractMethod(name, from = 0) {
    const start = appJs.indexOf('\n    ' + name + '(', from);
    if (start < 0) throw new Error('Missing method: ' + name);
    let parenDepth = 0;
    let parenClose = -1;
    for (let j = appJs.indexOf('(', start); j < appJs.length; j++) {
        if (appJs[j] === '(') parenDepth++;
        else if (appJs[j] === ')') {
            parenDepth--;
            if (parenDepth === 0) { parenClose = j; break; }
        }
    }
    const open = appJs.indexOf('{', parenClose);
    let depth = 0;
    for (let j = open; j < appJs.length; j++) {
        if (appJs[j] === '{') depth++;
        else if (appJs[j] === '}') {
            depth--;
            if (depth === 0) return appJs.slice(start + 1, j + 1);
        }
    }
    throw new Error('Unbalanced braces in method: ' + name);
}

function extractTopLevelFunction(name) {
    const start = appJs.indexOf('function ' + name + '(');
    if (start < 0) throw new Error('Missing function: ' + name);
    const open = appJs.indexOf('{', start);
    let depth = 0;
    for (let j = open; j < appJs.length; j++) {
        if (appJs[j] === '{') depth++;
        else if (appJs[j] === '}') {
            depth--;
            if (depth === 0) return appJs.slice(start, j + 1);
        }
    }
    throw new Error('Unbalanced braces in function: ' + name);
}

const cadStart = appJs.indexOf('const appCadTool = {');
const gisStart = appJs.indexOf('const appGis = {');

// Simple local tangent projection shim (consistent reversible VN-2000 <-> WGS-84 for test parity)
const REF_LAT = 10.77;
const REF_LNG = 106.70;
const M_PER_LAT = 110574;
const M_PER_LNG = 109390;
const ORIGIN_N = 1190000;
const ORIGIN_E = 685000;

function convertWgsToVn2k(lat, lng) {
    return {
        X: ORIGIN_N + (lat - REF_LAT) * M_PER_LAT,
        Y: ORIGIN_E + (lng - REF_LNG) * M_PER_LNG
    };
}
function convertVn2kToWgs(x, y) {
    return {
        lat: REF_LAT + (x - ORIGIN_N) / M_PER_LAT,
        lng: REF_LNG + (y - ORIGIN_E) / M_PER_LNG
    };
}
function ptFromLocal(eOff, nOff, name, h = 0, extra = {}) {
    const X = ORIGIN_N + nOff;
    const Y = ORIGIN_E + eOff;
    const w = convertVn2kToWgs(X, Y);
    return Object.assign({ name, x: X, y: Y, lat: w.lat, lng: w.lng, h }, extra);
}

function buildFixture() {
    const layersTable = [
        { id: 'RANH_THUA', name: 'Ranh thửa', color: '#ef4444', visible: true, locked: false },
        { id: 'TIM_DUONG', name: 'Tim đường', color: '#eab308', visible: true, locked: false },
        { id: 'MOC_TOADO', name: 'Mốc tọa độ', color: '#22c55e', visible: true, locked: false },
        { id: 'QUY_HOACH', name: 'Quy hoạch ẩn', color: '#a855f7', visible: false, locked: false }
    ];

    const v1 = ptFromLocal(0, 0, 'M1', 5.25, { style: 'diamond', color: '#facc15', lColor: '#0ea5e9', lPos: 'top', lSize: 14, size: 'lg', note: 'Góc Tây Nam' });
    const v2 = ptFromLocal(30, 0, 'M2', 5.4, { style: 'diamond', color: '#facc15', lColor: '#0ea5e9' });
    const v3 = ptFromLocal(30, 20, 'M3', 5.8, { style: 'diamond', color: '#facc15', lColor: '#0ea5e9' });
    const v4 = ptFromLocal(0, 20, 'M4', 5.6, { style: 'diamond', color: '#facc15', lColor: '#0ea5e9' });

    const savedShapes = [
        {
            id: 'sh_poly',
            name: 'Thửa đất ở',
            shortName: 'T1',
            symbol: 'T1',
            mode: 'polygon',
            color: '#e11d48',
            fillColor: '#e11d48',
            fillOpacity: 0.25,
            weight: 3,
            layer: 'RANH_THUA',
            selected: true,
            labelRotationDeg: 35,
            note: 'Thửa đất ở',
            lPos: 'top',
            lSize: 14,
            lColor: '#0ea5e9',
            vertexSize: 'lg',
            vertices: [v1, v2, v3, v4],
            stats: {
                area: 600, areaFormatted: '600,00', ha: 0.06, haFormatted: '0.0600',
                perimeter: 100, perimeterFormatted: '100.00',
                edges: [
                    { length: 30, lengthFormatted: '30.00' },
                    { length: 20, lengthFormatted: '20.00' },
                    { length: 30, lengthFormatted: '30.00' },
                    { length: 20, lengthFormatted: '20.00' }
                ]
            }
        },
        {
            id: 'sh_line',
            name: 'Tim đường nhựa',
            shortName: 'TD1',
            mode: 'polyline',
            color: '#eab308',
            dashArray: '4, 4',
            layer: 'TIM_DUONG',
            selected: true,
            labelRotationDeg: 15,
            note: 'Tim đường nhựa',
            vertices: [ptFromLocal(-5, 25, 'T1', 4.1), ptFromLocal(35, 25, 'T2', 4.6)],
            stats: {
                area: 0, areaFormatted: '0,00', ha: 0, haFormatted: '0.0000',
                perimeter: 40, perimeterFormatted: '40.00',
                edges: [{ length: 40, lengthFormatted: '40.00' }]
            }
        },
        {
            id: 'sh_pts',
            name: 'Mốc chuẩn',
            shortName: 'MC',
            mode: 'point',
            color: '#22c55e',
            vertexStyle: 'square',
            layer: 'MOC_TOADO',
            selected: true,
            note: 'Mốc chuẩn',
            vertices: [ptFromLocal(15, 10, 'GPS-01', 6.2, { note: 'Mốc gốc cấp IV' })],
            stats: { area: 0, perimeter: 0, edges: [] }
        },
        {
            id: 'sh_hidden',
            name: 'Khối quy hoạch ẩn',
            shortName: 'QH_AN',
            mode: 'polygon',
            color: '#a855f7',
            layer: 'QUY_HOACH',
            selected: true,
            note: 'Không được xuất',
            vertices: [
                ptFromLocal(40, 0, 'H1', 1),
                ptFromLocal(50, 0, 'H2', 1),
                ptFromLocal(50, 10, 'H3', 1)
            ],
            stats: { area: 50, areaFormatted: '50,00', perimeter: 34.14, perimeterFormatted: '34.14', edges: [] }
        }
    ];

    const cStart = ptFromLocal(2, 2);
    const cEnd = ptFromLocal(18, 12);
    const rectC = ptFromLocal(10, 10);
    const rectCorners = [
        ptFromLocal(5, 6), ptFromLocal(15, 6), ptFromLocal(15, 14), ptFromLocal(5, 14)
    ].map(p => [p.lat, p.lng]);
    const dimA = ptFromLocal(0, 0);
    const dimB = ptFromLocal(30, 0);
    const dimV = ptFromLocal(15, 10);
    const angA = ptFromLocal(20, 15); // azimuth ~ 63 deg
    const angB = ptFromLocal(10, 15); // azimuth ~ 315 deg -> wraps across 0 deg

    const annotations = [
        {
            id: 'ann_arrow', type: 'arrow', arrowType: 'double',
            startLat: cStart.lat, startLng: cStart.lng,
            endLat: cEnd.lat, endLng: cEnd.lng,
            arrowText: 'Chiều rộng 12m', color: '#f97316', fontSize: 12, labelRotationDeg: 20
        },
        {
            id: 'ann_rect', type: 'rect',
            lat: rectC.lat, lng: rectC.lng, corners: rectCorners,
            rectName: 'Nhà cấp 4', widthM: 10, lengthM: 8, rectArea: 80,
            rotationDeg: 10, labelRotationDeg: 10, color: '#06b6d4'
        },
        {
            id: 'ann_circle', type: 'circle',
            lat: rectC.lat, lng: rectC.lng, circleName: 'Vùng giếng', color: '#84cc16'
            // radiusM intentionally omitted to verify fallback (never prints undefined)
        },
        {
            id: 'ann_stamp', type: 'stamp',
            lat: ptFromLocal(25, 15).lat, lng: ptFromLocal(25, 15).lng,
            title: 'TEM THỬA T1', color: '#dc2626', labelRotationDeg: 15,
            fields: [
                { key: 'Số nhà', val: 0 },
                null,
                { key: 'Loại đất', val: 'ODT' }
            ]
        },
        {
            id: 'ann_dim_lin', type: 'dim_linear',
            p1Lat: dimA.lat, p1Lng: dimA.lng, p2Lat: dimB.lat, p2Lng: dimB.lng,
            offsetM: 3, color: '#b45309', fontSize: 11
        },
        {
            id: 'ann_dim_ang', type: 'dim_angle',
            vLat: dimV.lat, vLng: dimV.lng,
            aLat: angA.lat, aLng: angA.lng,
            bLat: angB.lat, bLng: angB.lng,
            arcR: 4, color: '#7c3aed', fontSize: 11
        },
        {
            id: 'ann_text', type: 'text',
            lat: ptFromLocal(5, 18).lat, lng: ptFromLocal(5, 18).lng,
            text: 'Lối vào chính', color: '#f43f5e', fontSize: 14, labelRotationDeg: 25
        }
    ];

    return { layersTable, savedShapes, annotations };
}

function createExportHarness() {
    const saved = [];
    const downloaded = [];
    const toasts = [];
    const fx = buildFixture();

    const helpersSrc = [
        extractTopLevelFunction('summaryTablesMode'),
        extractTopLevelFunction('titleBlockLines'),
        extractTopLevelFunction('exportPointRows'),
        extractTopLevelFunction('exportLayerCatalog'),
        extractTopLevelFunction('exportLayerNames'),
        extractTopLevelFunction('exportRasterLayerNames'),
        extractTopLevelFunction('cadParcelNumber'),
        extractTopLevelFunction('cadArea01')
    ].join('\n');

    const gisMethods = ['featuresFromShapes', 'featuresFromAnnotations'].map(m => extractMethod(m, gisStart)).join(',\n');
    const cadMethods = [
        'getLayerById', 'getShapeLayerId', 'cadLayerColorToAci', 'sanitizeLayerId', 'collectExportLayers',
        'getGlyphLayerOf', 'getPointStyleFor', 'getPointColorFor', 'getLabelStyleFor', 'exportGlyphFlag', 'exportLabelAnchor',
        'dxfLayerLineweight', 'dxfCrsLabel', 'dxfEdgeLabelPlacement', 'dxfTableRowsFit',
        'calculatePolygonVisualCenter', 'calculateAreaAndPerimeter', 'getEffectiveStats',
        'computeDimLinearGeom', 'computeDimAngleGeom', 'dimLabelText', 'formatAngleDMS',
        'metricFromLatLng', 'latLngFromMetric', 'drawPointGlyph', '_normalizeVertex', '_getAllExportShapes',
        '_annotationExportFeatures', '_enrichCadKmlFeatures', '_selectedExportShapes', '_shapesForFileExport',
        '_cadBaseName', '_downloadText', '_calculatePaperLayout', '_dgnColorIndex', 'dgnLevelForShape',
        'exportDwg', 'exportPdf', 'exportDgn', 'exportKml', 'exportKmz', 'exportGeoJson', 'exportGpx', 'exportWkt',
        'syncShapesToProjectPoints', 'shapesFromTaggedPoints', 'toCadAscii', 'getProjectStorageKey'
    ].map(m => extractMethod(m, cadStart)).join(',\n');

    // Minimal recording Canvas2D mock
    function makeCanvasMock() {
        const ops = [];
        const ctx = {
            _fill: '', _stroke: '', _dash: [], _font: '', _align: 'left', _base: 'alphabetic',
            get fillStyle() { return this._fill; },
            set fillStyle(v) { this._fill = v; ops.push({ op: 'fillStyle', v }); },
            get strokeStyle() { return this._stroke; },
            set strokeStyle(v) { this._stroke = v; ops.push({ op: 'strokeStyle', v }); },
            get lineWidth() { return this._lw; },
            set lineWidth(v) { this._lw = v; },
            get font() { return this._font; },
            set font(v) { this._font = v; },
            get textAlign() { return this._align; },
            set textAlign(v) { this._align = v; },
            get textBaseline() { return this._base; },
            set textBaseline(v) { this._base = v; },
            save() { ops.push({ op: 'save' }); },
            restore() { ops.push({ op: 'restore' }); },
            clearRect() {},
            beginPath() { ops.push({ op: 'beginPath' }); },
            closePath() { ops.push({ op: 'closePath' }); },
            moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
            lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
            arc(x, y, r, s, e) { ops.push({ op: 'arc', x, y, r, s, e }); },
            rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
            clip() { ops.push({ op: 'clip' }); },
            fill() { ops.push({ op: 'fill', fillStyle: this._fill }); },
            stroke() { ops.push({ op: 'stroke', strokeStyle: this._stroke, dash: this._dash.slice() }); },
            fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this._fill }); },
            strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this._stroke }); },
            fillText(text, x, y) { ops.push({ op: 'fillText', text: String(text), x, y, fillStyle: this._fill }); },
            translate(x, y) { ops.push({ op: 'translate', x, y }); },
            rotate(rad) { ops.push({ op: 'rotate', rad }); },
            scale() {},
            measureText(t) { return { width: String(t || '').length * 6 }; },
            setLineDash(arr) { this._dash = Array.isArray(arr) ? arr.slice() : []; ops.push({ op: 'setLineDash', arr: this._dash.slice() }); },
            drawImage() {},
            createLinearGradient() { return { addColorStop() {} }; }
        };
        return {
            width: 0, height: 0, _ops: ops,
            getContext() { return ctx; },
            toDataURL() { return 'data:image/png;base64,'; }
        };
    }

    const lastCanvas = { current: null };
    const pointStore = {};
    const appData = {
        isProjectInTrash: () => false,
        savePoints(proj, pts) { pointStore[proj] = pts; },
        getPoints(proj) { return pointStore[proj] || []; }
    };

    const sandbox = {
        console,
        Math, Number, String, Boolean, Array, Object, Set, Map, JSON, Date, RegExp, Error, Infinity, NaN,
        isFinite, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
        setTimeout: (fn) => 0,
        clearTimeout: () => {},
        URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
        Blob: class MockBlob {
            constructor(parts, opts) { this.parts = parts; this.type = (opts && opts.type) || ''; }
        },
        document: {
            getElementById: () => null,
            createElement: (tag) => {
                if (tag === 'canvas') {
                    const cv = makeCanvasMock();
                    lastCanvas.current = cv;
                    return cv;
                }
                return { href: '', download: '', style: {}, click() {}, setAttribute() {} };
            },
            body: { appendChild() {}, removeChild() {} }
        },
        AppState: {
            currentProject: 'TestDuAn.csv',
            projectsList: ['TestDuAn.csv'],
            kttVal: 105.75, kttDeg: 105, kttMin: 45, muiVal: 3, scaleFactor: 0.9999,
            provinceName: 'TP.HCM', isPolygonClosed: true
        },
        GisIO,
        CadGeometryEngine,
        DxfR2000,
        EXPORT_BASE_ORDER: [],
        EXPORT_BASEMAPS: {},
        EXPORT_BASEMAP_ALIASES: {},
        EXPORT_TILE_OVERLAYS: {},
        EXPORT_VECTOR_OVERLAYS: { prov34: { label: 'Ranh 34 tỉnh' }, dongthap: { label: 'Xã Đồng Tháp' } },
        _exportOverlayState: () => ({}),
        fillTextFit: (ctx, t, x, y) => ctx.fillText(t, x, y),
        printCrsLabel: () => 'Hệ VN-2000: TP.HCM KTT 105°45\' múi 3°',
        fmtDateVN: (v) => String(v || '24/12/2026'),
        appData,
        convertWgsToVn2k,
        convertVn2kToWgs,
        needLib: () => false,
        showToast: (m, isErr) => toasts.push({ m: String(m), isErr: !!isErr }),
        saveBlobFile: (data, filename, mime) => saved.push({ data, filename, mime }),
        escapeHtml: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    };

    const code = `
        ${helpersSrc}
        const appGis = { ${gisMethods} };
        const appCadTool = { ${cadMethods} };
        this.appGis = appGis;
        this.appCadTool = appCadTool;
    `;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);

    const cad = sandbox.appCadTool;
    cad.layersTable = fx.layersTable;
    cad.savedShapes = fx.savedShapes;
    cad.annotations = fx.annotations;
    cad.vertices = [];
    cad.pointStyles = [{ id: 'circle' }, { id: 'square' }, { id: 'diamond' }, { id: 'triangle' }, { id: 'pin' }, { id: 'cross' }, { id: 'ring' }, { id: 'star' }, { id: 'target' }, { id: 'x' }];
    cad.pointSizes = [{ id: 'sm' }, { id: 'md' }, { id: 'lg' }, { id: 'xl' }];
    cad.dgnLayerLevels = {
        RANH_THUA: [10, 20], NHA_CONGTRINH: [11, 21], TIM_DUONG: [12, 22], QUY_HOACH: [15, 25],
        DIA_VAT: [16, 26], GHI_CHU: [17, 27], MOC_TOADO: [18, 28]
    };
    cad.displaySettings = { showPoints: true, showVertices: true, showLabels: true, showDistances: true, showCenterLabels: true, showAnnotations: true, showBoundaries: true };
    cad._downloadText = (text, filename, mime) => downloaded.push({ text, filename, mime });
    cad._getExportMeta = () => ({
        paper: 'A3', paperW: 420, paperH: 297, paperLabel: 'A3',
        scaleVal: 500, rawScaleVal: '500',
        drawingName: 'Bản đồ thử nghiệm', projectName: 'TestDuAn',
        showPoints: true, showVertices: true, showLabels: true, showDistances: true,
        showCenterLabels: true, showAnnotations: true, showBoundaries: true,
        showGrid: true, showNorth: true, showTitleBlock: true, summaryTables: 'both'
    });

    return { cad, appGis: sandbox.appGis, appData, pointStore, saved, downloaded, toasts, lastCanvas };
}

test('VF.1: KML parity & round-trip preserves dynamic styles, folders, center label, elevation, annotations, and excludes hidden layer', () => {
    const h = createExportHarness();
    h.cad.exportKml();
    assert.equal(h.downloaded.length, 1);
    const kml = h.downloaded[0].text;

    const lastStyle = kml.lastIndexOf('</Style>');
    const firstFolder = kml.indexOf('<Folder>');
    const firstPlacemark = kml.indexOf('<Placemark>');
    assert.ok(lastStyle > 0 && lastStyle < firstFolder && lastStyle < firstPlacemark, 'All <Style> must precede <Folder>/<Placemark>');
    assert.ok(kml.includes('<name>RANH_THUA</name>'));
    assert.ok(kml.includes('<name>TIM_DUONG</name>'));
    assert.ok(kml.includes('<name>MOC_TOADO</name>'));
    assert.ok(!kml.includes('QUY_HOACH') && !kml.includes('Khối quy hoạch ẩn'), 'Hidden layer must be excluded');
    assert.ok(kml.includes('<LineStyle><color>ff481de1</color><width>3</width></LineStyle><PolyStyle><color>40481de1</color></PolyStyle>'), 'Exact #e11d48 line + 25% fill KML color');
    assert.ok(kml.includes('<name>T1</name>'), 'Center symbol label T1 emitted');
    assert.ok(kml.includes(',5.25</coordinates>') || kml.includes(',5.25 '), 'Elevation Z preserved');
    assert.ok(!/<extrude>/.test(kml), 'No <extrude> emitted');
    assert.ok(kml.includes('Chiều rộng 12m') && kml.includes('Nhà cấp 4') && kml.includes('TEM THỬA T1') && kml.includes('Lối vào chính'));

    const parsed = GisIO.parseKml(kml);
    assert.ok(parsed.some(f => f.kind === 'polygon' && f.name === 'Thửa đất ở'));
    assert.ok(parsed.some(f => f.kind === 'line' && f.name === 'Tim đường nhựa'));
    assert.ok(parsed.some(f => f.kind === 'point' && f.name === 'GPS-01'));
    assert.ok(!parsed.some(f => f.name === 'Khối quy hoạch ẩn'));
});

test('VF.2: KMZ parity & round-trip extracts valid doc.kml preserving polygon/line/point, styles, elevation, and annotations', async () => {
    const h = createExportHarness();
    h.cad.exportKmz();
    assert.equal(h.saved.length, 1);
    const bytes = h.saved[0].data;
    assert.equal(bytes[0], 0x50); // P
    assert.equal(bytes[1], 0x4b); // K
    assert.equal(bytes[2], 0x03);
    assert.equal(bytes[3], 0x04);

    const parsed = await GisIO.readKmzBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    assert.ok(parsed.features.some(f => f.kind === 'polygon' && f.name === 'Thửa đất ở'));
    assert.ok(parsed.features.some(f => f.kind === 'line' && f.name === 'Tim đường nhựa'), 'Polyline must NOT collapse into Polygon');
    assert.ok(parsed.features.some(f => f.kind === 'point' && f.name === 'GPS-01'), 'Point must NOT collapse into Polygon');
    assert.ok(!parsed.features.some(f => f.name === 'Khối quy hoạch ẩn'));
    assert.ok(parsed.features.some(f => f.name === 'Lối vào chính'));
});

test('VF.3: GeoJSON RFC 7946 parity preserves simplestyle, metadata, annotations, and excludes hidden layer', () => {
    const h = createExportHarness();
    h.cad.exportGeoJson();
    assert.equal(h.downloaded.length, 1);
    const gj = JSON.parse(h.downloaded[0].text);
    const poly = gj.features.find(f => f.geometry.type === 'Polygon' && f.properties.name === 'Thửa đất ở');
    assert.ok(poly);
    assert.equal(poly.properties.stroke, '#e11d48');
    assert.equal(poly.properties['stroke-width'], 3);
    assert.equal(poly.properties.fill, '#e11d48');
    assert.equal(poly.properties['fill-opacity'], 0.25);
    assert.equal(poly.properties.cad_layer, 'RANH_THUA');
    assert.equal(poly.properties.symbol, 'T1');
    assert.equal(poly.properties.labelRotationDeg, 35);
    assert.equal(poly.properties.note, 'Thửa đất ở');

    const line = gj.features.find(f => f.geometry.type === 'LineString' && f.properties.name === 'Tim đường nhựa');
    assert.ok(line && line.properties.dashArray === '4, 4');
    const pt = gj.features.find(f => f.geometry.type === 'Point' && f.properties.name === 'GPS-01');
    assert.ok(pt && pt.properties.block === 'Mốc chuẩn' && pt.properties.point_style === 'square' && pt.properties.point_color === '#22c55e');
    assert.ok(!gj.features.some(f => f.properties.cad_layer === 'QUY_HOACH'));
    assert.ok(gj.features.some(f => f.properties.cad_layer === 'GHI_CHU' && f.properties.name === 'Lối vào chính'));
});

test('VF.4: DXF live exportDwg() preserves user layer color override, TrueColor 420, DASHED linetype, negated -35° label, double arrow, stamp 0 field (null-safe), CCW dim_angle, and excludes hidden layer', () => {
    const h = createExportHarness();
    h.cad.exportDwg();
    assert.equal(h.saved.length, 1);
    const dxf = h.saved[0].data;

    assert.ok(dxf.includes('2\r\nRANH_THUA\r\n70\r\n0\r\n62\r\n1\r\n'), 'User layersTable red overrides RANH_THUA ACI 5');
    assert.ok(dxf.includes('420\r\n14753096\r\n'), '#e11d48 TrueColor (0xe11d48 = 14753096) emitted');
    assert.ok(dxf.includes('6\r\nDASHED\r\n'), 'Polyline uses DASHED linetype');
    assert.ok(dxf.includes('50\r\n-35.00\r\n'), 'Center label rotation negated for DXF CCW parity');
    assert.ok(dxf.includes('50\r\n-15.00\r\n'), 'Polyline label rotation negated for DXF CCW parity');
    assert.ok(!dxf.includes('QUY_HOACH') && !dxf.includes('QH_AN'), 'Hidden layer excluded from DXF');

    const arrowHeads = dxf.match(/0\r\nSOLID\r\n[\s\S]*?8\r\nCAD_MUITEN\r\n/g) || [];
    assert.equal(arrowHeads.length, 2, 'Double-headed arrow emits 2 SOLID heads');
    assert.ok(dxf.includes('S\\U+1ED1 nh\\U+00E0: 0') || dxf.includes('Số nhà: 0'), 'Stamp numeric 0 field preserved');
    assert.ok(dxf.includes('Lo\\U+1EA1i \\U+0111\\U+1EA5t: ODT') || dxf.includes('Loại đất: ODT'), 'Stamp continues cleanly after null field');
    assert.ok(dxf.includes('0\r\nARC\r\n') && dxf.includes('8\r\nKICH_THUOC\r\n'), 'dim_angle emits ARC entity');
});

test('VF.5: PDF/Canvas2D live exportPdf() preserves color/opacity, dash, rotation, lColor, stamp 0 (null-safe), circle radius fallback, double arrow, and excludes hidden layer', () => {
    const h = createExportHarness();
    h.cad.exportPdf({ target: 'preview' });
    assert.ok(h.lastCanvas.current, 'Canvas mock must be created');
    const ops = h.lastCanvas.current._ops;

    assert.ok(ops.some(o => o.op === 'fillStyle' && o.v === 'rgba(225, 29, 72, 0.25)'), 'Polygon fill uses #e11d48 @ 25%');
    assert.ok(ops.some(o => o.op === 'strokeStyle' && o.v === '#e11d48'), 'Polygon stroke uses #e11d48');
    assert.ok(ops.some(o => o.op === 'setLineDash' && Array.isArray(o.arr) && o.arr.length === 2 && o.arr[0] > 0), 'Polyline uses dashed stroke');
    assert.ok(ops.some(o => o.op === 'rotate' && Math.abs(o.rad - (35 * Math.PI / 180)) < 0.001), 'Center label rotated 35deg');
    assert.ok(ops.some(o => o.op === 'rotate' && Math.abs(o.rad - (15 * Math.PI / 180)) < 0.001), 'Polyline label rotated 15deg');
    assert.ok(ops.some(o => o.op === 'fillText' && o.text === 'M1' && o.fillStyle === '#0ea5e9'), 'Vertex label uses lColor #0ea5e9');
    assert.ok(ops.some(o => o.op === 'fillText' && o.text === 'Số nhà: 0'), 'Stamp numeric 0 field rendered');
    assert.ok(ops.some(o => o.op === 'fillText' && o.text === 'Loại đất: ODT'), 'Stamp skips null field without crash');
    assert.ok(ops.some(o => o.op === 'fillText' && o.text.includes('Vùng giếng (R=10m)')), 'Undefined circle radiusM defaults cleanly to 10m');
    assert.ok(!ops.some(o => o.op === 'fillText' && o.text.includes('undefined')), 'No undefined text rendered');
    assert.ok(!ops.some(o => o.op === 'fillText' && o.text.includes('QH_AN')), 'Hidden layer excluded from Canvas');
});

test('VF.6: DGN V7 binary exportDgn() passes style 0/2, excludes hidden layer, and round-trips through GisIO.readDgn', () => {
    const h = createExportHarness();
    const capturedItems = [];
    const origWriteDgn = GisIO.writeDgn.bind(GisIO);
    GisIO.writeDgn = (items) => {
        capturedItems.push(...items);
        return origWriteDgn(items);
    };
    try {
        h.cad.exportDgn();
    } finally {
        GisIO.writeDgn = origWriteDgn;
    }

    assert.equal(h.saved.length, 1);
    const polyItem = capturedItems.find(it => it.kind === 'shape');
    const lineItem = capturedItems.find(it => it.kind === 'line');
    assert.equal(polyItem.style, 0, 'Solid polygon uses DGN style 0');
    assert.equal(lineItem.style, 2, 'Dashed polyline uses DGN style 2');
    assert.ok(!capturedItems.some(it => it.text === 'QH_AN'), 'Hidden layer excluded from DGN');

    const blob = h.saved[0].data;
    const bytes = blob.parts[0];
    const parsed = GisIO.readDgn(bytes);
    assert.ok(parsed.features.length > 0, 'DGN V7 binary round-trips cleanly');
});

test('VF.7: GPX and WKT exports include elevation/annotations and exclude hidden layer', () => {
    const h = createExportHarness();
    h.cad.exportGpx();
    h.cad.exportWkt();
    assert.equal(h.downloaded.length, 2);
    const gpx = h.downloaded[0].text;
    const wkt = h.downloaded[1].text;

    assert.ok(gpx.includes('<ele>5.25</ele>'), 'GPX preserves elevation');
    assert.ok(gpx.includes('Lối vào chính'), 'GPX includes annotations');
    assert.ok(!gpx.includes('Khối quy hoạch ẩn'), 'GPX excludes hidden layer');

    assert.match(wkt, /POLYGON\s*\(\(/);
    assert.match(wkt, /LINESTRING\s*\(/);
    assert.match(wkt, /POINT\s*\(/);
    assert.equal(wkt.split(/\r?\n/).filter(l => /^POLYGON\s*\(\(/.test(l.trim())).length, 3, 'Visible polygon + rect + circle annotations (hidden polygon excluded)');
});

test('VF.8: syncShapesToProjectPoints() -> shapesFromTaggedPoints() round-trip preserves layer, symbol, label/vertex styles, rotation, and note', () => {
    const h = createExportHarness();
    h.cad.syncShapesToProjectPoints('TestDuAn.csv');
    const pts = h.pointStore['TestDuAn.csv'];
    assert.ok(pts && pts.length > 0);
    const recon = h.cad.shapesFromTaggedPoints(pts, 'TestDuAn.csv');
    const poly = recon.find(s => s.name === 'Thửa đất ở');
    assert.ok(poly);
    assert.equal(poly.layer, 'RANH_THUA');
    assert.equal(poly.symbol, 'T1');
    assert.equal(poly.lPos, 'top');
    assert.equal(poly.lSize, 14);
    assert.equal(poly.lColor, '#0ea5e9');
    assert.equal(poly.vertexSize, 'lg');
    assert.equal(poly.labelRotationDeg, 35);
    assert.equal(poly.vertices[0].note, 'Góc Tây Nam');
    assert.equal(poly.vertices[0].style, 'diamond');
});

test('VF.9: Field Mode CSS specificity/contrast, balanced braces, meta description, and single <h1>', () => {
    // 1. Light + Field Mode specificity fix for #modalExportData
    assert.ok(uiPolishCss.includes('body[data-theme="light"]:not(.field-mode) #modalExportData .modal-box'));
    assert.ok(uiPolishCss.includes('body[data-theme="light"]:not(.field-mode) .export-format-tile.active'));
    assert.ok(uiPolishCss.includes('body.field-mode :is(#modalExportData, #modalCadExportConfig) .modal-box'));
    assert.ok(uiPolishCss.includes('body[data-theme="light"].field-mode #mapCadToolbar'));

    // 2. map_layout.css high-contrast field-mode overrides
    assert.ok(mapLayoutCss.includes('body[data-theme="light"]:not(.field-mode) .cad-ml-north-card.active'));
    assert.ok(mapLayoutCss.includes('body.field-mode .cad-ml-chip.active') && mapLayoutCss.includes('color: #000000 !important;'));
    for (const sel of ['.cad-ml-north-card.active', '.cad-ml-badge', '.cad-ml-mini-btn', '.cad-ml-btn-primary', '.cad-ml-btn-pdf', '.cad-ml-drag-pill']) {
        assert.ok(mapLayoutCss.includes(`body.field-mode ${sel}`), `Missing field-mode override for ${sel}`);
    }

    // 3. Balanced braces across edited CSS files
    for (const [name, css] of [['ui-polish.css', uiPolishCss], ['ui-sylva.css', uiSylvaCss], ['field-workspace.css', fwCss], ['src/ui/map_layout.css', mapLayoutCss]]) {
        const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
        const opens = (clean.match(/\{/g) || []).length;
        const closes = (clean.match(/\}/g) || []).length;
        assert.equal(opens, closes, `Unbalanced braces in ${name}`);
    }

    // 4. Semantic HTML: <meta name="description"> & single <h1>
    assert.match(indexHtml, /<meta\s+name="description"\s+content="[^"]+"/i);
    const h1Matches = indexHtml.match(/<h1\b/gi) || [];
    assert.equal(h1Matches.length, 1, `Expected strictly 1 <h1> in index.html, found ${h1Matches.length}`);
    assert.ok(indexHtml.includes('<h2 id="fwTitle"'));
});
