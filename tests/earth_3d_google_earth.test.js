const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const appEarth = require(path.join(ROOT, 'src/core/earth_3d.js'));
const GisIO = require(path.join(ROOT, 'src/core/gis_io.js'));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const earthCss = fs.readFileSync(path.join(ROOT, 'src/ui/earth_glass.css'), 'utf8');
const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const proxyJs = fs.readFileSync(path.join(ROOT, 'api/tile-proxy.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

test('Earth 3D: Terrarium DEM decoding & Eye Altitude calculation match Google Earth physics', () => {
  // Sea level (0m) = RGB(128, 0, 0) -> (128*256 + 0 + 0) - 32768 = 0
  assert.equal(appEarth.decodeTerrariumRgb(128, 0, 0), 0);
  // Fansipan ~3143m -> 3143 + 32768 = 35911 -> R=140, G=71, B=0 -> 140*256 + 71 - 32768 = 3143
  assert.equal(appEarth.decodeTerrariumRgb(140, 71, 0), 3143);
  // Below sea level (-10m)
  assert.equal(Math.round(appEarth.decodeTerrariumRgb(127, 246, 0)), -10);

  // Eye altitude decreases cleanly as zoom increases & tilts lower at higher pitch
  const altZ10 = appEarth.computeEyeAltitude(10.77, 10, 0);
  const altZ16 = appEarth.computeEyeAltitude(10.77, 16, 0);
  const altZ16Tilted = appEarth.computeEyeAltitude(10.77, 16, 65);
  assert.ok(altZ10 > altZ16 * 30, 'Eye Altitude tại zoom 10 phải cao hơn zoom 16 rõ rệt');
  assert.ok(altZ16Tilted < altZ16, 'Nghiêng camera 3D phải hạ độ cao mắt (Eye Altitude)');
  assert.match(appEarth.formatEyeAltitude(450), /450 m/);
  assert.match(appEarth.formatEyeAltitude(12450), /12,45 km/);
});

test('Earth 3D: Omnibox Search parses WGS-84 Decimal, DMS, VN-2000 X/Y, and free text', () => {
  // 1. WGS-84 decimal
  const wgs = appEarth.parseSearchInput('10.7769, 106.7009');
  assert.equal(wgs.type, 'wgs84');
  assert.ok(Math.abs(wgs.lat - 10.7769) < 1e-6 && Math.abs(wgs.lng - 106.7009) < 1e-6);

  // 2. WGS-84 DMS
  const dms = appEarth.parseSearchInput(`10°46'36.8"N 106°42'03.2"E`);
  assert.equal(dms.type, 'wgs84');
  assert.ok(Math.abs(dms.lat - 10.776888) < 1e-3 && Math.abs(dms.lng - 106.700888) < 1e-3);

  // 3. VN-2000 X/Y with custom converter stub
  const vn = appEarth.parseSearchInput('X=1191997.82, Y=603862.71', {
    ktt: 105.75,
    k0: 0.9999,
    convertVn2kToWgs: () => ({ lat: '10.776900', lng: '106.700900' })
  });
  assert.equal(vn.type, 'vn2000');
  assert.ok(Math.abs(vn.x - 1191997.82) < 1e-3 && Math.abs(vn.y - 603862.71) < 1e-3);
  assert.ok(Math.abs(vn.lat - 10.7769) < 1e-5);

  // 4. Text place query
  const txt = appEarth.parseSearchInput('Cầu Mỹ Thuận');
  assert.equal(txt.type, 'text');
  assert.equal(txt.query, 'Cầu Mỹ Thuận');
});

test('Earth 3D: Historical Satellite Wayback catalog & 3D Project GeoJSON builder', () => {
  assert.ok(appEarth.WAYBACK_RELEASES.length >= 10, 'Phải có tối thiểu 10 mốc ảnh vệ tinh lịch sử 2014–2025');
  assert.equal(appEarth.WAYBACK_RELEASES[0].year, 2014);
  const url = appEarth.buildWaybackTileUrl(appEarth.WAYBACK_RELEASES[0].id);
  assert.match(url, /wayback\.maptiles\.arcgis\.com\/.*\/10\/\{z\}\/\{y\}\/\{x\}/);

  const geo = appEarth.buildProjectGeoJson(
    [{ name: 'M1', lat: 10.7769, lng: 106.7009, x: 1191997.82, y: 603862.71 }],
    [{
      name: 'Thửa 1',
      mode: 'polygon',
      color: '#34d399',
      vertices: [
        { lat: 10.7769, lng: 106.7009 },
        { lat: 10.7774, lng: 106.7009 },
        { lat: 10.7774, lng: 106.7015 }
      ]
    }]
  );
  assert.equal(geo.points.features.length, 1);
  assert.equal(geo.shapes.features.length, 1);
  assert.equal(geo.shapes.features[0].geometry.type, 'Polygon');
  // Ring auto-closed
  const ring = geo.shapes.features[0].geometry.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1]);
});

test('Google Earth KMZ: Pure-JS writeKmz & readKmzBuffer roundtrip (STORE + DEFLATE)', async () => {
  const sampleKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Dự án Mẫu</name>
  <Placemark><name>Mốc DC01</name><Point><coordinates>106.7009,10.7769,12.5</coordinates></Point></Placemark>
  <Placemark><name>Thửa A</name><Polygon><outerBoundaryIs><LinearRing><coordinates>106.7009,10.7769,0 106.7015,10.7769,0 106.7015,10.7775,0 106.7009,10.7769,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`;

  // 1. STORE roundtrip via GisIO.writeKmz -> GisIO.readKmzBuffer
  const kmzBytes = GisIO.writeKmz(sampleKml, { entryName: 'doc.kml' });
  assert.equal(kmzBytes[0], 0x50); // 'P'
  assert.equal(kmzBytes[1], 0x4b); // 'K'
  const parsedStore = await GisIO.readKmzBuffer(kmzBytes, 'du_an.kmz');
  assert.equal(parsedStore.ok, true);
  assert.equal(parsedStore.format, 'kmz');
  assert.equal(parsedStore.innerKmlName, 'doc.kml');
  assert.equal(parsedStore.counts.points, 1);
  assert.equal(parsedStore.counts.polygons, 1);

  // 2. DEFLATE (method 8) KMZ generated like Google Earth Pro desktop
  const kmlBuf = Buffer.from(sampleKml, 'utf8');
  const deflated = zlib.deflateRawSync(kmlBuf);
  const nameBuf = Buffer.from('doc.kml', 'utf8');
  const lh = Buffer.alloc(30 + nameBuf.length);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4);
  lh.writeUInt16LE(0x0800, 6);
  lh.writeUInt16LE(8, 8); // DEFLATE
  lh.writeUInt32LE(deflated.length, 18);
  lh.writeUInt32LE(kmlBuf.length, 22);
  lh.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(lh, 30);

  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0x0800, 8);
  cd.writeUInt16LE(8, 10); // DEFLATE
  cd.writeUInt32LE(deflated.length, 20);
  cd.writeUInt32LE(kmlBuf.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(0, 42);
  nameBuf.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(lh.length + deflated.length, 16);

  const deflateKmz = Buffer.concat([lh, deflated, cd, eocd]);
  const parsedDeflate = await GisIO.readKmzBuffer(deflateKmz, 'google_earth_pro.kmz');
  assert.equal(parsedDeflate.ok, true);
  assert.equal(parsedDeflate.counts.points, 1);
  assert.equal(parsedDeflate.counts.polygons, 1);
});

test('Earth 3D UI Isolation, Glass Design System, Proxy Whitelist & PWA Cache Integrity', () => {
  // 1. HTML DOM presence & hidden-by-default isolation
  for (const id of ['earth3dCanvas', 'earthSearchBox', 'earthCompassHud', 'earthTimelineBar', 'earthTelemetryBar', 'btnMapFab3D', 'btnMapFabWayback']) {
    assert.ok(html.includes(`id="${id}"`), `index.html phải có phần tử #${id}`);
  }
  assert.match(html, /value="kmz"[^>]*>\.kmz/, 'Hộp xuất phải có định dạng .kmz');

  // 2. UI Isolation hooks in app.js
  assert.match(appJs, /appEarth\.unmountAllChrome\(\)/, 'resetMapChrome() phải dọn sạch Earth 3D chrome');
  assert.match(appJs, /appEarth\.mountProjectChrome\(\)/, 'openProjectMap() phải bật Earth Project chrome');
  assert.match(appJs, /btnMapFab3D[\s\S]*?btnMapFabWayback/, 'updateFabControlsVisibility() phải cách ly 2 nút Earth chỉ hiện ở Project Map');

  // 3. CSS quality: balanced braces, zero raw vh, Dark + Light + Field Mode
  const openBraces = (earthCss.match(/\{/g) || []).length;
  const closeBraces = (earthCss.match(/\}/g) || []).length;
  assert.equal(openBraces, closeBraces, 'src/ui/earth_glass.css phải cân bằng ngoặc { }');
  assert.equal(earthCss.match(/\b\d+vh\b/g), null, 'src/ui/earth_glass.css không được dùng raw NNvh');
  assert.match(earthCss, /body\[data-theme="light"\]/);
  assert.match(earthCss, /body\.field-mode/);

  // 4. ui-mapfirst.css stays LAST stylesheet
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"?]+)/g)].map(m => m[1]);
  assert.equal(links[links.length - 1], 'ui-mapfirst.css');
  assert.ok(links.includes('src/ui/earth_glass.css'));

  // 5. Proxy whitelist & Service Worker precache
  assert.ok(proxyJs.includes('arcgis.com') && proxyJs.includes('s3.amazonaws.com'));
  assert.ok(serverJs.includes('arcgis.com') && serverJs.includes('s3.amazonaws.com'));
  assert.ok(swJs.includes('./src/core/earth_3d.js') && swJs.includes('./src/ui/earth_glass.css'));
});
