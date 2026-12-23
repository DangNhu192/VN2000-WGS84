# Scout Report — Khảo sát UX & Tính liên tục giao diện
- Bộ nhớ team.md đã đọc: **Có**
- Bảo vệ chế độ Thực địa trong `ui-sylva.css`: **Có**
- Hỗ trợ vùng kéo thả file trong `ui-assistant.css`: **Có**
- Tổng nợ nhất quán phát hiện trong 9 màn hình chính: **124** emoji ký tự + **64** thuộc tính `color/background` inline.

## Top màn hình còn thiếu đồng bộ (từ nặng đến nhẹ)
- `#screen-about`: 5 thẻ · 24 emoji · 34 inline màu/nền
- `#screen-camera`: 5 thẻ · 35 emoji · 5 inline màu/nền
- `#screen-routing`: 0 thẻ · 31 emoji · 0 inline màu/nền
- `#screen-stakeout`: 3 thẻ · 17 emoji · 11 inline màu/nền
- `#screen-datamgmt`: 3 thẻ · 11 emoji · 10 inline màu/nền

## Đề xuất ưu tiên P0 / P1 / P2
- **P2 — Hoàn tất P0+P1 AI nhận file (.csv/.txt/.geojson/.kml/.kmz/.gpx/.wkt/.xlsx/ảnh OCR + thanh tiến trình)**
  - Lý do: Toàn bộ định dạng bảng, GIS nén KMZ, Excel và ảnh OCR đã tích hợp; bước kế tiếp là thêm nút Hoàn tác lần lưu cuối.
  - Luồng UX: Chọn/kéo thả file → thanh tiến trình #aiFileProgress → chip tên file + số điểm bóc tách → AI hỏi xác nhận trước khi lưu → thực thi an toàn.
  - File liên quan: assistant.js, ui-assistant.css, src/ai/vn2000_mini_ai.js, src/core/gis_io.js, assistant-core.js
- **P1 — Dọn dần emoji hệ điều hành (124) & inline màu cứng (64) trên các màn hình phụ**
  - Lý do: Màn hình nặng nhất hiện là screen-about (24 emoji, 34 inline màu/nền) và screen-camera (35 emoji, 5 inline màu/nền).
  - Luồng UX: Áp dụng cùng bộ token --sy-glass / --sy-primary / SVG mảnh từ v2.8.74–v2.8.76 sang các màn hình còn lại để liền mạch 100%.
  - File liên quan: index.html (#screen-about), index.html (#screen-camera), index.html (#screen-routing), index.html (#screen-stakeout), ui-sylva.css
- **P2 — Thêm nút "Hoàn tác lần lưu cuối" & thống kê tuần trong ai-team**
  - Lý do: Giúp người dùng yên tâm khi để AI hỗ trợ thao tác sổ đo và theo dõi tiến bộ của đội agent hàng tuần.
  - Luồng UX: Thẻ kết quả AI kèm nút mở nhanh & hoàn tác 1 chạm.
  - File liên quan: assistant.js, ai-team/run_team.js
