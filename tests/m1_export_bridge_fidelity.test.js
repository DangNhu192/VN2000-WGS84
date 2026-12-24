/**
 * Focused verification suite for Milestone M1:
 * Export Bridge & KML/KMZ/GeoJSON Fidelity
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const GisIO = require('../src/core/gis_io.js');

const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

function extractMethod(name, from = 0) {
    const start = appJs.indexOf('\n    ' + name + '(', from);
    if (start < 0) throw new Error('Missing method: ' + name);
    let parenDepth = 0, parenClose = -1;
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

test('M1.1: GisIO.hexToKmlColor converts #rgb/#rrggbb/#rrggbbaa + alpha to lowercase aabbggrr', () => {
    assert.equal(GisIO.hexToKmlColor('#ff0000', 1), 'ff0000ff');
    assert.equal(GisIO.hexToKmlColor('#0f0', 0.5), '8000ff00');
    assert.equal(GisIO.hexToKmlColor('#38bdf8', 0.18), '2ef8bd38');
    assert.equal(GisIO.hexToKmlColor('112233', 0), '00332211');
    assert.equal(GisIO.hexToKmlColor('#ff000080', null), '800000ff');
    assert.equal(GisIO.hexToKmlColor('#123456', 2), 'ff563412');
    assert.equal(GisIO.hexToKmlColor('#123456', -1), '00563412');
});

test('M1.2: GisIO.toKmlText emits deduplicated dynamic <Style> BEFORE <Folder>/<Placemark>, center labels, no extrude, no external Google PNG', () => {
    const feats = [
        {
            kind: 'polygon',
            name: 'Thửa 1',
            note: 'Đất ở',
            rings: [[
                { lng: 106.7, lat: 10.77, h: 5.25 },
                { lng: 106.701, lat: 10.77, h: 5.25 },
                { lng: 106.701, lat: 10.771, h: 5.25 },
                { lng: 106.7, lat: 10.771, h: 5.25 }
            ]],
            properties: {
                cad_layer: 'RANH_THUA',
                stroke: '#ef4444',
                'stroke-width': 2.5,
                fill: '#ef4444',
                'fill-opacity': 0.18,
                symbol: '1'
            }
        },
        {
            kind: 'polygon',
            name: 'Thửa 2',
            rings: [[
                { lng: 106.702, lat: 10.77, h: 3 },
                { lng: 106.703, lat: 10.77, h: 3 },
                { lng: 106.703, lat: 10.771, h: 3 }
            ]],
            properties: {
                cad_layer: 'RANH_THUA',
                color: '#ef4444',
                fillOpacity: 0.18,
                weight: 2.5
            }
        },
        {
            kind: 'line',
            name: 'Tim đường',
            rings: [[{ lng: 106.7, lat: 10.77, h: 1.5 }, { lng: 106.702, lat: 10.772, h: 2.1 }]],
            properties: { cad_layer: 'TIM_DUONG', color: '#eab308', weight: 3 }
        },
        {
            kind: 'point',
            name: 'Ghi chú A',
            rings: [[{ lng: 106.7005, lat: 10.7705, h: 0 }]],
            properties: { cad_layer: 'GHI_CHU', color: '#f8fafc', isLabelOnly: true, fontSize: 14 }
        }
    ];
    const kml = GisIO.toKmlText(feats, { name: 'Test Project' });

    const lastStyleClose = kml.lastIndexOf('</Style>');
    const firstFolder = kml.indexOf('<Folder>');
    const firstPlacemark = kml.indexOf('<Placemark>');
    assert.ok(lastStyleClose > 0 && lastStyleClose < firstFolder, 'All <Style> must precede <Folder>');
    assert.ok(lastStyleClose < firstPlacemark, 'All <Style> must precede <Placemark>');

    // Deduplication: Thửa 1 and Thửa 2 share exact same poly style (#ef4444, 2.5, 0.18)
    const polyStyles = kml.match(/<Style id="[^"]+"><LineStyle><color>ff4444ef<\/color><width>2\.5<\/width><\/LineStyle><PolyStyle><color>2e4444ef<\/color><\/PolyStyle><\/Style>/g) || [];
    assert.equal(polyStyles.length, 1, 'Identical polygon styles must be deduplicated');

    // No extrude & no broken external Google PNG URL
    assert.ok(!/<extrude>/.test(kml), 'Must not emit <extrude>');
    assert.ok(!kml.includes('maps.google.com/mapfiles/kml/shapes'), 'Must not rely on external Google PNG URL');

    // Elevation Z preserved
    assert.ok(kml.includes('106.7,10.77,5.25'), 'Polygon Z preserved');
    assert.ok(kml.includes('106.702,10.772,2.1'), 'Line Z preserved');

    // Folders created per layer
    assert.ok(kml.includes('<name>RANH_THUA</name>'));
    assert.ok(kml.includes('<name>TIM_DUONG</name>'));
    assert.ok(kml.includes('<name>GHI_CHU</name>'));

    // Center label placemark emitted for Thửa 1 (has symbol '1') with transparent icon scale 0
    assert.ok(kml.includes('<IconStyle><scale>0</scale></IconStyle>'));
    assert.ok(kml.includes('<name>1</name>'));
});

test('M1.3: appCadTool._getAllExportShapes filters hidden layers and preserves full metadata', () => {
    const cadStart = appJs.indexOf('const appCadTool = {');
    const src = extractMethod('_getAllExportShapes', cadStart);
    const layers = [
        { id: 'RANH_THUA', color: '#ef4444', visible: true },
        { id: 'AN_DI', color: '#a855f7', visible: false }
    ];
    const ctx = {
        savedShapes: [
            {
                id: 's1', name: 'Thửa 12', mode: 'polygon', layer: 'RANH_THUA',
                vertices: [{ lat: 10.77, lng: 106.7, x: 1, y: 2 }],
                note: 'Ghi chú quan trọng',
                vertexStyle: 'diamond', vertexColor: '#ff0000', vertexSize: 'lg',
                lPos: 'top', lSize: 16, lColor: '#00ff00',
                labelRotationDeg: 35, locked: true, visible: true, fillOpacity: 0.25, dashArray: '4,4'
            },
            {
                id: 's2', name: 'Lớp ẩn', mode: 'polygon', layer: 'AN_DI',
                vertices: [{ lat: 10.77, lng: 106.7, x: 1, y: 2 }]
            }
        ],
        vertices: [],
        getShapeLayerId: (s) => s.layer || 'RANH_THUA',
        getLayerById: (id) => layers.find(l => l.id === id) || null,
        _normalizeVertex: (v) => Object.assign({}, v),
        getEffectiveStats: () => ({ area: 100, perimeter: 40 })
    };
    const fn = new Function('AppState', 'cadParcelNumber', `return ({ ${src} });`)(
        { currentProject: '' },
        (s, i) => s.symbol || String(i + 1)
    )._getAllExportShapes;

    const visibleOnly = fn.call(ctx);
    assert.equal(visibleOnly.length, 1, 'Hidden layer shape must be excluded by default');
    const s = visibleOnly[0];
    assert.equal(s.note, 'Ghi chú quan trọng');
    assert.equal(s.color, '#ef4444', 'Falls back to resolved layer color when shape.color is missing');
    assert.equal(s.layer_color, '#ef4444');
    assert.equal(s.vertexStyle, 'diamond');
    assert.equal(s.vertexColor, '#ff0000');
    assert.equal(s.vertexSize, 'lg');
    assert.equal(s.lPos, 'top');
    assert.equal(s.lSize, 16);
    assert.equal(s.lColor, '#00ff00');
    assert.equal(s.labelRotationDeg, 35);
    assert.equal(s.locked, true);
    assert.equal(s.fillOpacity, 0.25);
    assert.equal(s.dashArray, '4,4');

    const withHidden = fn.call(ctx, { includeHidden: true });
    assert.equal(withHidden.length, 2, 'includeHidden: true includes hidden layer shapes');
});

test('M1.4: appGis.featuresFromShapes emits style + simplestyle fields and featuresFromAnnotations handles all 7 types', () => {
    const gisStart = appJs.indexOf('const appGis = {');
    const fsSrc = extractMethod('featuresFromShapes', gisStart);
    const faSrc = extractMethod('featuresFromAnnotations', gisStart);
    const gis = new Function(`return ({ ${fsSrc}, ${faSrc} });`)();

    const sf = gis.featuresFromShapes([
        {
            name: 'Thửa A', mode: 'polygon', layer: 'RANH_THUA', color: '#ef4444', layer_color: '#ef4444',
            symbol: '12', note: 'Đất TCLN', labelRotationDeg: 25, fillOpacity: 0.22, dashArray: '',
            stats: { area: 500, perimeter: 90 },
            vertices: [{ lat: 10.77, lng: 106.7, h: 2 }, { lat: 10.771, lng: 106.7, h: 2 }, { lat: 10.771, lng: 106.701, h: 2 }]
        }
    ]);
    assert.equal(sf.length, 1);
    const p = sf[0].properties;
    assert.equal(p.color, '#ef4444');
    assert.equal(p.stroke, '#ef4444');
    assert.equal(p['stroke-width'], 2.5);
    assert.equal(p.fill, '#ef4444');
    assert.equal(p['fill-opacity'], 0.22);
    assert.equal(p.symbol, '12');
    assert.equal(p.labelRotationDeg, 25);
    assert.equal(p.layer_color, '#ef4444');
    assert.equal(p.note, 'Đất TCLN');

    const anns = [
        { type: 'arrow', arrowType: 'double', startLat: 10.77, startLng: 106.7, endLat: 10.771, endLng: 106.701, arrowText: '12.5m', color: '#0ea5e9', labelRotationDeg: 15 },
        { type: 'rect', rectName: 'Nhà C4', widthM: 5, lengthM: 10, rectArea: 50, color: '#ec4899', corners: [[10.77, 106.7], [10.7701, 106.7], [10.7701, 106.7001], [10.77, 106.7001]] },
        { type: 'circle', circleName: 'Vùng đệm', lat: 10.77, lng: 106.7, radiusM: 15, color: '#10b981' },
        { type: 'stamp', lat: 10.77, lng: 106.7, title: 'TEM MỚI', fields: [{ key: 'Chủ đất', val: 'Nguyễn Văn A' }], color: '#38bdf8' },
        { type: 'dim_linear', startLat: 10.77, startLng: 106.7, endLat: 10.7702, endLng: 106.7002, color: '#facc15' },
        { type: 'dim_angle', id: 'da1', color: '#facc15' },
        { type: 'text', lat: 10.7705, lng: 106.7005, text: 'Ghi chú hiện trường', color: '#ffffff', bgColor: '#000000', fontSize: 14, labelRotationDeg: 45 }
    ];
    const af = gis.featuresFromAnnotations(anns, {
        computeDimAngleGeom: () => ({ arcPts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }),
        latLngFromMetric: (x, y) => [10.77 + y * 0.0001, 106.7 + x * 0.0001],
        dimLabelText: () => '90°'
    });
    const types = new Set(af.map(f => f.properties.annotation_type));
    for (const expected of ['arrow', 'arrow_label', 'rect', 'circle', 'stamp', 'dim_linear', 'dim_angle', 'text']) {
        assert.ok(types.has(expected), `Missing annotation feature type: ${expected}`);
    }
    const circleFeat = af.find(f => f.properties.annotation_type === 'circle');
    assert.equal(circleFeat.kind, 'polygon');
    assert.equal(circleFeat.rings[0].length, 65, 'Circle tessellated with 64 segments (65 closed vertices)');
    const stampFeat = af.find(f => f.properties.annotation_type === 'stamp');
    assert.equal(stampFeat.name, 'TEM MỚI');
    assert.ok(stampFeat.note.includes('Chủ đất: Nguyễn Văn A'));
});

test('M1.5: appCadTool.exportKmz / appData.exportKmzFile unify through GisIO.toKmlText + writeKmz and exportTxt uses _downloadText', async () => {
    const cadStart = appJs.indexOf('const appCadTool = {');
    const dataStart = appJs.indexOf('const appData = {');
    const cadKmz = extractMethod('exportKmz', cadStart);
    const dataKmz = extractMethod('exportKmzFile', dataStart);
    const cadTxt = extractMethod('exportTxt', cadStart);
    const buildProjKml = extractMethod('_buildProjectKml', dataStart);

    assert.ok(cadKmz.includes('GisIO.toKmlText(') && cadKmz.includes('GisIO.writeKmz('));
    assert.ok(!/<extrude>/.test(cadKmz) && !/ff00ffff/.test(cadKmz));
    assert.ok(dataKmz.includes('_buildProjectKml(') && dataKmz.includes('GisIO.writeKmz('));
    assert.ok(!/<Polygon>/.test(dataKmz));
    assert.ok(buildProjKml.includes('GisIO.toKmlText('));
    assert.ok(!buildProjKml.includes('PolyStyle></Style></Style>'));
    assert.ok(cadTxt.includes('this._downloadText(') && !cadTxt.includes('URL.revokeObjectURL'));

    // Round-trip KMZ generated by GisIO.toKmlText + GisIO.writeKmz
    const kml = GisIO.toKmlText([
        { kind: 'line', name: 'Tuyến 1', rings: [[{ lng: 106.7, lat: 10.77, h: 4.5 }, { lng: 106.701, lat: 10.771, h: 5.0 }]], properties: { cad_layer: 'TIM_DUONG', color: '#eab308' } }
    ], { name: 'KMZ_Test' });
    const bytes = GisIO.writeKmz(kml, { entryName: 'doc.kml' });
    const parsed = await GisIO.readKmzBuffer(bytes, 'test.kmz');
    assert.equal(parsed.ok, true);
    assert.equal(parsed.counts.lines, 1);
    assert.equal(parsed.counts.polygons, 0, 'Polyline must stay a LineString inside KMZ, never forced into Polygon');
    assert.equal(parsed.features[0].rings[0][0].h, 4.5);
});

test('M1.6: Export block picker resolves shapes by s.id when a layer is hidden', () => {
    const cadStart = appJs.indexOf('const appCadTool = {');
    const pickerSrc = extractMethod('renderExportBlockPicker', cadStart);
    const selectAllSrc = extractMethod('toggleSelectAllExportBlocks', cadStart);
    const toggleSrc = extractMethod('toggleExportBlock', cadStart);
    const allSrc = extractMethod('_getAllExportShapes', cadStart);

    const listEl = { innerHTML: '' };
    const countEl = { innerText: '' };
    const areaEl = { innerText: '' };
    const haEl = { innerText: '' };
    const fakeDoc = {
        getElementById(id) {
            if (id === 'cadExportBlockPickerList') return listEl;
            if (id === 'cadExportSelectedCount') return countEl;
            if (id === 'cadExportSelectedArea') return areaEl;
            if (id === 'cadExportSelectedHa') return haEl;
            return null;
        }
    };

    const layers = [
        { id: 'HIDDEN_L', color: '#a855f7', visible: false },
        { id: 'VIS_L', color: '#ef4444', visible: true }
    ];
    const methods = new Function('document', 'AppState', 'cadParcelNumber', `return ({ ${allSrc}, ${pickerSrc}, ${selectAllSrc}, ${toggleSrc} });`)(
        fakeDoc,
        { currentProject: '' },
        (s, i) => s.symbol || String(i + 1)
    );
    const ctx = Object.assign({
        savedShapes: [
            { id: 's_hidden', name: 'Hidden', mode: 'polygon', layer: 'HIDDEN_L', selected: true, vertices: [{ lat: 10.77, lng: 106.7, x: 1, y: 2 }] },
            { id: 's_vis', name: 'Visible', mode: 'polygon', layer: 'VIS_L', selected: true, vertices: [{ lat: 10.77, lng: 106.7, x: 1, y: 2 }] }
        ],
        vertices: [],
        _draftSelected: true,
        _exportBlockFilter: '',
        getShapeLayerId: (s) => s.layer || 'VIS_L',
        getLayerById: (id) => layers.find(l => l.id === id) || null,
        _normalizeVertex: (v) => Object.assign({}, v),
        getEffectiveStats: () => ({ area: 120, perimeter: 44 }),
        checkScalePaperFit: () => {},
        renderBlockList: () => {}
    }, methods);

    ctx.renderExportBlockPicker();
    assert.ok(listEl.innerHTML.includes("toggleExportBlock('s_vis', this.checked)"), 'Checkbox must pass shape id instead of filtered index');

    ctx.toggleExportBlock('s_vis', false);
    assert.equal(ctx.savedShapes[0].selected, true, 'Hidden shape must remain untouched');
    assert.equal(ctx.savedShapes[1].selected, false, 'Visible shape must be toggled off');

    ctx.toggleSelectAllExportBlocks(true);
    assert.equal(ctx.savedShapes[0].selected, true, 'Hidden shape unchanged by Select All');
    assert.equal(ctx.savedShapes[1].selected, true, 'Visible shape re-selected by Select All');

    ctx.savedShapes[0].selected = false;
    ctx.toggleSelectAllExportBlocks(false);
    assert.equal(ctx.savedShapes[0].selected, false, 'Hidden shape unchanged by Deselect All');
    assert.equal(ctx.savedShapes[1].selected, false, 'Visible shape deselected by Deselect All');

    ctx.toggleExportBlock('active_draft', false);
    assert.equal(ctx._draftSelected, false, 'active_draft toggles _draftSelected');
});

test('M1.7: GisIO.hexToKmlColor respects embedded #rrggbbaa/#rgba alpha, ignores empty/boolean alpha, clamps +-Infinity', () => {
    assert.equal(GisIO.hexToKmlColor('#ff000080'), '800000ff');
    assert.equal(GisIO.hexToKmlColor('#f008'), '880000ff');
    assert.equal(GisIO.hexToKmlColor('#f008', null), '880000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', ''), 'ff0000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', '   '), 'ff0000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', false), 'ff0000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', null), 'ff0000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', undefined), 'ff0000ff');
    assert.equal(GisIO.hexToKmlColor('#ff000080', ''), '800000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', -Infinity), '000000ff');
    assert.equal(GisIO.hexToKmlColor('#ff0000', Infinity), 'ff0000ff');
});

test('M1.8: GisIO.toGeoJsonText preserves top-level f.note into properties.note when unset/empty', () => {
    const geo = JSON.parse(GisIO.toGeoJsonText([
        { kind: 'point', name: 'P1', note: 'Ghi chú điểm', rings: [[{ lng: 106.7, lat: 10.77, h: 0 }]], properties: { cad_layer: 'GHI_CHU' } },
        { kind: 'line', name: 'L1', note: 'Ghi chú tuyến', rings: [[{ lng: 106.7, lat: 10.77, h: 0 }, { lng: 106.71, lat: 10.77, h: 0 }]], properties: { note: '' } },
        { kind: 'polygon', name: 'A1', note: 'Fallback note', rings: [[{ lng: 106.7, lat: 10.77, h: 0 }, { lng: 106.71, lat: 10.77, h: 0 }, { lng: 106.71, lat: 10.78, h: 0 }]], properties: { note: 'Explicit note' } }
    ]));
    assert.equal(geo.features[0].properties.note, 'Ghi chú điểm');
    assert.equal(geo.features[1].properties.note, 'Ghi chú tuyến');
    assert.equal(geo.features[2].properties.note, 'Explicit note', 'Explicit properties.note must not be overwritten');
});

test('M1.9: appCadTool._getAllExportShapes forwards fillColor and weight', () => {
    const cadStart = appJs.indexOf('const appCadTool = {');
    const src = extractMethod('_getAllExportShapes', cadStart);
    assert.ok(src.includes('layer: s.layer ||') && src.includes('layer: this.currentLayer ||'), 'Must preserve cadcraft_layers literals');
    const fn = new Function('AppState', 'cadParcelNumber', `return ({ ${src} });`)(
        { currentProject: '' },
        (s, i) => s.symbol || String(i + 1)
    )._getAllExportShapes;
    const out = fn.call({
        savedShapes: [{
            id: 's1', name: 'Thửa màu', mode: 'polygon', layer: 'RANH_THUA',
            color: '#ef4444', fillColor: '#00ff00', weight: 4.5, fillOpacity: 0.42,
            vertices: [{ lat: 10.77, lng: 106.7, x: 1, y: 2 }]
        }],
        vertices: [],
        getShapeLayerId: (s) => s.layer || 'RANH_THUA',
        getLayerById: () => ({ id: 'RANH_THUA', color: '#ef4444', visible: true }),
        _normalizeVertex: (v) => Object.assign({}, v),
        getEffectiveStats: () => ({ area: 100, perimeter: 40 })
    });
    assert.equal(out[0].fillColor, '#00ff00');
    assert.equal(out[0].weight, 4.5);
});

test('M1.10: appGis.featuresFromShapes point mode preserves s.note on top-level feature', () => {
    const gisStart = appJs.indexOf('const appGis = {');
    const fsSrc = extractMethod('featuresFromShapes', gisStart);
    const gis = new Function(`return ({ ${fsSrc} });`)();
    const feats = gis.featuresFromShapes([{
        id: 'p1', name: 'Mốc', mode: 'point', note: 'Ghi chú cấp shape',
        vertices: [{ name: 'M1', lat: 10.77, lng: 106.7, h: 10 }]
    }]);
    assert.equal(feats.length, 1);
    assert.equal(feats[0].note, 'Ghi chú cấp shape');
    assert.equal(feats[0].properties.note, 'Ghi chú cấp shape');
});

test('M1.11: appGis.featuresFromAnnotations handles malformed dim_linear, null stamp fields, numeric 0, and radiusM === 0', () => {
    const gisStart = appJs.indexOf('const appGis = {');
    const faSrc = extractMethod('featuresFromAnnotations', gisStart);
    const gis = new Function(`return ({ ${faSrc} });`)();
    const out = gis.featuresFromAnnotations([
        { type: 'dim_linear', startLat: 10.77, startLng: 106.7, endLat: 10.771, endLng: 106.701 },
        { type: 'circle', circleName: 'Zero', lat: 10.77, lng: 106.7, radiusM: 0 },
        { type: 'stamp', lat: 10.77, lng: 106.7, title: 'TEM', fields: [null, undefined, { key: 'Tầng', val: 0 }, { key: 'Trống', val: '' }] }
    ], {
        computeDimLinearGeom: () => ({}),
        latLngFromMetric: () => [10.77, 106.7]
    });
    assert.equal(out.filter(f => f.properties.annotation_type === 'circle').length, 0, 'radiusM === 0 must be skipped, not defaulted to 10');
    const stamp = out.find(f => f.properties.annotation_type === 'stamp');
    assert.ok(stamp, 'Stamp feature emitted');
    assert.ok(stamp.note.includes('Tầng: 0'), 'Numeric 0 in stamp field must be preserved as "0"');
    assert.ok(stamp.note.includes('Trống: --'), 'Empty string in stamp field displays "--"');
});

test('M1.12: GisIO.toKmlText strips illegal XML 1.0 control characters', () => {
    const kml = GisIO.toKmlText([
        {
            kind: 'point',
            name: 'Bad\x00\x08\x0B\x0C\x1FCtrl',
            description: 'Desc\x08Html',
            descriptionIsHtml: true,
            rings: [[{ lng: 106.7, lat: 10.77, h: 0 }]],
            properties: { cad_layer: 'L\x07A' }
        }
    ], { name: 'Proj\x02Name' });
    assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(kml), 'KML output must not contain illegal XML 1.0 control chars');
    assert.ok(kml.includes('<name>BadCtrl</name>'));
    assert.ok(kml.includes('<![CDATA[DescHtml]]>'));
});

test('M1.13: appData._buildProjectKml fallback emits geomFeatures and exportKmzFile guards saveBlobFile', () => {
    const dataStart = appJs.indexOf('const appData = {');
    const buildSrc = extractMethod('_buildProjectKml', dataStart);
    const kmzSrc = extractMethod('exportKmzFile', dataStart);
    assert.ok(kmzSrc.includes("typeof saveBlobFile === 'function'"), 'exportKmzFile must guard saveBlobFile existence');

    const fn = new Function('escapeXml', `return ({ ${buildSrc} });`)(
        (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    )._buildProjectKml;
    const kml = fn(
        [{ name: 'M1', lat: 10.77, lng: 106.7, h: 2 }],
        {
            geometry: [
                { kind: 'line', name: 'Tuyến A', rings: [[{ lng: 106.7, lat: 10.77, h: 0 }, { lng: 106.71, lat: 10.77, h: 1 }]], properties: { perimeter_m: 100 } },
                { kind: 'polygon', name: 'Thửa B', rings: [[{ lng: 106.7, lat: 10.77, h: 0 }, { lng: 106.71, lat: 10.77, h: 0 }, { lng: 106.71, lat: 10.78, h: 0 }]], properties: { area_m2: 200, perimeter_m: 60 } }
            ]
        },
        'FallbackProj'
    );
    assert.ok(kml.includes('<Point>'));
    assert.ok(kml.includes('<LineString>'), 'Fallback must emit LineString geomFeatures');
    assert.ok(kml.includes('<Polygon>'), 'Fallback must emit Polygon geomFeatures');
    assert.ok(kml.lastIndexOf('</Style>') < kml.indexOf('<Placemark>'), 'Styles must precede Placemarks in fallback');
});

