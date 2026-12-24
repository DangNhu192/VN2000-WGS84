# Project: VN2000-WGS84 MiniCAD & Multi-Format Export Fidelity Audit + Fixes

## Architecture
Vanilla HTML/CSS/JS PWA (`v2.9.0`, commit `468e2db`). Zero bundler/build step; unit/integration tests run via `node --test tests/*.test.js` (baseline: 875/875 passing).

- **Core GIS I/O**: `src/core/gis_io.js` — KML, KMZ (PKZIP STORE), GeoJSON (RFC 7946), GPX 1.1, WKT, DGN V7 writers/parsers.
- **Core CAD Geometry**: `src/core/cad_geometry.js` — area/perimeter, snap, split/merge polygons, trim/extend, DXF helper (`exportDwgString`).
- **DXF R2000 Writer**: `src/core/dxf_writer.js` — low-level DXF writer with `\U+XXXX` Unicode support.
- **Main Application**: `app.js` — `appData` (project export/import), `appGis` (shape/annotation → GIS feature bridge), `appCadTool` (MiniCAD rendering, editing, layers, annotations, persistence, DXF/PDF/SVG/PNG/DGN/KML/KMZ/GeoJSON/GPX/WKT/TXT exports), `appNav` (UI isolation chrome).
- **Layout & Field Mode CSS**: `src/core/map_layout.js`, `src/ui/map_layout.css`, `ui-polish.css`, `index.html`.

## Code Layout
- `app.js` — primary application logic (`appNav`, `appData`, `appGis`, `appCadTool`)
- `src/core/gis_io.js` — GIS format serializers/deserializers & KMZ writer
- `src/core/cad_geometry.js` — CAD geometry math & standalone DXF string exporter
- `src/core/dxf_writer.js` — DXF R2000 writer
- `src/core/map_layout.js` — Map layout sidebar & print composer
- `src/ui/map_layout.css` — Map layout styles including `body.field-mode`
- `ui-polish.css` — Global theme & `body.field-mode` overrides
- `index.html` — PWA shell, modals (`#modalExportData`, `#modalCadExportConfig`, `#mapCadToolbar`), metadata
- `tests/*.test.js` — 162 Node built-in test runner suites (`node --test tests/*.test.js`)

## Feature Inventory
Every Step 0 Survey finding assigned to a milestone (none unassigned):

| # | Feature / Bug | Description | Milestone | Source |
|---|---|---|---|---|
| 1 | `_getAllExportShapes()` metadata & hidden-layer filtering | Preserve `note`, `vertexStyle`/`style`, `vertexColor`, `vertexSize`/`vSize`, `lPos`/`lSize`/`lColor`, `labelRotationDeg`, `locked`, `visible`, resolved layer color; filter out `layer.visible === false` shapes | M1 | survey_cad, survey_export |
| 2 | `appGis.featuresFromShapes()` style propagation | Propagate `color`, `fillColor`, `fillOpacity`, `weight`, `dashArray`, `symbol`, `labelRotationDeg`, `layer_color`, `cad_layer`, plus GeoJSON simplestyle (`stroke`, `stroke-width`, `fill`, `fill-opacity`) | M1 | survey_export |
| 3 | `appGis.featuresFromAnnotations()` | Convert all 7 MiniCAD annotation types (`arrow`, `rect`, `stamp`, `circle`, `dim_linear`, `dim_angle`, `text`) into styled GIS features when `showAnnotations !== false` | M1 | survey_cad, survey_export |
| 4 | `GisIO.toKmlText()` dynamic styles & `<Folder>` structure | Add `hexToKmlColor(hex, alpha)` (`aabbggrr`); emit deduplicated dynamic `<Style id="...">` BEFORE `<Placemark>`/`<Folder>`; group by `<Folder>` per layer; respect colors/widths/opacity/point scale/labels; remove invalid `<extrude>1</extrude>`; avoid broken offline external Google PNG dependency where practical | M1 | survey_export |
| 5 | `appCadTool.exportKmz()` & `appData.exportKmzFile()` | Unify both through `GisIO.toKmlText()` + `GisIO.writeKmz()`; preserve geometry types (`point`/`polyline`/`polygon`), altitude `h`, styles, annotations, vertex deduplication | M1 | survey_cad, survey_export |
| 6 | `appData.exportKmlFile()` style placement | Ensure `<Style>` elements appear BEFORE `<Placemark>` elements in `<Document>` and valid KML 2.2 XML | M1 | survey_export |
| 7 | `appCadTool.exportTxt()` blob URL revoke | Use `_downloadText()` instead of synchronous `URL.revokeObjectURL()` | M1 | survey_cad |
| 8 | `CadGeometryEngine.exportDwgString()` double `$LTSCALE` & layer | Remove double-scaling of `DASHED`/`CENTER` by `S`; sanitize & register custom layer names | M2 | survey_cad, survey_export |
| 9 | `CadGeometryEngine.mergePolygons()` shared chain | Support ≥3 contiguous shared vertices + `findSelfIntersection` & area conservation check | M2 | survey_cad |
| 10 | `collectExportLayers()` & `appCadTool.exportDwg()` fidelity | Let `layersTable` user colors override built-in `cadLayers` defaults; emit entity-level ACI `62` / TrueColor `420` for shapes & vertices; `DASHED` linetype for dashed polylines; apply `labelRotationDeg`; fix `stamp` (`title`+`fields`), `arrow` (`double`, `labelLat/Lng`, `labelRotationDeg`), `dim_angle` directed CCW arc wraparound, and `ann.color` | M2 | survey_cad, survey_export |
| 11 | `appCadTool.exportPdf()` (PDF/SVG/PNG) fidelity | Use `shape.color` + 18% fill opacity (not hardcoded `#0284c7`); `setLineDash` for dashed polylines; apply `labelRotationDeg`; use `ann.color` for `rect`/`circle` (not hardcoded pink/green); update `stamp` to dynamic `title`+`fields` & double-headed arrows | M2 | survey_export |
| 12 | `appCadTool.exportDgn()` line style fidelity | Pass line style index (solid/dashed) to `writeDgn` | M2 | survey_export |
| 13 | XSS escaping in `renderAnnotations()` & `renderGeometry()` | Wrap user/imported text fields in `escapeHtml()` inside `divIcon` HTML templates | M2 | survey_cad |
| 14 | `executeSplit()` & `executeMerge()` | Preserve style/label/note metadata, compute full `stats.edges`, check `isShapeLayerLocked(s2)` before merge | M2 | survey_cad |
| 15 | `saveAnnotations()` / `loadAnnotations()` & `syncShapesToProjectPoints()` | Normalize annotation storage key via `getProjectStorageKey()` (with legacy fallback read); preserve `v.note` and shape/vertex style fields on sync | M2 | survey_cad |
| 16 | `findShapeAtLatLng()`, `_snapshotHistory()`, `calculateAreaAndPerimeter()`, `setLayerColor()`, `resetMapChrome()` | Skip hidden/unselected shapes in hit-testing; deep-clone `fields`/`customEdges`/`edges` in history; avoid mutating caller arrays in `calculateAreaAndPerimeter()`; preserve per-shape color overrides in `setLayerColor()`; remove `cad-mode` defensively in `resetMapChrome()` | M2 | survey_cad, survey_app_ui |
| 17 | Field mode CSS specificity & contrast | Fix `ui-polish.css:836` `:not(.field-mode)` specificity bug for `#modalExportData`; add `body.field-mode` overrides for `#modalExportData`, `#modalCadExportConfig`, `#mapCadToolbar` | M3 | survey_app_ui |
| 18 | `src/ui/map_layout.css` field mode contrast | Fix `.cad-ml-chip.active` (black text on `#facc15`); add `field-mode` overrides for `.cad-ml-north-card.active`, `.cad-ml-badge`, `.cad-ml-mini-btn`, `.cad-ml-btn-primary`, `.cad-ml-btn-pdf`, `.cad-ml-drag-pill` | M3 | survey_app_ui |
| 19 | `index.html` semantic HTML / meta | Add `<meta name="description">`; ensure single `<h1>` if safe with existing tests | M3 | survey_app_ui |
| 20 | End-to-end Visual Fidelity Parity Test Suite + docs | Add `tests/export_visual_fidelity.test.js` covering KML, KMZ, DXF, GeoJSON, GPX, WKT, DGN, SVG/Canvas styles, hidden layers, annotations, colors, labels, rotations, notes, elevation, field mode CSS; update repo root `progress.md` & `session-handoff.md` | M3 | survey_app_ui, AGENTS.md §3 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|---|---|---|---|
| M1 | Export Bridge & KML/KMZ/GeoJSON Fidelity | `src/core/gis_io.js`, `app.js` (export bridge, KML, KMZ, GeoJSON, GPX, WKT, TXT) + targeted tests | none | DONE (888/888 PASS, `tests/m1_export_bridge_fidelity.test.js`) |
| M2 | MiniCAD Core, DXF/PDF/SVG/PNG/DGN Fidelity & Security | `src/core/cad_geometry.js`, `app.js` (DXF, PDF/SVG/PNG, DGN, XSS, editing, persistence, `resetMapChrome`) + targeted tests | M1 | DONE (`tests/m2_cad_export_parity.test.js`, audited CLEAN) |
| M3 | Field Mode UI Polish, HTML & Visual Fidelity Suite | `ui-polish.css`, `src/ui/map_layout.css`, `field-workspace.css`, `ui-sylva.css`, `index.html`, `tests/export_visual_fidelity.test.js`, repo `progress.md` & `session-handoff.md` | M2 | DONE (v2.9.1 / F-034) |

## Interface Contracts
### `appCadTool._getAllExportShapes()` ↔ Exporters (`appGis.featuresFromShapes`, `exportDwg`, `exportPdf`, `exportDgn`, `exportKml`, `exportKmz`, `exportGeoJson`, `exportGpx`, `exportWkt`, `exportTxt`)
- Excludes shapes where `getLayerById(getShapeLayerId(s))?.visible === false` (unless an explicit option requests hidden layers).
- Preserves all style & metadata fields: `id, name, shortName, symbol, mode, vertices, stats, customArea, customPerimeter, customEdges, color, layer, selected, note, vertexStyle, style, vertexColor, vertexSize, vSize, lPos, lSize, lColor, labelRotationDeg, locked, visible, fillOpacity, dashArray`.

### `appGis.featuresFromShapes(shapes)` & `appGis.featuresFromAnnotations(annotations)` ↔ `GisIO` (`toKmlText`, `toGeoJsonText`, `toGpxText`, `toWktText`, `writeKmz`)
- GeoJSON-like feature `{ type: 'Feature', geometry, properties }`.
- Shape properties include: `name`, `note`, `cad_layer`, `layer_color`, `color`, `fillColor`, `fillOpacity`, `weight`, `dashArray`, `symbol`, `labelRotationDeg`, `area_m2`, `perimeter_m`, `vertices_count`, plus simplestyle-spec `stroke`, `stroke-width`, `fill`, `fill-opacity`.
- `GisIO.hexToKmlColor(hex, alpha)` converts `#rgb`/`#rrggbb` + `alpha ∈ [0,1]` (or default `1`) to lowercase 8-char KML `aabbggrr`.
- `GisIO.toKmlText(features, opts)` emits `<Style>` blocks strictly BEFORE `<Folder>`/`<Placemark>` elements, groups by `properties.cad_layer` into `<Folder>` when present, preserves point/line/polygon geometry types and elevation Z, avoids `<extrude>1</extrude>` with `clampToGround`.
