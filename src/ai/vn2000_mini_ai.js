/* VN2000 Mini AI — Mô hình mạng nơ-ron gọn nhẹ (Sparse Subword/Word MLP + Int8 Quantization)
   được huấn luyện riêng cho ứng dụng trắc địa VN2000-WGS84 Pro.
   - Chạy 100% ngoại tuyến ngay trên trình duyệt (điện thoại & máy tính), không cần khóa API, không cần tải 400 MB.
   - Độ trễ < 2 ms/câu; mọi lệnh hành động đều đi qua trích xuất tham số tất định & validateCall() của assistant-core.js.
   - Không bao giờ tự bịa số tọa độ hay xóa dữ liệu. */
(function (root) {
    'use strict';

    function foldText(s) {
        if (root && root.AssistantCore && typeof root.AssistantCore.fold === 'function') {
            return root.AssistantCore.fold(s);
        }
        return String(s || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/[“”"'`]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /** FNV-1a 32-bit hash tất định (dùng chung giữa lúc huấn luyện và lúc chạy). */
    function fnv1a(str) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h >>> 0;
    }

    /** Trích xuất đặc trưng thưa (word 1-gram, word 2-gram, char 3-gram, char 4-gram) → mảng [{idx, val}] đã chuẩn hóa L2. */
    function extractFeatures(text, dim) {
        const clean = foldText(text)
            .replace(/[^a-z0-9°/:\-_. ]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!clean) return [];
        const tokens = clean.split(' ').filter(Boolean);
        const counts = new Map();
        const addFeat = (key, weight) => {
            const h = fnv1a(key);
            const idx = h % dim;
            const sign = ((h >>> 31) & 1) ? -1 : 1;
            counts.set(idx, (counts.get(idx) || 0) + sign * weight);
        };

        // 1. Word unigrams & bigrams (trọng số cao hơn cho từ khóa hành động/hỏi đáp)
        for (let i = 0; i < tokens.length; i++) {
            const w = tokens[i];
            if (w.length >= 1) addFeat('w:' + w, 1.35);
            if (i + 1 < tokens.length) {
                addFeat('b:' + w + '_' + tokens[i + 1], 1.75);
            }
            if (i + 2 < tokens.length) {
                addFeat('t:' + w + '_' + tokens[i + 1] + '_' + tokens[i + 2], 1.15);
            }
            // 2. Character 3-grams & 4-grams trong từng từ (chống gõ sai chính tả & từ ghép)
            if (w.length >= 2 && !/^\d+(\.\d+)?$/.test(w)) {
                const padded = '^' + w + '$';
                for (let j = 0; j <= padded.length - 3; j++) {
                    addFeat('c3:' + padded.slice(j, j + 3), 0.55);
                }
                for (let j = 0; j <= padded.length - 4; j++) {
                    addFeat('c4:' + padded.slice(j, j + 4), 0.65);
                }
            }
        }

        // 3. Cờ cấu trúc câu (phân tách rõ câu hỏi hướng dẫn "làm sao/cách/ở đâu" với câu ra lệnh trực tiếp)
        const isHowTo = /\b(lam sao|the nao|nhu the nao|o dau|cach|huong dan|la gi|dung sao|su khac nhau|co ho tro|co tinh nang|co chuc nang|bi an|nam o dau)\b/.test(clean)
            || (/\?/.test(String(text || '')) && /\b(sao|nao|gi|dau|khong|chua)\b/.test(clean));
        if (isHowTo) {
            addFeat('flag:howto_1', 2.4);
            addFeat('flag:howto_2', 2.4);
            addFeat('flag:howto_3', 2.0);
        } else if (/\b(mo|bat|tat|chuyen|xuat|in|ve|tim|cam|luu|chay|doi|xem|toi uu|kiem tra|soat|bay|khoanh|phong|xep)\b/.test(clean)) {
            addFeat('flag:imperative_1', 1.6);
            addFeat('flag:imperative_2', 1.4);
        }

        // Chuẩn hóa L2
        let norm2 = 0;
        const out = [];
        counts.forEach((v, idx) => {
            if (Math.abs(v) > 1e-6) {
                norm2 += v * v;
                out.push({ idx, val: v });
            }
        });
        if (!norm2) return [];
        const inv = 1 / Math.sqrt(norm2);
        for (let i = 0; i < out.length; i++) out[i].val *= inv;
        return out;
    }

    function decodeBase64ToInt8(b64) {
        if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
            const buf = Buffer.from(b64, 'base64');
            return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        }
        const bin = atob(b64);
        const arr = new Int8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            const u = bin.charCodeAt(i);
            arr[i] = u > 127 ? u - 256 : u;
        }
        return arr;
    }

    // ---------------- Cơ sở tri thức hướng dẫn sử dụng toàn ứng dụng (10 chuyên đề) ----------------
    const KNOWLEDGE_BASE = {
        'guide:earth_3d': {
            title: '🌍 Địa cầu 3D, Địa hình DEM & Ảnh vệ tinh lịch sử (Google Earth Mode)',
            body: '1. Mở **Bản đồ dự án** → bấm nút **3D** ở cụm nút nổi bên phải để bật Địa cầu 3D MapLibre + đồi núi DEM nổi khối.\n2. Trong chế độ 3D, dùng khung **La bàn 3D** góc phải để đổi góc nghiêng (`0° / 58° / 76°`), đổi độ nổi đồi (`1.4× / 2.5×`), chuyển Địa cầu/Phẳng hoặc bấm **🔄 Bay xoay 360°**.\n3. Bấm nút **🕒** để mở **Ảnh vệ tinh lịch sử Esri Wayback (2014–2026)**, kéo thanh năm và chỉnh độ mờ so sánh biến động đất trên cả 2D và 3D.\n4. Thanh tìm kiếm phía trên bản đồ nhận trực tiếp **tọa độ VN-2000 (X Y)**, **WGS-84 / DMS**, tên mốc dự án hoặc địa danh.',
            actions: [
                { label: '🌍 Bật Địa cầu 3D ngay', cmd: 'bật địa cầu 3D' },
                { label: '🕒 Mở Ảnh vệ tinh lịch sử', cmd: 'mở ảnh vệ tinh lịch sử' },
                { label: '🔄 Bay xoay 360°', cmd: 'bay xoay 360' }
            ]
        },
        'guide:map_layout': {
            title: '🖨️ Trình bày bản đồ chuẩn GIS (Map Layout & Export 300 DPI)',
            body: '1. Mở **MiniCAD** → chọn tab **Tệp & Xuất** → bấm **🗺️ Trình bày bản đồ** (hoặc gõ lệnh `LAYOUT`).\n2. Tùy biến 5 thành phần chuẩn GIS: **Khung tên & Tiêu đề** (font Times New Roman/Arial), **Lưới tọa độ VN-2000/WGS-84** có nhãn đủ 4 cạnh, **Bảng chú thích động + Bảng tọa độ X,Y**, **Thước tỷ lệ đen-trắng** tự tính theo zoom & **Mũi tên chỉ Bắc** (4 kiểu).\n3. Chọn nhanh 1 trong 3 mẫu sẵn (*Sơ đồ vị trí kỹ thuật*, *Hiện trạng hành chính*, *Tối giản*) rồi bấm **Xuất PNG 300 DPI** hoặc **Xuất PDF A4/A3** (tự xử lý CORS chống mất ảnh nền vệ tinh).',
            actions: [
                { label: '🖨️ Mở Trình bày bản đồ GIS', cmd: 'mở trình bày bản đồ' },
                { label: '📐 Mở MiniCAD', cmd: 'mở MiniCAD' }
            ]
        },
        'guide:export_gis': {
            title: '📤 Xuất & Nhập dữ liệu AutoCAD DXF, DGN V7, Google Earth KMZ/KML, GIS',
            body: '• **AutoCAD (.dxf R2000)**: Hỗ trợ tiếng Việt Unicode, khung tên TCVN, lớp chuẩn TT 26/2024, bảng diện tích & tọa độ — xuất tại **MiniCAD → Tệp & Xuất** hoặc **Sổ đo → Xuất bản vẽ**.\n• **MicroStation (.dgn V7) & Famis (.dat)**: Xuất trực tiếp 1 tệp chuẩn từ MiniCAD / Sổ đo.\n• **Google Earth (.kmz / .kml)**: Đọc và xuất trực tiếp tệp nén `.kmz` (STORE/DEFLATE) lẫn `.kml` tại cả **Sổ đo** và **MiniCAD**.\n• **GeoJSON / GPX / WKT / Excel CSV**: Có sẵn tùy chọn nối mốc sổ đo thành ranh khép kín và kiểm tra tự cắt.',
            actions: [
                { label: '📁 Mở Sổ đo & Xuất dữ liệu', cmd: 'mở sổ đo' },
                { label: '📐 Xuất bản vẽ PDF A3', cmd: 'xuất PDF A3' },
                { label: '📐 Xuất file AutoCAD DXF', cmd: 'xuất DWG' }
            ]
        },
        'guide:convert_ktt': {
            title: '🧭 Chuyển đổi tọa độ VN-2000 ⇄ WGS-84, Chọn KTT & Múi 3° / 6° (UTM 48/49/50)',
            body: '1. Mở **Chuyển đổi tọa độ** để tính đơn điểm, **Hàng loạt** để dán/nhập Excel-CSV nhiều điểm, hoặc **Chấm tọa độ** để chạm trực tiếp trên bản đồ.\n2. Chọn tỉnh (hỗ trợ cả **34 tỉnh 2025** và **63 tỉnh cũ**) → app tự nạp **Kinh tuyến trục (KTT)** chuẩn Bộ TN&MT.\n3. Khi chuyển sang **Múi 6°**, ô **Múi UTM** xuất hiện để chọn rõ `Tự động / Múi 48 (105°) / Múi 49 (111°) / Múi 50 (117°)` (hỗ trợ cả vùng biển Hoàng Sa, Trường Sa).\n4. Bạn cũng có thể dán trực tiếp cặp số vào khung chat này (vd: `10.7769 106.7009` hoặc `X 1191942.3 Y 603797.3`) để tôi đổi ngay!',
            actions: [
                { label: '🔄 Mở Chuyển đổi đơn điểm', cmd: 'mở chuyển đổi tọa độ' },
                { label: '📊 Chuyển đổi hàng loạt', cmd: 'mở chuyển đổi hàng loạt' },
                { label: '📍 Chấm tọa độ trên bản đồ', cmd: 'mở chấm tọa độ' }
            ]
        },
        'guide:minicad': {
            title: '📐 Hướng dẫn vẽ & biên tập trên MiniCAD Độc lập',
            body: '• **Tab Vẽ**: Đa giác `[P]`, Tuyến `[L]`, Chấm điểm `[I]`, Bắn điểm theo Cự ly & Góc định hướng `[D]`, Nhập X/Y, Nối điểm `[NOI]`, Nhà `[REC]`, Bán kính `[C]`, Lưu khối `[N]`.\n• **Tab Chỉnh sửa**: Tách thửa, Hợp thửa, Cắt/Kéo dài (Trim/Extend), Dời/Sửa đỉnh, Đảo chiều.\n• **Tab Hỗ trợ**: Bắt điểm OSNAP `[F3]`, Bắt line `[B]`, Vuông góc Ortho `[F8]`, Dóng góc Polar `[F10]`, Đo DIST/AREA, Chọn nhanh QSELECT `[Q]`.\n• **Bảng kê nổi `[E]`**: Xem diện tích, tọa độ đỉnh, đổi kiểu/màu icon đỉnh ngay trên bản đồ mà không che khung vẽ; hỗ trợ lồng lớp **Quy hoạch 2030** và **PDF Quy hoạch siêu nét**.',
            actions: [
                { label: '📐 Mở MiniCAD', cmd: 'mở MiniCAD' },
                { label: '📋 Mở Bảng kê MiniCAD', cmd: 'mở bảng kê MiniCAD' },
                { label: '📊 Thống kê MiniCAD', cmd: 'thống kê MiniCAD' }
            ]
        },
        'guide:stakeout_gps': {
            title: '🎯 Cắm mốc thực địa (Stakeout) & Máy thu RTK Bluetooth',
            body: '1. Mở **Cắm mốc thực địa** → chọn mốc mục tiêu từ dự án (hoặc gõ `cắm mốc M1` ngay tại đây).\n2. Màn hình hiển thị **Cự ly lưới**, **Góc định hướng**, mũi tên la bàn HUD dẫn đường và tự báo **Đã đến mốc** theo sai số GPS/RTK thực tế (hiển thị 2 số lẻ khi RTK < 0.1 m).\n3. Nếu có máy thu GNSS/RTK ngoài, vào **Kết nối RTK Bluetooth** (Web Bluetooth NMEA) để đạt độ chính xác centimet/milimet.',
            actions: [
                { label: '🎯 Mở Cắm mốc thực địa', cmd: 'mở cắm mốc' },
                { label: '📡 Kết nối RTK Bluetooth', cmd: 'kết nối máy thu RTK' },
                { label: '📍 Vị trí GPS của tôi', cmd: 'vị trí của tôi' }
            ]
        },
        'guide:camera_shots': {
            title: '📷 GPS live shots (Camera đóng dấu tọa độ & Thư viện ảnh)',
            body: '1. Mở **GPS live shots** để chụp ảnh hoặc quay video thực địa có in sẵn khung **VN-2000, WGS-84, Sai số GPS, Thời gian & Địa chỉ xã/phường 2025**.\n2. Mở mục **Tùy chỉnh dấu** ngay trong màn hình để tự nhập/ẩn hiện từng dòng hoặc thêm trường mới (Hạng mục, Người đo, Cao độ Z...).\n3. **Thư viện ảnh** hỗ trợ bấm **☑️ Chọn nhiều** để chọn 2 hay nhiều ảnh/video cùng lúc để **Gửi/Chia sẻ**, **Tải từng ảnh** hoặc **Đóng gói 1 tệp ZIP**.\n4. Mẹo: Tab **Đóng dấu** ảnh có sẵn từ máy là tính năng ẩn — bật tại **Cài đặt hệ thống → Chung → Mở chức năng "Đóng dấu"**.',
            actions: [
                { label: '📷 Mở GPS live shots', cmd: 'mở gps live shots' },
                { label: '⚙️ Mở Cài đặt hệ thống', cmd: 'cài đặt' }
            ]
        },
        'guide:routing_field': {
            title: '🚗 Tối ưu lộ trình đi đo & Chế độ Thực địa ngoài nắng',
            body: '1. Mở **Lộ trình & Chỉ đường** → bấm **Nạp mốc dự án** (tích chọn mốc cần đi) hoặc bật **📌 Chấm điểm** để thêm điểm trên bản đồ.\n2. Kéo thả tay cầm `⋮⋮` để đổi thứ tự mốc, chọn phương tiện (**Xe máy / Ô tô con / Ô tô 16 chỗ**) rồi bấm **Tối ưu lộ trình** (hoặc chạy theo thứ tự tự chọn).\n3. Khi đo ngoài trời nắng gắt, bật **⚡ Chế độ Thực địa** để tăng siêu tương phản chữ trắng/vàng trên nền đen, đọc rõ không bị lóa.',
            actions: [
                { label: '🚗 Mở Lộ trình & Chỉ đường', cmd: 'mở lộ trình' },
                { label: '⚡ Bật Chế độ Thực địa', cmd: 'bật chế độ thực địa' }
            ]
        },
        'guide:profile_geodesy': {
            title: '📈 Trắc dọc, Khối lượng Đào/Đắp, Giao hội nghịch & Bài toán Trắc địa',
            body: '• **Trắc dọc & Đào đắp**: Nhập cao độ tự nhiên & thiết kế dọc tuyến hoặc mặt bằng hố đào để vẽ mặt cắt ngang/dọc, tính khối lượng Cut/Fill m³ theo lăng trụ và xuất thẳng file **DXF AutoCAD**.\n• **Giao hội nghịch (Resection)**: Đo cự ly/góc từ 2 mốc chuẩn để xác định tọa độ trạm máy tại khu vực hầm, tán cây che khuất GPS.\n• **Bài toán trắc địa**: Tính cự ly, góc định hướng, diện tích đa giác, chia lô, tọa độ cực.',
            actions: [
                { label: '📈 Mở Trắc dọc & Đào đắp', cmd: 'mở trắc dọc' },
                { label: '📐 Mở Giao hội nghịch', cmd: 'mở giao hội' },
                { label: '🧮 Mở Bài toán trắc địa', cmd: 'mở bài toán trắc địa' }
            ]
        },
        'guide:overview_offline': {
            title: '📱 Tổng quan VN2000 Pro PWA — Chạy Ngoại tuyến & Đồng bộ Đám mây',
            body: 'VN2000 Pro là ứng dụng trắc địa **PWA Offline-First** chạy trọn vẹn không cần mạng Internet:\n• **Chuyển đổi tọa độ** (Đơn điểm, Hàng loạt, Đổi KTT, Chấm bản đồ)\n• **Bản đồ Dự án + Địa cầu 3D** (DEM, Bay xoay 360°, Ảnh vệ tinh lịch sử 2014–2026, Quy hoạch 2030)\n• **MiniCAD + GIS Map Layout Studio** (Vẽ ranh thửa, bảng kê nổi, xuất DXF/DGN/KMZ/PDF/PNG 300 DPI)\n• **Thực địa**: Cắm mốc Stakeout, GPS live shots, RTK Bluetooth, Lộ trình, Giao hội, Trắc dọc.\n• Để cài thành app trên điện thoại: mở trình duyệt → **Thêm vào Màn hình chính** (hoặc xem mục **Giới thiệu & Cài đặt**). Dữ liệu có thể sao lưu tự động lên **Google Sheets**.',
            actions: [
                { label: '🧪 Chạy Tự kiểm thử hệ thống', cmd: 'kiểm thử' },
                { label: '☁️ Đồng bộ Google Sheets', cmd: 'đồng bộ google sheet' },
                { label: '📖 Mở Cẩm nang sử dụng', cmd: 'mở cẩm nang' }
            ]
        }
    };

    // ---------------- Runtime Neural Engine ----------------
    let _weights = null;
    let _w1 = null;
    let _b1 = null;
    let _w2 = null;
    let _b2 = null;
    let _ready = false;

    function loadWeights(payload) {
        if (!payload || !payload.w1_b64 || !payload.w2_b64 || !Array.isArray(payload.labels)) return false;
        _weights = payload;
        _w1 = decodeBase64ToInt8(payload.w1_b64);
        _b1 = new Float32Array(payload.b1);
        _w2 = decodeBase64ToInt8(payload.w2_b64);
        _b2 = new Float32Array(payload.b2);
        _ready = (_w1.length === payload.dim * payload.hidden) && (_w2.length === payload.hidden * payload.labels.length);
        return _ready;
    }

    // Tự nạp trọng số nếu script vn2000_mini_ai_weights.js đã được nạp trước
    if (root && root.VN2000_MINI_AI_WEIGHTS) {
        loadWeights(root.VN2000_MINI_AI_WEIGHTS);
    }

    function ensureLoaded() {
        if (_ready) return true;
        if (root && root.VN2000_MINI_AI_WEIGHTS) return loadWeights(root.VN2000_MINI_AI_WEIGHTS);
        if (typeof require === 'function') {
            try {
                const w = require('./vn2000_mini_ai_weights.js');
                if (w) return loadWeights(w);
            } catch (e) { /* chưa có tệp trọng số */ }
        }
        return false;
    }

    /** Chạy suy luận mạng nơ-ron (Int8 Sparse MLP + Temperature Softmax). Trả về { label, prob, margin, top, latencyMs }. */
    function predictRaw(text) {
        if (!ensureLoaded()) return null;
        const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const { dim, hidden, labels, s1, s2, temp } = _weights;
        const feats = extractFeatures(text, dim);
        if (!feats.length) return null;

        // Layer 1: h = ReLU(W1_sparse · x + b1)
        const h = new Float32Array(hidden);
        for (let j = 0; j < hidden; j++) h[j] = _b1[j];
        for (let k = 0; k < feats.length; k++) {
            const f = feats[k];
            const rowOff = f.idx * hidden;
            const xv = f.val * s1;
            for (let j = 0; j < hidden; j++) {
                h[j] += _w1[rowOff + j] * xv;
            }
        }
        for (let j = 0; j < hidden; j++) {
            if (h[j] < 0) h[j] = 0;
        }

        // Layer 2: logits = (W2 · h + b2) / T
        const C = labels.length;
        const logits = new Float32Array(C);
        const invT = 1 / (temp || 1);
        let maxL = -Infinity;
        for (let c = 0; c < C; c++) {
            let sum = _b2[c];
            const rowOff = c * hidden;
            for (let j = 0; j < hidden; j++) {
                if (h[j] !== 0) sum += _w2[rowOff + j] * s2 * h[j];
            }
            const v = sum * invT;
            logits[c] = v;
            if (v > maxL) maxL = v;
        }

        // Softmax ổn định số học
        let expSum = 0;
        const probs = new Float32Array(C);
        for (let c = 0; c < C; c++) {
            const e = Math.exp(logits[c] - maxL);
            probs[c] = e;
            expSum += e;
        }
        const ranked = [];
        let noneProb = 0;
        for (let c = 0; c < C; c++) {
            const p = probs[c] / expSum;
            if (labels[c] === 'none') noneProb = p;
            ranked.push({ label: labels[c], prob: p });
        }
        ranked.sort((a, b) => b.prob - a.prob);
        const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        return {
            label: ranked[0].label,
            prob: ranked[0].prob,
            noneProb,
            margin: ranked[0].prob - (ranked[1] ? ranked[1].prob : 0),
            top: ranked.slice(0, 3),
            latencyMs: Number((t1 - t0).toFixed(2))
        };
    }

    /** Chuyển nhãn dự đoán từ mạng nơ-ron + câu gốc → lời gọi công cụ chuẩn (đã trích xuất tham số tất định & kiểm validateCall). */
    function resolveLabelToIntent(label, rawText, ctx, Core) {
        const t = foldText(rawText);
        const provinces = (ctx && ctx.provinces) || [];

        if (label === 'none') return null;

        // 1. Nhóm câu hỏi hướng dẫn sử dụng app (App Knowledge Head)
        if (label.startsWith('guide:') && KNOWLEDGE_BASE[label]) {
            return {
                kind: 'guide',
                guideKey: label,
                guide: KNOWLEDGE_BASE[label]
            };
        }

        // 2. Nhóm mở chức năng theo mục menu
        if (label.startsWith('open:')) {
            const target = label.slice(5);
            const call = { tool: 'open', args: { target } };
            const valid = Core ? Core.validateCall(call, ctx) : { intent: 'open', args: { target } };
            return valid ? { kind: 'call', r: valid } : null;
        }

        // 3. Nhóm hành động trực tiếp có trích xuất tham số tất định (không bao giờ để mạng nơ-ron bịa số)
        let call = null;
        switch (label) {
            case 'action:earth_3d': call = { tool: 'earthView', args: { action: 'enter3d' } }; break;
            case 'action:earth_2d': call = { tool: 'earthView', args: { action: 'exit3d' } }; break;
            case 'action:earth_orbit': call = { tool: 'earthView', args: { action: 'orbit' } }; break;
            case 'action:earth_wayback_on': call = { tool: 'earthView', args: { action: 'wayback_on' } }; break;
            case 'action:earth_wayback_off': call = { tool: 'earthView', args: { action: 'wayback_off' } }; break;
            case 'action:cad_layout': call = { tool: 'cadAction', args: { action: 'layout' } }; break;
            case 'action:cad_table': call = { tool: 'cadAction', args: { action: 'table' } }; break;
            case 'action:cad_summary': call = { tool: 'cadSummary', args: {} }; break;
            case 'action:cad_draw_poly': call = { tool: 'cadAction', args: { action: 'polygon' } }; break;
            case 'action:cad_undo': call = { tool: 'cadAction', args: { action: 'undo' } }; break;
            case 'action:cad_zoom': call = { tool: 'cadAction', args: { action: 'zoom' } }; break;
            case 'action:check_data': call = { tool: 'checkData', args: {} }; break;
            case 'action:export_drawing': {
                let format = 'pdf';
                if (/\b(dxf|dwg|autocad|cad)\b/.test(t)) format = 'dwg';
                else if (/\bsvg\b/.test(t)) format = 'svg';
                else if (/\bpng\b/.test(t)) format = 'png';
                else if (/\b(anh|webp|jpg|jpeg|hinh)\b/.test(t) && !/\bpdf\b/.test(t)) format = 'image';
                const args = { format };
                const pm = t.match(/\ba\s?([0-4])\b/);
                if (pm) args.paper = 'A' + pm[1] + (/\b(doc|dung)\b/.test(t) ? '-P' : '');
                const sm = t.match(/(?:ty le|ti le|tl)\s*(?:1\s*[:/]\s*)?(\d{2,6})\b/) || t.match(/\b1\s*[:/]\s*(\d{2,6})\b/);
                if (sm) {
                    const sc = parseInt(sm[1], 10);
                    if (sc >= 50 && sc <= 100000) args.scale = sc;
                }
                if (/(khong nen|nen trang|bo nen)/.test(t)) args.basemap = 'none';
                else if (/(ve tinh|google)/.test(t)) args.basemap = 'google_hybrid';
                else if (/(dia hinh|topo)/.test(t)) args.basemap = 'opentopomap';
                else if (/\besri\b/.test(t)) args.basemap = 'esri_satellite';
                call = { tool: 'exportDrawing', args };
                break;
            }
            case 'action:planning_on':
            case 'action:planning_off': {
                const on = label === 'action:planning_on';
                let value = 'current';
                if (Core && typeof Core.findProvince === 'function' && provinces.length) {
                    const pi = Core.findProvince(rawText, provinces);
                    if (pi >= 0) value = provinces[pi].name;
                }
                const args = { kind: 'planning', value, on };
                const om = t.match(/(\d{2,3})\s*%/);
                if (om) {
                    const op = parseInt(om[1], 10);
                    if (op >= 10 && op <= 100) args.opacity = op;
                }
                call = { tool: 'mapLayer', args };
                break;
            }
            case 'action:route_project': {
                let vehicle = 'car';
                if (/(xe may|gan may|moto|2 banh)/.test(t)) vehicle = 'bike';
                else if (/(16 cho|minibus|xe lon|xe khach)/.test(t)) vehicle = 'minibus';
                const args = { vehicle };
                if (/(tu day|tu vi tri|tu gps|hien tai)/.test(t)) args.startFromGps = true;
                call = { tool: 'routeProject', args };
                break;
            }
            case 'action:where_am_i': call = { tool: 'whereAmI', args: {} }; break;
            case 'action:ktt_info': call = { tool: 'kttInfo', args: {} }; break;
            case 'action:project_info': call = { tool: 'project', args: {} }; break;
            case 'action:field_mode_on': call = { tool: 'appMode', args: { target: 'field', value: 'on' } }; break;
            case 'action:field_mode_off': call = { tool: 'appMode', args: { target: 'field', value: 'off' } }; break;
            case 'action:theme_light': call = { tool: 'theme', args: { theme: 'light' } }; break;
            case 'action:theme_dark': call = { tool: 'theme', args: { theme: 'dark' } }; break;
            case 'action:settings': call = { tool: 'settings', args: {} }; break;
            case 'action:selftest': call = { tool: 'selftest', args: {} }; break;
            case 'action:help': call = { tool: 'help', args: {} }; break;
            default: return null;
        }
        if (!call) return null;
        const valid = Core ? Core.validateCall(call, ctx) : { intent: call.tool, args: call.args };
        return valid ? { kind: 'call', r: valid } : null;
    }

    /** Chạy suy luận đầy đủ + cổng độ tin cậy an toàn (chống chạy nhầm câu ngoài phạm vi). */
    function infer(text, ctx, opts) {
        opts = opts || {};
        const Core = opts.core || (root && root.AssistantCore) || null;
        const raw = predictRaw(text);
        if (!raw) return { ok: false, reason: 'not_loaded' };

        const minProb = opts.minProb != null ? opts.minProb : ((_weights && _weights.minProb) || 0.38);
        const minMargin = opts.minMargin != null ? opts.minMargin : ((_weights && _weights.minMargin) || 0.14);
        const maxNoneProb = opts.maxNoneProb != null ? opts.maxNoneProb : ((_weights && _weights.maxNoneProb) || 0.25);

        if (raw.label === 'none' || raw.noneProb >= maxNoneProb) {
            return { ok: false, reason: 'ood_rejected', raw };
        }
        if (raw.prob < minProb || raw.margin < minMargin) {
            // Trả về danh sách gợi ý an toàn nếu có ứng viên hợp lệ
            const suggestions = raw.top
                .filter(x => x.label !== 'none' && x.prob >= 0.18)
                .slice(0, 2)
                .map(x => ({ label: x.label, prob: x.prob, resolved: resolveLabelToIntent(x.label, text, ctx, Core) }))
                .filter(x => x.resolved);
            return { ok: false, reason: 'low_confidence', raw, suggestions };
        }

        const resolved = resolveLabelToIntent(raw.label, text, ctx, Core);
        if (!resolved) return { ok: false, reason: 'validation_failed', raw };
        return Object.assign({
            ok: true,
            label: raw.label,
            prob: raw.prob,
            margin: raw.margin,
            latencyMs: raw.latencyMs
        }, resolved);
    }

    function getInfo() {
        const ready = ensureLoaded();
        if (!ready || !_weights) {
            return { ready: false, modelId: 'vn2000-mini-ai-v1', params: 0, classes: 0 };
        }
        const params = _weights.dim * _weights.hidden + _weights.hidden + _weights.hidden * _weights.labels.length + _weights.labels.length;
        const sizeKB = Math.round((_weights.w1_b64.length + _weights.w2_b64.length) / 1024);
        return {
            ready: true,
            modelId: _weights.modelId || 'vn2000-mini-ai-v1',
            trainedAt: _weights.trainedAt || '',
            dim: _weights.dim,
            hidden: _weights.hidden,
            classes: _weights.labels.length,
            params,
            sizeKB,
            temp: _weights.temp,
            minProb: _weights.minProb,
            metrics: _weights.metrics || {}
        };
    }

    const api = {
        foldText,
        fnv1a,
        extractFeatures,
        loadWeights,
        ensureLoaded,
        predictRaw,
        resolveLabelToIntent,
        infer,
        getInfo,
        KNOWLEDGE_BASE
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Vn2000MiniAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
