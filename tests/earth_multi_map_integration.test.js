const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const earthCss = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'earth_glass.css'), 'utf8');
const appEarth = require(path.join(ROOT, 'src', 'core', 'earth_3d.js'));

test('1. Earth Studio registers all 5 map hosts & exports multi-host APIs', () => {
    assert.deepEqual(
        appEarth.EARTH_HOST_IDS,
        ['main', 'transform_map', 'routing', 'live_map', 'stakeout']
    );
    assert.equal(typeof appEarth.attachHost, 'function');
    assert.equal(typeof appEarth.mountMapChrome, 'function');
    assert.equal(typeof appEarth.mountProjectChrome, 'function');
    assert.equal(typeof appEarth.toggle3DForHost, 'function');
    assert.equal(typeof appEarth.toggleTimelineForHost, 'function');
    assert.equal(typeof appEarth.toggleSearchForHost, 'function');
    assert.equal(typeof appEarth.buildHostGeoJson, 'function');
    assert.equal(typeof appEarth.useSearchPinForHost, 'function');
});

test('2. index.html exposes Google Earth buttons across ALL map-related screens with aria-label', () => {
    const requiredButtons = [
        // Main map (Project / MiniCAD / Live GPS)
        { id: 'btnMapFab3D', handler: 'appEarth.toggle3D()' },
        { id: 'btnMapFabWayback', handler: 'appEarth.toggleTimeline()' },
        { id: 'btnMapFabEarthSearch', handler: "appEarth.toggleSearchForHost('main')" },
        // Transform Map (#screen-transform-map)
        { id: 'btnTfMap3D', handler: "appEarth.toggle3DForHost('transform_map')" },
        { id: 'btnTfMapWayback', handler: "appEarth.toggleTimelineForHost('transform_map')" },
        { id: 'btnTfMapSearch', handler: "appEarth.toggleSearchForHost('transform_map')" },
        // Routing Map (#screen-routing)
        { id: 'btnRoutingMap3D', handler: "appEarth.toggle3DForHost('routing')" },
        { id: 'btnRoutingMapWayback', handler: "appEarth.toggleTimelineForHost('routing')" },
        { id: 'btnRoutingMapSearch', handler: "appEarth.toggleSearchForHost('routing')" },
        // Desktop Live Map (#screen-transform)
        { id: 'btnLiveMap3D', handler: "appEarth.toggle3DForHost('live_map')" },
        { id: 'btnLiveMapWayback', handler: "appEarth.toggleTimelineForHost('live_map')" },
        { id: 'btnLiveMapSearch', handler: "appEarth.toggleSearchForHost('live_map')" },
        // Stakeout Mini-Map (#screen-stakeout)
        { id: 'btnStakeoutMap3D', handler: "appEarth.toggle3DForHost('stakeout')" },
        { id: 'btnStakeoutMapWayback', handler: "appEarth.toggleTimelineForHost('stakeout')" }
    ];

    for (const btn of requiredButtons) {
        const re = new RegExp(`<button[^>]*id="${btn.id}"[^>]*>`, 'i');
        const match = html.match(re);
        assert.ok(match, `Missing button #${btn.id} in index.html`);
        assert.ok(match[0].includes(btn.handler), `Button #${btn.id} must call ${btn.handler}`);
        assert.match(match[0], /aria-label="[^"]+"/, `Button #${btn.id} must have non-empty aria-label`);
    }

    assert.ok(html.includes('id="transformLiveMapBody"'), 'Desktop Live Map wrapper #transformLiveMapBody must exist');
});

test('3. UI Isolation (AGENTS.md §2): Earth controls in Transform/Routing/LiveMap/Stakeout never cross-call openProjectMap', () => {
    const tfSection = html.slice(html.indexOf('id="screen-transform-map"'), html.indexOf('id="transformBottomSheet"'));
    assert.ok(tfSection.includes('btnTfMap3D'), 'Transform Map toolbar must contain Earth 3D button');
    assert.ok(!tfSection.includes('openProjectMap'), 'Transform Map must never cross-call openProjectMap');
    assert.ok(!tfSection.includes('mapProjectBar'), 'Transform Map must never render #mapProjectBar');

    const rtSection = html.slice(html.indexOf('id="routingMapFloatingTools"'), html.indexOf('id="routingNavCard"'));
    assert.ok(rtSection.includes('btnRoutingMap3D'), 'Routing Map floating tools must contain Earth 3D button');
    assert.ok(!rtSection.includes('openProjectMap'), 'Routing Map must never cross-call openProjectMap');

    const soSection = html.slice(html.indexOf('id="btnStakeoutMap3D"'), html.indexOf('id="stakeoutLiveMap"'));
    assert.ok(soSection.includes('btnStakeoutMapWayback'), 'Stakeout Map tools must contain Wayback button');
    assert.ok(!soSection.includes('openProjectMap'), 'Stakeout Map must never cross-call openProjectMap');
});

test('4. app.js mounts Earth Studio in MiniCAD & Live GPS Map and cleans up on screen switch', () => {
    assert.ok(appJs.includes("appEarth.mountMapChrome('cad')"), 'openCadMap must mount Earth Studio chrome for cad');
    assert.ok(appJs.includes("appEarth.mountMapChrome('live_gps')"), 'openLiveGpsMap must mount Earth Studio chrome for live_gps');
    assert.ok(appJs.includes('appEarth.mountProjectChrome()'), 'openProjectMap must keep mountProjectChrome()');

    // updateFabControlsVisibility must show 3D & Wayback in cad and live_gps modes
    const fabFnStart = appJs.indexOf('updateFabControlsVisibility(mode)');
    const fabFnEnd = appJs.indexOf('setReferenceLayersInteractive', fabFnStart);
    const fabFn = appJs.slice(fabFnStart, fabFnEnd);
    assert.match(fabFn, /mode === 'cad'[\s\S]*?if \(btn3d\) btn3d\.style\.display = 'flex';[\s\S]*?if \(btnWayback\) btnWayback\.style\.display = 'flex';[\s\S]*?if \(btnEarthSearch\) btnEarthSearch\.style\.display = 'flex';/);
    assert.match(fabFn, /mode === 'live_gps'[\s\S]*?if \(btn3d\) btn3d\.style\.display = 'flex';[\s\S]*?if \(btnWayback\) btnWayback\.style\.display = 'flex';/);
});

test('5. buildHostGeoJson drapes host-specific markers & lines for every map host', () => {
    const prev = {
        AppState: globalThis.AppState,
        appCadTool: globalThis.appCadTool,
        appTransformMap: globalThis.appTransformMap,
        appRouting: globalThis.appRouting,
        appStakeout: globalThis.appStakeout
    };
    try {
        globalThis.AppState = {
            mapMode: 'cad',
            savedPoints: [{ name: 'M1', lat: 10.77, lng: 106.70, x: 1191000, y: 605000, note: 'Mốc chuẩn' }],
            lastGps: { lat: 10.78, lng: 106.71 },
            lastConvertedPoint: { name: 'KQ1', lat: 10.76, lng: 106.69, x: 1190000, y: 604000 },
            multiConvertedResults: [{ name: 'KQ2', lat: 10.765, lng: 106.695, x: 1190500, y: 604500 }]
        };
        globalThis.appCadTool = {
            savedShapes: [{
                name: 'Thửa A',
                mode: 'polygon',
                color: '#22c55e',
                vertices: [
                    { lat: 10.77, lng: 106.70 },
                    { lat: 10.771, lng: 106.70 },
                    { lat: 10.771, lng: 106.701 }
                ]
            }]
        };
        globalThis.appTransformMap = {
            pickedSinglePoint: { name: 'Chấm 1', lat: 10.75, lng: 106.68, x: 1189000, y: 603000 },
            pickedMultiPoints: [{ name: 'Đ1', lat: 10.751, lng: 106.681 }]
        };
        globalThis.appRouting = {
            points: [
                { name: 'Trạm A', lat: 10.77, lng: 106.70 },
                { name: 'Trạm B', lat: 10.79, lng: 106.72 }
            ],
            optimizedRoute: {
                geometry: { coordinates: [[106.70, 10.77], [106.71, 10.78], [106.72, 10.79]] }
            }
        };
        globalThis.appStakeout = {
            selectedPoint: { name: 'Cọc C1', lat: 10.775, lng: 106.705, x: 1191500, y: 605500 }
        };

        const gCad = appEarth.buildHostGeoJson('main');
        assert.equal(gCad.points.features.length, 1);
        assert.equal(gCad.shapes.features.length, 1);
        assert.equal(gCad.shapes.features[0].geometry.type, 'Polygon');

        globalThis.AppState.mapMode = 'live_gps';
        const gGps = appEarth.buildHostGeoJson('main');
        assert.equal(gGps.points.features.length, 1);
        assert.ok(gGps.points.features[0].properties.name.includes('GPS'));

        const gTf = appEarth.buildHostGeoJson('transform_map');
        assert.equal(gTf.points.features.length, 2);

        const gRt = appEarth.buildHostGeoJson('routing');
        assert.equal(gRt.points.features.length, 2);
        assert.equal(gRt.shapes.features.length, 1);
        assert.equal(gRt.shapes.features[0].geometry.type, 'LineString');
        assert.equal(gRt.shapes.features[0].geometry.coordinates.length, 3);

        const gLive = appEarth.buildHostGeoJson('live_map');
        assert.equal(gLive.points.features.length, 2);

        const gSo = appEarth.buildHostGeoJson('stakeout');
        assert.equal(gSo.points.features.length, 2);
        assert.equal(gSo.shapes.features.length, 1);
        assert.equal(gSo.shapes.features[0].geometry.type, 'LineString');
    } finally {
        globalThis.AppState = prev.AppState;
        globalThis.appCadTool = prev.appCadTool;
        globalThis.appTransformMap = prev.appTransformMap;
        globalThis.appRouting = prev.appRouting;
        globalThis.appStakeout = prev.appStakeout;
    }
});

test('6. earth_glass.css includes all multi-host layout rules, Light/Field themes, zero raw vh, balanced braces', () => {
    [
        '.btn-earth-mini',
        '.earth-host-cad',
        '.earth-host-transform-map',
        '.earth-host-routing',
        '.earth-host-live-map',
        '.earth-host-stakeout',
        'body[data-theme="light"] .btn-earth-mini',
        'body.field-mode .btn-earth-mini'
    ].forEach(sel => {
        assert.ok(earthCss.includes(sel), `earth_glass.css missing selector: ${sel}`);
    });
    assert.ok(!/\d+vh\b/.test(earthCss), 'earth_glass.css must not use raw vh units');
    const opens = (earthCss.match(/\{/g) || []).length;
    const closes = (earthCss.match(/\}/g) || []).length;
    assert.equal(opens, closes, 'earth_glass.css braces must be balanced');
});

test('7. UX friendliness & zero-collision polish: #tfMapEarthTools rail, top #toast-msg, guide guard, Stakeout wrap', () => {
    const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const mapfirstCss = fs.readFileSync(path.join(ROOT, 'ui-mapfirst.css'), 'utf8');

    assert.ok(html.includes('id="tfMapEarthTools"'), 'Transform Map must have top-right floating rail #tfMapEarthTools');
    assert.ok(appJs.includes("document.getElementById('tfMapEarthTools')"), 'appTransformMap.ensureMap must protect #tfMapEarthTools click propagation');
    assert.ok(earthCss.includes('.tf-map-earth-tools'), 'earth_glass.css must style .tf-map-earth-tools');

    // checkFirstTimeGuide must skip menu & unmapped keys
    assert.match(appJs, /checkFirstTimeGuide\(featureKey\)[\s\S]{0,300}featureKey === 'menu'[\s\S]{0,80}!this\.guides\[featureKey\]/);

    // #toast-msg must sit at top (not bottom over dock/modals)
    const toastBlock = styleCss.slice(styleCss.indexOf('#toast-msg {'), styleCss.indexOf('#toast-msg.show'));
    assert.match(toastBlock, /top:\s*calc\(/, '#toast-msg must be positioned at top so it never covers bottom dock or modals');

    // Stakeout map toolbar wraps cleanly
    assert.match(mapfirstCss, /#screen-stakeout \.app-card:has\(#stakeoutLiveMap\) \.card-tools\s*\{[^}]*flex-wrap:\s*wrap\s*!important/);
});

