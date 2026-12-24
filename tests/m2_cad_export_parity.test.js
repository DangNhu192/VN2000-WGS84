/**
 * tests/m2_cad_export_parity.test.js
 * Behavioral verification suite for Milestone M2 (Items #8–#16 in PROJECT.md):
 * - #8:  CadGeometryEngine.exportDwgString() LTYPE single-scale & custom layer sanitization/registration
 * - #9:  CadGeometryEngine.mergePolygons() >=3 contiguous shared vertices + self-intersection + area check
 * - #10: collectExportLayers() user color override & exportDwg() entity color/linetype/rotation/annotations
 * - #11: exportPdf() shape.color + 18% fill, dashed polylines, labelRotationDeg, ann.color, dynamic stamp, double arrow
 * - #12: exportDgn() line style index (0 solid / 2 dashed)
 * - #13: XSS escaping in renderAnnotations(), renderGeometry(), renderExportBlockPicker()
 * - #14: executeSplit() & executeMerge() metadata/stats preservation & s2 layer lock check
 * - #15: saveAnnotations() / loadAnnotations() normalized keys (w/ legacy fallback) & syncShapesToProjectPoints()
 * - #16: findShapeAtLatLng(), _snapshotHistory(), calculateAreaAndPerimeter(), setLayerColor(), resetMapChrome()
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const CadGeometryEngine = require(path.join(ROOT, 'src', 'core', 'cad_geometry.js'));

function extractMethod(name, from = 0) {
    const start = appJs.indexOf('\n    ' + name + '(', from);
    if (start < 0) throw new Error('Method not found: ' + name);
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
    throw new Error('Unbalanced braces in: ' + name);
}

const cadStart = appJs.indexOf('const appCadTool = {');

test('M2.8: CadGeometryEngine.exportDwgString() avoids double-scaled LTYPE and sanitizes/registers custom layers', () => {
    const shapes = [
        {
            name: 'Đường điện số 1!',
            isClosed: true,
            points: [
                { x: 100, y: 200, h: 1.5 },
                { x: 120, y: 200, h: 1.6 },
                { x: 120, y: 220, h: 1.5 },
                { x: 100, y: 220, h: 1.4 }
            ]
        }
    ];
    const dxf500 = CadGeometryEngine.exportDwgString(shapes, 'RANH_DAT', { scaleVal: 500 });
    const dxf2000 = CadGeometryEngine.exportDwgString(shapes, 'RANH_DAT', { scaleVal: 2000 });

    // $LTSCALE changes with scale, but DASHED/CENTER LTYPE base lengths stay constant (no S^2 scaling)
    assert.ok(dxf500.includes('$LTSCALE\r\n40\r\n0.5000'));
    assert.ok(dxf2000.includes('$LTSCALE\r\n40\r\n2.0000'));
    assert.ok(dxf500.includes('2\r\nDASHED\r\n70\r\n0\r\n3\r\nDashed\r\n72\r\n65\r\n73\r\n2\r\n40\r\n8.0\r\n49\r\n6.0\r\n49\r\n-2.0\r\n'));
    assert.ok(dxf2000.includes('2\r\nDASHED\r\n70\r\n0\r\n3\r\nDashed\r\n72\r\n65\r\n73\r\n2\r\n40\r\n8.0\r\n49\r\n6.0\r\n49\r\n-2.0\r\n'));
    assert.ok(dxf2000.includes('2\r\nCENTER\r\n70\r\n0\r\n3\r\nCenter\r\n72\r\n65\r\n73\r\n4\r\n40\r\n18.0\r\n49\r\n12.0\r\n49\r\n-2.0\r\n49\r\n2.0\r\n49\r\n-2.0\r\n'));

    // Sanitized custom layer is registered in LAYER table and referenced on LWPOLYLINE
    assert.ok(dxf500.includes('100\r\nAcDbLayerTableRecord\r\n2\r\nDUONG_DIEN_SO_1\r\n'));
    assert.ok(dxf500.includes('100\r\nAcDbEntity\r\n8\r\nDUONG_DIEN_SO_1\r\n'));
    assert.ok(!dxf500.includes('8\r\nĐường điện số 1!\r\n'));
});

test('M2.9: CadGeometryEngine.mergePolygons() merges >=3 contiguous shared vertices with area & self-intersection validation', () => {
    // Two adjacent parcels sharing a 3-vertex stepped boundary: (10,0) -> (10,5) -> (10,10)
    const polyA = [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 10, y: 10 }, { x: 0, y: 10 }
    ];
    const polyB = [
        { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 5 }
    ];
    const res = CadGeometryEngine.mergePolygons(polyA, polyB);
    assert.equal(res.success, true);
    assert.ok(Math.abs(res.totalArea - 200) < 0.01, `Expected 200 m², got ${res.totalArea}`);
    // Interior shared vertex (10,5) must NOT remain in outer ring
    assert.ok(!res.mergedPolygon.some(p => Math.abs(p.x - 10) < 0.01 && Math.abs(p.y - 5) < 0.01));
    assert.equal(res.mergedPolygon.length, 6);
    assert.equal(CadGeometryEngine.findSelfIntersection(res.mergedPolygon), null);

    // Non-contiguous 2 touching vertices (corner/disconnected) must be rejected
    const polyC = [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }
    ];
    const polyD = [
        { x: 10, y: 0 }, { x: 15, y: 2 }, { x: 10, y: 10 }, { x: 18, y: 10 }, { x: 20, y: 0 }
    ];
    const badRes = CadGeometryEngine.mergePolygons(polyC, polyD);
    assert.equal(badRes.success, false);
});

test('M2.10: collectExportLayers() overrides built-in colors & exportDwg() emits color/DASHED/rotation/annotations fixes', () => {
    const methods = ['getLayerById', 'getShapeLayerId', 'cadLayerColorToAci', 'sanitizeLayerId', 'collectExportLayers']
        .map(m => extractMethod(m, cadStart)).join(',\n');
    const api = new Function(`return ({ ${methods} });`)();
    api.layersTable = [
        { id: 'RANH_THUA', name: 'Ranh thửa', color: '#ef4444', visible: true, locked: false },
        { id: 'CUSTOM_L', name: 'Lớp riêng', color: '#00ff00', visible: true, locked: false }
    ];
    const base = [{ name: '0', color: 7 }, { name: 'RANH_THUA', color: 5 }];
    const out = api.collectExportLayers(base, [{ layer: 'RANH_THUA' }, { layer: 'CUSTOM_L' }]);
    assert.equal(out.find(l => l.name === 'RANH_THUA').color, 1, 'User layersTable red (#ef4444) must override default ACI 5');
    assert.equal(out.find(l => l.name === 'CUSTOM_L').color, 3, 'Custom layer #00ff00 maps to ACI 3');

    const dwgSrc = extractMethod('exportDwg', cadStart);
    assert.ok(dwgSrc.includes('62\\r\\n${aci}\\r\\n420\\r\\n${tc}\\r\\n'), 'DXF emits ACI 62 & TrueColor 420');
    assert.ok(dwgSrc.includes("const shapeLtype = (!isClosed || !!shape.dashArray || shape.mode === 'polyline') ? 'DASHED' : null;"));
    assert.ok(dwgSrc.includes('const centerRot = (Number(shape.labelRotationDeg) || 0) ? -(Number(shape.labelRotationDeg) || 0) : 0;'));
    assert.ok(dwgSrc.includes('const isDouble = ann.arrowType === \'double\';') && dwgSrc.includes('addSolid("CAD_MUITEN", x2, y2,'));
    assert.ok(dwgSrc.includes('Array.isArray(ann.fields) && ann.fields.length > 0'));
    assert.ok(dwgSrc.includes('const a0 = g.dir >= 0 ? cadEnd : cadStart;') && dwgSrc.includes('const a1 = g.dir >= 0 ? cadStart : cadEnd;'));
});

test('M2.11: exportPdf() uses shape.color + 18% fill, dashed polylines, labelRotationDeg, ann.color, dynamic stamp, double arrow', () => {
    const pdfSrc = extractMethod('exportPdf', cadStart);
    const shapesAndAnns = pdfSrc.slice(pdfSrc.indexOf('ctx.clip();'));
    assert.ok(!shapesAndAnns.includes("ctx.fillStyle = 'rgba(14, 165, 233, 0.12)';"), 'No hardcoded polygon blue fill');
    assert.ok(!shapesAndAnns.includes("ctx.strokeStyle = '#0284c7';"), 'No hardcoded polygon blue stroke');
    assert.ok(!shapesAndAnns.includes("ctx.fillStyle = 'rgba(236, 72, 153, 0.15)';"), 'No hardcoded pink rect fill');
    assert.ok(!shapesAndAnns.includes("ctx.fillStyle = 'rgba(16, 185, 129, 0.1)';"), 'No hardcoded green circle fill');
    assert.ok(shapesAndAnns.includes('hexToRgba(sColor, sFillOpacity)'));
    assert.ok(shapesAndAnns.includes('ctx.setLineDash('));
    assert.ok(shapesAndAnns.includes('Number(shape.labelRotationDeg) || 0'));
    assert.ok(shapesAndAnns.includes('Array.isArray(ann.fields) && ann.fields.length > 0'));
    assert.ok(shapesAndAnns.includes("const isDouble = ann.arrowType === 'double';"));
});

test('M2.12: exportDgn() passes line style index (0 solid / 2 dashed) to GisIO.writeDgn', () => {
    let captured = null;
    const dgnSrc = extractMethod('exportDgn', cadStart);
    const fn = new Function('GisIO', 'AppState', 'showToast', 'saveBlobFile', 'Blob', `return ({ ${dgnSrc} });`);
    const ctx = fn(
        { writeDgn(items) { captured = items; return new Uint8Array([1]); } },
        {},
        () => {},
        () => {},
        class MockBlob {}
    );
    ctx._shapesForFileExport = () => [
        { mode: 'polygon', color: '#ef4444', layer: 'RANH_THUA', vertices: [{ x: 100, y: 200 }, { x: 110, y: 200 }, { x: 110, y: 210 }] },
        { mode: 'polyline', color: '#eab308', layer: 'TIM_DUONG', vertices: [{ x: 100, y: 200 }, { x: 120, y: 200 }] },
        { mode: 'polygon', color: '#22c55e', dashArray: '4,4', layer: 'RANH_THUA', vertices: [{ x: 120, y: 200 }, { x: 130, y: 200 }, { x: 130, y: 210 }] }
    ];
    ctx._getExportMeta = () => ({});
    ctx._calculatePaperLayout = () => ({ scaleVal: 500 });
    ctx._dgnColorIndex = () => 1;
    ctx.dgnLevelForShape = () => 10;
    ctx.sanitizeLayerId = id => id || 'RANH_THUA';
    ctx.getShapeLayerId = sh => sh.layer || 'RANH_THUA';
    ctx._cadBaseName = () => 'Test';
    ctx.exportDgn();

    assert.ok(Array.isArray(captured) && captured.length >= 3);
    assert.equal(captured.find(it => it.kind === 'shape' && it.pts[0][0] === 200 && it.pts[1][0] === 200).style, 0, 'Solid polygon uses style 0');
    assert.equal(captured.find(it => it.kind === 'line').style, 2, 'Polyline uses dashed style 2');
    assert.equal(captured.find(it => it.kind === 'shape' && it.pts[0][0] === 200 && it.pts[1][0] === 200 && it.pts[2][0] === 210).style, 0);
    const dashedPoly = captured.filter(it => it.kind === 'shape')[1];
    assert.equal(dashedPoly.style, 2, 'Polygon with dashArray uses style 2');
});

test('M2.13: XSS escaping in renderAnnotations(), renderGeometry(), and renderExportBlockPicker()', () => {
    const annSrc = extractMethod('renderAnnotations', cadStart);
    assert.ok(annSrc.includes('escapeHtml(ann.arrowText'));
    assert.ok(annSrc.includes('escapeHtml(ann.rectName'));
    assert.ok(annSrc.includes('escapeHtml(title)'));
    assert.ok(annSrc.includes('escapeHtml(f.key)'));
    assert.ok(annSrc.includes('escapeHtml(f.val'));
    assert.ok(annSrc.includes('escapeHtml(ann.circleName'));
    assert.ok(annSrc.includes('escapeHtml(ann.text'));

    const geomSrc = extractMethod('renderGeometry', cadStart);
    assert.ok(geomSrc.includes('escapeHtml(shape.name'));
    assert.ok(geomSrc.includes('escapeHtml(blockSymbol)'));

    const pickerSrc = extractMethod('renderExportBlockPicker', cadStart);
    assert.ok(pickerSrc.includes('escapeHtml(s.name'));
});

test('M2.14: executeSplit() & executeMerge() preserve metadata/stats and executeMerge() blocks locked s2', () => {
    const toasts = [];
    const mockApp = new Function(
        'CadGeometryEngine', 'AppState', 'showToast', 'triggerHaptic', 'convertVn2kToWgs', 'document',
        `return ({ ${extractMethod('executeSplit', cadStart)}, ${extractMethod('executeMerge', cadStart)} });`
    )(
        CadGeometryEngine,
        { kttVal: 105, scaleFactor: 0.9999, currentProject: 'P1' },
        (m) => toasts.push(String(m)),
        () => {},
        () => ({ lat: 10, lng: 106 }),
        { getElementById: () => null }
    );
    mockApp.savedShapes = [
        {
            id: 's1', name: 'Thửa 1', shortName: 'T1', mode: 'polygon', color: '#ff5500', layer: 'RANH_THUA',
            symbol: 'T1', note: 'Ghi chú giữ nguyên', vertexStyle: 'square', lColor: '#ffffff', labelRotationDeg: 25,
            vertices: [{ x: 0, y: 0, lat: 10, lng: 106 }, { x: 20, y: 0, lat: 10, lng: 106.001 }, { x: 20, y: 10, lat: 10.001, lng: 106.001 }, { x: 0, y: 10, lat: 10.001, lng: 106 }]
        },
        {
            id: 's2', name: 'Thửa Khóa', shortName: 'T2', mode: 'polygon', color: '#00ff00', layer: 'LOCKED_L',
            vertices: [{ x: 20, y: 0, lat: 10, lng: 106.001 }, { x: 30, y: 0, lat: 10, lng: 106.002 }, { x: 30, y: 10, lat: 10.001, lng: 106.002 }, { x: 20, y: 10, lat: 10.001, lng: 106.001 }]
        }
    ];
    mockApp.isShapeLayerLocked = (s) => s.layer === 'LOCKED_L';
    mockApp.pushHistoryState = () => {};
    mockApp.saveShapesForProject = () => {};
    mockApp.persistSession = () => {};
    mockApp.renderGeometry = () => {};
    mockApp.renderBlocksPanel = () => {};
    mockApp.calculateAreaAndPerimeter = (verts) => ({ area: 100, areaFormatted: '100,00', ha: 0.01, haFormatted: '0.0100', perimeter: 40, perimeterFormatted: '40.00', edges: verts.map(() => ({ length: 10 })) });

    // Merge must fail when s2 is locked
    mockApp.executeMerge(0, 1);
    assert.equal(mockApp.savedShapes.length, 2, 'Locked s2 must prevent merge');
    assert.ok(toasts.some(t => t.includes('khóa')));

    // Split preserves metadata & populates stats.edges
    mockApp.splitTargetShapeIdx = 0;
    mockApp.splitLinePoints = [{ x: 8, y: -5 }, { x: 8, y: 15 }];
    mockApp.executeSplit();
    assert.equal(mockApp.savedShapes.length, 3);
    assert.equal(mockApp.savedShapes[0].note, 'Ghi chú giữ nguyên');
    assert.equal(mockApp.savedShapes[0].vertexStyle, 'square');
    assert.equal(mockApp.savedShapes[0].labelRotationDeg, 25);
    assert.ok(mockApp.savedShapes[0].stats.edges.length > 0);
});

test('M2.15: saveAnnotations()/loadAnnotations() normalize key with legacy fallback & syncShapesToProjectPoints() preserves note/styles', () => {
    const store = new Map();
    const localStorageMock = {
        getItem: k => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v))
    };
    const appMock = new Function(
        'AppState', 'localStorage', 'sanitizeUserFields',
        `return ({ ${extractMethod('saveAnnotations', cadStart)}, ${extractMethod('loadAnnotations', cadStart)} });`
    )({ currentProject: 'DuAn.csv' }, localStorageMock, x => x);
    appMock.getProjectStorageKey = p => String(p).replace(/\.[^/.]+$/, '');
    appMock.renderAnnotations = () => {};

    // Legacy raw-key fallback
    store.set('vn2k_cad_annotations_DuAn.csv', JSON.stringify([{ id: 'a1', type: 'text', text: 'Legacy' }]));
    appMock.loadAnnotations();
    assert.equal(appMock.annotations.length, 1);
    assert.equal(appMock.annotations[0].text, 'Legacy');

    // Normalized save key
    appMock.saveAnnotations();
    assert.ok(store.has('vn2k_cad_annotations_DuAn'));

    // syncShapesToProjectPoints preserves v.note and shape/vertex style fields
    let savedPts = null;
    const syncFn = new Function(
        'AppState', 'appData', 'showToast',
        `return ({ ${extractMethod('syncShapesToProjectPoints', cadStart)} });`
    )(
        { currentProject: 'DuAn', muiVal: 3, kttDeg: 105, kttMin: 0, projectsList: ['DuAn'] },
        { savePoints: (_p, pts) => { savedPts = pts; } },
        () => {}
    );
    syncFn.POINT_SYNC_VERTEX_LIMIT = 5000;
    syncFn.savedShapes = [{
        id: 'sh1', name: 'Thửa A', mode: 'polygon', color: '#ef4444', layer: 'RANH_THUA',
        symbol: 'A', lPos: 'top', lSize: 14, lColor: '#ffffff', vertexSize: 'lg', labelRotationDeg: 15,
        vertices: [{ name: 'M1', x: 1000, y: 2000, lat: 10, lng: 106, note: 'Mốc bê tông', snapSource: 'GPS' }]
    }];
    syncFn.syncShapesToProjectPoints('DuAn');
    assert.equal(savedPts.length, 1);
    assert.equal(savedPts[0].note, 'Mốc bê tông', 'v.note must not be overwritten by snapSource');
    assert.equal(savedPts[0].layer, 'RANH_THUA');
    assert.equal(savedPts[0].symbol, 'A');
    assert.equal(savedPts[0].lPos, 'top');
    assert.equal(savedPts[0].lSize, 14);
    assert.equal(savedPts[0].lColor, '#ffffff');
    assert.equal(savedPts[0].vertexSize, 'lg');
    assert.equal(savedPts[0].labelRotationDeg, 15);
});

test('M2.16: findShapeAtLatLng() skips hidden/unselected shapes, _snapshotHistory() deep-clones, calculateAreaAndPerimeter() avoids mutation, setLayerColor() keeps custom overrides, resetMapChrome() clears cad-mode', () => {
    // 1. findShapeAtLatLng skips hidden & unselected
    const hitFn = new Function('AppState', 'convertWgsToVn2k', `return ({ ${extractMethod('findShapeAtLatLng', cadStart)} });`)(
        { kttVal: 105, scaleFactor: 0.9999 },
        () => ({ X: 5, Y: 5 })
    );
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    hitFn.savedShapes = [
        { name: 'Unselected', selected: false, layer: 'RANH_THUA', vertices: sq },
        { name: 'Hidden', selected: true, layer: 'HID', vertices: sq },
        { name: 'Visible', selected: true, layer: 'RANH_THUA', vertices: sq }
    ];
    hitFn.getShapeLayerId = s => s.layer;
    hitFn.getLayerById = id => ({ visible: id !== 'HID' });
    assert.equal(hitFn.findShapeAtLatLng(10, 106), 2);

    // 2. _snapshotHistory deep-clones fields, customEdges, stats.edges
    const histFn = new Function(`return ({ ${extractMethod('_snapshotHistory', cadStart)} });`)();
    histFn.vertices = [];
    histFn.savedShapes = [{ id: 's', vertices: [], customEdges: [{ len: 1 }], stats: { edges: [{ length: 1 }] } }];
    histFn.annotations = [{ id: 'a', type: 'stamp', fields: [{ key: 'K', val: 'V' }] }];
    const snap = histFn._snapshotHistory('test');
    histFn.annotations[0].fields[0].val = 'MUTATED';
    histFn.savedShapes[0].customEdges[0].len = 99;
    histFn.savedShapes[0].stats.edges[0].length = 99;
    assert.equal(snap.annotations[0].fields[0].val, 'V');
    assert.equal(snap.savedShapes[0].customEdges[0].len, 1);
    assert.equal(snap.savedShapes[0].stats.edges[0].length, 1);

    // 3. calculateAreaAndPerimeter does not mutate caller array
    const calcFn = new Function('AppState', 'convertWgsToVn2k', `return ({ ${extractMethod('calculateAreaAndPerimeter', cadStart)} });`)(
        { kttVal: 105, scaleFactor: 0.9999 },
        () => ({ X: 99999, Y: 99999 })
    );
    calcFn._normalizeVertex = (p) => ({ ...p, x: p.x + 1 });
    const caller = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    calcFn.calculateAreaAndPerimeter(caller, 'polygon', false);
    assert.equal(caller[0].x, 0, 'Caller vertex array must not be mutated');

    // 4. setLayerColor preserves custom overrides
    const colFn = new Function('AppState', 'showToast', `return ({ ${extractMethod('setLayerColor', cadStart)} });`)(
        { currentProject: 'P1' }, () => {}
    );
    colFn.layersTable = [{ id: 'L1', name: 'L1', color: '#ef4444' }];
    colFn.savedShapes = [
        { layer: 'L1', color: '#ef4444' },
        { layer: 'L1', color: '#ff00ff' },
        { layer: 'L1', color: '#ef4444', customColor: true }
    ];
    colFn.getLayerById = id => colFn.layersTable.find(l => l.id === id);
    colFn.saveLayersTable = () => {};
    colFn.saveShapesForProject = () => {};
    colFn.persistSession = () => {};
    colFn.renderGeometry = () => {};
    colFn.renderBlocksPanel = () => {};
    colFn.renderLayersList = () => {};
    colFn.updateCurrentLayerBadge = () => {};
    colFn.setLayerColor('L1', '#0000ff');
    assert.equal(colFn.savedShapes[0].color, '#0000ff', 'Shape matching old layer color updates');
    assert.equal(colFn.savedShapes[1].color, '#ff00ff', 'Shape with different custom hex preserved');
    assert.equal(colFn.savedShapes[2].color, '#ef4444', 'Shape with customColor=true preserved');

    // 5. resetMapChrome removes cad-mode defensively
    const removed = [];
    const chromeFn = new Function('document', `return ({ ${extractMethod('resetMapChrome')} });`)({
        getElementById: () => null,
        body: { classList: { remove: c => removed.push(c) } }
    });
    chromeFn.resetMapChrome();
    assert.ok(removed.includes('cad-mode'));
});
