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

    // ---------------- AI Bóc Tách Dữ Liệu Tọa Độ & Ghi Chú Tự Do (Offline < 5ms) ----------------
    function parseFlexibleNumber(raw) {
        if (raw === null || raw === undefined) return NaN;
        let s = String(raw).trim().replace(/^["']|["']$/g, '').replace(/\s+/g, '');
        if (!s) return NaN;
        // Dạng có cả chấm và phẩy: phân biệt ngăn cách nghìn vs thập phân (VN: 1.191.942,305 vs US: 1,191,942.305)
        if (s.includes('.') && s.includes(',')) {
            if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
                s = s.replace(/\./g, '').replace(',', '.');
            } else {
                s = s.replace(/,/g, '');
            }
        } else if (s.includes(',')) {
            const parts = s.split(',');
            if (parts.length === 2 && parts[1].length === 3 && /^\d{1,3}$/.test(parts[0]) && Number(parts[0]) >= 1) {
                // Có thể là 1,191 hoặc 10,776 -> chỉ coi là dấu nghìn nếu có >= 2 nhóm 3 số (đã xử lý ở nhánh nhiều dấu phẩy), còn 1 dấu phẩy luôn là thập phân VN
                s = s.replace(',', '.');
            } else if (parts.length > 2 && parts.slice(1).every(p => p.length === 3)) {
                s = parts.join('');
            } else {
                s = s.replace(',', '.');
            }
        } else if (s.includes('.')) {
            const parts = s.split('.');
            // VD: 1.191.942 (2 dấu chấm, mỗi nhóm 3 chữ số) => dấu ngăn nghìn VN
            if (parts.length >= 3 && parts.slice(1).every(p => /^\d{3}$/.test(p))) {
                s = parts.join('');
            }
        }
        const n = Number(s);
        return Number.isFinite(n) ? n : NaN;
    }

    function parseDmsValue(deg, min, sec, hemi) {
        const d = parseFlexibleNumber(deg);
        const m = min !== undefined && min !== '' ? parseFlexibleNumber(min) : 0;
        const sc = sec !== undefined && sec !== '' ? parseFlexibleNumber(sec) : 0;
        if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(sc)) return NaN;
        if (m < 0 || m >= 60 || sc < 0 || sc >= 60) return NaN;
        const sign = d < 0 ? -1 : 1;
        let val = sign * (Math.abs(d) + m / 60 + sc / 3600);
        const h = String(hemi || '').toUpperCase();
        if (h === 'S' || h === 'W' || h === 'T') val = -Math.abs(val);
        return val;
    }

    function isLikelyVn2000Pair(a, b) {
        if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
        const normal = (a >= 650000 && a <= 2750000 && b >= 80000 && b <= 1350000);
        const swapped = (b >= 650000 && b <= 2750000 && a >= 80000 && a <= 1350000);
        return normal || swapped;
    }

    function isLikelyWgs84Pair(a, b) {
        if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
        if (Math.abs(a) > 180 || Math.abs(b) > 180) return false;
        if (a === 0 || b === 0) return false;
        // Ưu tiên miền Việt Nam + vùng biển Đông (Lat 5..25, Lng 99..121) hoặc tọa độ địa lý hợp lệ có thập phân
        const vnNormal = (a >= 5 && a <= 25.5 && b >= 99 && b <= 122);
        const vnSwapped = (b >= 5 && b <= 25.5 && a >= 99 && a <= 122);
        if (vnNormal || vnSwapped) return true;
        const hasDecimal = (Math.abs(a % 1) > 1e-6 || Math.abs(b % 1) > 1e-6);
        return hasDecimal && Math.abs(a) <= 90 && Math.abs(b) <= 180;
    }

    function classifyPair(v1, v2, label1, label2, forcedSystem) {
        const l1 = String(label1 || '').toLowerCase();
        const l2 = String(label2 || '').toLowerCase();

        // 1. Có nhãn trục rõ ràng
        if ((l1 === 'x' || l1 === 'n' || l1 === 'bac') && (l2 === 'y' || l2 === 'e' || l2 === 'dong')) {
            // Chống đảo nếu số liệu rõ ràng là Y trước X
            if (v1 < 850000 && v2 >= 850000 && v2 <= 2750000) {
                return { system: 'vn2000', x: v2, y: v1, swapped: true };
            }
            return { system: 'vn2000', x: v1, y: v2, swapped: false };
        }
        if ((l1 === 'y' || l1 === 'e' || l1 === 'dong') && (l2 === 'x' || l2 === 'n' || l2 === 'bac')) {
            return { system: 'vn2000', x: v2, y: v1, swapped: true };
        }
        if ((l1 === 'lat' || l1 === 'b' || l1 === 'vido') && (l2 === 'lng' || l2 === 'lon' || l2 === 'long' || l2 === 'l' || l2 === 'kinhdo')) {
            if (v1 >= 95 && v2 <= 30) return { system: 'wgs84', lat: v2, lng: v1, swapped: true };
            return { system: 'wgs84', lat: v1, lng: v2, swapped: false };
        }
        if ((l1 === 'lng' || l1 === 'lon' || l1 === 'long' || l1 === 'l' || l1 === 'kinhdo') && (l2 === 'lat' || l2 === 'b' || l2 === 'vido')) {
            return { system: 'wgs84', lat: v2, lng: v1, swapped: true };
        }

        // 2. Tự động nhận diện theo độ lớn
        if (forcedSystem !== 'wgs84' && isLikelyVn2000Pair(v1, v2)) {
            if (v1 < 850000 && v2 >= 850000 && v2 <= 2750000) {
                return { system: 'vn2000', x: v2, y: v1, swapped: true };
            }
            if (v1 < v2 && v2 > 1000000 && v1 < 950000) {
                return { system: 'vn2000', x: v2, y: v1, swapped: true };
            }
            return { system: 'vn2000', x: v1, y: v2, swapped: false };
        }
        if (forcedSystem !== 'vn2000' && isLikelyWgs84Pair(v1, v2)) {
            if (v1 >= 95 && v1 <= 122 && v2 >= 5 && v2 <= 26) {
                return { system: 'wgs84', lat: v2, lng: v1, swapped: true };
            }
            if (Math.abs(v1) > 50 && Math.abs(v2) < 50 && Math.abs(v2) <= 90) {
                return { system: 'wgs84', lat: v2, lng: v1, swapped: true };
            }
            return { system: 'wgs84', lat: v1, lng: v2, swapped: false };
        }
        return null;
    }

    function cleanNoteSnippet(str) {
        if (!str) return '';
        return String(str)
            .replace(/^[\s\-–—:;,.|\/\\()\[\]]+/, '')
            .replace(/[\s\-–—:;,.|\/\\()\[\]]+$/, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }

    function extractGlobalMetadata(rawText, ctx) {
        const meta = { detectedKtt: null, detectedProvince: null, detectedMui: null };
        const text = String(rawText || '');
        const folded = foldText(text);

        // Phát hiện múi chiếu 3° hoặc 6°
        const muiMatch = folded.match(/\bmui\s*(?:chieu\s*)?(3|6)\b/);
        if (muiMatch) meta.detectedMui = parseInt(muiMatch[1], 10);

        // Phát hiện KTT (VD: KTT 105°45', kinh tuyến trục 105.75, KTT: 105° 00')
        const kttDms = text.match(/(?:ktt|kinh\s*tuy[eế]n\s*tr[uụ]c|cm)\s*[:=]?\s*(\d{3})\s*[°dº]\s*(\d{1,2})\s*['’m]?/i);
        if (kttDms) {
            const deg = parseInt(kttDms[1], 10);
            const min = parseInt(kttDms[2], 10);
            if (deg >= 102 && deg <= 118 && min >= 0 && min < 60) {
                meta.detectedKtt = Number((deg + min / 60).toFixed(4));
            }
        } else {
            const kttDec = text.match(/(?:ktt|kinh\s*tuy[eế]n\s*tr[uụ]c|cm)\s*[:=]?\s*(\d{3}(?:[.,]\d{1,4})?)\s*[°º]?/i);
            if (kttDec) {
                const v = parseFlexibleNumber(kttDec[1]);
                if (v >= 102 && v <= 118) meta.detectedKtt = v;
            }
        }

        // Phát hiện tên tỉnh thành nếu ctx.provinces được truyền vào
        const provinces = (ctx && Array.isArray(ctx.provinces)) ? ctx.provinces : [];
        const Core = (ctx && ctx.core) || (root && root.AssistantCore) || null;
        if (provinces.length && Core && typeof Core.findProvince === 'function') {
            const pi = Core.findProvince(text, provinces);
            if (pi >= 0 && provinces[pi]) {
                meta.detectedProvince = provinces[pi].name;
                if (meta.detectedKtt === null && Number.isFinite(provinces[pi].ktt)) {
                    meta.detectedKtt = provinces[pi].ktt;
                }
            }
        }
        return meta;
    }

    function isHeaderLine(line) {
        const f = foldText(line);
        if (!f) return true;
        // Dòng chỉ toàn chữ tiêu đề bảng (không chứa số tọa độ thực)
        if (!/\d/.test(f)) {
            if (/^(stt|tt|ten|diem|moc|dinh|toa do|kinh do|vi do|lat|lng|ghi chu|mo ta|ktt|he toa do|bang toa do|trich luc)/.test(f)) {
                return true;
            }
        }
        if (/^(stt|tt)\s*[\t,;|]\s*(ten|moc|diem|dinh|x|lat)/.test(f)) return true;
        if (/^(ten|moc|diem|point)\s*[\t,;|]\s*(x|y|lat|lng|vi do|kinh do)/.test(f)) return true;
        return false;
    }

    /**
     * AI bóc tách thông minh tọa độ, tên mốc, cao độ & ghi chú từ văn bản tự do (Zalo, PDF, Excel, Word, SMS).
     * Chạy hoàn toàn ngoại tuyến (< 5 ms), không bịa số, tự động phát hiện VN-2000 / WGS-84 / DMS / đảo trục X↔Y.
     */
    function extractCoordinates(rawText, ctx) {
        const text = String(rawText || '').trim();
        if (!text) {
            return {
                ok: false,
                points: [],
                dominantSystem: null,
                detectedKtt: null,
                detectedProvince: null,
                detectedMui: null,
                swappedCount: 0,
                warnings: ['Chưa có văn bản đầu vào để AI bóc tách.'],
                summary: 'Văn bản trống.'
            };
        }

        const meta = extractGlobalMetadata(text, ctx || {});
        const lines = text.split(/\r\n|\r|\n/);
        const points = [];
        const warnings = [];
        let swappedCount = 0;

        // Bộ đệm gom nhiều dòng thành 1 điểm (trường hợp tin nhắn Zalo xuống dòng từng mục: Tên / X / Y / Ghi chú)
        let pendingBlock = null;
        const flushPending = () => {
            if (!pendingBlock) return;
            const hasPair = (pendingBlock.x !== null && pendingBlock.y !== null) || (pendingBlock.lat !== null && pendingBlock.lng !== null);
            if (hasPair) {
                let classified = null;
                if (pendingBlock.x !== null && pendingBlock.y !== null) {
                    classified = classifyPair(pendingBlock.x, pendingBlock.y, 'x', 'y');
                } else {
                    classified = classifyPair(pendingBlock.lat, pendingBlock.lng, 'lat', 'lng');
                }
                if (classified) {
                    if (classified.swapped) swappedCount++;
                    points.push({
                        name: pendingBlock.name || `M${points.length + 1}`,
                        system: classified.system,
                        x: classified.system === 'vn2000' ? classified.x : null,
                        y: classified.system === 'vn2000' ? classified.y : null,
                        lat: classified.system === 'wgs84' ? classified.lat : null,
                        lng: classified.system === 'wgs84' ? classified.lng : null,
                        h: pendingBlock.h !== null ? pendingBlock.h : null,
                        note: cleanNoteSnippet(pendingBlock.note),
                        swapped: !!classified.swapped,
                        confidence: 0.94,
                        rawLine: pendingBlock.rawLines.join(' | ')
                    });
                }
            }
            pendingBlock = null;
        };

        // Regex bắt DMS linh hoạt (VD: 10°46'36.8"N, 106° 42' 03,2" E, 10d46m36.8s, 10°46.613')
        const DMS_RE = /(-?\d{1,3})\s*[°ºd]\s*(\d{1,2}(?:[.,]\d+)?)\s*['’′m]?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:["”″s]|''))?\s*([NSEWĐBT])?/gi;
        // Regex bắt cặp gán nhãn trục: X=..., Y=..., Lat:..., Lng:...
        const LABELED_AXIS_RE = /(?:^|[\s,;:|(\[\-])(x|y|b|l|n|e|lat|lng|lon|long|v[ĩi]\s*[đd][ộo]|kinh\s*[đd][ộo]|b[ắa]c|[đd][ôo]ng)\s*(?:\([^)]*\))?\s*[:=]?\s*(-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?)\s*(?:m|mét|met|°|º)?(?=$|[\s,;:|)\]\-])/gi;
        // Regex bắt cao độ H / Z
        const ELEV_RE = /(?:^|[\s,;:|(\[\-])(?:cao\s*[đd][ộo]\s*[hz]?|h|z)\s*[:=]\s*(-?\d+(?:[.,]\d+)?)\s*(?:m|mét|met)?(?=$|[\s,;:|)\]\-])/i;
        // Regex bắt ghi chú rõ ràng
        const EXPLICIT_NOTE_RE = /(?:ghi\s*ch[úu]|m[ôo]\s*t[ảa]|note|v[ịi]\s*tr[íi]|hi[ệe]n\s*tr[ạa]ng)\s*[:=\-]\s*(.+)$/i;

        for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
            const rawLine = lines[lineIdx].trim();
            if (!rawLine || isHeaderLine(rawLine)) continue;

            // Bỏ qua dòng chỉ khai báo KTT/múi/tỷ lệ/ngày tháng toàn cục (không có tọa độ)
            const foldedLine = foldText(rawLine);
            if (/^(ktt|kinh tuyen truc|he toa do|mui|ty le|ti le|du an|cong trinh|ngay)\b/.test(foldedLine) && !/\d{6,}/.test(rawLine.replace(/[.,]/g, '')) && (rawLine.match(/\d+[.,]\d+/g) || []).length < 2) {
                continue;
            }

            // Kiểm tra xem dòng hiện tại có phải dòng ghi chú/tên bổ sung cho block đang chờ không
            if (pendingBlock) {
                const onlyNoteM = rawLine.match(/^(?:ghi\s*ch[úu]|m[ôo]\s*t[ảa]|note|v[ịi]\s*tr[íi]|hi[ệe]n\s*tr[ạa]ng)\s*[:=\-]\s*(.+)$/i);
                if (onlyNoteM) {
                    pendingBlock.note = pendingBlock.note ? `${pendingBlock.note}; ${onlyNoteM[1].trim()}` : onlyNoteM[1].trim();
                    pendingBlock.rawLines.push(rawLine);
                    continue;
                }
            }

            // Bước A: Tách phần Ghi chú rõ ràng (nếu có nhãn "Ghi chú: ...", "Mô tả: ...")
            let workLine = rawLine;
            let explicitNote = '';
            const expNoteMatch = workLine.match(EXPLICIT_NOTE_RE);
            if (expNoteMatch && expNoteMatch.index > 0) {
                explicitNote = expNoteMatch[1].trim();
                workLine = workLine.slice(0, expNoteMatch.index).trim();
            }

            // Bước B: Tách cao độ H / Z (nếu có nhãn rõ)
            let hVal = null;
            const elevMatch = workLine.match(ELEV_RE);
            if (elevMatch) {
                const hv = parseFlexibleNumber(elevMatch[1]);
                if (Number.isFinite(hv) && Math.abs(hv) < 9000) {
                    hVal = hv;
                    workLine = workLine.slice(0, elevMatch.index) + ' ' + workLine.slice(elevMatch.index + elevMatch[0].length);
                }
            }

            // Bước C: Khử nhiễu giữ nguyên độ dài chuỗi (index 1-1 với workLine) để cắt before/after chính xác tuyệt đối
            const maskSpaces = m => ' '.repeat(m.length);
            const maskedLine = workLine
                .replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/g, maskSpaces)
                .replace(/\b1\s*[:/]\s*\d{2,6}\b/g, maskSpaces)
                .replace(/(?:^|\s)(?:\+84|0)[35789]\d{8}\b/g, maskSpaces)
                .replace(/(?:ktt|kinh\s*tuy[eế]n\s*tr[uụ]c)\s*[:=]?\s*\d{3}\s*(?:[°ºd]\s*\d{1,2}['’]?|[.,]\d+)/gi, maskSpaces);

            // Bước D: Thử bắt tọa độ DMS trước (VD: 10°46'36.8"N 106°42'03.2"E)
            const dmsMatches = [];
            let dm;
            DMS_RE.lastIndex = 0;
            while ((dm = DMS_RE.exec(maskedLine)) !== null) {
                // Phải có ký hiệu độ (°/º/d) mới tính là DMS
                const rawToken = dm[0];
                if (!/[°ºd]/i.test(rawToken)) continue;
                const val = parseDmsValue(dm[1], dm[2], dm[3], dm[4]);
                if (Number.isFinite(val)) {
                    dmsMatches.push({ val, start: dm.index, end: dm.index + rawToken.length, raw: rawToken, hemi: (dm[4] || '').toUpperCase() });
                }
            }
            if (dmsMatches.length >= 2) {
                flushPending();
                const d1 = dmsMatches[0], d2 = dmsMatches[1];
                let l1 = '', l2 = '';
                if (d1.hemi === 'N' || d1.hemi === 'S' || d1.hemi === 'B') l1 = 'lat';
                else if (d1.hemi === 'E' || d1.hemi === 'W' || d1.hemi === 'Đ' || d1.hemi === 'T') l1 = 'lng';
                if (d2.hemi === 'N' || d2.hemi === 'S' || d2.hemi === 'B') l2 = 'lat';
                else if (d2.hemi === 'E' || d2.hemi === 'W' || d2.hemi === 'Đ' || d2.hemi === 'T') l2 = 'lng';
                const cls = classifyPair(d1.val, d2.val, l1, l2, 'wgs84');
                if (cls) {
                    if (cls.swapped) swappedCount++;
                    const before = cleanNoteSnippet(workLine.slice(0, d1.start).replace(/(?:lat|lng|lon|b|l|v[ĩi]\s*[đd][ộo]|kinh\s*[đd][ộo])\s*[:=]?\s*$/i, ''));
                    const after = cleanNoteSnippet(workLine.slice(d2.end));
                    const { name, extraNote } = splitNameAndNote(before, after, explicitNote, points.length + 1);
                    points.push({
                        name,
                        system: 'wgs84',
                        x: null,
                        y: null,
                        lat: cls.lat,
                        lng: cls.lng,
                        h: hVal,
                        note: extraNote,
                        swapped: !!cls.swapped,
                        confidence: 0.96,
                        rawLine
                    });
                    continue;
                }
            }

            // Bước E: Thử bắt các giá trị có gán nhãn trục rõ ràng (X=..., Y=..., Lat=..., Lng=...)
            const axisHits = [];
            let am;
            LABELED_AXIS_RE.lastIndex = 0;
            while ((am = LABELED_AXIS_RE.exec(maskedLine)) !== null) {
                const rawLbl = foldText(am[1]).replace(/\s+/g, '');
                const val = parseFlexibleNumber(am[2]);
                if (!Number.isFinite(val)) continue;
                let normLbl = rawLbl;
                if (rawLbl === 'vido') normLbl = 'lat';
                else if (rawLbl === 'kinhdo') normLbl = 'lng';
                axisHits.push({ lbl: normLbl, val, start: am.index, end: am.index + am[0].length });
            }

            if (axisHits.length >= 2) {
                flushPending();
                // Hỗ trợ cả trường hợp nhiều điểm trên cùng 1 dòng có gắn nhãn X/Y lặp lại
                for (let k = 0; k + 1 < axisHits.length; k += 2) {
                    const a1 = axisHits[k], a2 = axisHits[k + 1];
                    const cls = classifyPair(a1.val, a2.val, a1.lbl, a2.lbl);
                    if (!cls) continue;
                    if (cls.swapped) swappedCount++;
                    const segStart = k === 0 ? 0 : axisHits[k - 1].end;
                    const segEnd = (k + 2 < axisHits.length) ? axisHits[k + 2].start : workLine.length;
                    const before = cleanNoteSnippet(workLine.slice(segStart, a1.start));
                    const after = cleanNoteSnippet(workLine.slice(a2.end, segEnd));
                    const { name, extraNote } = splitNameAndNote(before, after, k === 0 ? explicitNote : '', points.length + 1);
                    points.push({
                        name,
                        system: cls.system,
                        x: cls.system === 'vn2000' ? cls.x : null,
                        y: cls.system === 'vn2000' ? cls.y : null,
                        lat: cls.system === 'wgs84' ? cls.lat : null,
                        lng: cls.system === 'wgs84' ? cls.lng : null,
                        h: hVal,
                        note: extraNote,
                        swapped: !!cls.swapped,
                        confidence: 0.97,
                        rawLine
                    });
                }
                continue;
            }

            // Nếu dòng chỉ có 1 trục gán nhãn VÀ không chứa thêm số tọa độ nào khác cùng dòng (vd dòng 1: "X: 1191942.3", dòng 2: "Y: 603797.3") → gom vào pendingBlock
            const restAfterSingleHit = axisHits.length === 1
                ? (maskedLine.slice(0, axisHits[0].start) + ' ' + maskedLine.slice(axisHits[0].end))
                : '';
            const hasAnotherCoordNumOnLine = axisHits.length === 1 && /\d{5,}|\d{1,3}[.,]\d{3,}/.test(restAfterSingleHit);
            if (axisHits.length === 1 && !hasAnotherCoordNumOnLine) {
                const hit = axisHits[0];
                const isX = (hit.lbl === 'x' || hit.lbl === 'n' || hit.lbl === 'bac');
                const isY = (hit.lbl === 'y' || hit.lbl === 'e' || hit.lbl === 'dong');
                const isLat = (hit.lbl === 'lat' || hit.lbl === 'b');
                const isLng = (hit.lbl === 'lng' || hit.lbl === 'lon' || hit.lbl === 'long' || hit.lbl === 'l');
                const needNew = !pendingBlock
                    || (isX && pendingBlock.x !== null)
                    || (isY && pendingBlock.y !== null)
                    || (isLat && pendingBlock.lat !== null)
                    || (isLng && pendingBlock.lng !== null);
                if (needNew) {
                    flushPending();
                    pendingBlock = { name: '', x: null, y: null, lat: null, lng: null, h: hVal, note: explicitNote, rawLines: [] };
                }
                if (isX) pendingBlock.x = hit.val;
                else if (isY) pendingBlock.y = hit.val;
                else if (isLat) pendingBlock.lat = hit.val;
                else if (isLng) pendingBlock.lng = hit.val;
                if (hVal !== null) pendingBlock.h = hVal;
                const beforeHit = cleanNoteSnippet(workLine.slice(0, hit.start));
                const afterHit = cleanNoteSnippet(workLine.slice(hit.end));
                if (!pendingBlock.name && beforeHit) {
                    const parsed = splitNameAndNote(beforeHit, '', '', points.length + 1);
                    if (parsed.hadExplicitName) pendingBlock.name = parsed.name;
                    if (parsed.extraNote) pendingBlock.note = pendingBlock.note ? `${pendingBlock.note}; ${parsed.extraNote}` : parsed.extraNote;
                }
                if (afterHit) pendingBlock.note = pendingBlock.note ? `${pendingBlock.note}; ${afterHit}` : afterHit;
                pendingBlock.rawLines.push(rawLine);
                continue;
            }

            // Kiểm tra dòng chỉ chứa "Tên mốc: M1" / "Điểm 1:" ngay trước cặp X/Y nhiều dòng
            const onlyNameMatch = rawLine.match(/^(?:t[êe]n(?:\s*m[ốo]c|\s*[đd]i[ểe]m)?|m[ốo]c|[đd][ỉi]nh|c[ọo]c|[đd]i[ểe]m)\s*[:=\-]?\s*([^\d\r\n]{0,20}\d*[a-zA-Z0-9_\-.]*)(?:\s*[-–—|]\s*(.+))?$/i);
            if (onlyNameMatch && !/\d{4,}/.test(rawLine)) {
                flushPending();
                pendingBlock = {
                    name: cleanNoteSnippet(onlyNameMatch[1]),
                    x: null, y: null, lat: null, lng: null, h: null,
                    note: cleanNoteSnippet(onlyNameMatch[2] || explicitNote),
                    rawLines: [rawLine]
                };
                continue;
            }

            // Bước F: Dòng dạng bảng (Tab / ; / |) hoặc văn bản tự do không có nhãn X/Y → trích số tọa độ ứng viên
            flushPending();
            const tabularResult = tryParseTabularLine(workLine, explicitNote, hVal, points.length + 1);
            if (tabularResult) {
                if (tabularResult.swapped) swappedCount++;
                points.push(Object.assign(tabularResult, { rawLine }));
                continue;
            }

            // Quét tất cả số ứng viên trong câu tự do (bỏ qua STT nhỏ ở đầu dòng)
            const numRe = /-?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?/g;
            const nums = [];
            let nm;
            while ((nm = numRe.exec(maskedLine)) !== null) {
                const rawTok = nm[0];
                // Tránh dính chữ cái ngay trước số như "M1", "DC02", "P3", "22kV"
                const prevCh = nm.index > 0 ? maskedLine[nm.index - 1] : ' ';
                const nextCh = maskedLine[nm.index + rawTok.length] || ' ';
                if (/[a-zA-ZÀ-ỹ_]/.test(prevCh) || /[a-zA-ZÀ-ỹ]/.test(nextCh)) {
                    // Cho phép hậu tố đơn vị 'm' ngay sau số tọa độ (vd 1191942.3m)
                    if (!((nextCh === 'm' || nextCh === 'M') && !/[a-zA-ZÀ-ỹ]/.test(maskedLine[nm.index + rawTok.length + 1] || ''))) {
                        continue;
                    }
                }
                const val = parseFlexibleNumber(rawTok);
                if (Number.isFinite(val)) {
                    nums.push({ val, raw: rawTok, start: nm.index, end: nm.index + rawTok.length });
                }
            }

            // Tìm cặp tọa độ hợp lệ tốt nhất trong mảng nums (ưu tiên VN-2000 trước, rồi WGS-84)
            let pickedPair = null;
            for (let i = 0; i + 1 < nums.length; i++) {
                const n1 = nums[i], n2 = nums[i + 1];
                const cls = classifyPair(n1.val, n2.val, '', '');
                if (cls) {
                    // Tránh nhận nhầm cặp STT + Vĩ độ (VD: "1  10.7769  106.7009"): nếu n2 & nums[i+2] là cặp đẹp hơn thì bỏ qua i
                    if (i + 2 < nums.length && Number.isInteger(n1.val) && n1.val >= 1 && n1.val <= 500) {
                        const altCls = classifyPair(nums[i + 1].val, nums[i + 2].val, '', '');
                        if (altCls) continue;
                    }
                    pickedPair = { n1, n2, cls, nextIdx: i + 2 };
                    break;
                }
            }

            if (pickedPair) {
                if (pickedPair.cls.swapped) swappedCount++;
                // Kiểm tra số thứ 3 ngay sau cặp tọa độ có phải cao độ H không
                let endPos = pickedPair.n2.end;
                if (hVal === null && pickedPair.nextIdx < nums.length) {
                    const candH = nums[pickedPair.nextIdx];
                    const between = maskedLine.slice(pickedPair.n2.end, candH.start).trim();
                    if (/^[,;\t|]?$/.test(between) && Math.abs(candH.val) < 4500 && !isLikelyWgs84Pair(candH.val, 106)) {
                        hVal = candH.val;
                        endPos = candH.end;
                    }
                }
                const before = cleanNoteSnippet(workLine.slice(0, pickedPair.n1.start));
                const after = cleanNoteSnippet(workLine.slice(endPos));
                const { name, extraNote } = splitNameAndNote(before, after, explicitNote, points.length + 1);
                points.push({
                    name,
                    system: pickedPair.cls.system,
                    x: pickedPair.cls.system === 'vn2000' ? pickedPair.cls.x : null,
                    y: pickedPair.cls.system === 'vn2000' ? pickedPair.cls.y : null,
                    lat: pickedPair.cls.system === 'wgs84' ? pickedPair.cls.lat : null,
                    lng: pickedPair.cls.system === 'wgs84' ? pickedPair.cls.lng : null,
                    h: hVal,
                    note: extraNote,
                    swapped: !!pickedPair.cls.swapped,
                    confidence: 0.90,
                    rawLine
                });
            }
        }
        flushPending();

        const vnCount = points.filter(p => p.system === 'vn2000').length;
        const wgsCount = points.filter(p => p.system === 'wgs84').length;
        const dominantSystem = points.length === 0 ? null : (vnCount > 0 && wgsCount > 0 ? 'mixed' : (vnCount > 0 ? 'vn2000' : 'wgs84'));

        if (swappedCount > 0) {
            warnings.push(`AI đã tự phát hiện và đảo đúng thứ tự trục cho ${swappedCount} điểm bị nhập ngược (Y↔X hoặc Lng↔Lat).`);
        }
        if (meta.detectedKtt !== null) {
            warnings.push(`Phát hiện gợi ý KTT ${meta.detectedKtt}°${meta.detectedProvince ? ' (' + meta.detectedProvince + ')' : ''}${meta.detectedMui ? ', múi ' + meta.detectedMui + '°' : ''}.`);
        }
        if (points.length === 0) {
            warnings.push('Không tìm thấy cặp tọa độ VN-2000 hoặc WGS-84 hợp lệ nào trong văn bản.');
        }

        const noteCount = points.filter(p => p.note).length;
        const sysLabel = dominantSystem === 'vn2000' ? 'VN-2000 (X, Y)' : (dominantSystem === 'wgs84' ? 'WGS-84 (Lat, Lng)' : (dominantSystem === 'mixed' ? 'Hỗn hợp VN-2000 & WGS-84' : 'Không rõ'));
        const summary = points.length > 0
            ? `🧠 AI đã bóc tách ${points.length} mốc • Hệ: ${sysLabel}${noteCount > 0 ? ` • ${noteCount} ghi chú` : ''}${swappedCount > 0 ? ` • Tự đảo trục ${swappedCount} điểm` : ''}`
            : '⚠️ AI chưa tìm thấy cặp tọa độ hợp lệ nào.';

        return {
            ok: points.length > 0,
            points,
            dominantSystem,
            detectedKtt: meta.detectedKtt,
            detectedProvince: meta.detectedProvince,
            detectedMui: meta.detectedMui,
            swappedCount,
            warnings,
            summary
        };
    }

    function splitNameAndNote(beforeStr, afterStr, explicitNote, fallbackIdx) {
        let name = '';
        let hadExplicitName = false;
        let noteParts = [];

        let before = cleanNoteSnippet(beforeStr)
            .replace(/^\d{1,3}\s*[.)\-–—]\s*/, '') // Bỏ STT dạng "1. ", "2) "
            .trim();

        if (before) {
            // Ưu tiên 1: Dạng có tiền tố "Mốc 3 ...", "Đỉnh 1 ...", "Cọc A2 ...", "Điểm A ..."
            const leadPointM = before.match(/^(t[êe]n(?:\s*m[ốo]c|\s*[đd]i[ểe]m)?|m[ốo]c|[đd][ỉi]nh|c[ọo]c|[đd]i[ểe]m)\s*[:=\-]?\s*([A-Za-zÀ-ỹ0-9][A-Za-zÀ-ỹ0-9_\-.]{0,14})(?:\s+(.+))?$/i);
            if (leadPointM) {
                const prefixRaw = leadPointM[1].trim();
                const token = cleanNoteSnippet(leadPointM[2]);
                const rest = cleanNoteSnippet(leadPointM[3] || '');
                const isGenericTen = /^t[êe]n/i.test(prefixRaw);
                if (token) {
                    name = (!isGenericTen && token.length <= 4 && !/^(m|p|dc|kv)/i.test(token))
                        ? `${prefixRaw} ${token}`
                        : token;
                    hadExplicitName = true;
                }
                if (rest) noteParts.push(rest);
            } else if (before.length <= 22 && !/\s{2,}/.test(before)) {
                // Chuỗi ngắn trước tọa độ (VD: "M1", "DC01", "Góc Đông Nam", "Trạm A")
                const parenM = before.match(/^([^\s(]{1,16})\s*\(([^)]+)\)$/);
                if (parenM) {
                    name = cleanNoteSnippet(parenM[1]);
                    noteParts.push(cleanNoteSnippet(parenM[2]));
                    hadExplicitName = true;
                } else {
                    name = before;
                    hadExplicitName = true;
                }
            } else {
                // Câu dài trước tọa độ: thử tách mã mốc ở đầu câu, phần còn lại đưa vào Ghi chú
                const leadCode = before.match(/^([A-Za-zÀ-ỹ]{1,6}[\-_]?\d{1,4}[A-Za-z]?)\s*[:\-–—,]?\s+(.+)$/);
                if (leadCode) {
                    name = cleanNoteSnippet(leadCode[1]);
                    noteParts.push(cleanNoteSnippet(leadCode[2]));
                    hadExplicitName = true;
                } else {
                    noteParts.push(before);
                }
            }
        }

        const cleanAfter = cleanNoteSnippet(afterStr)
            .replace(/^(?:m|mét|met)\b[\s,;:\-–—]*/i, '')
            .trim();
        if (cleanAfter) noteParts.push(cleanAfter);
        if (explicitNote) noteParts.push(cleanNoteSnippet(explicitNote));

        // Loại bỏ phần trùng lặp & dấu câu thừa
        const uniq = [];
        noteParts.forEach(p => {
            const c = cleanNoteSnippet(p);
            if (c && !uniq.includes(c)) uniq.push(c);
        });

        return {
            name: name || `M${fallbackIdx}`,
            hadExplicitName,
            extraNote: uniq.join(' — ')
        };
    }

    function tryParseTabularLine(line, explicitNote, hVal, fallbackIdx) {
        let cols = null;
        if (line.includes('\t')) cols = line.split('\t').map(s => s.trim());
        else if (line.includes('|')) cols = line.split('|').map(s => s.trim()).filter(Boolean);
        else if (line.includes(';')) cols = line.split(';').map(s => s.trim());
        if (!cols || cols.length < 2) return null;

        // Tìm vị trí cặp cột số tọa độ liên tiếp
        let coordStart = -1;
        let cls = null;
        for (let i = 0; i + 1 < cols.length; i++) {
            const v1 = parseFlexibleNumber(cols[i]);
            const v2 = parseFlexibleNumber(cols[i + 1]);
            const c = classifyPair(v1, v2, '', '');
            if (c) {
                // Nếu cột i là STT nhỏ (1..500) và cột i+1, i+2 tạo cặp hợp lệ thì dịch sang phải
                if (i + 2 < cols.length && Number.isInteger(v1) && v1 >= 1 && v1 <= 500) {
                    const cNext = classifyPair(parseFlexibleNumber(cols[i + 1]), parseFlexibleNumber(cols[i + 2]), '', '');
                    if (cNext) continue;
                }
                coordStart = i;
                cls = c;
                break;
            }
        }
        if (coordStart < 0 || !cls) return null;

        // Cột trước coordStart → Tên mốc (bỏ cột STT nếu có 2 cột trước)
        let name = '';
        if (coordStart === 1) {
            const c0 = cleanNoteSnippet(cols[0]);
            name = /^\d+$/.test(c0) ? `M${c0}` : c0;
        } else if (coordStart >= 2) {
            // Thường cột 0 = STT, cột 1 = Tên mốc
            const c1 = cleanNoteSnippet(cols[1]);
            const c0 = cleanNoteSnippet(cols[0]);
            name = c1 || (/^\d+$/.test(c0) ? `M${c0}` : c0);
        }

        // Các cột sau cặp tọa độ → kiểm tra Cao độ H (nếu là số nhỏ) + Ghi chú
        let finalH = hVal;
        const tailNotes = [];
        for (let j = coordStart + 2; j < cols.length; j++) {
            const cell = cleanNoteSnippet(cols[j]);
            if (!cell) continue;
            const num = parseFlexibleNumber(cell);
            if (finalH === null && j === coordStart + 2 && Number.isFinite(num) && Math.abs(num) < 4500 && !/[a-zA-ZÀ-ỹ]/.test(cell)) {
                finalH = num;
            } else {
                tailNotes.push(cell);
            }
        }
        if (explicitNote) tailNotes.push(cleanNoteSnippet(explicitNote));

        return {
            name: name || `M${fallbackIdx}`,
            system: cls.system,
            x: cls.system === 'vn2000' ? cls.x : null,
            y: cls.system === 'vn2000' ? cls.y : null,
            lat: cls.system === 'wgs84' ? cls.lat : null,
            lng: cls.system === 'wgs84' ? cls.lng : null,
            h: finalH,
            note: tailNotes.filter(Boolean).join(' — '),
            swapped: !!cls.swapped,
            confidence: 0.95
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
        extractCoordinates,
        KNOWLEDGE_BASE
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Vn2000MiniAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
