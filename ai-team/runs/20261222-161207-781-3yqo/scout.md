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
- **P1 — Mở rộng AI nhận file sang .xlsx/.kmz/ảnh OCR & thanh tiến trình**
  - Lý do: Luồng P0 (.csv/.txt/.json/.geojson/.kml/.gpx/.wkt + kéo thả + xác nhận lưu) đã hoạt động; bước kế tiếp là hỗ trợ Excel/KMZ/ảnh.
  - Luồng UX: Chọn/kéo thả file → chip tên file + số điểm bóc tách → người dùng gõ/nói lệnh → AI hỏi xác nhận trước khi lưu → thực thi an toàn.
  - File liên quan: assistant.js, ui-assistant.css, src/ai/vn2000_mini_ai.js, src/core/gis_io.js, assistant-core.js
- **P1 — Dọn dần emoji hệ điều hành (257) & inline màu cứng (203) trên các màn hình phụ**
  - Lý do: Màn hình nặng nhất hiện là screen-transform (107 emoji, 84 inline màu/nền) và screen-profile (26 emoji, 55 inline màu/nền).
  - Luồng UX: Áp dụng cùng bộ token --sy-glass / --sy-primary / SVG mảnh từ v2.8.74 sang Transform, Profile, About, Camera, Routing để liền mạch 100%.
  - File liên quan: index.html (#screen-transform), index.html (#screen-profile), index.html (#screen-about), index.html (#screen-camera), ui-sylva.css
- **P2 — Thêm nút "Hoàn tác lần lưu cuối" & thống kê tuần trong ai-team**
  - Lý do: Giúp người dùng yên tâm khi để AI hỗ trợ thao tác sổ đo và theo dõi tiến bộ của đội agent hàng tuần.
  - Luồng UX: Thẻ kết quả AI kèm nút mở nhanh & hoàn tác 1 chạm.
  - File liên quan: assistant.js, ai-team/run_team.js
