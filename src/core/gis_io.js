/**
 * GisIO - Bộ Đọc/ghi Dữ Liệu Vector GIS Chuẩn Mở (GeoJSON / KML / GPX / WKT)
 * Độc lập 100% với DOM và với hệ quy chiếu: module chỉ bóc tách hình học thô,
 * việc quy đổi WGS84 <-> VN-2000 do tầng ứng dụng (app.js) quyết định.
 *
 * Quy ước vị trí trong mọi hàm trả về:
 *   { lng, lat, h } — với dữ liệu địa lý: lng = kinh độ, lat = vĩ độ.
 *   Với dữ liệu đã chiếu (projected, đơn vị mét) theo đúng thứ tự trục trong tệp:
 *   lng = trục 1 (Easting / Y / Đông), lat = trục 2 (Northing / X / Bắc).
 */

const GisIO = {

    stripBom(text) {
        return String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    },

    // Nhận dạng định dạng theo phần mở rộng, nếu không đoán được thì "ngửi" nội dung
    detectFormat(fileName, text) {
        const name = String(fileName || '').toLowerCase();
        if (/\.(geo)?json$/.test(name)) return 'geojson';
        if (/\.kml$/.test(name)) return 'kml';
        if (/\.kmz$/.test(name)) return 'kmz';
        if (/\.gpx$/.test(name)) return 'gpx';
        if (/\.wkt$/.test(name)) return 'wkt';

        const body = String(text || '').slice(0, 4000).toLowerCase();
        if (body.includes('<kml')) return 'kml';
        if (body.includes('<gpx')) return 'gpx';
        if (body.includes('"featurecollection"') || body.includes('"multipolygon"') ||
            body.includes('"geometrype"')) return 'geojson';
        if (/\b(point|linestring|polygon|multipoint|multipolygon|geometrycollection)\s*[zmm]?\s*\(/.test(body)) return 'wkt';
        return null;
    },

    // Entry point duy nhất mà tầng ứng dụng nên gọi
    read(text, fileName) {
        const clean = this.stripBom(text);
        const format = this.detectFormat(fileName, clean);
        if (!format) {
            return { ok: false, format: null, error: 'KHONG_NHAN_DANG_DUOC_DINH_DANG', features: [], counts: emptyCounts() };
        }
        if (format === 'kmz') {
            // KMZ là KML đóng gói ZIP: cần thư viện giải nén, nằm ngoài phạm vi module thuần JS này
            return { ok: false, format, error: 'KMZ_CAN_CONVERT_SANG_KML', features: [], counts: emptyCounts() };
        }
        if (!clean.trim()) {
            return { ok: false, format, error: 'FILE_RONG', features: [], counts: emptyCounts() };
        }
        try {
            const reader = { geojson: 'parseGeoJson', kml: 'parseKml', gpx: 'parseGpx', wkt: 'parseWkt' }[format];
            const features = this[reader](clean) || [];
            const counts = emptyCounts();
            features.forEach(f => {
                if (f.kind === 'point') counts.points += ringPointCount(f.rings);
                else if (f.kind === 'line') { counts.lines++; counts.vertices += ringPointCount(f.rings); }
                else { counts.polygons++; counts.vertices += ringPointCount(f.rings); }
            });
            return { ok: features.length > 0, format, error: features.length ? null : 'KHONG_TIM_THAY_HINH_HOC', features, counts };
        } catch (err) {
            return { ok: false, format, error: String(err && err.message || err), features: [], counts: emptyCounts() };
        }
    },

    // ============================== 1. GEOJSON ==============================
    parseGeoJson(text) {
        const data = JSON.parse(text);
        const features = [];
        const root = Array.isArray(data) ? { type: 'FeatureCollection', features: data } : data;

        const pushGeometry = (geom, props, inheritedName) => {
            if (!geom || typeof geom !== 'object') return;
            const g = geom.geometry && geom.type === 'Feature' ? geom.geometry : geom;
            const p = Object.assign({}, props || {}, geom.properties || {});
            if (g.type === 'GeometryCollection') {
                (g.geometries || []).forEach(sub => pushGeometry(sub, p, inheritedName));
                return;
            }
            const parsed = geometryToFeature(g, labelOf(p, inheritedName));
            (Array.isArray(parsed) ? parsed : [parsed]).forEach(f => {
                if (!f) return;
                f.note = f.note || noteOf(p);
                f.properties = p;
                features.push(f);
            });
        };

        switch (root.type) {
            case 'FeatureCollection':
                (root.features || []).forEach(f => pushGeometry(f, f && f.properties, root.name));
                break;
            case 'Feature':
                pushGeometry(root, root.properties, root.name);
                break;
            default:
                pushGeometry(root, {}, root.name);
        }
        return features;
    },

    // ================================ 2. KML ================================
    parseKml(text) {
        const body = String(text);
        const features = [];
        const placemarks = matchAll(body, /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi);
        const sources = placemarks.length ? placemarks.map(m => m[1]) : [body];

        sources.forEach(block => {
            const name = firstTagText(block, 'name') || 'Placemark';
            const note = stripTags(firstTagText(block, 'description') || '');
            parseKmlGeometries(block, name, note, features);
        });
        return features;
    },

    // ================================ 3. GPX ================================
    parseGpx(text) {
        const body = String(text);
        const features = [];

        gpxPoints(body, 'wpt').forEach(({ attrs, inner }) => {
            if (!isNum(attrs.lat) || !isNum(attrs.lon)) return;
            const ele = parseFloat(firstTagText(inner, 'ele'));
            features.push(pointFeature(isFinite(ele) ? ele : 0, attrs.lon, attrs.lat,
                firstTagText(inner, 'name') || 'WPT', stripTags(firstTagText(inner, 'desc') || '')));
        });

        const sequence = (tagName, pointTag, fallbackLabel) => {
            matchAll(body, new RegExp('<' + tagName + '\\b[^>]*>([\\s\\S]*?)</' + tagName + '>', 'gi')).forEach(m => {
                const block = m[1] || '';
                const name = firstTagText(block, 'name') || fallbackLabel;
                const pts = [];
                gpxPoints(block, pointTag).forEach(({ attrs, inner }) => {
                    if (!isNum(attrs.lat) || !isNum(attrs.lon)) return;
                    const ele = parseFloat(firstTagText(inner, 'ele'));
                    pts.push(pos(attrs.lon, attrs.lat, isFinite(ele) ? ele : 0));
                });
                if (pts.length >= 2) {
                    features.push({ kind: 'line', name, note: '', crs: 'wgs84', rings: [pts] });
                }
            });
        };
        sequence('trk', 'trkpt', 'Track');
        sequence('rte', 'rtept', 'Route');
        return features;
    },

    // ================================ 4. WKT ================================
    parseWkt(text) {
        const features = [];
        // Tách từng dòng geometry (WKT thường là 1 đối tượng/dòng); dòng # hoặc ; là chú thích
        String(text).split('\n').forEach(rawLine => {
            const line = rawLine.trim();
            if (!line || line.startsWith('#') || line.startsWith('//')) return;
            const cursor = { s: line.replace(/^\s*SRID=\d+\s*;\s*/i, ''), i: 0 };
            try {
                const geom = readWktGeometry(cursor);
                if (geom) {
                    const nameMatch = /(?:^|\s)(?:NAME|TEN)\s*=\s*"?([^"\n,]+)"?/i.exec(line);
                    (flattenWkt(geom, nameMatch ? nameMatch[1].trim() : 'WKT')).forEach(f => features.push(f));
                }
            } catch (e) { /* bỏ qua dòng không hợp lệ, tầng ứng dụng sẽ báo tổng số */ }
        });
        return features;
    },

    // ============================== VIET (OUTPUT) ==============================
    toWktText(features, options = {}) {
        const precision = Number.isFinite(options.precision) ? options.precision : 3;
        const order = options.order === 'NE' ? 'NE' : 'EN';
        return (features || []).map(f => {
            // names: false → WKT thuần (chuẩn không có chú thích; QGIS / PostGIS / GDAL từ chối dòng '#')
            const head = (options.names !== false && f.name) ? '# ' + String(f.name).replace(/[#\r\n]/g, ' ').trim() + '\n' : '';
            return head + geometryToWkt(f, precision, order);
        }).join('\n') + '\n';
    },

    toGpxText(features, options = {}) {
        const creator = escapeXml(options.creator || 'VN2000-PWA');
        let gpx = '<?xml version="1.0" encoding="UTF-8"?>\n';
        gpx += '<gpx version="1.1" creator="' + creator + '" xmlns="http://www.topografix.com/GPX/1/1">\n';
        // Lược đồ GPX 1.1 (gpxType) là xsd:sequence metadata → wpt → rte → trk: ghi TOÀN BỘ wpt trước, rồi mới tới trk
        const list = features || [];
        list.filter(f => f.kind === 'point').forEach(f => {
            flatRings(f).forEach(p => {
                gpx += `  <wpt lat="${p.lat}" lon="${p.lng}">\n`;
                if (p.h) gpx += `    <ele>${p.h}</ele>\n`;
                gpx += `    <name>${escapeXml(f.name || '')}</name>\n`;
                if (f.note) gpx += `    <desc>${escapeXml(f.note)}</desc>\n`;
                gpx += '  </wpt>\n';
            });
        });
        list.filter(f => f.kind !== 'point').forEach(f => {
            gpx += `  <trk>\n    <name>${escapeXml(f.name || '')}</name>\n`;
            // Ranh thửa: mỗi vòng một trkseg và khép kín (điểm cuối = điểm đầu)
            (f.rings || []).forEach(ring => {
                const pts = (ring || []).slice();
                if (f.kind === 'polygon' && pts.length > 2 && !samePos(pts[0], pts[pts.length - 1])) pts.push(pts[0]);
                gpx += '    <trkseg>\n';
                pts.forEach(p => {
                    gpx += `      <trkpt lat="${p.lat}" lon="${p.lng}">\n`;
                    if (p.h) gpx += `        <ele>${p.h}</ele>\n`;
                    gpx += '      </trkpt>\n';
                });
                gpx += '    </trkseg>\n';
            });
            gpx += '  </trk>\n';
        });
        gpx += '</gpx>\n';
        return gpx;
    },

    // Chuyển mã màu CSS (#rgb, #rgba, #rrggbb, #rrggbbaa) + alpha [0..1] sang định dạng KML 8 ký tự thường aabbggrr.
    hexToKmlColor(hex, alpha) {
        let s = String(hex == null ? '' : hex).trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{3}$/.test(s)) {
            s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
        } else if (/^[0-9a-fA-F]{4}$/.test(s)) {
            s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
        }
        let r = '00', g = 'ff', b = 'ff', embeddedA = null;
        if (/^[0-9a-fA-F]{6}$/.test(s)) {
            r = s.slice(0, 2);
            g = s.slice(2, 4);
            b = s.slice(4, 6);
        } else if (/^[0-9a-fA-F]{8}$/.test(s)) {
            r = s.slice(0, 2);
            g = s.slice(2, 4);
            b = s.slice(4, 6);
            embeddedA = parseInt(s.slice(6, 8), 16) / 255;
        }
        let rawA;
        if (alpha === -Infinity) {
            rawA = 0;
        } else if (alpha === Infinity) {
            rawA = 1;
        } else if (alpha !== undefined && alpha !== null && typeof alpha !== 'boolean' && String(alpha).trim() !== '' && Number.isFinite(Number(alpha))) {
            rawA = Number(alpha);
        } else {
            rawA = embeddedA !== null ? embeddedA : 1;
        }
        const clamped = Math.max(0, Math.min(1, rawA));
        const aHex = Math.round(clamped * 255).toString(16).padStart(2, '0');
        return (aHex + b + g + r).toLowerCase();
    },

    // KML 2.2: điểm → Point, tuyến → LineString, ranh → Polygon (vòng khép, vòng ngoài + lỗ). Mọi chữ qua escapeXml.
    // Tự sinh <Style> động (khử trùng lặp) ở ĐẦU <Document> TRƯỚC <Folder>/<Placemark>, gom <Folder> theo cad_layer nếu có.
    toKmlText(features, options = {}) {
        const list = Array.isArray(features) ? features : [];
        const styleDefs = [];
        const styleIdByKey = new Map();
        const registerStyle = (key, xmlBody) => {
            if (styleIdByKey.has(key)) return styleIdByKey.get(key);
            const id = `cadStyle_${styleDefs.length + 1}`;
            styleIdByKey.set(key, id);
            styleDefs.push(`<Style id="${id}">${xmlBody}</Style>`);
            return id;
        };

        const pointSizeToScale = (sz) => {
            if (sz === 'sm') return 0.8;
            if (sz === 'lg') return 1.4;
            if (sz === 'xl') return 1.7;
            if (typeof sz === 'number' && Number.isFinite(sz) && sz > 0) return Math.max(0.4, Math.min(3, sz));
            return 1.1;
        };
        const labelSizeToScale = (sz) => {
            const n = Number(sz);
            if (Number.isFinite(n) && n > 0) return Number(Math.max(0.6, Math.min(2.2, n / 12)).toFixed(2));
            return 0.95;
        };
        const firstFinite = (...vals) => {
            for (const v of vals) {
                if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) return Number(v);
            }
            return null;
        };

        const styleForFeature = (f) => {
            const p = f.properties || {};
            if (f.kind === 'polygon') {
                const strokeHex = p.stroke || p.color || p.layer_color || '#00ffff';
                const strokeW = firstFinite(p['stroke-width'], p.weight);
                const width = strokeW !== null && strokeW > 0 ? strokeW : 2.5;
                const fillHex = p.fill || p.fillColor || strokeHex;
                const fillOpVal = firstFinite(p['fill-opacity'], p.fillOpacity);
                const fillOp = fillOpVal !== null ? fillOpVal : 0.18;
                const lineCol = this.hexToKmlColor(strokeHex, 1);
                const fillCol = this.hexToKmlColor(fillHex, fillOp);
                const key = `poly|${lineCol}|${width}|${fillCol}`;
                return '#' + registerStyle(key, `<LineStyle><color>${lineCol}</color><width>${width}</width></LineStyle><PolyStyle><color>${fillCol}</color></PolyStyle>`);
            }
            if (f.kind === 'line') {
                const strokeHex = p.stroke || p.color || p.layer_color || '#00ffff';
                const strokeW = firstFinite(p['stroke-width'], p.weight);
                const width = strokeW !== null && strokeW > 0 ? strokeW : 3;
                const lineCol = this.hexToKmlColor(strokeHex, 1);
                const key = `line|${lineCol}|${width}`;
                return '#' + registerStyle(key, `<LineStyle><color>${lineCol}</color><width>${width}</width></LineStyle>`);
            }
            // point
            const isLabelOnly = Boolean(p.isLabelOnly);
            const ptHex = p.point_color || p.color || p.stroke || p.layer_color || '#00ff00';
            const lblHex = p.label_color || p.lColor || (isLabelOnly ? (p.color || '#ffffff') : ptHex);
            const ptCol = this.hexToKmlColor(ptHex, isLabelOnly ? 0 : 1);
            const lblCol = this.hexToKmlColor(lblHex, 1);
            const ptScale = isLabelOnly ? 0 : pointSizeToScale(p.point_size || p.vertexSize || p.vSize);
            const lblScale = labelSizeToScale(p.fontSize || p.lSize);
            const key = `pt|${isLabelOnly ? 1 : 0}|${ptCol}|${ptScale}|${lblCol}|${lblScale}`;
            const iconXml = isLabelOnly
                ? '<IconStyle><scale>0</scale></IconStyle>'
                : `<IconStyle><color>${ptCol}</color><scale>${ptScale}</scale></IconStyle>`;
            const labelXml = `<LabelStyle><color>${lblCol}</color><scale>${lblScale}</scale></LabelStyle>`;
            return '#' + registerStyle(key, iconXml + labelXml);
        };

        const labelStyleForFeature = (f) => {
            const p = f.properties || {};
            const lblHex = p.lColor || p.label_color || p.color || p.stroke || p.layer_color || '#ffffff';
            const lblCol = this.hexToKmlColor(lblHex, 1);
            const lblScale = labelSizeToScale(p.lSize || p.fontSize || 12);
            const key = `lbl|${lblCol}|${lblScale}`;
            return '#' + registerStyle(key, `<IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${lblCol}</color><scale>${lblScale}</scale></LabelStyle>`);
        };

        // Pre-compute style references so ALL <Style> tags are emitted BEFORE any <Folder>/<Placemark>.
        const styleMap = new Map();
        const labelStyleMap = new Map();
        list.forEach((f, idx) => {
            styleMap.set(idx, styleForFeature(f));
            if (f.kind === 'polygon' && f.properties && String(f.properties.symbol || '').trim()) {
                labelStyleMap.set(idx, labelStyleForFeature(f));
            }
        });

        let kml = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n';
        kml += `<name>${escapeXml(options.name || 'VN2000-PWA')}</name>\n`;
        styleDefs.forEach(s => { kml += s + '\n'; });

        const hasLayers = options.groupByLayer !== false && list.some(f => f && f.properties && String(f.properties.cad_layer || '').trim());
        const renderOpts = {
            styleResolver: (f, idx) => styleMap.get(idx) || (f.kind === 'polygon' ? '#polyStyle' : (f.kind === 'line' ? '#lineStyle' : '#pointStyle')),
            labelStyleResolver: (f, idx) => labelStyleMap.get(idx) || null,
            emitSymbolLabels: options.emitSymbolLabels !== false
        };

        if (!hasLayers) {
            kml += this.toKmlPlacemarks(list, renderOpts);
        } else {
            const folderOrder = [];
            const folders = new Map();
            list.forEach((f, idx) => {
                const layerName = (f && f.properties && String(f.properties.cad_layer || '').trim()) || 'Mặc định';
                if (!folders.has(layerName)) {
                    folders.set(layerName, []);
                    folderOrder.push(layerName);
                }
                folders.get(layerName).push({ f, idx });
            });
            folderOrder.forEach(layerName => {
                const items = folders.get(layerName);
                kml += `<Folder>\n<name>${escapeXml(layerName)}</name>\n`;
                kml += this.toKmlPlacemarks(items.map(it => it.f), {
                    styleResolver: (f, localIdx) => renderOpts.styleResolver(f, items[localIdx].idx),
                    labelStyleResolver: (f, localIdx) => renderOpts.labelStyleResolver(f, items[localIdx].idx),
                    emitSymbolLabels: renderOpts.emitSymbolLabels
                });
                kml += '</Folder>\n';
            });
        }

        kml += '</Document>\n</kml>\n';
        return kml;
    },

    toKmlPlacemarks(features, options = {}) {
        const c = p => `${round(p.lng, 8)},${round(p.lat, 8)},${round(p.h || 0, 3)}`;
        const fmtDesc = (f) => {
            const desc = f.description != null ? f.description : f.note;
            if (!desc) return '';
            if (f.descriptionIsHtml) {
                return `<description><![CDATA[${String(desc).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/\]\]>/g, ']]]]><![CDATA[>')}]]></description>\n`;
            }
            return `<description>${escapeXml(desc)}</description>\n`;
        };
        let out = '';
        (features || []).forEach((f, idx) => {
            const name = escapeXml(f.name || '');
            const head = `<Placemark>\n<name>${name}</name>\n` + fmtDesc(f);
            const resolvedStyle = typeof options.styleResolver === 'function' ? options.styleResolver(f, idx) : null;
            if (f.kind === 'point') {
                const styleUrl = resolvedStyle || options.pointStyle || '#pointStyle';
                flatRings(f).forEach(p => {
                    out += head + `<styleUrl>${styleUrl}</styleUrl>\n<Point><coordinates>${c(p)}</coordinates></Point>\n</Placemark>\n`;
                });
                return;
            }
            const rings = (f.rings || []).filter(r => r && r.length);
            if (!rings.length) return;
            if (f.kind === 'polygon') {
                const styleUrl = resolvedStyle || options.polyStyle || '#polyStyle';
                const lr = ring => {
                    const pts = ring.slice();
                    if (!samePos(pts[0], pts[pts.length - 1])) pts.push(pts[0]);
                    return `<LinearRing><coordinates>${pts.map(c).join(' ')}</coordinates></LinearRing>`;
                };
                out += head + `<styleUrl>${styleUrl}</styleUrl>\n<Polygon><altitudeMode>clampToGround</altitudeMode>`
                    + `<outerBoundaryIs>${lr(rings[0])}</outerBoundaryIs>`
                    + rings.slice(1).map(r => `<innerBoundaryIs>${lr(r)}</innerBoundaryIs>`).join('')
                    + '</Polygon>\n</Placemark>\n';
                if (options.emitSymbolLabels !== false && f.properties && String(f.properties.symbol || '').trim()) {
                    const outer = rings[0];
                    const n = (outer.length > 1 && samePos(outer[0], outer[outer.length - 1])) ? outer.length - 1 : outer.length;
                    if (n > 0) {
                        let sumLng = 0, sumLat = 0, sumH = 0;
                        for (let i = 0; i < n; i++) {
                            sumLng += Number(outer[i].lng) || 0;
                            sumLat += Number(outer[i].lat) || 0;
                            sumH += Number(outer[i].h) || 0;
                        }
                        const lblStyle = (typeof options.labelStyleResolver === 'function' && options.labelStyleResolver(f, idx)) || '#pointStyle';
                        out += `<Placemark>\n<name>${escapeXml(String(f.properties.symbol).trim())}</name>\n<styleUrl>${lblStyle}</styleUrl>\n<Point><coordinates>${c({ lng: sumLng / n, lat: sumLat / n, h: sumH / n })}</coordinates></Point>\n</Placemark>\n`;
                    }
                }
                return;
            }
            const styleUrl = resolvedStyle || options.lineStyle || '#lineStyle';
            const ls = ring => `<LineString><altitudeMode>clampToGround</altitudeMode><coordinates>${ring.map(c).join(' ')}</coordinates></LineString>`;
            out += head + `<styleUrl>${styleUrl}</styleUrl>\n`
                + (rings.length > 1 ? `<MultiGeometry>${rings.map(ls).join('')}</MultiGeometry>` : ls(rings[0]))
                + '\n</Placemark>\n';
        });
        return out;
    },

    toGeoJsonText(features, options = {}) {
        const out = {
            type: 'FeatureCollection',
            name: options.name || 'VN2000-PWA',
            crs: options.crs === 'projected'
                ? { type: 'name', properties: { name: options.crsUrn || 'urn:ogc:def:crs:EPSG::VN2000' } }
                : { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
            features: []
        };
        const buildProps = (f) => {
            const props = Object.assign({ name: f.name || '' }, f.properties || {});
            if ((props.note === undefined || props.note === null || props.note === '') && f.note) {
                props.note = f.note;
            }
            return props;
        };
        (features || []).forEach(f => {
            if (f.kind === 'point') {
                flatRings(f).forEach(p => out.features.push({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: [p.lng, p.lat, p.h || 0] },
                    properties: buildProps(f)
                }));
                return;
            }
            const ringCoords = (f.rings || []).map((ring, ri) => {
                const pts = ring.map(p => [p.lng, p.lat, p.h || 0]);
                if (f.kind === 'polygon' && pts.length && !sameXY(pts[0], pts[pts.length - 1])) pts.push(pts[0].slice());
                // RFC 7946 §3.1.6: vòng ngoài ngược chiều kim đồng hồ (diện tích có dấu > 0), lỗ cùng chiều kim đồng hồ
                if (f.kind === 'polygon' && pts.length >= 4 && ((ri === 0) !== (signedRingArea(pts) > 0))) pts.reverse();
                return pts;
            });
            out.features.push({
                type: 'Feature',
                geometry: f.kind === 'polygon'
                    ? { type: 'Polygon', coordinates: ringCoords }
                    : (ringCoords.length === 1
                        ? { type: 'LineString', coordinates: ringCoords[0] }
                        : { type: 'MultiLineString', coordinates: ringCoords }),
                properties: buildProps(f)
            });
        });
        return JSON.stringify(out, null, 2);
    }
};

// ============================== HIEN THUC BEN TRONG ==============================
function emptyCounts() { return { points: 0, lines: 0, polygons: 0, vertices: 0 }; }
function ringPointCount(rings) { return (rings || []).reduce((s, r) => s + ((r || []).length), 0); }
function flatRings(f) { return (f && f.rings || []).reduce((all, r) => all.concat(r || []), []); }
function isNum(v) { return v !== undefined && v !== null && v !== '' && isFinite(parseFloat(v)); }
function sameXY(a, b) { return a[0] === b[0] && a[1] === b[1]; }
function samePos(a, b) { return !!a && !!b && Number(a.lng) === Number(b.lng) && Number(a.lat) === Number(b.lat); }
/** Diện tích có dấu (shoelace) của vòng [[x, y], …]: > 0 khi ngược chiều kim đồng hồ. */
function signedRingArea(pts) {
    let a = 0;
    for (let i = 0, n = pts.length; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n];
        a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
}
function pos(lng, lat, h) { return { lng: Number(lng), lat: Number(lat), h: Number.isFinite(h) ? h : 0 }; }
function pointFeature(h, lng, lat, name, note) {
    return { kind: 'point', name: name || 'Point', note: note || '', crs: 'wgs84', rings: [[pos(lng, lat, h)]] };
}
function escapeXml(s) {
    return String(s == null ? '' : s)
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
function stripTags(s) { return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
function firstTagText(block, tag) {
    const m = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>', 'i').exec(String(block || ''));
    return m ? m[1].trim() : '';
}
function matchAll(str, re) {
    const out = [];
    let m;
    const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    while ((m = rx.exec(str)) !== null) {
        out.push(m);
        if (m.index === rx.lastIndex) rx.lastIndex++;
    }
    return out;
}
function parseAttrs(attrString) {
    const attrs = {};
    matchAll(String(attrString || ''), /([\w:-]+)\s*=\s*"([^"]*)"/g).forEach(m => { attrs[m[1]] = m[2]; });
    return attrs;
}

// GPX viet diem dang tu dong `<trkpt lat=".." lon=".."/>` hoac co the `<wpt ...> ... </wpt>`
function gpxPoints(block, tag) {
    return matchAll(String(block || ''),
        new RegExp('<' + tag + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + tag + '>)', 'gi'))
        .map(m => ({ attrs: parseAttrs(m[1]), inner: m[2] || '' }));
}
function labelOf(props, fallback) {
    const p = props || {};
    const keys = ['name', 'Name', 'NAME', 'TEN', 'ten', 'tên', 'TEN_MOC', 'point_name', 'id'];
    for (const k of keys) if (p[k] !== undefined && String(p[k]).trim()) return String(p[k]).trim();
    return (typeof fallback === 'string' && fallback.trim()) ? fallback.trim() : 'Feature';
}
function noteOf(props) {
    const p = props || {};
    const keys = ['note', 'Note', 'ghi_chu', 'GHI_CHU', 'description', 'Description', 'mo_ta'];
    for (const k of keys) if (p[k] !== undefined && String(p[k]).trim()) return stripTags(String(p[k]));
    return '';
}

// Mot GeoJSON geometry -> feature chuan hoa (Multi* duoc flat thanh nhieu feature)
function geometryToFeature(geom, name) {
    if (!geom || !geom.type) return null;
    const type = String(geom.type);
    const coords = geom.coordinates;
    const crs = crsFromGeometry(coords, type);

    const ringFrom = (list) => (list || [])
        .filter(c => Array.isArray(c) && isNum(c[0]) && isNum(c[1]))
        .map(c => pos(c[0], c[1], num(c[2])));
    const single = (kind, rings) => ({ kind, name: name || 'Feature', note: '', crs, rings });
    const mkPoint = (c, label) => {
        const p = pointFeature(num(c && c[2]), c && c[0], c && c[1], label, '');
        p.crs = crs;
        return p;
    };

    switch (type) {
        case 'Point':
            return Array.isArray(coords) ? mkPoint(coords, name) : null;
        case 'MultiPoint':
            return (coords || []).map((c, i) => mkPoint(c, (coords || []).length > 1 ? `${name} ${i + 1}` : name));
        case 'LineString':
            return single('line', [ringFrom(coords)]);
        case 'MultiLineString':
            return (coords || []).map((l, i) => Object.assign(single('line', [ringFrom(l)]), { name: `${name} ${i + 1}` }));
        case 'Polygon':
            return single('polygon', (coords || []).map(ringFrom));
        case 'MultiPolygon':
            return (coords || []).map((poly, i) => Object.assign(single('polygon', (poly || []).map(ringFrom)), { name: `${name} ${i + 1}` }));
        default:
            return null;
    }
}

function num(v) { const n = parseFloat(v); return isFinite(n) ? n : 0; }

// Toa do |kinh/vi| <= 180/90 va khong phai so met lon -> du lieu dia ly WGS84
function crsFromGeometry(coords, type) {
    let sample = null;
    const walk = (c, depth) => {
        if (sample || !Array.isArray(c)) return;
        if (depth === 0) { if (isNum(c[0]) && isNum(c[1])) sample = c; return; }
        c.forEach(sub => walk(sub, depth - 1));
    };
    const depth = type === 'MultiPolygon' ? 3 : (type === 'Polygon' || type === 'MultiLineString' || type === 'MultiPoint') ? 2 : 1;
    if (type === 'Point') { if (Array.isArray(coords) && isNum(coords[0])) sample = coords; }
    else walk(coords, depth);
    if (!sample) return 'wgs84';
    const a = Math.abs(sample[0]), b = Math.abs(sample[1]);
    return (a <= 180 && b <= 90) ? 'wgs84' : 'projected';
}

// ---- KML geometry ----
function parseKmlGeometries(block, name, note, out) {
    const pushLine = (label, pts) => { if (pts.length >= 2) out.push({ kind: 'line', name: label, note, crs: 'wgs84', rings: [pts] }); };
    // Gỡ các khối MultiGeometry ra khỏi lượt quét này rồi mới đệ quy, tránh một hình học bị tính 2 lần
    const multi = matchAll(block, /<MultiGeometry\b[^>]*>([\s\S]*?)<\/MultiGeometry>/gi);
    const plain = multi.length ? block.replace(/<MultiGeometry\b[\s\S]*?<\/MultiGeometry>/gi, '') : block;

    matchAll(plain, /<Point\b[^>]*>([\s\S]*?)<\/Point>/gi).forEach(m => {
        const pts = decodeKmlCoords(firstTagText(m[1], 'coordinates'));
        pts.forEach(p => out.push(pointFeature(p.h, p.lng, p.lat, name, note)));
    });

    matchAll(plain, /<LineString\b[^>]*>([\s\S]*?)<\/LineString>/gi).forEach(m => {
        pushLine(name, decodeKmlCoords(firstTagText(m[1], 'coordinates')));
    });

    matchAll(plain, /<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/gi).forEach(m => {
        const rings = matchAll(m[1], /<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>/gi)
            .map(c => decodeKmlCoords(c[1])).filter(r => r.length >= 3);
        if (rings.length) out.push({ kind: 'polygon', name, note, crs: 'wgs84', rings });
    });

    multi.forEach(m => parseKmlGeometries(m[1], name, note, out));
    return out;
}

// KML: cac tuple "lng,lat,alt" ngan nhau bang khong trang / xuong dong
function decodeKmlCoords(str) {
    return String(str || '').split(/\s+/).map(t => {
        const p = t.split(',');
        if (p.length < 2 || !isNum(p[0]) || !isNum(p[1])) return null;
        return pos(parseFloat(p[0]), parseFloat(p[1]), parseFloat(p[2]));
    }).filter(Boolean);
}

// ---- WKT recursive descent ----
// Đọc lồng ngoặc bất kỳ cấp độ: "POINT (1 2)" -> [[1,2]], "POLYGON ((1 2, 3 4))" -> [[[1,2],[3,4]]]
function readWktGeometry(cur) {
    skipSpace(cur);
    const typeMatch = /^([A-Za-z]+)(?:\s+[ZzMm]{1,2})?\s*/.exec(cur.s.slice(cur.i));
    if (!typeMatch) return null;
    const type = typeMatch[1].toUpperCase();
    cur.i += typeMatch[0].length;
    skipSpace(cur);
    if (cur.s[cur.i] !== '(') return null;

    if (type === 'GEOMETRYCOLLECTION') {
        cur.i++;
        const geoms = [];
        while (cur.i < cur.s.length) {
            skipSpace(cur);
            if (cur.s[cur.i] === ')') { cur.i++; break; }
            const sub = readWktGeometry(cur);
            if (sub) geoms.push(sub);
            skipSpace(cur);
            if (cur.s[cur.i] === ',') cur.i++;
        }
        return { type: 'GeometryCollection', geometries: geoms };
    }

    const n = readWktNested(cur);

    switch (type) {
        case 'POINT': return { type: 'Point', coordinates: firstTuple(n) };
        case 'MULTIPOINT': return { type: 'MultiPoint', coordinates: n.map(p => firstTuple([p]) || p) };
        case 'LINESTRING': return { type: 'LineString', coordinates: n };
        case 'MULTILINESTRING': return { type: 'MultiLineString', coordinates: n };
        case 'POLYGON': return { type: 'Polygon', coordinates: n };
        case 'MULTIPOLYGON': return { type: 'MultiPolygon', coordinates: n };
        default: return null;
    }
}

// Mot tuple toa do: 2-3 số liên tiếp (chấp nhận cả dấu phẩy thập phân kiểu châu Âu)
const WKT_NUM = '-?\\d+(?:[.,]\\d+)?(?:[eE][-+]?\\d+)?';
const WKT_TUPLE_RE = new RegExp('^(' + WKT_NUM + ')(?:\\s+(' + WKT_NUM + '))?(?:\\s+(' + WKT_NUM + '))?');

function readWktTuple(cur) {
    skipSpace(cur);
    const m = WKT_TUPLE_RE.exec(cur.s.slice(cur.i));
    if (!m) return null;
    cur.i += m[0].length;
    return [num(m[1]), num(m[2]), num(m[3])];
}

function firstTuple(arr) {
    if (!Array.isArray(arr) || !arr.length) return null;
    const first = arr[0];
    return Array.isArray(first) && Array.isArray(first[0]) ? firstTuple(first) : first;
}

function readWktNested(cur) {
    skipSpace(cur);
    if (cur.s[cur.i] !== '(') {
        const t = readWktTuple(cur);
        return t ? [t] : [];
    }
    cur.i++;
    const out = [];
    while (cur.i < cur.s.length) {
        skipSpace(cur);
        if (cur.s[cur.i] === ')') { cur.i++; break; }
        if (cur.s[cur.i] === '(') {
            out.push(readWktNested(cur));
        } else {
            const t = readWktTuple(cur);
            if (t) out.push(t); else cur.i++;
        }
        skipSpace(cur);
        if (cur.s[cur.i] === ',') cur.i++;
    }
    return out;
}

function skipSpace(cur) {
    while (cur.i < cur.s.length && /\s/.test(cur.s[cur.i])) cur.i++;
}

// WKT geometry -> feature chuan hoa (de tai su dung lai geometryToFeature cua GeoJSON)
function flattenWkt(geom, name) {
    const features = geometryToFeature(geom, name);
    return Array.isArray(features) ? features : (features ? [features] : []);
}

function geometryToWkt(f, precision, order) {
    const pt = (p) => {
        const a = order === 'NE' ? p.lat : p.lng;
        const b = order === 'NE' ? p.lng : p.lat;
        const c = [round(a, precision), round(b, precision)];
        if (p.h) c.push(round(p.h, precision));
        return c.join(' ');
    };
    const list = (ring) => (ring || []).map(pt).join(', ');
    // Vòng POLYGON phải khép (đỉnh cuối = đỉnh đầu) — GEOS / shapely / PostGIS từ chối vòng mở
    const closed = (ring) => {
        const r = (ring || []).slice();
        if (r.length > 2 && pt(r[0]) !== pt(r[r.length - 1])) r.push(r[0]);
        return list(r);
    };
    if (f.kind === 'point') {
        const pts = flatRings(f);
        return pts.length > 1
            ? 'MULTIPOINT (' + pts.map(p => '(' + pt(p) + ')').join(', ') + ')'
            : 'POINT (' + (pt(pts[0] || pos(0, 0, 0))) + ')';
    }
    if (f.kind === 'polygon') {
        return 'POLYGON ((' + (f.rings || []).map(closed).join('), (') + '))';
    }
    return (f.rings || []).length > 1
        ? 'MULTILINESTRING ((' + (f.rings || []).map(list).join('), (') + '))'
        : 'LINESTRING (' + list((f.rings || [[]])[0]) + ')';
}

function round(v, precision) { return Number((Number(v) || 0).toFixed(precision)); }

// ============================== DGN (MicroStation V7 / ISFF) ==============================
// Bản đồ địa chính (Famis / MicroStation SE, J) lưu dạng DGN V7: chuỗi phần tử nhị phân, tọa độ là số
// nguyên UOR. Đọc: đường (3), đường gấp khúc (4), vùng (6), đường cong (11), chuỗi/vùng phức (12/14),
// elip (15), cung (16), chữ (17). Ô (cell, 2) đọc từng thành phần. DGN V8 (vỏ OLE) chưa hỗ trợ.
// Tọa độ trả về theo mét chiếu: lng = X của DGN (Đông), lat = Y của DGN (Bắc), crs = 'projected'.
const DGN_MAX_ELEMENTS = 500000;

/** Số nguyên 32 bit của DGN V7: hai từ 16 bit, từ cao trước, mỗi từ byte thấp trước. */
function dgnInt32(b, o) { return ((b[o + 1] << 24) | (b[o] << 16) | (b[o + 3] << 8) | b[o + 2]); }
function dgnInt16(b, o) { return b[o] | (b[o + 1] << 8); }

/** Số thực VAX D-float 8 byte → số JS. */
function dgnVaxDouble(b, o) {
    const w0 = b[o] | (b[o + 1] << 8), w1 = b[o + 2] | (b[o + 3] << 8);
    const w2 = b[o + 4] | (b[o + 5] << 8), w3 = b[o + 6] | (b[o + 7] << 8);
    const exp = (w0 >> 7) & 0xff;
    if (exp === 0) return 0;
    const sign = (w0 & 0x8000) ? -1 : 1;
    const frac = ((w0 & 0x7f) * 281474976710656 + w1 * 4294967296 + w2 * 65536 + w3) / 36028797018963968; // 2^48, 2^32, 2^16 / 2^55
    return sign * (1 + frac) * Math.pow(2, exp - 129);
}

/** Góc DGN (1/360000 độ); quét âm mã hóa bằng bit dấu riêng. */
function dgnAngle(b, o, signed) {
    let v = dgnInt32(b, o) >>> 0;
    if (signed && (v & 0x80000000)) v = -(v & 0x7fffffff);
    else if (!signed) v = dgnInt32(b, o);
    return v / 360000;
}

function dgnArcPoints(cx, cy, a, bAxis, rotDeg, startDeg, sweepDeg) {
    const n = Math.max(8, Math.min(180, Math.ceil(Math.abs(sweepDeg) / 5)));
    const rot = rotDeg * Math.PI / 180, cr = Math.cos(rot), sr = Math.sin(rot);
    const pts = [];
    for (let i = 0; i <= n; i++) {
        const t = (startDeg + sweepDeg * i / n) * Math.PI / 180;
        const x = a * Math.cos(t), y = bAxis * Math.sin(t);
        pts.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
    }
    return pts;
}

function dgnDecodeText(b, o, n) {
    if (n >= 2 && b[o] === 0xff && b[o + 1] === 0xfd) { // văn bản Unicode (UTF-16LE)
        let s = '';
        for (let i = o + 2; i + 1 < o + n; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8));
        return s.replace(/\0+$/, '').trim();
    }
    let s = '';
    for (let i = o; i < o + n && i < b.length; i++) { if (b[i] === 0) break; s += String.fromCharCode(b[i]); }
    return s.trim();
}

/** Đọc DGN V7 → { ok, format: 'dgn', error, features, counts, meta }. */
function readDgn(input) {
    const b = input instanceof Uint8Array ? input : new Uint8Array(input || []);
    const fail = (error) => ({ ok: false, format: 'dgn', error, features: [], counts: emptyCounts() });
    if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return fail('DGN_V8_CHUA_HO_TRO');
    if (b.length < 4 || (b[0] !== 0x08 && b[0] !== 0xc8) || b[1] !== 0x09) return fail('DGN_KHONG_HOP_LE');

    let scale = 1, ox = 0, oy = 0, is3d = (b[0] === 0xc8);
    const features = [];
    const levels = new Set();
    let complex = null; // chuỗi/vùng phức đang gom thành phần

    const finishComplex = () => {
        if (!complex) return;
        const pts = complex.pts;
        if (pts.length >= 2) {
            const closed = complex.kind === 'polygon' && pts.length >= 3;
            if (closed && !sameXY(pts[0], pts[pts.length - 1])) pts.push(pts[0].slice());
            features.push({ kind: closed ? 'polygon' : 'line', name: 'Feature', note: complex.note, crs: 'projected', rings: [pts.map(p => pos(p[0], p[1], 0))] });
        }
        complex = null;
    };
    const emit = (kind, pts, note, name) => {
        if (complex) {
            const tail = complex.pts[complex.pts.length - 1];
            pts.forEach((p, i) => { if (!(i === 0 && tail && sameXY(tail, p))) complex.pts.push(p); });
            if (--complex.left <= 0) finishComplex();
            return;
        }
        if (kind === 'point') { features.push(Object.assign(pointFeature(0, pts[0][0], pts[0][1], name, note), { crs: 'projected' })); return; }
        if (pts.length < 2) return;
        const closed = kind === 'polygon' && pts.length >= 3;
        if (closed && !sameXY(pts[0], pts[pts.length - 1])) pts.push(pts[0].slice());
        features.push({ kind: closed ? 'polygon' : 'line', name: 'Feature', note, crs: 'projected', rings: [pts.map(p => pos(p[0], p[1], 0))] });
    };
    const xy = (o) => [(dgnInt32(b, o) - ox) * scale, (dgnInt32(b, o + 4) - oy) * scale];

    let off = 0, count = 0;
    while (off + 4 <= b.length && count++ < DGN_MAX_ELEMENTS) {
        if (b[off] === 0xff && b[off + 1] === 0xff) break; // hết tệp
        const level = b[off] & 0x3f, isComplex = !!(b[off] & 0x80);
        const type = b[off + 1] & 0x7f, deleted = !!(b[off + 1] & 0x80);
        const size = (dgnInt16(b, off + 2) + 2) * 2;
        if (size < 4 || off + size > b.length) break; // phần tử hỏng: dừng an toàn, giữ phần đã đọc
        const e = off;
        off += size;
        if (deleted) continue;
        if (type === 9) { // TCB: đơn vị và gốc tọa độ
            if (size > 1264) {
                const su = dgnInt32(b, e + 1112) >>> 0, uor = dgnInt32(b, e + 1116) >>> 0;
                if (su > 0 && uor > 0) scale = 1 / (su * uor);
                is3d = !!(b[e + 1214] & 0x40);
                const gx = dgnVaxDouble(b, e + 1240), gy = dgnVaxDouble(b, e + 1248);
                if (isFinite(gx) && isFinite(gy)) { ox = gx; oy = gy; }
            }
            continue;
        }
        if (complex && !isComplex) finishComplex(); // phức kết thúc sớm hơn khai báo
        if (size < 36 || [3, 4, 6, 11, 12, 14, 15, 16, 17].indexOf(type) < 0) continue;
        const note = 'Lớp ' + level;
        levels.add(level);
        const vtxSize = is3d ? 12 : 8;
        switch (type) {
            case 3: { // đường thẳng
                if (size < 36 + 2 * vtxSize) break;
                emit('line', [xy(e + 36), xy(e + 36 + vtxSize)], note);
                break;
            }
            case 4: case 6: case 11: { // đường gấp khúc / vùng / đường cong
                const n = dgnInt16(b, e + 36);
                if (n < 1 || 38 + n * vtxSize > size) break;
                const pts = [];
                for (let i = 0; i < n; i++) pts.push(xy(e + 38 + i * vtxSize));
                emit(type === 6 ? 'polygon' : 'line', pts, note);
                break;
            }
            case 12: case 14: { // đầu chuỗi / vùng phức: các phần tử tiếp theo (cờ phức) là thành phần
                finishComplex();
                const n = dgnInt16(b, e + 38);
                if (n > 0) complex = { kind: type === 14 ? 'polygon' : 'line', pts: [], left: n, note };
                break;
            }
            case 15: case 16: { // elip / cung (2D chính xác; 3D bỏ qua phép xoay)
                let a, c, rot = 0, start = 0, sweep = 360, cx, cy;
                if (type === 15) {
                    a = dgnVaxDouble(b, e + 36) * scale; c = dgnVaxDouble(b, e + 44) * scale;
                    if (is3d) { cx = (dgnVaxDouble(b, e + 68) - ox) * scale; cy = (dgnVaxDouble(b, e + 76) - oy) * scale; }
                    else { rot = dgnAngle(b, e + 52, false); cx = (dgnVaxDouble(b, e + 56) - ox) * scale; cy = (dgnVaxDouble(b, e + 64) - oy) * scale; }
                } else {
                    start = dgnAngle(b, e + 36, false); sweep = dgnAngle(b, e + 40, true);
                    if (sweep === 0) sweep = 360;
                    a = dgnVaxDouble(b, e + 44) * scale; c = dgnVaxDouble(b, e + 52) * scale;
                    if (is3d) { cx = (dgnVaxDouble(b, e + 76) - ox) * scale; cy = (dgnVaxDouble(b, e + 84) - oy) * scale; }
                    else { rot = dgnAngle(b, e + 60, false); cx = (dgnVaxDouble(b, e + 64) - ox) * scale; cy = (dgnVaxDouble(b, e + 72) - oy) * scale; }
                }
                if (![a, c, cx, cy].every(isFinite) || a <= 0) break;
                const pts = dgnArcPoints(cx, cy, a, c || a, rot, start, sweep);
                emit(type === 15 ? 'polygon' : 'line', pts, note);
                break;
            }
            case 17: { // chữ → điểm mang tên là nội dung chữ
                const o = is3d ? 62 : 50, nOff = is3d ? 74 : 58, tOff = is3d ? 76 : 60;
                if (size < tOff) break;
                const text = dgnDecodeText(b, e + tOff, Math.min(b[e + nOff], size - tOff));
                if (!text) break;
                emit('point', [xy(e + o)], note, text);
                break;
            }
        }
    }
    finishComplex();

    const counts = emptyCounts();
    features.forEach(f => {
        if (f.kind === 'point') counts.points += ringPointCount(f.rings);
        else if (f.kind === 'line') { counts.lines++; counts.vertices += ringPointCount(f.rings); }
        else { counts.polygons++; counts.vertices += ringPointCount(f.rings); }
    });
    return {
        ok: features.length > 0, format: 'dgn', error: features.length ? null : 'KHONG_TIM_THAY_HINH_HOC',
        features, counts, meta: { is3d, scale, levels: Array.from(levels).sort((x, y) => x - y) }
    };
}
GisIO.readDgn = readDgn;

// Tệp mồi DGN V7 2D (seed_2d.dgn của GDAL, giấy phép MIT/X): TCB + bảng màu + thiết lập khung nhìn,
// cắt ở dấu hết tệp. writeDgn() vá đơn vị/gốc tọa độ rồi nối phần tử vào sau.
const DGN_SEED_2D_B64 =
    'CAn+AgEIAAAAAAAAAAAAAAAAAAAAAAAAAAAAACCAQEIAAAAAAAAAAAwACgAAAJyw//////////8T8Z5OD9g+wgAAAAAgADoaGACo3QAAAACAQAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAACAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfOxZdhd/4qgAAAAAcsP//////////mABWo4TH' +
    'm5oAAAAATyB0/ggZuPAAAAAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'njY1VHsi8NsAAAAAHLD//////////xMIfVan2qWoAAAAAH8AonBiAEa9AAAEAIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIBAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKA525NdG4h6AAAAAByw///////////+/1ZJ//884gCAAQACAHu1AgBNGQAAEASAQAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAACAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABsPK4SJ71oMwAAAQAcsP//////////nvAwjd/QdzD///v/' +
    'Thm7vU4Zu70AAPIDgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASjchJ+BU' +
    'kL0AAAAAHLD//////////+//IqoEAHWfAIABABIAtXIOAPBLAAAQBIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAo76sD7BWB9AAABAByw///////////v/yKqBAB1nwCAAQASALyiDgArcQAAEASAQAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AACAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJO1JbbIpQDgAAAQAcsP//////////nvAwje3QjRT///v/PRp5UVUU' +
    'hLEAAPIDgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwzb6GjguIBIAAAAA' +
    '+bFBFMAAEAAAggCAAAAAgAAAAAAAAP9/////f////////4BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIBAAAAAAAAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAACAQAAAAAAAAAAAAAAAAAAAAAAAACICIiIAAAoAAAAMAGZ0dGYAAAAAAAAAANE5F7fiWGgZgEAAAAAAAACAQAAAAAAAAIBAAAAAAAAAgztuEo2X' +
    '4E8AAKCMAACgjAAAwF3/AQEAZwcBAAAAAAAAAAAAAACIiADYJQABOQAAADcQBs0Hg3j72QOxAIAAAAAJzxuu23Si/3///27Ot00AgAAAH89JngB4AAAAAAAA' +
    'AAAAAIl3+E0AAJQTAQFXbQAAAAAAAAAAAADAAgAAAAAAAAAAAAAAAAAAAQAAAAt6QFE4WEANnhsCAFJEICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg' +
    'AAAAAAAAAACAgMZ6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAUA' +
    'ZgBmAGYAZgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAiwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAAgAAAAIAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAA' +
    'AAAAAAAAAABg6v9///8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAABg6v9///8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAACkwAAAAAAAAAAAAAAAAAAAAAAAAAAAAGgAAAAAAAAAAAAAAAAAAAAAAAAAAACAMIBggCDQcICggKCAoICggKCAEPBwgKAAAAAAwFGBwTFwscCAAAABwc' +
    'HhwYHAgKCAoAAAgKCAoAAAgKCAoICgAAAAAAAAAAAAAAAAAAAAAIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAZQhMCAAAAAAAAAAAAAAAA////////' +
    '////////AAAFAgACAABjVG9UAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAoAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAoDnbk10biHoAAAAAHLD///////////7/Vkn//zziAIABAAIAe7UCAE0ZAAAQBIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIBA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGw8rhInvWgzAAABAByw//////////+e8DCN39B3MP//+/9OGbu9Thm7vQAA' +
    '8gOAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABKNyEn4FSQvQAAAAAcsP//' +
    '////////7/8iqgQAdZ8AgAEAEgC1cg4A8EsAABAEgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEAAAAAAAAAAAAAAAAAAAF5AAAAAAAAAXkAAAAAAAABeQAAA' +
    'AAAAAF5AAAAAAAAAXkAAAAAAAABeQAAAAAAAAF5AAAAAAAAAXkAAAAAAAABeQAAAAAAAAF5AAAAAAAAAXkAAAAAAAABeQAAAAAAAgFZAAAAAAAAAJEAGAAMA' +
    'AgACAAQAAwABAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACTtSW2yKUA4AAAEAHLD///////8AGUJGAgAAAAAAAAAAAAAAAP///////////////wAAOAIAAgAA' +
    'Y1RzTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABlCeAAAAAAAAAAAAAAAAAD///////////////8AAGoAAAIAAGNU' +
    'ZVICAAAAAAAAAAAAAAAAAAAAAAAAAAAA6D8AAAAAAAAAAAAAAAAAAPA/AAAAAAAA8D8AAAAAAADwP3sUrkfhepQ/0gcAAAAAAAAAAAAAMzMzMzMz0z8AAAAA' +
    'AADwPzMzMzMzM9M/JwAlALX/BwAAAAAAAAAUwAcLFEoAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8D8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAZQjgCAAAAAAAAAAAAAAAA////////////////AAAqAgACAABjVEQzAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAA8D8BAAAABAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADoPwAAAAAAANA/AAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkQAAAAAAAAAAAAIBmQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOA/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwPwAAAAAAAAAAAADwPwAAAAAAAAAAAAAAAACAVkABAAAABAAAAAAAAAAEAAAAAAAAAAoAAAAEAAAA' +
    'AAAAAAQAAAAAAAAACgAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAF5AAAAAAAAAAAAAAF5AAAAAAAAAAAAAAF5AAAAAAAAAAAAAAF5AAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEEAAACamZmZmZm5P5qZmZmZmbk/AQAAAJqZmZmZmbk/mpmZmZmZuT9AAQAAAAAAAAAAAAAAAAAAEwMAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAmpmZmZmZuT8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAA4D8BAAAAAAAAAAAA4D8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAF5AAAAAAAAAAAAAAF5AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABeQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAXkAZQhwA' +
    'AAAAAAAAAAAAAAAA////////////////AAAOAAACAABjVHhUAAAAAAAAAAAAAAAAAAAAAAAAAAAJQlYCAAAAAAAAAAAAAAAA////////////////AABIAgAC' +
    'AAC0QwAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAA' +
    'AAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAA' +
    'AAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAE1A7lIthPADgMAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEBgAAAAAAACAQAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEAAAAAAAAAAAAAACQAJAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAgACAABAAAAAQCAQAAAAAAAAAMABwAAAP///////////////////////wBAAAAAAAAAUSEAAicAJQAHCxRKtf8HAAAAAAABQlYC' +
    'AAAAAAAAAAAAAAAA////////////////AABIAgACAAAFAIBAAAAAAAAAAEAAAAAAAAAAQAAAAAAAAIBAAAAAAAAAAEEAAAAAAAAIAAAASADAAJAAwABDAMAA' +
    'SIDAAEgAwABIAMAASIDAAEiAwABIAAAASAAAAEggAABIEAAASBDAAEgQwABIAMAASADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAABA' +
    'AAAAAAAAAEAAAAAAAAAAQAAAAAAAAABAAAAAAAAAAEAAAAAAAACAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEsgAABKEAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHQiwBAAAAAAAAAAAAAAAA////////////////AAAeAQACAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAEAAAAAAAAAPQAhAC8FLgQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAA+ACIAMAUtBAEAAAAAAAAAAAAAAD4AIgAwBS0EAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAA' +
    'FkLGAAAAAAAAAAAAAAAAAP///////////////wAAuAAAAgAAAAC0QwAAAAAAALRDAAAAAAAAAAAAAAcAAQBgc///AAAAAKCMAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAACAAAAAgAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

// ============================== GHI DGN V7 (MicroStation J / SE, Famis) ==============================
// Đơn vị: 1 m = 1000 mm, 1 mm = 1 UOR → tọa độ nguyên tới mm, phạm vi ±2 147 km (đủ cho VN-2000, gốc 0).
// Phần tử: vùng (6) / vùng phức (14), đường gấp khúc (4) / chuỗi phức (12), đường thẳng (3; điểm = đường dài 0),
// chữ (17). Cách mã hóa đối chiếu với bộ ghi DGN của GDAL (dgnwrite.cpp) và đọc lại bằng GDAL trong kiểm thử.
const DGN_UPM = 1000;               // UOR trên 1 m
const DGN_MAX_VERTS = 101;          // giới hạn đỉnh của một phần tử đường / vùng
const DGN_COMPONENT_VERTS = 38;     // số đỉnh mỗi thành phần của phần tử phức (như GDAL)

function dgnB64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    const bin = atob(b64); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
function dgnPutInt16(a, o, v) { a[o] = v & 0xff; a[o + 1] = (v >> 8) & 0xff; }
/** Số nguyên 32 bit kiểu DGN: hai từ 16 bit, từ cao trước, mỗi từ byte thấp trước. */
function dgnPutInt32(a, o, v) { v |= 0; a[o] = (v >>> 16) & 0xff; a[o + 1] = (v >>> 24) & 0xff; a[o + 2] = v & 0xff; a[o + 3] = (v >>> 8) & 0xff; }
function dgnUor(m) {
    const v = Math.round(m * DGN_UPM);
    if (!isFinite(v) || Math.abs(v) > 2147483000) throw new Error('DGN_TOA_DO_VUOT_PHAM_VI');
    return v;
}
/** Chuỗi chữ của DGN V7 là 8 bit: bỏ dấu tiếng Việt (giống DXF) để MicroStation nào cũng đọc được. */
function dgnAscii(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\x20-\x7e]/g, '?');
}

/**
 * Tạo tệp DGN V7 2D.
 * items: [{ kind: 'shape'|'line'|'point'|'text', pts: [[x(Đông m), y(Bắc m)], ...], level 1–63, color 0–255,
 *           weight 0–31, style 0–7, text, height (m), rotation (độ) }]
 * → Uint8Array (đã đệm đủ khối 512 byte sau dấu hết tệp, như tệp mồi).
 */
function writeDgn(items) {
    const seed = dgnB64ToBytes(DGN_SEED_2D_B64);
    // Vá TCB: đơn vị m / mm, 1000 mm mỗi m, 1 UOR mỗi mm, gốc tọa độ toàn cục 0 (VAX 0 = toàn byte 0).
    dgnPutInt32(seed, 1112, 1000);
    dgnPutInt32(seed, 1116, 1);
    seed[1120] = 0x6d; seed[1121] = 0; seed[1122] = 0x6d; seed[1123] = 0x6d; // "m", "mm"
    for (let i = 1240; i < 1256; i++) seed[i] = 0;

    const parts = [];
    const lvl = v => Math.min(63, Math.max(1, (v | 0) || 1));
    const symb = it => ((Math.min(255, Math.max(0, it.color | 0)) << 8) | (Math.min(31, Math.max(0, it.weight | 0)) << 3) | (Math.min(7, Math.max(0, it.style | 0))));

    const head = (size, type, it, box, complexComponent) => {
        const a = new Uint8Array(size);
        a[0] = lvl(it.level) | (complexComponent ? 0x80 : 0);
        a[1] = type;
        dgnPutInt16(a, 2, size / 2 - 2);                    // số từ theo sau
        const r = [box[0], box[1], 0, box[2], box[3], 0];   // phạm vi: dạng bù 0x80000000
        r.forEach((v, i) => { dgnPutInt32(a, 4 + i * 4, v); a[5 + i * 4] ^= 0x80; });
        dgnPutInt16(a, 28, 0);                              // nhóm đồ họa
        dgnPutInt16(a, 32, 0);                              // thuộc tính: không có liên kết dữ liệu
        dgnPutInt16(a, 34, symb(it));
        return a;
    };
    const bbox = pts => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        pts.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
        return [x0, y0, x1, y1];
    };
    const multi = (type, it, upts, complexComponent) => {      // 4: đường gấp khúc, 6: vùng
        const size = 38 + 8 * upts.length;
        const a = head(size, type, it, bbox(upts), complexComponent);
        dgnPutInt16(a, 30, (size - 32) / 2);
        dgnPutInt16(a, 36, upts.length);
        upts.forEach((p, i) => { dgnPutInt32(a, 38 + i * 8, p[0]); dgnPutInt32(a, 42 + i * 8, p[1]); });
        return a;
    };
    const complexOf = (type, it, upts) => {                    // 12: chuỗi phức, 14: vùng phức
        const comps = [];
        for (let i = 0; i < upts.length - 1; i += DGN_COMPONENT_VERTS - 1) {
            comps.push(multi(4, it, upts.slice(i, Math.min(upts.length, i + DGN_COMPONENT_VERTS)), true));
        }
        const h = head(48, type, it, bbox(upts), false);
        dgnPutInt16(h, 30, 4);
        dgnPutInt16(h, 36, (48 / 2 - 19) + comps.reduce((s, c) => s + c.length / 2, 0));
        dgnPutInt16(h, 38, comps.length);
        return [h].concat(comps);
    };

    (items || []).forEach(it => {
        const raw = (it.pts || []).filter(p => p && isFinite(p[0]) && isFinite(p[1]));
        const upts = raw.map(p => [dgnUor(p[0]), dgnUor(p[1])])
            .filter((p, i, arr) => i === 0 || p[0] !== arr[i - 1][0] || p[1] !== arr[i - 1][1]);
        if (it.kind === 'text') {
            const str = dgnAscii(it.text).slice(0, 255);
            if (!str || !upts.length) return;
            const hM = it.height > 0 ? it.height : 1;
            const wM = it.width > 0 ? it.width : hM;
            const mult = m => Math.round(m * DGN_UPM * 1000 / 6);
            const size = 60 + str.length + (str.length % 2);
            const [ox, oy] = upts[0];
            const a = head(size, 17, it, [ox, oy, ox + dgnUor(wM * str.length), oy + dgnUor(hM)], false);
            dgnPutInt16(a, 30, (size - 32) / 2);
            a[36] = it.font | 0; a[37] = 2;                    // phông 0, căn trái-dưới (gốc = góc dưới trái)
            dgnPutInt32(a, 38, mult(wM)); dgnPutInt32(a, 42, mult(hM));
            dgnPutInt32(a, 46, Math.round((it.rotation || 0) * 360000));
            dgnPutInt32(a, 50, ox); dgnPutInt32(a, 54, oy);
            a[58] = str.length; a[59] = 0;
            for (let i = 0; i < str.length; i++) a[60 + i] = str.charCodeAt(i);
            parts.push(a);
            return;
        }
        if (it.kind === 'point' || upts.length === 1) {
            if (!upts.length) return;
            const p = upts[0];
            const a = head(52, 3, it, [p[0], p[1], p[0], p[1]], false);
            dgnPutInt16(a, 30, 10);
            dgnPutInt32(a, 36, p[0]); dgnPutInt32(a, 40, p[1]); dgnPutInt32(a, 44, p[0]); dgnPutInt32(a, 48, p[1]);
            parts.push(a);
            return;
        }
        if (it.kind === 'shape' && upts.length >= 3) {
            const ring = upts.slice();
            const f = ring[0], l = ring[ring.length - 1];
            if (f[0] !== l[0] || f[1] !== l[1]) ring.push(f.slice());
            if (ring.length <= DGN_MAX_VERTS) parts.push(multi(6, it, ring, false));
            else complexOf(14, it, ring).forEach(x => parts.push(x));
            return;
        }
        if (upts.length === 2) {
            const a = head(52, 3, it, bbox(upts), false);
            dgnPutInt16(a, 30, 10);
            dgnPutInt32(a, 36, upts[0][0]); dgnPutInt32(a, 40, upts[0][1]); dgnPutInt32(a, 44, upts[1][0]); dgnPutInt32(a, 48, upts[1][1]);
            parts.push(a);
        } else if (upts.length > 2) {
            if (upts.length <= DGN_MAX_VERTS) parts.push(multi(4, it, upts, false));
            else complexOf(12, it, upts).forEach(x => parts.push(x));
        }
    });

    const body = parts.reduce((s, p) => s + p.length, 0);
    const used = seed.length + body + 2;
    const total = Math.ceil(used / 512) * 512;
    const out = new Uint8Array(total);
    out.set(seed, 0);
    let o = seed.length;
    parts.forEach(p => { out.set(p, o); o += p.length; });
    out[o] = 0xff; out[o + 1] = 0xff;                          // dấu hết tệp; phần còn lại đệm 0 như tệp mồi
    return out;
}
GisIO.writeDgn = writeDgn;
GisIO.dgnAscii = dgnAscii;

// ============================== 6. KMZ (GOOGLE EARTH ZIP) ==============================
const KMZ_CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        tbl[i] = c >>> 0;
    }
    return tbl;
})();

function kmzCrc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        c = KMZ_CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function kmzUtf8Encode(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str || ''));
    return Uint8Array.from(Buffer.from(String(str || ''), 'utf8'));
}

function kmzUtf8Decode(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    return Buffer.from(bytes).toString('utf8');
}

/**
 * Đóng gói nội dung KML thành tệp KMZ (PKZIP STORE chuẩn Google Earth, cờ UTF-8 0x0800).
 * Trả về Uint8Array sẵn sàng tạo Blob('application/vnd.google-earth.kmz').
 */
function writeKmz(kmlText, options = {}) {
    const entryName = String(options.entryName || 'doc.kml');
    const nameBytes = kmzUtf8Encode(entryName);
    const dataBytes = kmzUtf8Encode(String(kmlText || ''));
    const crc = kmzCrc32(dataBytes);
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

    const localLen = 30 + nameBytes.length + dataBytes.length;
    const cdLen = 46 + nameBytes.length;
    const totalLen = localLen + cdLen + 22;
    const out = new Uint8Array(totalLen);
    const dv = new DataView(out.buffer);

    // Local File Header
    let p = 0;
    dv.setUint32(p, 0x04034b50, true); p += 4;
    dv.setUint16(p, 20, true); p += 2;          // version needed
    dv.setUint16(p, 0x0800, true); p += 2;      // UTF-8 filename flag
    dv.setUint16(p, 0, true); p += 2;           // STORE (0)
    dv.setUint16(p, dosTime, true); p += 2;
    dv.setUint16(p, dosDate, true); p += 2;
    dv.setUint32(p, crc, true); p += 4;
    dv.setUint32(p, dataBytes.length, true); p += 4;
    dv.setUint32(p, dataBytes.length, true); p += 4;
    dv.setUint16(p, nameBytes.length, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;           // extra length
    out.set(nameBytes, p); p += nameBytes.length;
    out.set(dataBytes, p); p += dataBytes.length;

    // Central Directory Header
    const cdOffset = p;
    dv.setUint32(p, 0x02014b50, true); p += 4;
    dv.setUint16(p, 20, true); p += 2;          // version made by
    dv.setUint16(p, 20, true); p += 2;          // version needed
    dv.setUint16(p, 0x0800, true); p += 2;      // UTF-8 flag
    dv.setUint16(p, 0, true); p += 2;           // STORE
    dv.setUint16(p, dosTime, true); p += 2;
    dv.setUint16(p, dosDate, true); p += 2;
    dv.setUint32(p, crc, true); p += 4;
    dv.setUint32(p, dataBytes.length, true); p += 4;
    dv.setUint32(p, dataBytes.length, true); p += 4;
    dv.setUint16(p, nameBytes.length, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;           // extra
    dv.setUint16(p, 0, true); p += 2;           // comment
    dv.setUint16(p, 0, true); p += 2;           // disk start
    dv.setUint16(p, 0, true); p += 2;           // internal attr
    dv.setUint32(p, 0, true); p += 4;           // external attr
    dv.setUint32(p, 0, true); p += 4;           // local header offset
    out.set(nameBytes, p); p += nameBytes.length;

    // End of Central Directory (EOCD)
    dv.setUint32(p, 0x06054b50, true); p += 4;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 1, true); p += 2;
    dv.setUint16(p, 1, true); p += 2;
    dv.setUint32(p, cdLen, true); p += 4;
    dv.setUint32(p, cdOffset, true); p += 4;
    dv.setUint16(p, 0, true);
    return out;
}

async function kmzInflateRaw(compressedBytes) {
    if (typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compressedBytes);
        writer.close();
        const chunks = [];
        const reader = ds.readable.getReader();
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) chunks.push(value);
        }
        const total = chunks.reduce((s, c) => s + c.length, 0);
        const merged = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.length; }
        return merged;
    }
    if (typeof require === 'function') {
        const zlib = require('zlib');
        return new Uint8Array(zlib.inflateRawSync(compressedBytes));
    }
    throw new Error('DEFLATE_NOT_SUPPORTED');
}

/**
 * Đọc tệp KMZ (ArrayBuffer / Uint8Array): bóc tách Central Directory tìm doc.kml (hoặc *.kml đầu tiên),
 * giải nén STORE (0) / DEFLATE (8) rồi phân tích hình học bằng parseKml().
 */
async function readKmzBuffer(buffer, fileName = 'data.kmz') {
    const fail = (error) => ({ ok: false, format: 'kmz', error, features: [], counts: emptyCounts(), fileName });
    try {
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || 0);
        if (bytes.length < 22) return fail('KMZ_KHONG_HOP_LE');
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        // Tìm End of Central Directory (0x06054b50) từ cuối tệp
        let eocd = -1;
        const minPos = Math.max(0, bytes.length - 65557);
        for (let i = bytes.length - 22; i >= minPos; i--) {
            if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) return fail('KMZ_KHONG_HOP_LE');

        const cdCount = dv.getUint16(eocd + 10, true);
        let cdPos = dv.getUint32(eocd + 16, true);
        const entries = [];
        for (let i = 0; i < cdCount && cdPos + 46 <= bytes.length; i++) {
            if (dv.getUint32(cdPos, true) !== 0x02014b50) break;
            const method = dv.getUint16(cdPos + 10, true);
            const compSize = dv.getUint32(cdPos + 20, true);
            const nameLen = dv.getUint16(cdPos + 28, true);
            const extraLen = dv.getUint16(cdPos + 30, true);
            const commentLen = dv.getUint16(cdPos + 32, true);
            const localOff = dv.getUint32(cdPos + 42, true);
            const name = kmzUtf8Decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
            entries.push({ name, method, compSize, localOff });
            cdPos += 46 + nameLen + extraLen + commentLen;
        }

        const kmlEntry = entries.find(e => /(^|\/)doc\.kml$/i.test(e.name))
            || entries.find(e => /\.kml$/i.test(e.name));
        if (!kmlEntry) return fail('KHONG_TIM_THAY_KML_TRONG_KMZ');

        const lh = kmlEntry.localOff;
        if (lh + 30 > bytes.length || dv.getUint32(lh, true) !== 0x04034b50) return fail('KMZ_KHONG_HOP_LE');
        const lNameLen = dv.getUint16(lh + 26, true);
        const lExtraLen = dv.getUint16(lh + 28, true);
        const dataStart = lh + 30 + lNameLen + lExtraLen;
        const rawData = bytes.subarray(dataStart, dataStart + kmlEntry.compSize);

        let kmlBytes;
        if (kmlEntry.method === 0) kmlBytes = rawData;
        else if (kmlEntry.method === 8) kmlBytes = await kmzInflateRaw(rawData);
        else return fail('KMZ_PHUONG_THUC_NEN_CHUA_HO_TRO');

        const kmlText = GisIO.stripBom(kmzUtf8Decode(kmlBytes));
        if (!kmlText.trim()) return fail('FILE_RONG');
        const features = GisIO.parseKml(kmlText) || [];
        const counts = emptyCounts();
        features.forEach(f => {
            if (f.kind === 'point') counts.points += ringPointCount(f.rings);
            else if (f.kind === 'line') { counts.lines++; counts.vertices += ringPointCount(f.rings); }
            else { counts.polygons++; counts.vertices += ringPointCount(f.rings); }
        });
        return {
            ok: features.length > 0,
            format: 'kmz',
            innerKmlName: kmlEntry.name,
            fileName,
            error: features.length ? null : 'KHONG_TIM_THAY_HINH_HOC',
            features,
            counts
        };
    } catch (err) {
        return fail(String(err && err.message || err));
    }
}

GisIO.writeKmz = writeKmz;
GisIO.readKmzBuffer = readKmzBuffer;

if (typeof module !== 'undefined' && module.exports) {
    module.exports = GisIO;
} else if (typeof window !== 'undefined') {
    window.GisIO = GisIO;
}
