# Scout Report — Khảo sát UX & Tính liên tục giao diện
- Bộ nhớ team.md đã đọc: **Có**
- Bảo vệ chế độ Thực địa trong `ui-sylva.css`: **Có**
- Hỗ trợ vùng kéo thả file trong `ui-assistant.css`: **Có**
- Tổng nợ nhất quán phát hiện trong 9 màn hình chính: **257** emoji ký tự + **203** thuộc tính `color/background` inline.

## Top màn hình còn thiếu đồng bộ (từ nặng đến nhẹ)
- `#screen-transform`: 10 thẻ · 107 emoji · 84 inline màu/nền
- `#screen-profile`: 1 thẻ · 26 emoji · 55 inline màu/nền
- `#screen-about`: 5 thẻ · 24 emoji · 34 inline màu/nền
- `#screen-camera`: 5 thẻ · 35 emoji · 5 inline màu/nền
- `#screen-routing`: 0 thẻ · 31 emoji · 0 inline màu/nền

## Đề xuất ưu tiên P0 / P1 / P2
- **P0 — Gắn nút đính kèm / kéo thả file dữ liệu + xem trước vào #aiPanel**
  - Lý do: Hiện #aiPanel chỉ nạp được model .gguf; người dùng cần gửi thẳng CSV/TXT/JSON/GeoJSON/KML/KMZ/ảnh rồi ra lệnh tiếng Việt ("chuyển sang VN-2000", "đưa lên bản đồ", "xuất DXF", "lưu dự án").
  - Luồng UX: Chọn/kéo thả file → chip tên file + số điểm bóc tách → người dùng gõ/nói lệnh → AI tóm tắt dự định (hỏi xác nhận nếu ghi đè/xóa) → thực thi qua AssistantCore.
  - File liên quan: assistant.js, ui-assistant.css, src/ai/vn2000_mini_ai.js, src/core/gis_io.js, assistant-core.js
- **P1 — Dọn dần emoji hệ điều hành (257) & inline màu cứng (203) trên các màn hình phụ**
  - Lý do: Màn hình nặng nhất hiện là screen-transform (107 emoji, 84 inline màu/nền) và screen-profile (26 emoji, 55 inline màu/nền).
  - Luồng UX: Áp dụng cùng bộ token --sy-glass / --sy-primary / SVG mảnh từ v2.8.74 sang Camera, Geodesy, About, Settings và các modal còn lại để tạo cảm giác liền mạch 100%.
  - File liên quan: index.html (#screen-transform), index.html (#screen-profile), index.html (#screen-about), index.html (#screen-camera), ui-sylva.css
- **P2 — Thêm thanh tiến trình & nút "Hoàn tác / Mở nhanh kết quả" ngay trong phản hồi AI**
  - Lý do: Khi AI xử lý file và thực thi lệnh xong, người dùng cần 1 chạm để nhảy đúng màn kết quả hoặc xem cảnh báo sai KTT/múi chiếu.
  - Luồng UX: Thẻ kết quả AI gọn: số dòng đọc được · số dòng lỗi · 2 nút hành động ("Xem kết quả", "Lưu vào sổ đo").
  - File liên quan: assistant.js, ui-assistant.css
