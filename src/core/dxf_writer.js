/**
 * DxfR2000 - Bộ ghi DXF R2000 (AC1015) dùng chung cho các bản vẽ AutoCAD của ứng dụng
 * (mặt bằng hố đào, các bản vẽ phụ). Độc lập DOM, chạy được trong Node để kiểm thử.
 *
 * - toDxfText(): chữ tiếng Việt giữ nguyên dấu theo cách chuẩn của DXF R2000: chuẩn hóa NFC
 *   (ký tự dựng sẵn, không dùng dấu tổ hợp), "°" → %%d, mọi ký tự ngoài 0x20–0x7E → \U+XXXX.
 *   Tệp ra chỉ gồm ASCII thuần nên không phụ thuộc trang mã ($DWGCODEPAGE = ANSI_1252).
 * - createWriter(): đủ cấu trúc R2000 (HEADER/CLASSES/TABLES/BLOCKS/ENTITIES/OBJECTS), handle duy nhất,
 *   mã nhóm 330 trỏ chủ sở hữu, subclass 100, BLOCK_RECORD, LTYPE DASHED/CENTER theo mm giấy (chỉ nhân $LTSCALE),
 *   lineweight lớp (mã 370) và $LWDISPLAY.
 * Quy ước trục DXF: X = ĐÔNG (y VN-2000), Y = BẮC (x VN-2000) — nơi gọi tự đổi trục.
 */

const DxfR2000 = (() => {

function toDxfText(str) {
    if (str === null || str === undefined) return '';
    return Array.from(String(str).normalize('NFC')
        .replace(/[\u0000-\u001F\u007F]+/g, ' ')
        .replace(/°/g, '%%d'))
        .map(ch => {
            const cp = ch.codePointAt(0);
            if (cp >= 0x20 && cp <= 0x7E) return ch;
            // DXF chỉ có \U+ 4 chữ số hex (mặt phẳng BMP); ký tự ngoài BMP (emoji…) thay bằng "?"
            return cp > 0xFFFF ? '?' : '\\U+' + cp.toString(16).toUpperCase().padStart(4, '0');
        })
        .join('');
}

// Lineweight hợp lệ của AutoCAD (1/100 mm); giá trị khác quy về mức gần nhất
const DXF_LINEWEIGHTS = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
function dxfLineweight(lw) {
    if (lw === undefined || lw === null || !isFinite(lw)) return -3; // -3 = Default
    let best = DXF_LINEWEIGHTS[0];
    DXF_LINEWEIGHTS.forEach(v => { if (Math.abs(v - lw) < Math.abs(best - lw)) best = v; });
    return best;
}

/**
 * opts: {
 *   layers: [{ name, color, ltype?, lw? }],   // tên lớp ASCII A-Z0-9_ ; lw: 1/100 mm
 *   ltScale: số mét ứng với 1 mm giấy (mẫu nét LTYPE khai báo theo mm giấy),
 *   textSize: cỡ chữ mặc định (m),
 *   extMin: [x, y], extMax: [x, y]           // khung bao bản vẽ (để mở ra là thấy toàn cảnh)
 * }
 */
function createWriter(opts) {
    opts = opts || {};
    const CRLF = '\r\n';
    const f3 = v => (Number(v) || 0).toFixed(3);
    let handleSeed = 0x30;
    const nextH = () => (handleSeed++).toString(16).toUpperCase();

    const layers = [{ name: '0', color: 7 }].concat((opts.layers || []).filter(l => l && l.name && l.name !== '0'));
    const layerHandles = layers.map(() => nextH());
    let ents = '';
    const ent = (type, layer, subclass) => {
        const h = nextH();
        ents += `0${CRLF}${type}${CRLF}5${CRLF}${h}${CRLF}330${CRLF}1B${CRLF}100${CRLF}AcDbEntity${CRLF}8${CRLF}${layer}${CRLF}100${CRLF}${subclass}${CRLF}`;
        return h;
    };
    const ext = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const grow = (x, y) => {
        if (!isFinite(x) || !isFinite(y)) return;
        ext.minX = Math.min(ext.minX, x); ext.minY = Math.min(ext.minY, y);
        ext.maxX = Math.max(ext.maxX, x); ext.maxY = Math.max(ext.maxY, y);
    };

    const w = {
        nextHandle: () => handleSeed,
        line(layer, x1, y1, x2, y2, z1 = 0, z2 = 0) {
            ent('LINE', layer, 'AcDbLine');
            ents += `10${CRLF}${f3(x1)}${CRLF}20${CRLF}${f3(y1)}${CRLF}30${CRLF}${f3(z1)}${CRLF}11${CRLF}${f3(x2)}${CRLF}21${CRLF}${f3(y2)}${CRLF}31${CRLF}${f3(z2)}${CRLF}`;
            grow(x1, y1); grow(x2, y2);
        },
        point(layer, x, y, z = 0) {
            ent('POINT', layer, 'AcDbPoint');
            ents += `10${CRLF}${f3(x)}${CRLF}20${CRLF}${f3(y)}${CRLF}30${CRLF}${f3(z)}${CRLF}`;
            grow(x, y);
        },
        circle(layer, x, y, r, z = 0) {
            ent('CIRCLE', layer, 'AcDbCircle');
            ents += `10${CRLF}${f3(x)}${CRLF}20${CRLF}${f3(y)}${CRLF}30${CRLF}${f3(z)}${CRLF}40${CRLF}${(Number(r) || 0).toFixed(4)}${CRLF}`;
            grow(x - r, y - r); grow(x + r, y + r);
        },
        // align: { h: 'left'|'center'|'right', v: 'baseline'|'bottom'|'middle'|'top' } — điểm căn = (x, y)
        text(layer, x, y, h, str, rot = 0, align = null, z = 0, style = 'VN_ARIAL') {
            ent('TEXT', layer, 'AcDbText');
            ents += `10${CRLF}${f3(x)}${CRLF}20${CRLF}${f3(y)}${CRLF}30${CRLF}${f3(z)}${CRLF}40${CRLF}${(Number(h) || 1).toFixed(4)}${CRLF}1${CRLF}${toDxfText(str)}${CRLF}`;
            if (rot) ents += `50${CRLF}${(Number(rot) || 0).toFixed(2)}${CRLF}`;
            ents += `7${CRLF}${style}${CRLF}`;
            const hj = align ? ({ left: 0, center: 1, right: 2 })[align.h] || 0 : 0;
            const vj = align ? ({ baseline: 0, bottom: 1, middle: 2, top: 3 })[align.v] || 0 : 0;
            if (hj || vj) ents += `72${CRLF}${hj}${CRLF}11${CRLF}${f3(x)}${CRLF}21${CRLF}${f3(y)}${CRLF}31${CRLF}${f3(z)}${CRLF}`;
            ents += `100${CRLF}AcDbText${CRLF}`;
            if (vj) ents += `73${CRLF}${vj}${CRLF}`;
            grow(x, y);
        },
        // Đa tuyến 2D phẳng tại cao độ elev (LWPOLYLINE, mã 38)
        lwpolyline(layer, pts, closed = true, elev = 0) {
            ent('LWPOLYLINE', layer, 'AcDbPolyline');
            ents += `90${CRLF}${pts.length}${CRLF}70${CRLF}${closed ? 1 : 0}${CRLF}43${CRLF}0.0${CRLF}`;
            if (elev) ents += `38${CRLF}${f3(elev)}${CRLF}`;
            pts.forEach(p => { ents += `10${CRLF}${f3(p.x)}${CRLF}20${CRLF}${f3(p.y)}${CRLF}`; grow(p.x, p.y); });
        },
        // Đa tuyến 3D (POLYLINE 70 = 8 | 1 khi khép, VERTEX 70 = 32) — giữ cao độ từng đỉnh
        polyline3d(layer, pts, closed = true) {
            const ph = ent('POLYLINE', layer, 'AcDb3dPolyline');
            ents += `66${CRLF}1${CRLF}10${CRLF}0.0${CRLF}20${CRLF}0.0${CRLF}30${CRLF}0.0${CRLF}70${CRLF}${8 | (closed ? 1 : 0)}${CRLF}`;
            pts.forEach(p => {
                const vh = nextH();
                ents += `0${CRLF}VERTEX${CRLF}5${CRLF}${vh}${CRLF}330${CRLF}${ph}${CRLF}100${CRLF}AcDbEntity${CRLF}8${CRLF}${layer}${CRLF}100${CRLF}AcDbVertex${CRLF}100${CRLF}AcDb3dPolylineVertex${CRLF}`;
                ents += `10${CRLF}${f3(p.x)}${CRLF}20${CRLF}${f3(p.y)}${CRLF}30${CRLF}${f3(p.z)}${CRLF}70${CRLF}32${CRLF}`;
                grow(p.x, p.y);
            });
            ents += `0${CRLF}SEQEND${CRLF}5${CRLF}${nextH()}${CRLF}330${CRLF}${ph}${CRLF}100${CRLF}AcDbEntity${CRLF}8${CRLF}${layer}${CRLF}`;
        },
        toString() {
            const S = Number(opts.ltScale) > 0 ? Number(opts.ltScale) : 1;
            const tS = Number(opts.textSize) > 0 ? Number(opts.textSize) : 2.5 * S;
            const e0 = opts.extMin || (isFinite(ext.minX) ? [ext.minX, ext.minY] : [0, 0]);
            const e1 = opts.extMax || (isFinite(ext.maxX) ? [ext.maxX, ext.maxY] : [100, 100]);
            const cx = (e0[0] + e1[0]) / 2, cy = (e0[1] + e1[1]) / 2;
            const spanX = Math.max(1, e1[0] - e0[0]), spanY = Math.max(1, e1[1] - e0[1]);
            const viewH = Math.max(spanY, spanX / 1.6) * 1.1;
            let d = `0${CRLF}SECTION${CRLF}2${CRLF}HEADER${CRLF}`;
            d += `9${CRLF}$ACADVER${CRLF}1${CRLF}AC1015${CRLF}`;
            d += `9${CRLF}$DWGCODEPAGE${CRLF}3${CRLF}ANSI_1252${CRLF}`;
            d += `9${CRLF}$HANDSEED${CRLF}5${CRLF}${handleSeed.toString(16).toUpperCase()}${CRLF}`;
            d += `9${CRLF}$INSUNITS${CRLF}70${CRLF}6${CRLF}`;
            d += `9${CRLF}$MEASUREMENT${CRLF}70${CRLF}1${CRLF}`;
            d += `9${CRLF}$LTSCALE${CRLF}40${CRLF}${S.toFixed(4)}${CRLF}`;
            d += `9${CRLF}$TEXTSIZE${CRLF}40${CRLF}${tS.toFixed(4)}${CRLF}`;
            d += `9${CRLF}$LWDISPLAY${CRLF}290${CRLF}1${CRLF}`;
            d += `9${CRLF}$EXTMIN${CRLF}10${CRLF}${f3(e0[0])}${CRLF}20${CRLF}${f3(e0[1])}${CRLF}30${CRLF}0.0${CRLF}`;
            d += `9${CRLF}$EXTMAX${CRLF}10${CRLF}${f3(e1[0])}${CRLF}20${CRLF}${f3(e1[1])}${CRLF}30${CRLF}0.0${CRLF}`;
            d += `0${CRLF}ENDSEC${CRLF}`;
            d += `0${CRLF}SECTION${CRLF}2${CRLF}CLASSES${CRLF}0${CRLF}ENDSEC${CRLF}`;
            d += `0${CRLF}SECTION${CRLF}2${CRLF}TABLES${CRLF}`;
            // VPORT *ACTIVE: mở bản vẽ là thấy toàn cảnh
            d += `0${CRLF}TABLE${CRLF}2${CRLF}VPORT${CRLF}5${CRLF}8${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}1${CRLF}`;
            d += `0${CRLF}VPORT${CRLF}5${CRLF}10${CRLF}330${CRLF}8${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbViewportTableRecord${CRLF}2${CRLF}*ACTIVE${CRLF}70${CRLF}0${CRLF}`;
            d += `10${CRLF}0.0${CRLF}20${CRLF}0.0${CRLF}11${CRLF}1.0${CRLF}21${CRLF}1.0${CRLF}12${CRLF}${f3(cx)}${CRLF}22${CRLF}${f3(cy)}${CRLF}40${CRLF}${viewH.toFixed(3)}${CRLF}41${CRLF}1.6${CRLF}`;
            d += `0${CRLF}ENDTAB${CRLF}`;
            // LTYPE: mẫu nét theo mm giấy; độ dài thật = mm × $LTSCALE (không nhân tỷ lệ hai lần)
            const lt = (h, name, desc, pat) => {
                const total = pat.reduce((t, v) => t + Math.abs(v), 0);
                let s = `0${CRLF}LTYPE${CRLF}5${CRLF}${h}${CRLF}330${CRLF}5${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbLinetypeTableRecord${CRLF}2${CRLF}${name}${CRLF}70${CRLF}0${CRLF}3${CRLF}${desc}${CRLF}72${CRLF}65${CRLF}73${CRLF}${pat.length}${CRLF}40${CRLF}${total.toFixed(4)}${CRLF}`;
                pat.forEach(v => { s += `49${CRLF}${v.toFixed(4)}${CRLF}74${CRLF}0${CRLF}`; });
                return s;
            };
            d += `0${CRLF}TABLE${CRLF}2${CRLF}LTYPE${CRLF}5${CRLF}5${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}5${CRLF}`;
            d += lt('14', 'BYBLOCK', '', []) + lt('15', 'BYLAYER', '', []) + lt('16', 'CONTINUOUS', 'Solid line', []);
            d += lt('17', 'DASHED', 'Dashed __ __ __', [6, -2]);
            d += lt('18', 'CENTER', 'Center ____ _ ____', [12, -2, 2, -2]);
            d += `0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}LAYER${CRLF}5${CRLF}2${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}${layers.length}${CRLF}`;
            layers.forEach((ly, i) => {
                d += `0${CRLF}LAYER${CRLF}5${CRLF}${layerHandles[i]}${CRLF}330${CRLF}2${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbLayerTableRecord${CRLF}2${CRLF}${ly.name}${CRLF}70${CRLF}0${CRLF}62${CRLF}${ly.color || 7}${CRLF}6${CRLF}${ly.ltype || 'CONTINUOUS'}${CRLF}370${CRLF}${dxfLineweight(ly.lw)}${CRLF}`;
            });
            d += `0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}STYLE${CRLF}5${CRLF}3${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}2${CRLF}`;
            d += `0${CRLF}STYLE${CRLF}5${CRLF}11${CRLF}330${CRLF}3${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbTextStyleTableRecord${CRLF}2${CRLF}STANDARD${CRLF}70${CRLF}0${CRLF}40${CRLF}0.0${CRLF}41${CRLF}1.0${CRLF}50${CRLF}0.0${CRLF}71${CRLF}0${CRLF}42${CRLF}2.5${CRLF}3${CRLF}txt${CRLF}4${CRLF}${CRLF}`;
            d += `0${CRLF}STYLE${CRLF}5${CRLF}12${CRLF}330${CRLF}3${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbTextStyleTableRecord${CRLF}2${CRLF}VN_ARIAL${CRLF}70${CRLF}0${CRLF}40${CRLF}0.0${CRLF}41${CRLF}1.0${CRLF}50${CRLF}0.0${CRLF}71${CRLF}0${CRLF}42${CRLF}2.5${CRLF}3${CRLF}arial.ttf${CRLF}4${CRLF}${CRLF}`;
            d += `0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}VIEW${CRLF}5${CRLF}6${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}0${CRLF}0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}UCS${CRLF}5${CRLF}7${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}0${CRLF}0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}APPID${CRLF}5${CRLF}9${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}1${CRLF}`;
            d += `0${CRLF}APPID${CRLF}5${CRLF}13${CRLF}330${CRLF}9${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbRegAppTableRecord${CRLF}2${CRLF}ACAD${CRLF}70${CRLF}0${CRLF}0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}DIMSTYLE${CRLF}5${CRLF}A${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}0${CRLF}100${CRLF}AcDbDimStyleTable${CRLF}71${CRLF}0${CRLF}0${CRLF}ENDTAB${CRLF}`;
            d += `0${CRLF}TABLE${CRLF}2${CRLF}BLOCK_RECORD${CRLF}5${CRLF}1${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbSymbolTable${CRLF}70${CRLF}2${CRLF}`;
            d += `0${CRLF}BLOCK_RECORD${CRLF}5${CRLF}1B${CRLF}330${CRLF}1${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbBlockTableRecord${CRLF}2${CRLF}*MODEL_SPACE${CRLF}`;
            d += `0${CRLF}BLOCK_RECORD${CRLF}5${CRLF}1C${CRLF}330${CRLF}1${CRLF}100${CRLF}AcDbSymbolTableRecord${CRLF}100${CRLF}AcDbBlockTableRecord${CRLF}2${CRLF}*PAPER_SPACE${CRLF}`;
            d += `0${CRLF}ENDTAB${CRLF}0${CRLF}ENDSEC${CRLF}`;
            d += `0${CRLF}SECTION${CRLF}2${CRLF}BLOCKS${CRLF}`;
            d += `0${CRLF}BLOCK${CRLF}5${CRLF}1D${CRLF}330${CRLF}1B${CRLF}100${CRLF}AcDbEntity${CRLF}8${CRLF}0${CRLF}100${CRLF}AcDbBlockBegin${CRLF}2${CRLF}*MODEL_SPACE${CRLF}70${CRLF}0${CRLF}10${CRLF}0.0${CRLF}20${CRLF}0.0${CRLF}30${CRLF}0.0${CRLF}3${CRLF}*MODEL_SPACE${CRLF}1${CRLF}${CRLF}`;
            d += `0${CRLF}ENDBLK${CRLF}5${CRLF}1E${CRLF}330${CRLF}1B${CRLF}100${CRLF}AcDbEntity${CRLF}8${CRLF}0${CRLF}100${CRLF}AcDbBlockEnd${CRLF}`;
            d += `0${CRLF}BLOCK${CRLF}5${CRLF}1F${CRLF}330${CRLF}1C${CRLF}100${CRLF}AcDbEntity${CRLF}67${CRLF}1${CRLF}8${CRLF}0${CRLF}100${CRLF}AcDbBlockBegin${CRLF}2${CRLF}*PAPER_SPACE${CRLF}70${CRLF}0${CRLF}10${CRLF}0.0${CRLF}20${CRLF}0.0${CRLF}30${CRLF}0.0${CRLF}3${CRLF}*PAPER_SPACE${CRLF}1${CRLF}${CRLF}`;
            d += `0${CRLF}ENDBLK${CRLF}5${CRLF}20${CRLF}330${CRLF}1C${CRLF}100${CRLF}AcDbEntity${CRLF}67${CRLF}1${CRLF}8${CRLF}0${CRLF}100${CRLF}AcDbBlockEnd${CRLF}`;
            d += `0${CRLF}ENDSEC${CRLF}`;
            d += `0${CRLF}SECTION${CRLF}2${CRLF}ENTITIES${CRLF}${ents}0${CRLF}ENDSEC${CRLF}`;
            d += `0${CRLF}SECTION${CRLF}2${CRLF}OBJECTS${CRLF}`;
            d += `0${CRLF}DICTIONARY${CRLF}5${CRLF}C${CRLF}330${CRLF}0${CRLF}100${CRLF}AcDbDictionary${CRLF}281${CRLF}1${CRLF}3${CRLF}ACAD_GROUP${CRLF}350${CRLF}D${CRLF}`;
            d += `0${CRLF}DICTIONARY${CRLF}5${CRLF}D${CRLF}330${CRLF}C${CRLF}100${CRLF}AcDbDictionary${CRLF}281${CRLF}1${CRLF}`;
            d += `0${CRLF}ENDSEC${CRLF}0${CRLF}EOF${CRLF}`;
            return d;
        }
    };
    return w;
}

return { toDxfText, createWriter, dxfLineweight };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = DxfR2000;
} else if (typeof window !== 'undefined') {
    window.DxfR2000 = DxfR2000;
}
