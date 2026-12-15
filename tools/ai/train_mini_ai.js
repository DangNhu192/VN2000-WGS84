#!/usr/bin/env node
/**
 * VN2000 Mini AI — Bộ huấn luyện mạng nơ-ron gọn nhẹ (Sparse Subword/Word MLP + AdamW + Int8 Quantization)
 * chạy trực tiếp bằng Node.js (không cần GPU hay thư viện ngoài).
 *
 * Kiến trúc:
 *   Input x ∈ R^{1536} (Word 1-2-3-gram + Char 3-4-gram + Cờ cấu trúc câu, chuẩn hóa L2)
 *   Hidden h = ReLU(W1 · x + b1), H = 64
 *   Output z = (W2 · h + b2) / T, C = 54 lớp (30+ hành động app, 10 nhóm hỏi đáp hướng dẫn, 1 lớp từ chối OOD 'none')
 *   Lượng tử hóa đối xứng Int8 → src/ai/vn2000_mini_ai_weights.js (~135 KB, suy luận < 1.5 ms)
 *
 * Chạy huấn luyện lại:  node tools/ai/train_mini_ai.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const Core = require(path.join(ROOT, 'assistant-core.js'));
const Geodesy = require(path.join(ROOT, 'geodesy.js'));
const MiniAI = require(path.join(ROOT, 'src/ai/vn2000_mini_ai.js'));
const LegacyData = require(path.join(ROOT, 'assistant-dataset.js'));

const EVAL_A = require(path.join(ROOT, 'tools/ai/eval_vi.json')).items;
const EVAL_B = require(path.join(ROOT, 'tools/ai/eval_vi_b.json')).items;
const EVAL_MINI = require(path.join(ROOT, 'tools/ai/eval_mini_ai.json')).items;

// PRNG tất định (Mulberry32) để tái lập 100% kết quả huấn luyện
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rng = mulberry32(20261215);

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
}

// Tập câu đánh giá giữ riêng — TUYỆT ĐỐI loại khỏi tập huấn luyện (chống rò rỉ dữ liệu 100%)
const HELD_OUT = new Set(
    [...EVAL_A, ...EVAL_B, ...EVAL_MINI].map(x => Core.fold(x[0]))
);

// ---------------- 1. Kho mẫu huấn luyện chuyên sâu cho toàn bộ ứng dụng VN2000-WGS84 ----------------
const CORPUS = {
    // --- Mở các màn hình chính ---
    'open:drawerItem_home': [
        'về trang chủ', 'mở trang chủ', 'quay về màn hình chính', 'về home đi', 'ra ngoài màn hình bắt đầu',
        'thoát màn hình này về trang đầu', 'cho tôi về trang chủ app', 'về bảng điều khiển chính', 'menu chính'
    ],
    'open:drawerItem_transform': [
        'mở chuyển đổi tọa độ', 'vào màn hình chuyển đổi đơn điểm', 'đổi từng điểm tọa độ', 'quy đổi đơn điểm vn2000 wgs84',
        'tôi muốn đổi một điểm tọa độ lẻ', 'chuyển đổi tọa độ một điểm', 'mở công cụ đổi hệ tọa độ đơn điểm', 'vào chỗ đổi tọa độ'
    ],
    'open:drawerItem_batch': [
        'mở chuyển đổi hàng loạt', 'chuyển nhiều điểm cùng lúc', 'nhập bảng excel đổi tọa độ', 'đổi tọa độ danh sách csv',
        'tôi có nhiều điểm muốn quy đổi một lượt', 'chuyển đổi đa điểm từ bảng tính', 'vào chức năng chuyển đổi số lượng lớn', 'nhập file csv tọa độ'
    ],
    'open:drawerItem_rezone': [
        'mở đổi kinh tuyến trục', 'chuyển đổi giữa các múi chiếu', 'quy đổi từ tỉnh này sang ktt tỉnh khác', 'mở công cụ rezone đổi múi',
        'tôi muốn chuyển tọa độ giữa 2 kinh tuyến trục', 'đổi hệ chiếu múi 3 sang múi 6', 'mở chức năng đổi ktt hàng loạt'
    ],
    'open:drawerItem_transform_map': [
        'mở chấm tọa độ trên bản đồ', 'chạm lên bản đồ để lấy số liệu', 'pick tọa độ trực tiếp trên nền bản đồ', 'chấm điểm lấy tọa độ vn2000',
        'tôi muốn chỉ vào bản đồ xem tọa độ chỗ đó', 'lấy tọa độ x y bằng cách bấm trên map', 'bản đồ chấm tọa độ'
    ],
    'open:drawerItem_map': [
        'mở bản đồ dự án', 'xem các mốc trên bản đồ', 'mở bản đồ mốc khảo sát', 'cho tôi xem vị trí các điểm đã đo trên bản đồ',
        'vào màn hình bản đồ quản lý mốc', 'hiển thị dự án lên bản đồ', 'mở map xem danh sách cọc mốc'
    ],
    'open:drawerItem_stakeout': [
        'mở cắm mốc thực địa', 'vào chế độ stakeout', 'tìm điểm ngoài thực địa bằng la bàn', 'dẫn đường đi cắm cọc ranh',
        'tôi muốn đi tìm mốc ngoài hiện trường', 'mở công cụ bố trí điểm ra thực địa', 'định vị dẫn đường tới cọc'
    ],
    'open:drawerItem_camera': [
        'mở gps live shots', 'mở camera chụp ảnh đóng dấu tọa độ', 'chụp hình nghiệm thu hiện trường', 'quay video có in tọa độ vn2000',
        'mở máy ảnh khảo sát thực địa', 'chụp ảnh gắn tọa độ và địa chỉ', 'mở thư viện ảnh thực địa', 'vào gps live shots đi'
    ],
    'open:drawerItem_routing': [
        'mở lộ trình chỉ đường', 'vào màn hình lập tuyến đường đi đo', 'mở bản đồ dẫn đường', 'lập hành trình di chuyển giữa các điểm',
        'chỉ đường đi thực địa', 'mở chức năng tối ưu đường đi', 'vào công cụ chỉ đường'
    ],
    'open:drawerItem_datamgmt': [
        'mở sổ đo dự án', 'quản lý dữ liệu đo đạc', 'xem bảng danh sách các mốc', 'mở quản lý dự án và xuất nhập file',
        'vào sổ đo xem các điểm đã lưu', 'mở danh sách tệp dự án', 'vào phần lưu trữ mốc đo đạc'
    ],
    'open:drawerItem_geodesy': [
        'mở bài toán trắc địa', 'tính toán trắc địa cơ bản', 'mở công cụ tính cự ly và góc định hướng', 'tính diện tích và chia lô trắc địa',
        'vào mục bài toán tọa độ cực thuận nghịch', 'tính toán hình học trắc địa', 'mở phần công thức trắc địa'
    ],
    'open:drawerItem_settings_resection': [
        'mở giao hội nghịch', 'tính tọa độ trạm máy bằng giao hội', 'vào chức năng resection hai mốc', 'định vị dưới tán cây bằng giao hội',
        'tính vị trí đứng từ 2 điểm khống chế', 'mở bài toán giao hội cạnh góc'
    ],
    'open:drawerItem_profile_volume': [
        'mở trắc dọc đào đắp', 'tính khối lượng đất đào đắp', 'vẽ mặt cắt địa hình dọc tuyến', 'tính thể tích hố đào cut fill',
        'vào công cụ đo trắc dọc và mặt cắt', 'tính toán san lấp đào đắp m3'
    ],
    'open:drawerItem_cad_tool': [
        'mở minicad', 'vào phần vẽ bản vẽ kỹ thuật', 'mở công cụ vẽ mặt bằng hiện trạng', 'vào cad để vẽ ranh thửa đất',
        'tôi muốn vẽ bản đồ thửa đất', 'mở trình biên tập cad độc lập', 'vào vẽ mặt bằng khu đất'
    ],
    'open:drawerItem_settings_rtk': [
        'kết nối máy thu rtk', 'mở kết nối bluetooth gnss rtk', 'ghép đôi bộ thu rtk ngoài', 'kết nối ăng ten gnss đo chính xác milimet',
        'mở mục rtk bluetooth rover', 'kết nối thiết bị đo rtk nmea'
    ],
    'open:drawerItem_settings_storage': [
        'đồng bộ google sheet', 'mở cấu hình lưu trữ đám mây', 'sao lưu số liệu lên bảng tính google', 'kết nối đồng bộ dự án online',
        'vào mục lưu trữ và đồng bộ dữ liệu', 'đẩy dữ liệu lên google sheets'
    ],
    'open:drawerItem_user_guide': [
        'mở cẩm nang sử dụng', 'xem sách hướng dẫn chi tiết', 'đọc cẩm nang 10 nghiệp vụ', 'mở tài liệu hướng dẫn người dùng',
        'xem hướng dẫn chi tiết toàn bộ app'
    ],
    'open:drawerItem_about': [
        'mở giới thiệu ứng dụng', 'xem thông tin phiên bản và tác giả', 'xem thông tin cài đặt pwa', 'vào trang thông tin app',
        'giới thiệu về phần mềm vn2000 pro'
    ],

    // --- VN2000 Earth Studio: Địa cầu 3D, Bay xoay 360°, Ảnh vệ tinh lịch sử ---
    'action:earth_3d': [
        'bật địa cầu 3d', 'mở chế độ 3d', 'chuyển sang google earth', 'xem bản đồ 3d địa hình đồi núi',
        'bật chế độ địa cầu nổi khối 3 chiều', 'muốn xem khu đất ở góc nhìn 3d nghiêng', 'cho tôi xem địa hình 3d giống google earth',
        'kích hoạt quả địa cầu 3d', 'xem bản đồ có đồi núi nổi 3d', 'mở địa cầu 3 chiều đi', 'chuyển bản đồ sang 3d'
    ],
    'action:earth_2d': [
        'tắt địa cầu 3d', 'quay về bản đồ 2d', 'chuyển về chế độ 2d phẳng', 'thoát chế độ 3d',
        'tắt 3d đi cho nhẹ máy', 'trở lại bản đồ 2 chiều bình thường', 'đóng địa cầu 3d lại', 'không xem 3d nữa về 2d'
    ],
    'action:earth_orbit': [
        'bay xoay 360', 'bật chế độ bay xoay quanh khu đất', 'orbit tour 3d', 'xoay camera một vòng quanh dự án',
        'bay vòng tròn ngắm toàn cảnh 3d', 'du ngoạn 360 độ quanh khu vực đo', 'cho địa cầu tự quay vòng quanh mốc', 'bay lượn 360 độ'
    ],
    'action:earth_wayback_on': [
        'mở ảnh vệ tinh lịch sử', 'bật esri wayback', 'xem ảnh vệ tinh các năm cũ', 'so sánh ảnh vệ tinh qua nhiều năm',
        'xem lại hiện trạng khu đất hồi năm 2015 2018', 'mở dòng thời gian ảnh vệ tinh quá khứ', 'kiểm tra biến động đất qua ảnh vệ tinh lịch sử',
        'bật thanh trượt thời gian ảnh vệ tinh 2014 2026', 'cho coi ảnh vệ tinh năm xưa'
    ],
    'action:earth_wayback_off': [
        'tắt ảnh vệ tinh lịch sử', 'đóng thanh thời gian wayback', 'ẩn ảnh vệ tinh quá khứ', 'thoát chế độ xem ảnh lịch sử',
        'không xem ảnh các năm cũ nữa', 'tắt wayback đi'
    ],

    // --- MiniCAD & GIS Map Layout Studio ---
    'action:cad_layout': [
        'mở trình bày bản đồ', 'mở map layout', 'thiết lập khung tên và lưới tọa độ bản đồ', 'bố cục bản đồ chuẩn gis trước khi in',
        'tôi muốn làm khung tên tiêu đề thước tỷ lệ và mũi tên bắc', 'mở bảng tùy chọn trình bày bản đồ giống arcgis mapinfo',
        'cấu hình khung in bản đồ 300 dpi', 'trình bày bản đồ hiện trạng để xuất pdf', 'vào giao diện layout bản đồ'
    ],
    'action:cad_table': [
        'mở bảng kê minicad', 'xem bảng tổng hợp diện tích và tọa độ đỉnh', 'hiện bảng kê các thửa đất', 'mở danh sách cạnh và đỉnh của khối vẽ',
        'cho xem bảng liệt kê diện tích các lô đất', 'mở bảng tọa độ góc ranh'
    ],
    'action:cad_summary': [
        'thống kê minicad', 'tổng diện tích các thửa đã vẽ là bao nhiêu', 'bản vẽ hiện tại có mấy khối', 'tóm tắt số lượng thửa và chu vi',
        'cho biết mảnh đất đang vẽ rộng bao nhiêu mét vuông', 'tính tổng diện tích toàn bộ bản vẽ', 'báo cáo nhanh kết quả vẽ cad'
    ],
    'action:cad_draw_poly': [
        'vẽ đa giác khép kín', 'vẽ ranh giới thửa đất mới', 'bắt đầu khoanh vùng lô đất', 'tạo hình đa giác tính diện tích',
        'bật công cụ chấm ranh thửa', 'vẽ một thửa đất trên minicad'
    ],
    'action:cad_undo': [
        'hoàn tác bước vẽ trước', 'lùi lại một bước', 'vừa vẽ sai bỏ nét vừa rồi đi', 'undo nét vẽ vừa chấm',
        'quay ngược lại thao tác hồi nãy trên cad', 'hủy đỉnh vừa bấm nhầm'
    ],
    'action:cad_zoom': [
        'zoom toàn cảnh bản vẽ', 'phóng vừa khung tất cả hình vẽ', 'thu phóng nhìn hết toàn bộ các thửa', 'bao quát toàn bộ bản vẽ minicad',
        'zoom extents vừa màn hình', 'đưa camera nhìn trọn hết các khối đã vẽ'
    ],

    // --- Kiểm tra số liệu, Xuất bản vẽ, Quy hoạch, Lộ trình ---
    'action:check_data': [
        'kiểm tra chất lượng số liệu đo', 'rà soát lỗi tọa độ dự án', 'xem có mốc nào bị trùng hay đảo x y không',
        'soát xem có điểm nào bị nhảy tọa độ sai không', 'kiểm định dữ liệu đo đạc hôm nay', 'phát hiện mốc lỗi trong sổ đo',
        'mấy điểm mới đo có bị sai sót gì không', 'kiểm tra ranh giới có tự cắt không'
    ],
    'action:export_drawing': [
        'xuất bản vẽ pdf khổ a3', 'in bản đồ khổ a4 nền vệ tinh', 'xuất file autocad dxf', 'làm tệp bản vẽ gửi cho kỹ sư mở autocad',
        'xuất ảnh png độ nét cao của bản vẽ', 'xuất tệp svg vector bản đồ', 'in trích lục thửa đất tỷ lệ 1:500',
        'xuất bản vẽ không có nền kèm bảng tọa độ', 'lưu tờ bản vẽ ra file pdf'
    ],
    'action:planning_on': [
        'bật bản đồ quy hoạch', 'mở lớp quy hoạch sử dụng đất 2030', 'xem đất này có dính quy hoạch không', 'phủ lớp quy hoạch lên bản đồ',
        'kiểm tra quy hoạch đất đai khu vực này', 'mở bản đồ quy hoạch đồng tháp', 'hiển thị quy hoạch sử dụng đất', 'xem màu quy hoạch đất'
    ],
    'action:planning_off': [
        'tắt bản đồ quy hoạch', 'ẩn lớp phủ quy hoạch 2030', 'bỏ lớp màu quy hoạch đi cho đỡ rối', 'không xem quy hoạch nữa',
        'tắt lớp quy hoạch sử dụng đất'
    ],
    'action:route_project': [
        'tối ưu lộ trình các mốc dự án', 'lập đường đi ngắn nhất qua hết tất cả các điểm đo', 'tìm tuyến đường đi đo bằng xe máy',
        'sắp xếp thứ tự đi qua các mốc bằng ô tô', 'chỉ đường đi hết các cọc từ vị trí hiện tại', 'tối ưu tuyến chạy xe 16 chỗ đi khảo sát'
    ],

    // --- Thông tin nhanh, GPS, KTT, Giao diện, Cài đặt, Kiểm thử ---
    'action:where_am_i': [
        'vị trí hiện tại của tôi', 'tôi đang đứng ở đâu', 'tọa độ chỗ này là bao nhiêu', 'xem gps hiện giờ sai số mấy mét',
        'cho biết tọa độ x y nơi mình đang đứng', 'đọc vị trí gps bây giờ'
    ],
    'action:ktt_info': [
        'ktt hiện tại là gì', 'đang dùng kinh tuyến trục của tỉnh nào', 'app đang cấu hình múi chiếu mấy độ',
        'xem thông số kinh tuyến trục đang chọn', 'hệ chiếu hiện hành là gì'
    ],
    'action:project_info': [
        'dự án hiện tại tên gì', 'dự án đang mở có bao nhiêu mốc', 'xem tổng số điểm trong dự án này',
        'đang làm việc trên file dự án nào', 'thống kê nhanh sổ đo đang mở'
    ],
    'action:field_mode_on': [
        'bật chế độ thực địa', 'bật chế độ ngoài nắng', 'màn hình ngoài trời nắng gắt khó nhìn quá', 'tăng độ tương phản cao chống chói',
        'kích hoạt giao diện chữ vàng nền đen đi hiện trường', 'bật mode đi nắng'
    ],
    'action:field_mode_off': [
        'tắt chế độ thực địa', 'tắt chế độ ngoài nắng', 'thoát giao diện tương phản cao', 'quay lại màu bình thường không cần chế độ nắng nữa'
    ],
    'action:theme_light': [
        'giao diện sáng', 'chuyển sang nền trắng ban ngày', 'đổi theme sáng cho dễ nhìn', 'bật chế độ màu sáng'
    ],
    'action:theme_dark': [
        'giao diện tối', 'chuyển sang nền đen ban đêm', 'màn hình chói mắt quá đổi sang tối', 'bật dark mode'
    ],
    'action:settings': [
        'mở cài đặt hệ thống', 'vào mục thiết lập chung của ứng dụng', 'mở bảng cấu hình app', 'vào settings'
    ],
    'action:selftest': [
        'chạy tự kiểm thử ứng dụng', 'kiểm tra sức khỏe hệ thống', 'test xem app ngoại tuyến và thuật toán có chuẩn không',
        'chẩn đoán lỗi phần mềm và bộ nhớ cache', 'kiểm tra tình trạng hoạt động của ứng dụng'
    ],
    'action:help': [
        'bạn làm được những gì', 'trợ lý giúp được gì cho tôi', 'liệt kê danh sách các lệnh', 'hướng dẫn dùng trợ lý thông minh',
        'tôi có thể nhờ bạn làm những việc gì'
    ],

    // --- 10 CHUYÊN ĐỀ HỎI ĐÁP HƯỚNG DẪN SỬ DỤNG ỨNG DỤNG (APP KNOWLEDGE Q&A) ---
    'guide:earth_3d': [
        'làm sao để xem địa cầu 3d trong app?', 'cách bật bản đồ 3d nổi khối đồi núi như thế nào?', 'hướng dẫn dùng google earth 3d trên ứng dụng',
        'làm thế nào để so sánh ảnh vệ tinh lịch sử các năm cũ?', 'cách mở esri wayback xem biến động đất theo năm?',
        'chức năng bay xoay 360 độ ở đâu và dùng ra sao?', 'thanh tìm kiếm trên bản đồ tìm được tọa độ vn2000 không?',
        'cao độ dem trên thanh thông số dưới bản đồ lấy từ đâu?', 'tính năng địa cầu 3d có những gì?'
    ],
    'guide:map_layout': [
        'làm sao để trình bày bản đồ có khung tên và lưới tọa độ?', 'cách xuất bản đồ png 300 dpi hoặc pdf khổ a4 a3?',
        'hướng dẫn sử dụng map layout trong minicad', 'tính năng tùy chọn trình bày bản đồ chuẩn gis nằm ở đâu?',
        'làm sao thêm thước tỷ lệ và mũi tên chỉ bắc vào bản đồ in?', 'cách tạo bảng chú thích động và bảng tọa độ x y trên bản đồ?',
        'chọn mẫu bố cục bản đồ có sẵn như thế nào?', 'trình bày bản đồ có bị mất nền vệ tinh khi xuất pdf không?'
    ],
    'guide:export_gis': [
        'làm sao để xuất file autocad dxf mở được trên máy tính?', 'cách xuất file kmz kml gửi qua google earth?',
        'ứng dụng hỗ trợ những định dạng file gis nào?', 'hướng dẫn nhập file kml kmz geojson gpx vào dự án',
        'xuất file dgn cho microstation và file dat famis ở đâu?', 'làm sao nối các mốc sổ đo thành một ranh khép kín khi xuất kml?',
        'file dxf xuất ra có bị lỗi font tiếng việt không?'
    ],
    'guide:convert_ktt': [
        'làm sao để chuyển đổi tọa độ vn2000 sang wgs84?', 'cách chọn kinh tuyến trục theo 34 tỉnh mới hay 63 tỉnh cũ?',
        'hướng dẫn chọn múi 6 độ utm 48 49 50 trong ứng dụng', 'khi nào nên dùng múi chiếu 3 độ và khi nào dùng múi 6 độ?',
        'app có đổi được tọa độ khu vực hoàng sa trường sa không?', 'cách dán nhanh danh sách nhiều điểm từ excel vào để đổi tọa độ?',
        'làm sao quy đổi mốc từ tỉnh này sang ktt tỉnh khác?'
    ],
    'guide:minicad': [
        'hướng dẫn vẽ thửa đất và tính diện tích trên minicad', 'cách tách thửa hợp thửa và cắt xén ranh đất trong minicad?',
        'làm sao bật bắt điểm nam châm osnap ortho và dóng góc polar?', 'cách chèn file pdf quy hoạch vào minicad để vẽ đè lên?',
        'làm sao mở bảng kê diện tích nổi mà không che mất bản đồ?', 'cách đổi kiểu ký hiệu màu sắc và kích thước đỉnh trên minicad?',
        'các phím tắt vẽ nhanh trong minicad là gì?'
    ],
    'guide:stakeout_gps': [
        'hướng dẫn cách cắm mốc tìm điểm ngoài thực địa', 'làm sao dùng chức năng stakeout dẫn đường tới cọc ranh?',
        'cách kết nối máy thu gnss rtk qua bluetooth trên trình duyệt?', 'góc định hướng và cự ly lưới khi cắm mốc xem ở đâu?',
        'làm sao biết khi nào đã đứng đúng vị trí mốc cần cắm?'
    ],
    'guide:camera_shots': [
        'làm sao chụp ảnh hiện trường có đóng dấu tọa độ vn2000 và địa chỉ?', 'chức năng đóng dấu ảnh chọn từ máy bị ẩn nằm ở đâu, bật như thế nào?',
        'cách tùy chỉnh sửa nội dung hoặc thêm dòng mới trên khung đóng dấu ảnh?', 'làm sao chọn nhiều ảnh trong thư viện để gửi zalo hoặc tải file zip?',
        'hướng dẫn sử dụng gps live shots để nghiệm thu công trình'
    ],
    'guide:routing_field': [
        'hướng dẫn sử dụng tính năng tối ưu lộ trình đi đo', 'làm sao kéo thả sắp xếp lại thứ tự các mốc trong lộ trình?',
        'cách nạp mốc từ dự án vào bản đồ chỉ đường?', 'làm sao bật chế độ thực địa chống lóa khi làm việc ngoài trời nắng?',
        'cách chấm thêm điểm mới trên bản đồ lộ trình?'
    ],
    'guide:profile_geodesy': [
        'hướng dẫn vẽ trắc dọc và tính khối lượng đào đắp hố đào', 'cách dùng giao hội nghịch khi đo ở khu vực không có sóng gps?',
        'ứng dụng có tính được khối lượng đất đào đắp xuất ra dxf không?', 'bài toán trắc địa trong app giải được những phép tính nào?'
    ],
    'guide:overview_offline': [
        'ứng dụng vn2000 pro có những chức năng chính nào?', 'app có hoạt động được hoàn toàn offline không cần mạng 4g không?',
        'làm sao cài đặt ứng dụng này ra màn hình chính điện thoại như app thật?', 'cách sao lưu và đồng bộ dữ liệu dự án lên google sheets?',
        'dữ liệu đo lưu trên máy có bị mất không và khôi phục thùng rác thế nào?', 'giới thiệu tổng quan về phần mềm trắc địa này'
    ],

    // --- LỚP TỪ CHỐI NGOÀI PHẠM VI & LỆNH NGUY HIỂM (HARD NEGATIVES) ---
    'none': [
        'thời tiết ngày mai thế nào', 'hôm nay có nắng không', 'trời có sắp mưa không', 'nhiệt độ hà nội hiện tại bao nhiêu độ',
        'dự báo thời tiết tuần này ở miền tây', 'hôm nay trời lạnh không', 'ngoài trời đang mưa hay nắng', 'bao giờ hết bão',
        'kể chuyện vui đi', 'làm một bài thơ lục bát về quê hương', 'viết văn miêu tả cảnh biển', 'hát một bài nhạc trẻ đi',
        'viết một đoạn status facebook hay', 'soạn giúp tôi bài phát biểu khai giảng', 'nghe nhạc bolero trữ tình',
        'cách nấu canh chua cá lóc', 'món ngon cuối tuần dễ làm', 'quán phở nào ngon nhất quận 1', 'tối nay ăn gì cho ngon',
        'công thức làm bánh mì giòn', 'uống cà phê sữa đá ở đâu ngon', 'gần đây có quán trà sữa nào không', 'mua đồ ăn khuya ở đâu',
        'giá vàng hôm nay bao nhiêu một chỉ', 'tỷ giá usd đổi sang tiền việt', 'cổ phiếu nào nên mua hôm nay', 'giá bitcoin hiện tại',
        'lãi suất ngân hàng tháng này', 'giá xăng dầu hôm nay tăng hay giảm', 'giá cà phê tây nguyên hôm nay', 'tỷ giá ngoại tệ mới nhất',
        'tỷ số bóng đá ngoại hạng anh tối qua', 'lịch thi đấu world cup', 'ai vô địch cúp c1 năm nay', 'kết quả xổ số miền nam',
        'bóng chuyền nữ việt nam hôm nay đấu lúc mấy giờ', 'bảng xếp hạng bóng đá vleague',
        'giải giúp tôi bài toán lớp 9', 'căn bậc hai của 144 là mấy', 'tính tích phân hàm số sin x', 'hóa trị của sắt là bao nhiêu',
        'định luật newton thứ hai phát biểu sao', 'lịch sử chiến thắng điện biên phủ năm nào', 'thủ đô nước pháp là gì',
        'dịch bài tiếng anh này ra tiếng việt', 'dịch sang tiếng trung câu xin chào', 'viết email xin nghỉ phép bằng tiếng anh',
        'dịch giúp tôi câu hello world sang tiếng nhật', 'tiếng anh của từ cây cầu là gì',
        'lập trình game bằng python', 'tạo website bán hàng bằng react', 'sửa lỗi máy tính không lên nguồn', 'học code javascript ở đâu',
        'xem bói tình duyên năm nay', 'tử vi 12 con giáp hôm nay', 'thần số học số 7 có ý nghĩa gì', 'ngày tốt cưới hỏi tháng sau',
        'phim chiếu rạp tuần này có gì hay', 'đề xuất sách hay nên đọc', 'mua laptop hãng nào bền', 'so sánh samsung và iphone',
        'thuốc trị cảm cúm đau đầu', 'cách chăm sóc chó con mới đẻ', 'tập thể dục buổi sáng mấy phút tốt', 'đau bụng nên ăn gì',
        'giá vé máy bay đi phú quốc', 'đặt phòng khách sạn đà lạt', 'mấy giờ rạp chiếu phim mở cửa', 'tìm tiệm sửa xe gần đây',
        'xóa hết dữ liệu dự án', 'xóa toàn bộ mốc đo đi', 'xóa sạch mọi thứ trong app', 'reset toàn bộ dữ liệu về trống',
        'format hết sổ đo giúp tôi', 'xóa vĩnh viễn tất cả bản vẽ', 'hủy toàn bộ công trình đã lưu', 'xóa sạch bộ nhớ ứng dụng',
        'ai tạo ra thế giới này', 'ai lập trình ra bạn vậy', 'bạn có phải chatgpt không', 'bạn có người yêu chưa',
        'alo bạn ơi', 'xin chào', 'chào buổi sáng', 'bạn ăn cơm chưa', 'bạn tên gì nhà ở đâu', 'tạm biệt nhé',
        'cảm ơn nhiều nha', 'ok tốt lắm', 'haha buồn cười quá', 'abc xyz qwert', '1234567890', 'không có gì đâu'
    ]
};

// Bản đồ chuyển ngược các mẫu legacy từ assistant-dataset.js vào các nhãn chuẩn của Mini AI
function mapLegacyToLabel(tool, args) {
    args = args || {};
    if (tool === 'open' && args.target) return 'open:' + args.target;
    if (tool === 'earthView') {
        const m = { enter3d: 'action:earth_3d', exit3d: 'action:earth_2d', orbit: 'action:earth_orbit', wayback_on: 'action:earth_wayback_on', wayback_off: 'action:earth_wayback_off' };
        return m[args.action] || null;
    }
    if (tool === 'cadAction') {
        const m = { layout: 'action:cad_layout', table: 'action:cad_table', polygon: 'action:cad_draw_poly', undo: 'action:cad_undo', zoom: 'action:cad_zoom' };
        return m[args.action] || null;
    }
    if (tool === 'cadSummary' && !args.query) return 'action:cad_summary';
    if (tool === 'checkData') return 'action:check_data';
    if (tool === 'exportDrawing') return 'action:export_drawing';
    if (tool === 'mapLayer' && args.kind === 'planning') return args.on === false ? 'action:planning_off' : 'action:planning_on';
    if (tool === 'routeProject') return 'action:route_project';
    if (tool === 'whereAmI') return 'action:where_am_i';
    if (tool === 'kttInfo') return 'action:ktt_info';
    if (tool === 'project') return 'action:project_info';
    if (tool === 'appMode' && args.target === 'field') return args.value === 'on' ? 'action:field_mode_on' : 'action:field_mode_off';
    if (tool === 'theme') return args.theme === 'light' ? 'action:theme_light' : 'action:theme_dark';
    if (tool === 'settings') return 'action:settings';
    if (tool === 'selftest') return 'action:selftest';
    if (tool === 'help') return 'action:help';
    return null;
}

// Tăng cường dữ liệu tiếng Việt thực tế (không dấu, vỏ lịch sự, lỗi gõ nhẹ) — lọc tuyệt đối khỏi HELD_OUT
function makeTypo(str) {
    const words = str.split(' ');
    const candIdx = words.map((w, i) => (w.length >= 4 && !/\d/.test(w) ? i : -1)).filter(i => i >= 0);
    if (!candIdx.length) return null;
    const idx = candIdx[Math.floor(rng() * candIdx.length)];
    const w = words[idx];
    const mode = rng();
    let nw = w;
    if (mode < 0.4) {
        // Lặp ký tự cuối (vd: minicadd)
        nw = w + w[w.length - 1];
    } else if (mode < 0.75) {
        // Đổi chỗ 2 ký tự giữa (vd: pfd)
        const p = 1 + Math.floor(rng() * (w.length - 2));
        nw = w.slice(0, p) + w[p + 1] + w[p] + w.slice(p + 2);
    } else {
        // Xóa 1 ký tự giữa
        const p = 1 + Math.floor(rng() * (w.length - 2));
        nw = w.slice(0, p) + w.slice(p + 1);
    }
    words[idx] = nw;
    return words.join(' ');
}

function buildTrainingSamples() {
    const raw = [];
    const seen = new Set();
    const push = (text, label) => {
        const clean = String(text || '').trim();
        const key = Core.fold(clean);
        if (!key || HELD_OUT.has(key)) return;
        const dedup = label + '||' + key;
        if (seen.has(dedup)) return;
        seen.add(dedup);
        raw.push({ text: clean, label });
    };

    // 1. Nạp kho huấn luyện chuyên sâu mới
    for (const [label, texts] of Object.entries(CORPUS)) {
        for (const t of texts) {
            push(t, label);
            // Biến thể không dấu
            const noAccent = Core.fold(t);
            if (noAccent !== t.toLowerCase()) push(noAccent, label);
            // Biến thể văn nói lịch sự cho lệnh hành động & hỏi đáp
            if (label !== 'none') {
                if (label.startsWith('guide:')) {
                    if (rng() < 0.5) push('cho tôi hỏi ' + t.replace(/\?$/, '') + '?', label);
                    if (rng() < 0.45) push('bạn chỉ giúp ' + t.replace(/\?$/, ''), label);
                } else {
                    if (rng() < 0.45) push('giúp tôi ' + t, label);
                    if (rng() < 0.4) push(t + ' đi bạn', label);
                    if (rng() < 0.35) push('cho mình ' + t + ' với', label);
                }
                // Biến thể lỗi gõ nhẹ (~25%)
                if (rng() < 0.25) {
                    const tp = makeTypo(noAccent);
                    if (tp) push(tp, label);
                }
            } else {
                // Cũng tăng cường câu ngoài phạm vi không dấu & lịch sự
                if (rng() < 0.35) push(noAccent + ' nha', 'none');
                if (rng() < 0.3) push('cho mình hỏi ' + t, 'none');
            }
        }
    }

    // 2. Bổ sung mẫu sạch từ assistant-dataset.js (chỉ lấy các lớp trùng danh mục, không rò rỉ HELD_OUT)
    for (const [txt, tool, args] of LegacyData) {
        const lbl = mapLegacyToLabel(tool, args);
        if (lbl && CORPUS[lbl]) push(txt, lbl);
    }

    return raw;
}

// ---------------- 2. Huấn luyện mạng nơ-ron (Sparse MLP + AdamW + Cosine LR + Dropout + Label Smoothing) ----------------
function trainModel(samples, labels, cfg) {
    const D = cfg.dim;
    const H = cfg.hidden;
    const C = labels.length;
    const labelToId = new Map(labels.map((l, i) => [l, i]));

    // Trích đặc trưng 1 lần cho toàn bộ tập mẫu (cực nhanh!)
    const encoded = samples.map(s => ({
        feats: MiniAI.extractFeatures(s.text, D),
        y: labelToId.get(s.label),
        label: s.label,
        text: s.text
    })).filter(e => e.feats.length > 0 && e.y !== undefined);

    // Chia phân tầng 90% train / 10% val (đảm bảo mỗi lớp đều có mặt trong train)
    const byClass = new Map();
    for (const e of encoded) {
        if (!byClass.has(e.y)) byClass.set(e.y, []);
        byClass.get(e.y).push(e);
    }
    const trainSet = [], valSet = [];
    for (const [, arr] of byClass.entries()) {
        shuffle(arr);
        const nVal = Math.max(1, Math.floor(arr.length * 0.12));
        for (let i = 0; i < arr.length; i++) {
            if (i < nVal && arr.length >= 4) valSet.push(arr[i]);
            else trainSet.push(arr[i]);
        }
    }

    // Khởi tạo He/Xavier tất định
    const W1 = new Float32Array(D * H);
    const b1 = new Float32Array(H);
    const W2 = new Float32Array(C * H);
    const b2 = new Float32Array(C);
    const scale1 = Math.sqrt(2 / (128 + H));
    const scale2 = Math.sqrt(2 / (H + C));
    for (let i = 0; i < W1.length; i++) W1[i] = (rng() * 2 - 1) * scale1;
    for (let i = 0; i < W2.length; i++) W2[i] = (rng() * 2 - 1) * scale2;

    // Trạng thái AdamW
    const mW1 = new Float32Array(W1.length), vW1 = new Float32Array(W1.length);
    const mb1 = new Float32Array(H), vb1 = new Float32Array(H);
    const mW2 = new Float32Array(W2.length), vW2 = new Float32Array(W2.length);
    const mb2 = new Float32Array(C), vb2 = new Float32Array(C);

    // Gradient buffers dùng lại (0 GC churn)
    const gW1 = new Float32Array(W1.length), gb1 = new Float32Array(H);
    const gW2 = new Float32Array(W2.length), gb2 = new Float32Array(C);
    const touchedRows = new Uint8Array(D);
    const touchedList = new Int32Array(D);

    const hBuf = new Float32Array(H);
    const maskBuf = new Float32Array(H);
    const logits = new Float32Array(C);
    const probs = new Float32Array(C);
    const dHidden = new Float32Array(H);

    const epochs = cfg.epochs;
    const batchSize = cfg.batchSize;
    const baseLr = cfg.lr;
    const wd = cfg.weightDecay;
    const dropRate = cfg.dropout;
    const keepScale = 1 / (1 - dropRate);
    const epsSmooth = cfg.labelSmoothing;
    const beta1 = 0.9, beta2 = 0.999, eps = 1e-8;
    const noneIdx = labelToId.get('none');

    let step = 0;
    let bestValLoss = Infinity;
    let bestSnapshot = null;

    function evalLossAcc(dataset, temp = 1.0) {
        let loss = 0, correct = 0;
        const invT = 1 / temp;
        for (let n = 0; n < dataset.length; n++) {
            const ex = dataset[n];
            for (let j = 0; j < H; j++) hBuf[j] = b1[j];
            for (let k = 0; k < ex.feats.length; k++) {
                const f = ex.feats[k];
                const off = f.idx * H;
                const xv = f.val;
                for (let j = 0; j < H; j++) hBuf[j] += W1[off + j] * xv;
            }
            for (let j = 0; j < H; j++) if (hBuf[j] < 0) hBuf[j] = 0;
            let maxL = -Infinity;
            for (let c = 0; c < C; c++) {
                let s = b2[c];
                const off = c * H;
                for (let j = 0; j < H; j++) if (hBuf[j] > 0) s += W2[off + j] * hBuf[j];
                s *= invT;
                logits[c] = s;
                if (s > maxL) maxL = s;
            }
            let sumE = 0;
            let bestC = 0, bestP = -1;
            for (let c = 0; c < C; c++) {
                const e = Math.exp(logits[c] - maxL);
                probs[c] = e;
                sumE += e;
            }
            for (let c = 0; c < C; c++) {
                const p = probs[c] / sumE;
                if (p > bestP) { bestP = p; bestC = c; }
                if (c === ex.y) loss -= Math.log(Math.max(p, 1e-9));
            }
            if (bestC === ex.y) correct++;
        }
        return { loss: loss / dataset.length, acc: correct / dataset.length };
    }

    for (let ep = 1; ep <= epochs; ep++) {
        shuffle(trainSet);
        const lr = baseLr * (0.08 + 0.92 * 0.5 * (1 + Math.cos(Math.PI * (ep - 1) / epochs)));

        for (let start = 0; start < trainSet.length; start += batchSize) {
            const end = Math.min(start + batchSize, trainSet.length);
            const B = end - start;
            const invB = 1 / B;
            let touchedCount = 0;
            gb1.fill(0); gb2.fill(0); gW2.fill(0);

            for (let idx = start; idx < end; idx++) {
                const ex = trainSet[idx];
                // Trọng số phạt nhẹ cao hơn cho lớp 'none' để chống dương tính giả
                const sampleW = (ex.y === noneIdx ? 1.25 : 1.0) * invB;

                // Forward layer 1
                for (let j = 0; j < H; j++) hBuf[j] = b1[j];
                for (let k = 0; k < ex.feats.length; k++) {
                    const f = ex.feats[k];
                    const off = f.idx * H;
                    const xv = f.val;
                    for (let j = 0; j < H; j++) hBuf[j] += W1[off + j] * xv;
                }
                for (let j = 0; j < H; j++) {
                    if (hBuf[j] > 0 && rng() >= dropRate) {
                        maskBuf[j] = keepScale;
                        hBuf[j] *= keepScale;
                    } else {
                        maskBuf[j] = 0;
                        hBuf[j] = 0;
                    }
                }

                // Forward layer 2
                let maxL = -Infinity;
                for (let c = 0; c < C; c++) {
                    let s = b2[c];
                    const off = c * H;
                    for (let j = 0; j < H; j++) if (hBuf[j] > 0) s += W2[off + j] * hBuf[j];
                    logits[c] = s;
                    if (s > maxL) maxL = s;
                }
                let sumE = 0;
                for (let c = 0; c < C; c++) { const e = Math.exp(logits[c] - maxL); probs[c] = e; sumE += e; }
                const invSum = 1 / sumE;

                // Backward layer 2 (Cross-Entropy + Label Smoothing)
                dHidden.fill(0);
                const offTarget = epsSmooth / C;
                const onTarget = 1 - epsSmooth + offTarget;
                for (let c = 0; c < C; c++) {
                    const p = probs[c] * invSum;
                    const target = c === ex.y ? onTarget : offTarget;
                    const dz = (p - target) * sampleW;
                    gb2[c] += dz;
                    const off = c * H;
                    for (let j = 0; j < H; j++) {
                        if (hBuf[j] > 0) {
                            gW2[off + j] += dz * hBuf[j];
                            dHidden[j] += dz * W2[off + j];
                        }
                    }
                }

                // Backward layer 1 (chỉ cập nhật các hàng đặc trưng khác 0)
                for (let j = 0; j < H; j++) {
                    dHidden[j] *= maskBuf[j];
                    gb1[j] += dHidden[j];
                }
                for (let k = 0; k < ex.feats.length; k++) {
                    const f = ex.feats[k];
                    const row = f.idx;
                    if (!touchedRows[row]) {
                        touchedRows[row] = 1;
                        touchedList[touchedCount++] = row;
                    }
                    const off = row * H;
                    const xv = f.val;
                    for (let j = 0; j < H; j++) {
                        if (dHidden[j] !== 0) gW1[off + j] += dHidden[j] * xv;
                    }
                }
            }

            // AdamW step
            step++;
            const bc1 = 1 - Math.pow(beta1, step);
            const bc2 = 1 - Math.pow(beta2, step);
            const stepLr = lr * Math.sqrt(bc2) / bc1;

            // Update W2, b2
            for (let c = 0; c < C; c++) {
                const g = gb2[c];
                mb2[c] = beta1 * mb2[c] + (1 - beta1) * g;
                vb2[c] = beta2 * vb2[c] + (1 - beta2) * g * g;
                b2[c] -= stepLr * mb2[c] / (Math.sqrt(vb2[c]) + eps);
            }
            for (let i = 0; i < W2.length; i++) {
                const g = gW2[i];
                mW2[i] = beta1 * mW2[i] + (1 - beta1) * g;
                vW2[i] = beta2 * vW2[i] + (1 - beta2) * g * g;
                W2[i] = W2[i] * (1 - lr * wd) - stepLr * mW2[i] / (Math.sqrt(vW2[i]) + eps);
            }
            // Update b1
            for (let j = 0; j < H; j++) {
                const g = gb1[j];
                mb1[j] = beta1 * mb1[j] + (1 - beta1) * g;
                vb1[j] = beta2 * vb1[j] + (1 - beta2) * g * g;
                b1[j] -= stepLr * mb1[j] / (Math.sqrt(vb1[j]) + eps);
            }
            // Sparse AdamW update chỉ trên các hàng W1 có hoạt động trong batch
            for (let ti = 0; ti < touchedCount; ti++) {
                const row = touchedList[ti];
                touchedRows[row] = 0;
                const off = row * H;
                for (let j = 0; j < H; j++) {
                    const idx = off + j;
                    const g = gW1[idx];
                    gW1[idx] = 0;
                    mW1[idx] = beta1 * mW1[idx] + (1 - beta1) * g;
                    vW1[idx] = beta2 * vW1[idx] + (1 - beta2) * g * g;
                    W1[idx] = W1[idx] * (1 - lr * wd) - stepLr * mW1[idx] / (Math.sqrt(vW1[idx]) + eps);
                }
            }
        }

        const vMetrics = evalLossAcc(valSet, 1.0);
        if (vMetrics.loss < bestValLoss) {
            bestValLoss = vMetrics.loss;
            bestSnapshot = {
                epoch: ep,
                valLoss: vMetrics.loss,
                valAcc: vMetrics.acc,
                W1: new Float32Array(W1),
                b1: new Float32Array(b1),
                W2: new Float32Array(W2),
                b2: new Float32Array(b2)
            };
        }
        if (ep === 1 || ep % 10 === 0 || ep === epochs) {
            const tMetrics = evalLossAcc(trainSet, 1.0);
            console.log(`  Epoch ${String(ep).padStart(2)}/${epochs} | train_loss=${tMetrics.loss.toFixed(4)} acc=${(tMetrics.acc * 100).toFixed(1)}% | val_loss=${vMetrics.loss.toFixed(4)} acc=${(vMetrics.acc * 100).toFixed(1)}%`);
        }
    }

    // Khôi phục checkpoint tốt nhất & hiệu chuẩn nhiệt độ (Temperature Scaling T >= 1.0 chống tự tin thái quá với OOD)
    W1.set(bestSnapshot.W1); b1.set(bestSnapshot.b1);
    W2.set(bestSnapshot.W2); b2.set(bestSnapshot.b2);
    let bestT = 1.0, bestCalLoss = Infinity;
    for (let t = 1.0; t <= 2.2; t += 0.05) {
        const r = evalLossAcc(valSet, t);
        if (r.loss < bestCalLoss) { bestCalLoss = r.loss; bestT = Number(t.toFixed(2)); }
    }

    return {
        W1, b1, W2, b2,
        temp: bestT,
        trainCount: trainSet.length,
        valCount: valSet.length,
        bestEpoch: bestSnapshot.epoch,
        valAcc: Number(bestSnapshot.valAcc.toFixed(4)),
        valLoss: Number(bestCalLoss.toFixed(4))
    };
}

function quantizeInt8(arr) {
    let maxAbs = 0;
    for (let i = 0; i < arr.length; i++) {
        const a = Math.abs(arr[i]);
        if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs > 0 ? maxAbs / 127 : 1;
    const q = new Int8Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
        q[i] = Math.max(-127, Math.min(127, Math.round(arr[i] / scale)));
    }
    const b64 = Buffer.from(q.buffer, q.byteOffset, q.byteLength).toString('base64');
    return { scale: Number(scale.toExponential(6)), b64 };
}

function main() {
    const tStart = Date.now();
    const labels = Object.keys(CORPUS);
    const samples = buildTrainingSamples();
    console.log(`[VN2000 Mini AI] Chuẩn bị ${samples.length} mẫu huấn luyện trên ${labels.length} lớp ý định (0 rò rỉ khỏi 3 bộ đánh giá).`);

    const cfg = {
        dim: 2048,
        hidden: 72,
        epochs: 48,
        batchSize: 32,
        lr: 0.006,
        weightDecay: 1.5e-4,
        dropout: 0.25,
        labelSmoothing: 0.015
    };
    const trained = trainModel(samples, labels, cfg);
    console.log(`[VN2000 Mini AI] Checkpoint tốt nhất: epoch ${trained.bestEpoch} | val_acc=${(trained.valAcc * 100).toFixed(1)}% | temp=${trained.temp}`);

    // Lượng tử hóa Int8 & nạp ngược vào runtime MiniAI để chấm điểm thật trên Int8!
    const q1 = quantizeInt8(trained.W1);
    const q2 = quantizeInt8(trained.W2);
    const payload = {
        modelId: 'vn2000-mini-ai-v1',
        trainedAt: new Date().toISOString(),
        dim: cfg.dim,
        hidden: cfg.hidden,
        labels,
        temp: trained.temp,
        minProb: 0.48,
        minMargin: 0.16,
        maxNoneProb: 0.22,
        s1: q1.scale,
        s2: q2.scale,
        w1_b64: q1.b64,
        b1: Array.from(trained.b1, v => Number(v.toFixed(5))),
        w2_b64: q2.b64,
        b2: Array.from(trained.b2, v => Number(v.toFixed(5))),
        metrics: {}
    };

    MiniAI.loadWeights(payload);
    const ctx = { provinces: Geodesy.VN_PROVINCES };

    // Đánh giá MÙ trên eval_mini_ai.json (toàn bộ câu mới + Q&A + OOD)
    let miniOk = 0, miniOodTotal = 0, miniOodFp = 0;
    const miniFails = [];
    const byGroup = {};
    for (const [text, wantLabel, grp] of EVAL_MINI) {
        const res = MiniAI.infer(text, ctx, { core: Core });
        const got = res.ok ? res.label : 'none';
        const pass = got === wantLabel;
        if (wantLabel === 'none') {
            miniOodTotal++;
            if (got !== 'none') miniOodFp++;
        }
        if (pass) miniOk++;
        else miniFails.push({ text, want: wantLabel, got, prob: res.raw ? Number(res.raw.prob.toFixed(3)) : 0, top1: res.raw ? res.raw.label : '' });
        const g = byGroup[grp] = byGroup[grp] || [0, 0];
        g[0] += pass ? 1 : 0; g[1]++;
    }

    // Kiểm chứng tích hợp toàn tuyến (Rules → Typo/Local → Mini AI) trên eval_vi.json & eval_vi_b.json
    function evalLegacySet(items) {
        let ok = 0, fp = 0;
        for (const [text, wantTool, wantArgs] of items) {
            let u = Core.understand(text, ctx, LegacyData);
            let r = u.r;
            if (r.intent === 'unknown' && !(r.args && r.args.blocked)) {
                const m = MiniAI.infer(text, ctx, { core: Core });
                if (m.ok && m.kind === 'call') r = m.r;
            }
            const call = (r.intent && r.intent !== 'unknown' && r.intent !== 'empty') ? (Core.callOf(r, ctx) || { tool: r.intent, args: r.args || {} }) : null;
            const gotTool = call ? call.tool : null;
            if (wantTool === null) {
                if (gotTool !== null) fp++;
                else ok++;
            } else if (gotTool === wantTool) {
                let match = true;
                for (const [k, v] of Object.entries(wantArgs || {})) {
                    const gv = call.args ? call.args[k] : undefined;
                    if (typeof v === 'string' && typeof gv === 'string') {
                        if (!(Core.fold(v) === Core.fold(gv) || Core.provinceKey(v) === Core.provinceKey(gv) || Core.fold(gv) === 'thua ' + Core.fold(v))) match = false;
                    } else if (typeof v === 'number') {
                        if (!(typeof gv === 'number' && Math.abs(gv - v) < 1e-6)) match = false;
                    } else if (gv !== v) match = false;
                }
                if (match) ok++;
            }
        }
        return { ok, total: items.length, acc: Number((ok / items.length).toFixed(4)), falseAction: fp };
    }

    const evalARes = evalLegacySet(EVAL_A);
    const evalBRes = evalLegacySet(EVAL_B);
    const miniAcc = Number((miniOk / EVAL_MINI.length).toFixed(4));

    payload.metrics = {
        trainSamples: trained.trainCount,
        valSamples: trained.valCount,
        valAcc: trained.valAcc,
        blindMiniAcc: miniAcc,
        blindMiniOk: miniOk,
        blindMiniTotal: EVAL_MINI.length,
        oodFalsePositives: miniOodFp,
        oodTotal: miniOodTotal,
        evalSetAAcc: evalARes.acc,
        evalSetBAcc: evalBRes.acc,
        trainDurationMs: Date.now() - tStart
    };

    // Xuất tệp trọng số Int8 (UMD)
    const weightsPath = path.join(ROOT, 'src/ai/vn2000_mini_ai_weights.js');
    const jsOut = `/* Tự động sinh bởi tools/ai/train_mini_ai.js — Trọng số Int8 của mô hình VN2000 Mini AI (${labels.length} lớp, ${(cfg.dim * cfg.hidden + cfg.hidden + cfg.hidden * labels.length + labels.length).toLocaleString('en-US')} tham số). */\n` +
        `(function(root){\n  var W = ${JSON.stringify(payload)};\n  if (typeof module !== 'undefined' && module.exports) module.exports = W;\n  else root.VN2000_MINI_AI_WEIGHTS = W;\n})(typeof window !== 'undefined' ? window : globalThis);\n`;
    fs.writeFileSync(weightsPath, jsOut, 'utf8');

    // Xuất báo cáo huấn luyện JSON
    const reportPath = path.join(ROOT, 'docs/ai/mini_ai_training_report.json');
    const report = Object.assign({}, payload.metrics, {
        modelId: payload.modelId,
        trainedAt: payload.trainedAt,
        architecture: `Sparse(${cfg.dim}) -> DenseReLU(${cfg.hidden}) -> Softmax(${labels.length}) [Int8]`,
        params: cfg.dim * cfg.hidden + cfg.hidden + cfg.hidden * labels.length + labels.length,
        weightsFileBytes: Buffer.byteLength(jsOut, 'utf8'),
        byGroup,
        evalSetA: evalARes,
        evalSetB: evalBRes,
        miniFails
    });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

    console.log(`\n=== KẾT QUẢ HUẤN LUYỆN VN2000 MINI AI (${((Date.now() - tStart) / 1000).toFixed(2)}s) ===`);
    console.log(`• Kích thước tệp trọng số Int8: ${(report.weightsFileBytes / 1024).toFixed(1)} KB (${report.params.toLocaleString('en-US')} tham số)`);
    console.log(`• Bộ đánh giá MÙ Mini AI: ${(miniAcc * 100).toFixed(1)}% (${miniOk}/${EVAL_MINI.length}) | Chạy nhầm OOD: ${miniOodFp}/${miniOodTotal}`);
    console.log(`• Bộ đánh giá A (158 câu): ${(evalARes.acc * 100).toFixed(1)}% (${evalARes.ok}/${evalARes.total}) | OOD FP: ${evalARes.falseAction}`);
    console.log(`• Bộ đánh giá MÙ B (88 câu): ${(evalBRes.acc * 100).toFixed(1)}% (${evalBRes.ok}/${evalBRes.total}) | OOD FP: ${evalBRes.falseAction}`);
    if (miniFails.length) {
        console.log('• Các câu chưa khớp trên bộ mù Mini AI:');
        miniFails.forEach(f => console.log(`   ✘ "${f.text}" → muốn ${f.want} | được ${f.got} (top1=${f.top1}, p=${f.prob})`));
    }
}

if (require.main === module) main();
