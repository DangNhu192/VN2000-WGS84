/**
 * THƯ VIỆN TOÁN TRẮC ĐỊA VN-2000 & WGS-84 (CHUẨN HÓA 100% THEO APP GỐC)
 * Tác giả gốc: Đặng Như (dnpn.ttqt@gmail.com)
 * Chuẩn mô hình 7 tham số Bursa-Wolf & Phép chiếu Gauss-Krüger / Transverse Mercator
 */

const ModCS = {
    Ellipsoid_WGS84: {
        SemiMajorAxis: 6378137.0,
        SemiMinorAxis: 6356752.314245
    },
    Datum_WGS84: {
        Name: "WGS-84",
        DX: 0, DY: 0, DZ: 0, DS: 0, RX: 0, RY: 0, RZ: 0
    },
    // Tham số tính chuyển Bursa-Wolf chuẩn khớp 100% với Chuyển Tọa Độ VN2000.apk
    Datum_VN2000: {
        Name: "VN-2000",
        DX: 191.90441429,
        DY: 39.30318279,
        DZ: 111.45032835,
        DS: -0.252906278,
        RX: 0.00928836,
        RY: -0.01975479,
        RZ: 0.00427372
    }
};

function degToRad(deg) {
    return deg * 0.017453292519943295;
}

function radToDeg(rad) {
    return rad * 57.29577951308232;
}

class CoordLatLong {
    constructor(lat, lng, h = 0, datum = ModCS.Datum_WGS84) {
        this.lat = lat;
        this.lng = lng;
        this.h = h;
        this.datum = datum;
    }

    transform(targetDatum, isInverse) {
        const a = ModCS.Ellipsoid_WGS84.SemiMajorAxis;
        const b = ModCS.Ellipsoid_WGS84.SemiMinorAxis;
        const latRad = degToRad(this.lat);
        const lonRad = degToRad(this.lng);

        const sinB = Math.sin(latRad);
        const cosB = Math.cos(latRad);
        const sinL = Math.sin(lonRad);
        const cosL = Math.cos(lonRad);

        const e2 = (a * a - b * b) / (a * a);
        const N = a / Math.sqrt(1.0 - e2 * sinB * sinB);

        // Tọa độ Descartes 3D
        const X = (N + this.h) * cosB * cosL;
        const Y = (N + this.h) * cosB * sinL;
        const Z = (N * (1.0 - e2) + this.h) * sinB;

        const src = isInverse ? this.datum : targetDatum;
        const mult = isInverse ? -1.0 : 1.0;

        const dx = src.DX * mult;
        const dy = src.DY * mult;
        const dz = src.DZ * mult;
        const rx = degToRad((src.RX * mult) / 3600.0);
        const ry = degToRad((src.RY * mult) / 3600.0);
        const rz = degToRad((src.RZ * mult) / 3600.0);
        const ds = (src.DS * mult) / 1000000.0;
        const scale = 1.0 + ds;

        // Ma trận xoay Bursa-Wolf
        const X2 = dx + scale * (X + rz * Y - ry * Z);
        const Y2 = dy + scale * (-rz * X + Y + rx * Z);
        const Z2 = dz + scale * (ry * X - rx * Y + Z);

        // Chuyển ngược về trắc địa trên Ellipsoid đích (Bowring)
        const a2 = targetDatum === ModCS.Datum_VN2000 ? ModCS.Ellipsoid_WGS84.SemiMajorAxis : ModCS.Ellipsoid_WGS84.SemiMajorAxis;
        const b2 = targetDatum === ModCS.Datum_VN2000 ? ModCS.Ellipsoid_WGS84.SemiMinorAxis : ModCS.Ellipsoid_WGS84.SemiMinorAxis;
        const e2_target = (a2 * a2 - b2 * b2) / (a2 * a2);
        const e_prime2 = (a2 * a2 - b2 * b2) / (b2 * b2);

        const p = Math.sqrt(X2 * X2 + Y2 * Y2);
        const theta = Math.atan2(Z2 * a2, p * b2);

        const sinTheta = Math.sin(theta);
        const cosTheta = Math.cos(theta);

        const lat2 = Math.atan2(
            Z2 + e_prime2 * b2 * Math.pow(sinTheta, 3),
            p - e2_target * a2 * Math.pow(cosTheta, 3)
        );
        const lon2 = Math.atan2(Y2, X2);
        const sinLat2 = Math.sin(lat2);
        const N2 = a2 / Math.sqrt(1.0 - e2_target * sinLat2 * sinLat2);
        const h2 = p / Math.cos(lat2) - N2;

        this.lat = radToDeg(lat2);
        this.lng = radToDeg(lon2);
        this.h = h2;
        this.datum = targetDatum;
    }

    toVN2000() {
        if (this.datum.Name !== "WGS-84") {
            this.transform(ModCS.Datum_WGS84, true);
        }
        if (ModCS.Datum_VN2000.Name !== "WGS-84") {
            this.transform(ModCS.Datum_VN2000, false);
        }
    }

    toWGS84() {
        if (this.datum.Name !== "WGS-84") {
            this.transform(ModCS.Datum_WGS84, true);
        }
    }
}

class ProjTransverseMercator {
    constructor(a = 6378137.0, b = 6356752.314245, k0 = 0.9999, L0 = 105.75, B0 = 0.0, X0 = 0.0, Y0 = 500000.0) {
        this.a = a;
        this.b = b;
        this.k0 = k0;
        this.L0 = L0;
        this.B0 = B0;
        this.X0 = X0;
        this.Y0 = Y0;

        this.e2 = (a * a - b * b) / (a * a);
        this.e_prime2 = (a * a - b * b) / (b * b);
        const e4 = this.e2 * this.e2;
        const e6 = e4 * this.e2;

        this.e_0 = 1.0 - 0.25 * this.e2 - 0.046875 * e4 - 0.01953125 * e6;
        this.e_1 = 0.375 * this.e2 + 0.09375 * e4 + 0.0439453125 * e6;
        this.e_2 = 0.05859375 * e4 + 0.0439453125 * e6;
        this.e_3 = 0.011393229166666666 * e6;
    }

    meridianDistance(latRad) {
        return this.a * (this.e_0 * latRad - this.e_1 * Math.sin(2.0 * latRad) + this.e_2 * Math.sin(4.0 * latRad) - this.e_3 * Math.sin(6.0 * latRad));
    }

    forward(latDeg, lonDeg) {
        const latRad = degToRad(latDeg);
        const lonRad = degToRad(lonDeg);
        const cmRad = degToRad(this.L0);

        let dLon = lonRad - cmRad;
        if (dLon > Math.PI) dLon -= 2 * Math.PI;
        if (dLon < -Math.PI) dLon += 2 * Math.PI;

        const sinB = Math.sin(latRad);
        const cosB = Math.cos(latRad);
        const tanB = Math.tan(latRad);

        const N = this.a / Math.sqrt(1.0 - this.e2 * sinB * sinB);
        const T = tanB * tanB;
        const C = this.e_prime2 * cosB * cosB;
        const A = cosB * dLon;

        const M = this.meridianDistance(latRad);
        const M0 = this.meridianDistance(degToRad(this.B0));

        const X = this.k0 * (M - M0 + N * tanB * (
            A * A / 2.0 +
            (5.0 - T + 9.0 * C + 4.0 * C * C) * Math.pow(A, 4) / 24.0 +
            (61.0 - 58.0 * T + T * T + 600.0 * C - 330.0 * this.e_prime2) * Math.pow(A, 6) / 720.0
        )) + this.X0;

        const Y = this.k0 * N * (
            A +
            (1.0 - T + C) * Math.pow(A, 3) / 6.0 +
            (5.0 - 18.0 * T + T * T + 72.0 * C - 58.0 * this.e_prime2) * Math.pow(A, 5) / 120.0
        ) + this.Y0;

        return { X, Y };
    }

    inverse(X, Y) {
        const M0 = this.meridianDistance(degToRad(this.B0));
        const M = M0 + (X - this.X0) / this.k0;

        const mu = M / (this.a * this.e_0);
        const e1 = (1.0 - Math.sqrt(1.0 - this.e2)) / (1.0 + Math.sqrt(1.0 - this.e2));

        const phi1 = mu + (1.5 * e1 - 0.84375 * Math.pow(e1, 3)) * Math.sin(2.0 * mu) +
            (1.3125 * Math.pow(e1, 2) - 1.71875 * Math.pow(e1, 4)) * Math.sin(4.0 * mu) +
            (1.5729166666666667 * Math.pow(e1, 3)) * Math.sin(6.0 * mu) +
            (2.142578125 * Math.pow(e1, 4)) * Math.sin(8.0 * mu);

        const sinPhi1 = Math.sin(phi1);
        const cosPhi1 = Math.cos(phi1);
        const tanPhi1 = Math.tan(phi1);

        const N1 = this.a / Math.sqrt(1.0 - this.e2 * sinPhi1 * sinPhi1);
        const R1 = this.a * (1.0 - this.e2) / Math.pow(1.0 - this.e2 * sinPhi1 * sinPhi1, 1.5);
        const D = (Y - this.Y0) / (N1 * this.k0);

        const T1 = tanPhi1 * tanPhi1;
        const C1 = this.e_prime2 * cosPhi1 * cosPhi1;

        const latRad = phi1 - (N1 * tanPhi1 / R1) * (
            D * D / 2.0 -
            (5.0 + 3.0 * T1 + 10.0 * C1 - 4.0 * C1 * C1 - 9.0 * this.e_prime2) * Math.pow(D, 4) / 24.0 +
            (61.0 + 90.0 * T1 + 298.0 * C1 + 45.0 * T1 * T1 - 252.0 * this.e_prime2 - 3.0 * C1 * C1) * Math.pow(D, 6) / 720.0
        );

        const lonRad = degToRad(this.L0) + (
            D -
            (1.0 + 2.0 * T1 + C1) * Math.pow(D, 3) / 6.0 +
            (5.0 - 2.0 * C1 + 28.0 * T1 - 3.0 * C1 * C1 + 8.0 * this.e_prime2 + 24.0 * T1 * T1) * Math.pow(D, 5) / 120.0
        ) / cosPhi1;

        return {
            lat: radToDeg(latRad),
            lng: radToDeg(lonRad)
        };
    }
}

// 63 Tỉnh Thành Việt Nam & Kinh Tuyến Trục theo Thông tư 973/2001/TT-TCĐC (Tổng cục Địa chính)
// (QĐ 05/2007/QĐ-BTNMT là văn bản ban hành 7 tham số tính chuyển WGS-84 ⇄ VN-2000, không quy định KTT).
const VN_PROVINCES = [
    { name: "TP. Hồ Chí Minh", deg: 105, min: 45, ktt: 105.75 },
    { name: "TP. Hà Nội", deg: 105, min: 0, ktt: 105.0 },
    { name: "TP. Đà Nẵng", deg: 107, min: 45, ktt: 107.75 },
    { name: "TP. Cần Thơ", deg: 105, min: 0, ktt: 105.0 },
    { name: "TP. Hải Phòng", deg: 105, min: 45, ktt: 105.75 },
    { name: "An Giang", deg: 104, min: 45, ktt: 104.75 },
    { name: "Bà Rịa – Vũng Tàu", deg: 107, min: 45, ktt: 107.75 },
    { name: "Bắc Cạn", deg: 106, min: 30, ktt: 106.5 },
    { name: "Bắc Giang", deg: 107, min: 0, ktt: 107.0 },
    { name: "Bạc Liêu", deg: 105, min: 0, ktt: 105.0 },
    { name: "Bắc Ninh", deg: 105, min: 30, ktt: 105.5 },
    { name: "Bến Tre", deg: 105, min: 45, ktt: 105.75 },
    { name: "Bình Định", deg: 108, min: 15, ktt: 108.25 },
    { name: "Bình Dương", deg: 105, min: 45, ktt: 105.75 },
    { name: "Bình Phước", deg: 106, min: 15, ktt: 106.25 },
    { name: "Bình Thuận", deg: 108, min: 30, ktt: 108.5 },
    { name: "Cà Mau", deg: 104, min: 30, ktt: 104.5 },
    { name: "Cao Bằng", deg: 105, min: 45, ktt: 105.75 },
    { name: "Đắc Nông", deg: 108, min: 30, ktt: 108.5 },
    { name: "Đắk Lắk", deg: 108, min: 30, ktt: 108.5 },
    { name: "Điện Biên", deg: 103, min: 0, ktt: 103.0 },
    { name: "Đồng Nai", deg: 107, min: 45, ktt: 107.75 },
    { name: "Đồng Tháp", deg: 105, min: 0, ktt: 105.0 },
    { name: "Gia Lai", deg: 108, min: 30, ktt: 108.5 },
    { name: "Hà Giang", deg: 105, min: 30, ktt: 105.5 },
    { name: "Hà Nam", deg: 105, min: 0, ktt: 105.0 },
    { name: "Hà Tĩnh", deg: 105, min: 30, ktt: 105.5 },
    { name: "Hải Dương", deg: 105, min: 30, ktt: 105.5 },
    { name: "Hậu Giang", deg: 105, min: 0, ktt: 105.0 },
    { name: "Hoà Bình", deg: 106, min: 0, ktt: 106.0 },
    { name: "Huế", deg: 107, min: 0, ktt: 107.0 },
    { name: "Hưng Yên", deg: 105, min: 30, ktt: 105.5 },
    { name: "Khánh Hoà", deg: 108, min: 15, ktt: 108.25 },
    { name: "Kiên Giang", deg: 104, min: 30, ktt: 104.5 },
    { name: "Kon Tum", deg: 107, min: 30, ktt: 107.5 },
    { name: "Lai Châu", deg: 103, min: 0, ktt: 103.0 },
    { name: "Lâm Đồng", deg: 107, min: 45, ktt: 107.75 },
    { name: "Lạng Sơn", deg: 107, min: 15, ktt: 107.25 },
    { name: "Lào Cai", deg: 104, min: 45, ktt: 104.75 },
    { name: "Long An", deg: 105, min: 45, ktt: 105.75 },
    { name: "Nam Định", deg: 105, min: 30, ktt: 105.5 },
    { name: "Nghệ An", deg: 104, min: 45, ktt: 104.75 },
    { name: "Ninh Bình", deg: 105, min: 0, ktt: 105.0 },
    { name: "Ninh Thuận", deg: 108, min: 15, ktt: 108.25 },
    { name: "Phú Thọ", deg: 104, min: 45, ktt: 104.75 },
    { name: "Phú Yên", deg: 108, min: 30, ktt: 108.5 },
    { name: "Quảng Bình", deg: 106, min: 0, ktt: 106.0 },
    { name: "Quảng Nam", deg: 107, min: 45, ktt: 107.75 },
    { name: "Quảng Ngãi", deg: 108, min: 0, ktt: 108.0 },
    { name: "Quảng Ninh", deg: 107, min: 45, ktt: 107.75 },
    { name: "Quảng Trị", deg: 106, min: 15, ktt: 106.25 },
    { name: "Sóc Trăng", deg: 105, min: 30, ktt: 105.5 },
    { name: "Sơn La", deg: 104, min: 0, ktt: 104.0 },
    { name: "Tây Ninh", deg: 105, min: 30, ktt: 105.5 },
    { name: "Thái Bình", deg: 105, min: 30, ktt: 105.5 },
    { name: "Thái Nguyên", deg: 106, min: 30, ktt: 106.5 },
    { name: "Thanh Hoá", deg: 105, min: 0, ktt: 105.0 },
    { name: "Tiền Giang", deg: 105, min: 45, ktt: 105.75 },
    { name: "Trà Vinh", deg: 105, min: 30, ktt: 105.5 },
    { name: "Tuyên Quang", deg: 106, min: 0, ktt: 106.0 },
    { name: "Vĩnh Long", deg: 105, min: 30, ktt: 105.5 },
    { name: "Vĩnh Phúc", deg: 105, min: 0, ktt: 105.0 },
    { name: "Yên Bái", deg: 104, min: 45, ktt: 104.75 }
];

// 34 tỉnh, thành phố từ 01/07/2025 (Nghị quyết 202/2025/QH15) — KTT theo Thông tư 24/2025/TT-BNNMT.
// Giá trị tổng hợp từ các bảng công bố; `verify: true` = các nguồn chưa thống nhất, cần đối chiếu văn bản gốc:
//   Lai Châu (103°00' / 104°45'), Phú Thọ (104°45' / 105°00'), Ninh Bình (105°00' / 105°30').
// `code` khớp mã tỉnh trong data/vn_admin_2025.js để gợi ý KTT theo vị trí GPS.
const VN_PROVINCES_2025 = [
    { code: '01', name: "TP. Hà Nội", deg: 105, min: 0, ktt: 105.0, merged: "Hà Nội" },
    { code: '04', name: "Cao Bằng", deg: 105, min: 45, ktt: 105.75, merged: "Cao Bằng" },
    { code: '08', name: "Tuyên Quang", deg: 106, min: 0, ktt: 106.0, merged: "Hà Giang, Tuyên Quang" },
    { code: '11', name: "Điện Biên", deg: 103, min: 0, ktt: 103.0, merged: "Điện Biên" },
    { code: '12', name: "Lai Châu", deg: 103, min: 0, ktt: 103.0, merged: "Lai Châu", verify: true },
    { code: '14', name: "Sơn La", deg: 104, min: 0, ktt: 104.0, merged: "Sơn La" },
    { code: '15', name: "Lào Cai", deg: 104, min: 45, ktt: 104.75, merged: "Yên Bái, Lào Cai" },
    { code: '19', name: "Thái Nguyên", deg: 106, min: 30, ktt: 106.5, merged: "Bắc Kạn, Thái Nguyên" },
    { code: '20', name: "Lạng Sơn", deg: 107, min: 15, ktt: 107.25, merged: "Lạng Sơn" },
    { code: '22', name: "Quảng Ninh", deg: 107, min: 45, ktt: 107.75, merged: "Quảng Ninh" },
    { code: '24', name: "Bắc Ninh", deg: 107, min: 0, ktt: 107.0, merged: "Bắc Giang, Bắc Ninh" },
    { code: '25', name: "Phú Thọ", deg: 104, min: 45, ktt: 104.75, merged: "Vĩnh Phúc, Hòa Bình, Phú Thọ", verify: true },
    { code: '31', name: "TP. Hải Phòng", deg: 105, min: 45, ktt: 105.75, merged: "Hải Dương, Hải Phòng" },
    { code: '33', name: "Hưng Yên", deg: 105, min: 30, ktt: 105.5, merged: "Thái Bình, Hưng Yên" },
    { code: '37', name: "Ninh Bình", deg: 105, min: 0, ktt: 105.0, merged: "Hà Nam, Nam Định, Ninh Bình", verify: true },
    { code: '38', name: "Thanh Hóa", deg: 105, min: 0, ktt: 105.0, merged: "Thanh Hóa" },
    { code: '40', name: "Nghệ An", deg: 104, min: 45, ktt: 104.75, merged: "Nghệ An" },
    { code: '42', name: "Hà Tĩnh", deg: 105, min: 30, ktt: 105.5, merged: "Hà Tĩnh" },
    { code: '44', name: "Quảng Trị", deg: 106, min: 0, ktt: 106.0, merged: "Quảng Bình, Quảng Trị" },
    { code: '46', name: "TP. Huế", deg: 107, min: 0, ktt: 107.0, merged: "Thừa Thiên Huế" },
    { code: '48', name: "TP. Đà Nẵng", deg: 107, min: 45, ktt: 107.75, merged: "Quảng Nam, Đà Nẵng" },
    { code: '51', name: "Quảng Ngãi", deg: 108, min: 0, ktt: 108.0, merged: "Kon Tum, Quảng Ngãi" },
    { code: '52', name: "Gia Lai", deg: 108, min: 15, ktt: 108.25, merged: "Bình Định, Gia Lai" },
    { code: '56', name: "Khánh Hòa", deg: 108, min: 15, ktt: 108.25, merged: "Ninh Thuận, Khánh Hòa" },
    { code: '66', name: "Đắk Lắk", deg: 108, min: 30, ktt: 108.5, merged: "Phú Yên, Đắk Lắk" },
    { code: '68', name: "Lâm Đồng", deg: 107, min: 45, ktt: 107.75, merged: "Đắk Nông, Bình Thuận, Lâm Đồng" },
    { code: '75', name: "Đồng Nai", deg: 107, min: 45, ktt: 107.75, merged: "Bình Phước, Đồng Nai" },
    { code: '79', name: "TP. Hồ Chí Minh", deg: 105, min: 45, ktt: 105.75, merged: "Bình Dương, Bà Rịa – Vũng Tàu, TP. Hồ Chí Minh" },
    { code: '80', name: "Tây Ninh", deg: 105, min: 45, ktt: 105.75, merged: "Long An, Tây Ninh" },
    { code: '82', name: "Đồng Tháp", deg: 105, min: 0, ktt: 105.0, merged: "Tiền Giang, Đồng Tháp" },
    { code: '86', name: "Vĩnh Long", deg: 105, min: 30, ktt: 105.5, merged: "Bến Tre, Trà Vinh, Vĩnh Long" },
    { code: '91', name: "An Giang", deg: 104, min: 45, ktt: 104.75, merged: "Kiên Giang, An Giang" },
    { code: '92', name: "TP. Cần Thơ", deg: 105, min: 0, ktt: 105.0, merged: "Sóc Trăng, Hậu Giang, Cần Thơ" },
    { code: '96', name: "Cà Mau", deg: 104, min: 30, ktt: 104.5, merged: "Bạc Liêu, Cà Mau" }
].map(p => Object.assign(p, { era: '2025' }));

// Danh mục cũ có 63 phần tử; 34 tỉnh mới nối vào SAU để chỉ số đã lưu (AppState.provinceIndex) không đổi.
const VN_PROVINCES_OLD_COUNT = VN_PROVINCES.length;
VN_PROVINCES.push(...VN_PROVINCES_2025);

/**
 * Định dạng tọa độ Lat / Long theo 3 kiểu hiển thị
 * @param {number} val 
 * @param {number} type 0: dd.dddddddd° (8 số lẻ ≈ 1 mm), 1: dd° mm.mmmmmm' (6 số lẻ), 2: dd° mm' ss.ssss" (4 số lẻ ≈ 3 mm)
 * Làm tròn trên TỔNG số phút/giây rồi mới tách độ-phút-giây (có nhớ) → không bao giờ ra 60.0000' hay 60.0000".
 */
function formatLatLong(val, type = 0) {
    if (val === null || val === undefined || isNaN(val)) return "";
    const sign = val < 0 ? "-" : "";
    const absVal = Math.abs(val);

    if (type === 1) {
        const U = 1e6;                                   // đơn vị: 1e-6 phút
        const total = Math.round(absVal * 60 * U);
        const deg = Math.floor(total / (60 * U));
        const min = (total - deg * 60 * U) / U;
        return `${sign}${deg}° ${min.toFixed(6)}'`;
    }

    if (type === 2) {
        const U = 1e4;                                   // đơn vị: 1e-4 giây
        const total = Math.round(absVal * 3600 * U);
        const deg = Math.floor(total / (3600 * U));
        const rest = total - deg * 3600 * U;
        const min = Math.floor(rest / (60 * U));
        const sec = (rest - min * 60 * U) / U;
        return `${sign}${deg}° ${min}' ${sec.toFixed(4)}"`;
    }

    return sign + absVal.toFixed(8) + "°";
}

/**
 * Đọc MỘT số kiểu Việt Nam / quốc tế (cùng cách đọc với parseNum của vn2000-rezone.js, mở rộng):
 *   "1.191.842,445" → 1191842.445 (chấm ngăn nghìn, phẩy thập phân) · "1.191.842" → 1191842
 *   "1191842,445" / "10,776" → phẩy thập phân · "1,191,842.445" → phẩy ngăn nghìn, chấm thập phân
 *   "603.699" / "10.776" → chấm thập phân (MỘT nhóm chấm không coi là ngăn nghìn).
 * @returns {number} NaN khi không phải số.
 */
function parseLocaleNumber(token) {
    let t = String(token === undefined || token === null ? '' : token).trim();
    let neg = false;
    if (/^[+-]/.test(t)) { neg = t[0] === '-'; t = t.slice(1); }
    if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t) || /^\d{1,3}(\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t) || /^\d{1,3}(,\d{3}){2,}$/.test(t)) t = t.replace(/,/g, '');
    else if (/^\d*,\d+$/.test(t)) t = t.replace(',', '.');
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return NaN;
    return (neg ? -1 : 1) * Number(t);
}

/**
 * Parse chuỗi tọa độ: số thập phân (kiểu VN "1.191.842,445" hoặc quốc tế), độ-phút / độ-phút-giây,
 * ký hiệu bán cầu ở đầu hoặc cuối (N/S/E/W, B/Đ, Bắc/Nam/Đông/Tây: S, W, Nam, Tây → âm),
 * số có khoảng trắng ngăn nghìn ("1 191 842,445").
 * @returns {number} 0 khi không đọc được (giữ quy ước cũ của các nơi gọi).
 */
function parseCoordinateNumber(str) {
    if (str === null || str === undefined) return 0;
    let s = String(str).trim();
    if (!s) return 0;
    let sign = 1;
    const hemi = { n: 1, b: 1, 'bắc': 1, e: 1, 'đ': 1, 'đông': 1, s: -1, nam: -1, w: -1, 'tây': -1 };
    const lead = s.match(/^(bắc|nam|đông|tây|[nsewbđ])\.?(?=[\s\d+\-.]|$)/i);
    if (lead && hemi[lead[1].toLowerCase()]) { sign = hemi[lead[1].toLowerCase()]; s = s.slice(lead[0].length).trim(); }
    const tail = s.match(/(^|[^a-zà-ỹ])(bắc|nam|đông|tây|[nsewbđ])\.?$/i);
    if (tail && hemi[tail[2].toLowerCase()]) { sign *= hemi[tail[2].toLowerCase()]; s = s.slice(0, s.length - tail[0].length + tail[1].length).trim(); }
    s = s.replace(/(\d)\s*[dĐđoO](?=\s*\d)/g, "$1 ");     // 105Đ45, 10d46 (gõ thay ký hiệu độ)
    s = s.replace(/[°º˚'′’"″”]/g, " ").replace(/\s+/g, " ").trim();
    let parts = s ? s.split(" ") : [];
    // "1 191 842,445": khoảng trắng ngăn nghìn (nhóm sau đúng 3 chữ số, nhóm thứ hai ≥ 60 nên không thể là phút)
    if (parts.length >= 2 && /^[+-]?\d{1,3}$/.test(parts[0]) && parts.slice(1).every((p, i, a) => /^\d{3}$/.test(p) || (i === a.length - 1 && /^\d{3}[.,]\d+$/.test(p))) && parseInt(parts[1], 10) >= 60) {
        parts = [parts.join('')];
    }
    let val = NaN;
    if (parts.length === 1) {
        val = parseLocaleNumber(parts[0]);
    } else if (parts.length === 2 || parts.length === 3) {
        // Độ Phút [Giây]
        const d = parseLocaleNumber(parts[0]);
        const m = parseLocaleNumber(parts[1]);
        const sec = parts.length === 3 ? parseLocaleNumber(parts[2]) : 0;
        if ([d, m, sec].every(Number.isFinite) && m >= 0 && m < 60 && sec >= 0 && sec < 60) {
            const sg = (d < 0 || Object.is(d, -0) || /^-/.test(parts[0])) ? -1 : 1;
            val = sg * (Math.abs(d) + m / 60.0 + sec / 3600.0);
        }
    }
    return Number.isFinite(val) ? sign * val : 0;
}

/**
 * Kinh tuyến giữa THỰC DÙNG để chiếu theo múi.
 * - Múi 3° (k0 = 0.9999): KTT tỉnh (TT 973/2001/TT-TCĐC).
 * - Múi 6° (k0 = 0.9996): kinh tuyến giữa múi UTM 105° (múi 48), 111° (múi 49), 117° (múi 50) — KHÔNG ghép
 *   k0 = 0.9996 với KTT tỉnh (phép chiếu đó không phải VN-2000/UTM chuẩn, lệch ΔY hàng chục km).
 *   Chọn múi theo KTT tỉnh: < 108° → 105°, < 114° → 111°, còn lại 117°.
 * @param {number} kttVal KTT tỉnh (độ thập phân)
 * @param {number} mui 3 | 6
 */
// Múi 6° do người dùng chọn rõ (48/49/50 ⇄ 105°/111°/117°); null = tự động theo KTT tỉnh.
// Tỉnh nằm vắt qua ranh múi (Đà Nẵng, Quảng Nam… KTT 107°45' nhưng phần lớn lãnh thổ ≥ 108°Đ) cần chọn tay.
let _zone6CmOverride = null;
function setZone6CentralMeridian(cm) {
    const v = Number(cm);
    _zone6CmOverride = (v === 105 || v === 111 || v === 117) ? v : null;
    return _zone6CmOverride;
}
function getZone6CentralMeridian() { return _zone6CmOverride; }

function effectiveCentralMeridian(kttVal, mui) {
    const k = Number(kttVal);
    if (Number(mui) !== 6 || !Number.isFinite(k)) return k;
    // KTT đã là kinh tuyến giữa múi (điểm lưu từ v2.8.67 ghi KTT múi) → giữ nguyên, không bị lựa chọn hiện hành đè.
    if (k === 105 || k === 111 || k === 117) return k;
    if (_zone6CmOverride !== null) return _zone6CmOverride;
    return k < 108 ? 105 : (k < 114 ? 111 : 117);
}

/**
 * Mốc múi 6° lưu TRƯỚC v2.8.66: X,Y chiếu theo KTT tỉnh (k0 0.9996) thay vì kinh tuyến giữa múi.
 * Nhận diện bằng chính lat/lng của mốc: X,Y khớp phép chiếu cũ (< 5 cm) và lệch phép chiếu mới (> 1 m).
 * @returns {null | {legacy:boolean, oldCm:number, newCm:number, X:number, Y:number}} X,Y = tọa độ tính lại theo múi mới
 */
function zone6LegacyCheck(p, kttVal) {
    if (!p || Number(p.mui) !== 6) return null;
    const x = Number(p.x), y = Number(p.y), lat = Number(p.lat), lng = Number(p.lng), k = Number(kttVal);
    if (![x, y, lat, lng, k].every(Number.isFinite) || (lat === 0 && lng === 0)) return null;
    const newCm = effectiveCentralMeridian(k, 6);
    if (Math.abs(k - newCm) < 1e-9) return null;
    const a = ModCS.Ellipsoid_WGS84.SemiMajorAxis, b = ModCS.Ellipsoid_WGS84.SemiMinorAxis;
    const c = new CoordLatLong(lat, lng, 0, ModCS.Datum_WGS84);
    c.toVN2000();
    const oldP = new ProjTransverseMercator(a, b, 0.9996, k, 0, 0, 500000.0).forward(c.lat, c.lng);
    const newP = new ProjTransverseMercator(a, b, 0.9996, newCm, 0, 0, 500000.0).forward(c.lat, c.lng);
    const dOld = Math.hypot(oldP.X - x, oldP.Y - y), dNew = Math.hypot(newP.X - x, newP.Y - y);
    return { legacy: dOld < 0.05 && dNew > 1, oldCm: k, newCm, X: newP.X, Y: newP.Y };
}

/** Số hiệu múi UTM của kinh tuyến giữa múi 6° (105° → 48, 111° → 49, 117° → 50). */
function utmZoneNumber(cm) {
    return Math.round((Number(cm) + 183) / 6);
}

/**
 * Nhãn múi chiếu cho giao diện: "Múi 3° (KTT 105°45')" hoặc "Múi 48 (KTT 105°)" khi múi 6°.
 * @param {number} kttVal KTT tỉnh; @param {number} mui 3 | 6; @param {boolean} [isEn]
 */
function zoneDisplayLabel(kttVal, mui, isEn) {
    const cm = effectiveCentralMeridian(kttVal, mui);
    const d = Math.floor(cm + 1e-9), m = Math.round((cm - d) * 60);
    const cmStr = m ? `${d}°${String(m).padStart(2, '0')}'` : `${d}°`;
    if (Number(mui) === 6) return isEn ? `Zone ${utmZoneNumber(cm)} (CM ${cmStr})` : `Múi ${utmZoneNumber(cm)} (KTT ${cmStr})`;
    return isEn ? `Zone 3° (CM ${cmStr})` : `Múi 3° (KTT ${cmStr})`;
}

// k0 = 0.9996 là múi 6° → luôn chiếu theo kinh tuyến giữa múi UTM (một chỗ dùng chung cho mọi phép đổi).
function kttForScale(ktt, k0) {
    return Math.abs(Number(k0) - 0.9996) < 1e-9 ? effectiveCentralMeridian(ktt, 6) : ktt;
}

/**
 * Hàm tính chuyển WGS84 -> VN2000
 * @param {number} lat Vĩ độ WGS84
 * @param {number} lng Kinh độ WGS84
 * @param {number} ktt Kinh tuyến trục (vd: 105.75)
 * @param {number} k0 Hệ số tỷ lệ (0.9999 cho Múi 3°, 0.9996 cho Múi 6°)
 * @returns {{ X: number, Y: number }} X (Bắc ~ 7 chữ số), Y (Đông ~ 6 chữ số)
 */
function convertWgsToVn2k(lat, lng, ktt, k0 = 0.9999) {
    ktt = kttForScale(ktt, k0);
    const coord = new CoordLatLong(lat, lng, 0, ModCS.Datum_WGS84);
    coord.toVN2000();
    const proj = new ProjTransverseMercator(
        ModCS.Ellipsoid_WGS84.SemiMajorAxis,
        ModCS.Ellipsoid_WGS84.SemiMinorAxis,
        k0,
        ktt,
        0, 0, 500000.0
    );
    const pt = proj.forward(coord.lat, coord.lng);
    return {
        X: pt.X,
        Y: pt.Y
    };
}

/**
 * Hàm tính chuyển VN2000 -> WGS84
 * @param {number} X Tọa độ Bắc VN2000 (~7 chữ số)
 * @param {number} Y Tọa độ Đông VN2000 (~6 chữ số)
 * @param {number} ktt Kinh tuyến trục
 * @param {number} k0 Hệ số tỷ lệ
 * @returns {{ lat: number, lng: number }} Vĩ độ & Kinh độ WGS84
 */
function convertVn2kToWgs(X, Y, ktt, k0 = 0.9999) {
    ktt = kttForScale(ktt, k0);
    const proj = new ProjTransverseMercator(
        ModCS.Ellipsoid_WGS84.SemiMajorAxis,
        ModCS.Ellipsoid_WGS84.SemiMinorAxis,
        k0,
        ktt,
        0, 0, 500000.0
    );
    const pt = proj.inverse(X, Y);
    const coord = new CoordLatLong(pt.lat, pt.lng, 0, ModCS.Datum_VN2000);
    coord.toWGS84();
    return {
        lat: coord.lat,
        lng: coord.lng
    };
}

/**
 * Đổi tọa độ VN-2000 từ (KTT, múi) này sang (KTT, múi) khác.
 * Cùng hệ quy chiếu VN-2000 nên KHÔNG đi qua WGS-84 (không áp 7 tham số):
 * chiếu ngược Gauss-Kruger theo KTT nguồn → B, L trên ellipsoid → chiếu xuôi theo KTT đích.
 * @returns {{ X:number, Y:number, lat:number, lng:number, offSrc:number, offDst:number }}
 *   lat/lng: tọa độ trắc địa VN-2000; offSrc/offDst: độ lệch kinh độ (°) so với KTT nguồn/đích.
 */
function convertVn2kToVn2k(X, Y, srcKtt, srcK0, dstKtt, dstK0) {
    const a = ModCS.Ellipsoid_WGS84.SemiMajorAxis, b = ModCS.Ellipsoid_WGS84.SemiMinorAxis;
    const values = [X, Y, srcKtt, srcK0, dstKtt, dstK0];
    if (!values.every(v => typeof v === 'number' && Number.isFinite(v)) || srcK0 <= 0 || dstK0 <= 0) return null;
    srcKtt = kttForScale(srcKtt, srcK0);
    dstKtt = kttForScale(dstKtt, dstK0);
    const geo = new ProjTransverseMercator(a, b, srcK0, srcKtt, 0, 0, 500000.0).inverse(X, Y);
    const out = new ProjTransverseMercator(a, b, dstK0, dstKtt, 0, 0, 500000.0).forward(geo.lat, geo.lng);
    if (!Number.isFinite(out.X) || !Number.isFinite(out.Y)) return null;
    return { X: out.X, Y: out.Y, lat: geo.lat, lng: geo.lng,
        offSrc: Math.abs(geo.lng - srcKtt), offDst: Math.abs(geo.lng - dstKtt) };
}

/**
 * Chuẩn hóa danh sách điểm trước khi XUẤT FILE để mọi định dạng (CSV, Excel, KML, GeoJSON, GPX, DXF, TXT)
 * cùng một bộ số liệu:
 *  - bỏ điểm không có tọa độ hợp lệ (vd. dòng "Lỗi" của chuyển đổi hàng loạt) thay vì ghi (0, 0);
 *  - thiếu WGS-84 thì tính từ VN-2000 (và ngược lại) theo KTT/múi CỦA TỪNG ĐIỂM;
 *  - KTT ghi thống nhất dạng 105°45', múi là số 3 hoặc 6.
 * @param {Array} points
 * @param {{ ktt:number, mui:number }} defaults KTT/múi hiện hành khi điểm không ghi rõ.
 */
function normalizeSurveyPoints(points, defaults) {
    const num = v => {
        if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
        if (typeof v !== 'string' || !v.trim()) return NaN;
        const t = v.trim().replace(/\s+/g, '');
        return /^[+-]?\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
    };
    const def = defaults || {};
    const kttOf = p => {
        if (typeof p.kttVal === 'number' && p.kttVal > 100 && p.kttVal < 115) return p.kttVal;
        const k = p.ktt;
        if (typeof k === 'number' && k > 100 && k < 115) return k;
        if (typeof k === 'string') {
            const m = k.match(/(1[01]\d)\s*[°o]\s*(\d{1,2})/);
            if (m) return Number(m[1]) + Number(m[2]) / 60;
            const d = num(k);
            if (d > 100 && d < 115) return d;
        }
        return Number.isFinite(def.ktt) ? def.ktt : 105.75;
    };
    const muiOf = p => {
        const inText = typeof p.ktt === 'string' ? p.ktt.match(/Múi\s*([36])/i) : null;
        const m = parseInt(p.mui !== undefined && p.mui !== '' ? p.mui : (inText ? inText[1] : undefined), 10);
        return m === 6 || m === 3 ? m : (def.mui === 6 ? 6 : 3);
    };
    const label = ktt => {
        const d = Math.floor(ktt + 1e-9), m = Math.round((ktt - d) * 60);
        return `${d}°${String(m).padStart(2, '0')}'`;
    };
    const out = [];
    (points || []).forEach(p => {
        if (!p || typeof p !== 'object') return;
        const ktt = kttOf(p), mui = muiOf(p), k0 = mui === 6 ? 0.9996 : 0.9999;
        let x = num(p.x), y = num(p.y), lat = num(p.lat), lng = num(p.lng);
        const hasXY = x > 100000 && x < 10000000 && y > 0 && y < 1000000;
        const hasLL = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
        if (!hasXY && !hasLL) return;
        try {
            if (hasXY && !hasLL) { const w = convertVn2kToWgs(x, y, ktt, k0); lat = w.lat; lng = w.lng; }
            if (hasLL && !hasXY) { const v = convertWgsToVn2k(lat, lng, ktt, k0); x = v.X; y = v.Y; }
        } catch (e) { return; }
        if (![x, y, lat, lng].every(Number.isFinite)) return;
        const h = num(p.h);
        out.push(Object.assign({}, p, { x, y, lat, lng, h: Number.isFinite(h) ? h : 0, ktt: label(ktt), kttVal: ktt, mui }));
    });
    return out;
}

/**
 * Nhận diện cột theo tên tiêu đề (Tên/Name, X/Northing, Y/Easting, H, Vĩ độ, Kinh độ, KTT, Múi, Ghi chú, Thời gian).
 * @param {string[]} cells ô của dòng tiêu đề
 * @returns {Object} { name, x, y, h, lat, lng, ktt, mui, note, time } → chỉ số cột (chỉ có khóa nhận ra được)
 */
function mapHeaderColumns(cells) {
    const strip = v => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd').replace(/[_()\[\]#:.]/g, ' ').replace(/\s+/g, ' ').trim();
    const rules = [
        ['ktt', /kinh tuyen truc|^ktt\b|central meridian/],
        ['mui', /^mui\b|mui chieu|^zone\b/],
        ['time', /thoi gian|^time\b|^ngay\b|^date\b/],
        ['note', /ghi chu|^note|mo ta|description|^desc/],
        ['lat', /vi do|^lat|latitude/],
        ['lng', /kinh do|^lon|^lng|longitude/],
        ['h', /^h\b|cao do|elev|^z\b|^cao do h/],
        ['x', /^x\b|toa do ngang x|northing|^n\b|x bac|^bac\b|x vn ?2000/],
        ['y', /^y\b|toa do dung y|easting|^e\b|y dong|^dong\b|y vn ?2000/],
        // Mã liên kết thửa ↔ đỉnh (src/core/parcel_links.js) và tên khối — trước 'name' vì "Tên khối" bắt đầu bằng "tên"
        ['lk', /ma lien ket|^ma lk\b|^malk\b|^lk\b|^lien ket|^link\b/],
        ['shape', /^thua|^khoi|ten khoi|ten thua|thuoc thua|thuakhoi|^parcel|^block\b/],
        ['name', /^ten|^name|^point|^diem|^ma diem|^so hieu|^id\b|^stt\b/]
    ];
    const head = (cells || []).map(strip);
    const col = {};
    head.forEach((h, idx) => {
        const hit = rules.find(([key, re]) => re.test(h) && !(key in col));
        if (hit) col[hit[0]] = idx;
    });
    // "STT" chỉ là tên khi không có cột tên thật.
    if (head[col.name] === 'stt') {
        const realName = head.findIndex((h, idx) => idx !== col.name && idx !== col.shape && /^ten|^name|^point|^ma diem|^so hieu/.test(h));
        if (realName >= 0) col.name = realName;
    }
    return col;
}

/** Tách một dòng CSV có ngoặc kép ("a ""b""", c) theo dấu phân cách cho trước. */
function splitDelimitedLine(line, delim) {
    const cells = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') quoted = false;
            else cur += ch;
        } else if (ch === '"' && cur.trim() === '') { quoted = true; cur = ''; }
        else if (ch === delim) { cells.push(cur.trim()); cur = ''; }
        else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
}

/**
 * Đọc bảng tọa độ CÓ DÒNG TIÊU ĐỀ (CSV/TXT/Excel→CSV) và ánh xạ cột theo tên, không đoán theo vị trí.
 * Đọc được file do chính ứng dụng xuất (CSV 9 cột, TXT máy đo, Excel) và file có tiêu đề thông dụng
 * (Tên/Name, X/Northing, Y/Easting, H/Cao độ, Vĩ độ/Lat, Kinh độ/Lng, KTT, Múi, Ghi chú).
 * @returns {{ points: Array, columns: Object } | null} null khi không nhận ra tiêu đề → dùng bộ đọc từng dòng.
 */
function parseHeaderedTable(text, defaults) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\r|\n/);
    for (let i = 0; i < Math.min(lines.length, 15); i++) {
        let raw = lines[i].trim();
        if (!raw) continue;
        raw = raw.replace(/^#\s*/, '');
        const delim = raw.includes('\t') ? '\t' : (raw.includes(';') ? ';' : ',');
        const col = mapHeaderColumns(splitDelimitedLine(raw, delim));
        const hasXY = 'x' in col && 'y' in col, hasLL = 'lat' in col && 'lng' in col;
        if (!hasXY && !hasLL) continue;
        const rows = [];
        for (let j = i + 1; j < lines.length; j++) {
            const line = lines[j].trim();
            if (!line || line.startsWith('#')) continue;
            const c = splitDelimitedLine(line, delim);
            const get = k => (k in col ? c[col[k]] : undefined);
            const numStr = v => (v === undefined ? undefined : (delim === ',' ? v : String(v).replace(',', '.')));
            rows.push({
                name: get('name') || `M${rows.length + 1}`,
                x: numStr(get('x')), y: numStr(get('y')), h: numStr(get('h')),
                lat: numStr(get('lat')), lng: numStr(get('lng')),
                ktt: get('ktt'), mui: get('mui'), note: get('note') || '', time: get('time') || ''
            });
        }
        const points = normalizeSurveyPoints(rows, defaults).map(pt => Object.assign(pt, { source: 'Bảng có tiêu đề' }));
        return { points, columns: col, skipped: rows.length - points.length };
    }
    return null;
}

/** Thoát ký tự đặc biệt XML (KML, GPX, SVG). */
function escapeXml(v) {
    return String(v === undefined || v === null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Một ô CSV: luôn bọc ngoặc kép, nhân đôi ngoặc kép bên trong. */
function csvCell(v) {
    return `"${String(v === undefined || v === null ? '' : v).replace(/"/g, '""')}"`;
}

/**
 * Tính cự ly trên mặt phẳng chiếu (lưới) và GÓC ĐỊNH HƯỚNG α = atan2(ΔY, ΔX) (so với trục X lưới) giữa
 * 2 điểm VN2000 A(x1, y1) và B(x2, y2). Góc phương vị thật A = α + γ (γ: độ hội tụ kinh tuyến) — chưa tính ở đây.
 */
function calculateDistanceAndAzimuth(x1, y1, x2, y2) {
    const dX = x2 - x1;
    const dY = y2 - y1;
    const dist = Math.sqrt(dX * dX + dY * dY);

    let rad = Math.atan2(dY, dX);
    if (rad < 0) rad += 2 * Math.PI;
    const degTotal = rad * (180.0 / Math.PI);
    // Làm tròn trên tổng số 0.1" rồi tách (có nhớ): 45°59'59.97" → 46°00'00.0", không ra 59'60.0".
    const tenths = Math.round(degTotal * 36000) % (360 * 36000);
    const dDeg = Math.floor(tenths / 36000);
    const dMin = Math.floor((tenths % 36000) / 600);
    const dSec = (tenths % 600) / 10;

    // Góc phần tư theo quy ước trắc địa (gọi theo hướng Bắc/Nam trước): I – BĐ, II – NĐ, III – NT, IV – BT
    let quarter = "";
    if (degTotal >= 0 && degTotal < 90) quarter = "Góc phần tư I – Bắc Đông (BĐ)";
    else if (degTotal >= 90 && degTotal < 180) quarter = "Góc phần tư II – Nam Đông (NĐ)";
    else if (degTotal >= 180 && degTotal < 270) quarter = "Góc phần tư III – Nam Tây (NT)";
    else quarter = "Góc phần tư IV – Bắc Tây (BT)";

    return {
        dist,
        azimuthDeg: degTotal,
        dDeg,
        dMin,
        dSec,
        quarter,
        dX,
        dY
    };
}

/**
 * Tính diện tích và chu vi đa giác từ mảng các đỉnh [{ X, Y }]
 */
function calculatePolygonAreaAndPerimeter(points) {
    if (!points || points.length < 3) {
        return { area: 0, perimeter: 0 };
    }
    const n = points.length;
    let sumArea = 0;
    let perimeter = 0;

    for (let i = 0; i < n; i++) {
        const cur = points[i];
        const next = points[(i + 1) % n];

        const curX = typeof cur.X === 'number' ? cur.X : (typeof cur.x === 'number' ? cur.x : parseFloat(cur.X || cur.x || 0));
        const curY = typeof cur.Y === 'number' ? cur.Y : (typeof cur.y === 'number' ? cur.y : parseFloat(cur.Y || cur.y || 0));
        const nextX = typeof next.X === 'number' ? next.X : (typeof next.x === 'number' ? next.x : parseFloat(next.X || next.x || 0));
        const nextY = typeof next.Y === 'number' ? next.Y : (typeof next.y === 'number' ? next.y : parseFloat(next.Y || next.y || 0));

        sumArea += (curX * nextY - nextX * curY);

        const dx = nextX - curX;
        const dy = nextY - curY;
        perimeter += Math.sqrt(dx * dx + dy * dy);
    }

    const area = Math.abs(sumArea) / 2.0;
    return { area, perimeter };
}

/**
 * =========================================================================
 * BỘ TIỆN ÍCH AN TOÀN TRẮC ĐỊA & HÌNH HỌC (RUST-INSPIRED RESULT PATTERN)
 * =========================================================================
 */

const Ok = (val) => ({ ok: true, val, err: null });
const Err = (err) => ({ ok: false, val: null, err });

/**
 * Kiểm tra tính hợp lệ của tọa độ WGS-84 (kinh độ, vĩ độ)
 * Trả về Result kiểu Rust kèm cảnh báo lãnh thổ Việt Nam
 */
function validateWgsCoordinates(lat, lng) {
    const numLat = parseFloat(lat);
    const numLng = parseFloat(lng);
    if (isNaN(numLat) || isNaN(numLng)) {
        return Err("Tọa độ không hợp lệ: Giá trị vĩ độ hoặc kinh độ không phải là số hợp lệ.");
    }
    if (numLat < -90 || numLat > 90) {
        return Err(`Vĩ độ vượt dải hợp lệ [-90, 90]: ${numLat}`);
    }
    if (numLng < -180 || numLng > 180) {
        return Err(`Kinh độ vượt dải hợp lệ [-180, 180]: ${numLng}`);
    }
    // Phạm vi lãnh thổ & vùng biển Việt Nam, gồm cả Hoàng Sa (~112°Đ) và Trường Sa (~117°Đ, ~6.5°B)
    const isInsideVietnam = (numLat >= 6.0 && numLat <= 24.0 && numLng >= 102.0 && numLng <= 118.0);
    return Ok({
        lat: numLat,
        lng: numLng,
        isInsideVietnam,
        warning: isInsideVietnam ? null : "⚠️ Tọa độ nằm ngoài phạm vi Việt Nam (6° - 24°B, 102° - 118°Đ)."
    });
}

/**
 * Kiểm tra tính hợp lệ của tọa độ phẳng VN-2000 (X: Bắc, Y: Đông)
 */
function validateVn2kCoordinates(x, y) {
    const numX = parseFloat(x);
    const numY = parseFloat(y);
    if (isNaN(numX) || isNaN(numY)) {
        return Err("Tọa độ không hợp lệ: X hoặc Y không phải là số.");
    }
    // Kiểm tra dải giá trị thông thường của VN2000 tại Việt Nam
    const isNormalVnRange = (numX >= 500000 && numX <= 3000000 && numY >= 100000 && numY <= 900000);
    // Xa KTT (Hoàng Sa, Trường Sa đổi theo KTT tỉnh đất liền): Y tới ~1 500 000 m vẫn là tọa độ thật.
    const isPlausible = (numX >= 500000 && numX <= 3000000 && numY > 0 && numY < 1500000);
    return Ok({
        X: numX,
        Y: numY,
        isNormalVnRange,
        isPlausible,
        warning: isNormalVnRange ? null : "⚠️ Tọa độ X hoặc Y có dải giá trị bất thường so với lưới chiếu VN-2000 tiêu chuẩn."
    });
}

/**
 * Kiểm tra X,Y VN-2000 nhập tay. Chặn khi không thể là tọa độ VN-2000 (sai dấu ngăn nghìn, đảo X/Y…).
 * Ngoài miền thường gặp (Y 100–900 km) nhưng đổi ra vẫn nằm trong lãnh thổ / vùng biển Việt Nam
 * (Hoàng Sa, Trường Sa đổi theo KTT tỉnh đất liền, Y tới ~1 200 km) → cho đổi, kèm cảnh báo xa KTT.
 * @returns {{ok:boolean, warn?:string, err?:string}}
 */
function checkVn2kInput(x, y, ktt, k0) {
    if (typeof validateVn2kCoordinates !== 'function') return { ok: true };
    const v = validateVn2kCoordinates(x, y);
    if (!v.ok || !v.val.isPlausible) return { ok: false, err: `Tọa độ VN-2000 ngoài miền hợp lệ: X = ${x}, Y = ${y} — cần X (Bắc) 500 000–3 000 000 m, Y (Đông) 0–1 500 000 m. Kiểm tra dấu chấm/phẩy ngăn nghìn và thứ tự X, Y.` };
    if (v.val.isNormalVnRange) return { ok: true };
    try {
        const w = convertVn2kToWgs(x, y, ktt, k0);
        const wv = typeof validateWgsCoordinates === 'function' ? validateWgsCoordinates(w.lat, w.lng) : null;
        if (wv && wv.ok && wv.val.isInsideVietnam) {
            return { ok: true, warn: `Y = ${y} xa KTT (đổi ra ${w.lat.toFixed(4)}°B, ${w.lng.toFixed(4)}°Đ) — hợp lệ cho Hoàng Sa / Trường Sa, sai số chiếu lớn hơn bình thường.` };
        }
    } catch (e) {}
    return { ok: false, err: `Tọa độ VN-2000 X = ${x}, Y = ${y} đổi ra nằm ngoài lãnh thổ và vùng biển Việt Nam — kiểm tra dấu ngăn nghìn, thứ tự X (Bắc), Y (Đông) và KTT.` };
}

/**
 * Kiểm tra 2 đoạn thẳng AB và CD có cắt nhau không: cắt chéo thật, HOẶC chạm / chồng thẳng hàng
 * (hướng = 0 và điểm nằm trên đoạn kia). Bản cũ dùng so sánh `>` nghiêm ngặt nên bỏ sót cạnh chồng, đỉnh chạm cạnh.
 */
function doLineSegmentsIntersect(p1, p2, p3, p4) {
    const orient = (a, b, c) => {
        const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        const tol = 1e-9 * Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - a.x, c.y - a.y);
        return Math.abs(v) <= tol ? 0 : (v > 0 ? 1 : -1);
    };
    const onSeg = (a, b, c) => c.x >= Math.min(a.x, b.x) - 1e-9 && c.x <= Math.max(a.x, b.x) + 1e-9 &&
        c.y >= Math.min(a.y, b.y) - 1e-9 && c.y <= Math.max(a.y, b.y) + 1e-9;
    const o1 = orient(p1, p2, p3), o2 = orient(p1, p2, p4), o3 = orient(p3, p4, p1), o4 = orient(p3, p4, p2);
    if (o1 !== o2 && o3 !== o4) return true;
    return (o1 === 0 && onSeg(p1, p2, p3)) || (o2 === 0 && onSeg(p1, p2, p4)) ||
        (o3 === 0 && onSeg(p3, p4, p1)) || (o4 === 0 && onSeg(p3, p4, p2));
}

/**
 * Kiểm tra đa giác có bị tự cắt (cắt chéo, chạm hoặc chồng thẳng hàng) không.
 * Bỏ đỉnh trùng liên tiếp và đỉnh cuối trùng đỉnh đầu (vòng khép kín kiểu GIS) trước khi xét; số thứ tự
 * cạnh trong cảnh báo theo đỉnh gốc người dùng nhập.
 */
function checkPolygonSelfIntersection(vertices) {
    if (!vertices || vertices.length < 4) return Ok({ hasSelfIntersection: false });
    const xy = v => ({ x: Number(v.x ?? v.lng ?? v.X), y: Number(v.y ?? v.lat ?? v.Y) });
    const same = (a, b) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
    const pts = [], orig = [];
    vertices.forEach((v, k) => {
        const p = xy(v);
        if (pts.length && same(pts[pts.length - 1], p)) return;
        pts.push(p); orig.push(k);
    });
    while (pts.length > 1 && same(pts[0], pts[pts.length - 1])) { pts.pop(); orig.pop(); }
    const n = pts.length;
    if (n < 4) return Ok({ hasSelfIntersection: false });
    for (let i = 0; i < n; i++) {
        const p1 = pts[i], p2 = pts[(i + 1) % n];
        for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue; // Cạnh liền kề chia sẻ đỉnh đầu-cuối
            const p3 = pts[j], p4 = pts[(j + 1) % n];
            if (doLineSegmentsIntersect(p1, p2, p3, p4)) {
                const a1 = orig[i] + 1, a2 = orig[(i + 1) % n] + 1, b1 = orig[j] + 1, b2 = orig[(j + 1) % n] + 1;
                return Ok({
                    hasSelfIntersection: true,
                    intersectingSegments: [orig[i], orig[j]],
                    edgeLabels: [`${a1}-${a2}`, `${b1}-${b2}`],
                    warning: `⚠️ Cạnh [${a1}-${a2}] và cạnh [${b1}-${b2}] tự cắt chéo nhau!`
                });
            }
        }
    }
    return Ok({ hasSelfIntersection: false });
}

// Danh sách các mốc Kinh tuyến trục phổ biến nhất tại Việt Nam kèm quy đổi độ thập phân
// Mốc KTT nhanh: sinh tự động từ bảng 34 tỉnh hiện hành (VN_PROVINCES_2025) để tên tỉnh luôn khớp đúng KTT
// (bản viết tay trước đây gắn nhầm tỉnh cho 7/9 mốc, vd. Đồng Nai vào 106°00').
const COMMON_KTT_PRESETS = (() => {
    const groups = new Map();
    VN_PROVINCES_2025.forEach(p => {
        if (!groups.has(p.ktt)) groups.set(p.ktt, { deg: p.deg, min: p.min, names: [] });
        groups.get(p.ktt).names.push(p.name.replace(/^TP\.\s*/, '').replace('Hồ Chí Minh', 'TP.HCM'));
    });
    return [...groups.keys()].sort((a, b) => a - b).map(k => {
        const g = groups.get(k);
        return {
            deg: g.deg, min: g.min, decimal: k,
            label: `${g.deg}°${String(g.min).padStart(2, '0')}' (${k}°)`,
            provinces: g.names.join(', ')
        };
    });
})();

/**
 * Phân tích cú pháp chuỗi Kinh tuyến trục linh hoạt
 * Hỗ trợ các định dạng: 105°45', 105O45', 105o45', 105d45, 105.75, 105,75, 105 45
 */
function parseKttString(str) {
    if (!str) return null;
    let s = String(str).trim();
    if (!s) return null;

    // Xử lý chữ O/o/Đ/đ gõ nhầm ký hiệu độ (VD: 105O45 hoặc 105o45)
    s = s.replace(/(\d+)[OoĐđ](\d+)/g, "$1°$2");

    // Xử lý dấu phẩy thập phân đơn thuần (VD: 105,75 -> 105.75)
    if (/^\d+,\d+$/.test(s)) {
        s = s.replace(',', '.');
    }

    // TH1: Dạng số thập phân (VD: 105.75 hoặc 105.5 hoặc 105)
    if (/^\d+(\.\d+)?$/.test(s)) {
        const val = parseFloat(s);
        if (isNaN(val) || val < 100 || val > 115) return null;
        const deg = Math.floor(val);
        const minFloat = (val - deg) * 60.0;
        const min = Math.round(minFloat);
        return {
            deg: deg,
            min: min,
            decimal: val,
            dmsFormatted: `${deg}°${String(min).padStart(2, '0')}'`,
            decimalFormatted: `${val.toFixed(4).replace(/\.?0+$/, '')}°`,
            isValid: true
        };
    }

    // TH2: Dạng Độ - Phút (VD: 105°45', 105d45, 105 45, 105-45, 105p45)
    s = s.replace(/°|d|deg|Đ|đ|-|\s+/gi, " ").replace(/'|m|min|p|′|″|"/gi, " ").trim();
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        const d = parseInt(parts[0], 10);
        const m = parseFloat(parts[1].replace(',', '.'));
        if (isNaN(d) || isNaN(m) || d < 100 || d > 115 || m < 0 || m >= 60) return null;
        const dec = d + (m / 60.0);
        return {
            deg: d,
            min: Math.round(m),
            decimal: dec,
            dmsFormatted: `${d}°${String(Math.round(m)).padStart(2, '0')}'`,
            decimalFormatted: `${dec.toFixed(4).replace(/\.?0+$/, '')}°`,
            isValid: true
        };
    } else if (parts.length === 1) {
        const d = parseInt(parts[0], 10);
        if (isNaN(d) || d < 100 || d > 115) return null;
        return {
            deg: d,
            min: 0,
            decimal: d * 1.0,
            dmsFormatted: `${d}°00'`,
            decimalFormatted: `${d.toFixed(1)}°`,
            isValid: true
        };
    }
    return null;
}

// Đối tượng tiện ích VN2000 bao gói tương thích ngược
const VN2000 = {
    wgs84ToVn2000(lat, lng, kttDeg = 105, kttMin = 45, mui = 3) {
        const kttVal = (kttDeg || 105) + (kttMin || 0) / 60.0;
        const scale = (mui === 6) ? 0.9996 : 0.9999;
        const pt = convertWgsToVn2k(lat, lng, kttVal, scale);
        return pt ? { x: pt.X, y: pt.Y } : null;
    },
    vn2000ToWgs84(x, y, kttDeg = 105, kttMin = 45, mui = 3) {
        const kttVal = (kttDeg || 105) + (kttMin || 0) / 60.0;
        const scale = (mui === 6) ? 0.9996 : 0.9999;
        const pt = convertVn2kToWgs(x, y, kttVal, scale);
        return pt ? { lat: pt.lat, lng: pt.lng } : null;
    }
};

if (typeof window !== 'undefined') {
    window.VN2000 = VN2000;
}

// Xuất các hàm ra phạm vi toàn cục hoặc module
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        ModCS,
        CoordLatLong,
        ProjTransverseMercator,
        VN_PROVINCES,
        VN_PROVINCES_2025,
        VN_PROVINCES_OLD_COUNT,
        COMMON_KTT_PRESETS,
        parseKttString,
        formatLatLong,
        parseCoordinateNumber,
        parseLocaleNumber,
        convertWgsToVn2k,
        convertVn2kToWgs,
        convertVn2kToVn2k,
        effectiveCentralMeridian,
        setZone6CentralMeridian,
        getZone6CentralMeridian,
        zone6LegacyCheck,
        utmZoneNumber,
        zoneDisplayLabel,
        normalizeSurveyPoints,
        parseHeaderedTable,
        mapHeaderColumns,
        splitDelimitedLine,
        escapeXml,
        csvCell,
        calculateDistanceAndAzimuth,
        calculatePolygonAreaAndPerimeter,
        Ok,
        Err,
        validateWgsCoordinates,
        validateVn2kCoordinates,
        checkVn2kInput,
        doLineSegmentsIntersect,
        checkPolygonSelfIntersection
    };
}

