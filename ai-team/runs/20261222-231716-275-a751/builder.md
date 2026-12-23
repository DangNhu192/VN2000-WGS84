# Builder Blueprint — Kế hoạch triển khai v1 (Chế độ an toàn, chưa sửa mã app)
- Nhiệm vụ: **Xác minh P1 AI .xlsx/.kmz/OCR và dọn sạch emoji + inline màu #screen-transform & #screen-profile**
- Handoff đã đọc: **Auditor → Builder** & **Scout → Builder**
- Trạng thái vòng: Bản dựng đầu tiên (Loop 0)

## Các bước triển khai đề xuất (tối giản, tái sử dụng module có sẵn)
1. **Thêm nút đính kèm file dữ liệu (#aiDataFile) & chip xem trước trong #aiPanel**
   - File: `assistant.js`, `ui-assistant.css`
   - Tái sử dụng: Tái sử dụng pattern input file an toàn hiện có + toast lỗi tiếng Việt + đọc UTF-8 giới hạn kích thước.
   - Chi tiết: Hỗ trợ .csv, .txt, .json, .geojson, .kml (sau đó mở rộng .kmz/.xlsx/.pdf). Hiển thị chip tên file + nút bỏ chọn ngay trên ô nhập câu lệnh.
2. **Kết nối file đính kèm → Bộ bóc tách ngoại tuyến → Lệnh AssistantCore**
   - File: `assistant.js`, `assistant-core.js`, `src/ai/vn2000_mini_ai.js`, `src/core/gis_io.js`
   - Tái sử dụng: extractCoordinates()=true, GisIO.read()=true, ImportPreview=true.
   - Chi tiết: Luồng: đọc file như dữ liệu thụ động → phát hiện GIS (GisIO) hoặc văn bản/bảng (Vn2000MiniAI.extractCoordinates) → kết hợp câu lệnh người dùng → hiện thẻ xác nhận trước khi lưu/ghi đè/xóa.
3. **Đồng bộ hóa giao diện trên 3 màn nặng nhất (#screen-about, #screen-camera, #screen-routing)**
   - File: `index.html`, `ui-sylva.css`, `ui-polish.css`
   - Tái sử dụng: Bộ token --sy-glass / --sy-primary / .btn-sm dịu mắt từ v2.8.74.
   - Chi tiết: Thay dần emoji tiêu đề và màu nền cứng bằng token CSS + icon SVG mảnh, giữ nguyên :not(.field-mode) cho mọi quy tắc trong ui-sylva.css.
4. **Kiểm thử hồi quy & Xin duyệt chủ sản phẩm trước khi sửa mã nguồn / đẩy GitHub**
   - File: `tests/ai_file_intake.test.js`, `tests/ui_overhaul_2026.test.js`, `sw.js`, `feature_list.json`
   - Tái sử dụng: Bộ node --test + Playwright 18 kịch bản Sáng/Tối/Thực địa.
   - Chi tiết: Không tự push GitHub hay nâng sw.js cho đến khi chủ sản phẩm duyệt rõ.

## Ranh giới an toàn (ASK ME FIRST)
- Chưa tự chỉnh sửa `index.html` / `assistant.js` / `ui-sylva.css` / `sw.js` trong lần chạy v1.
- Chưa chạy `git push`, chưa cài gói npm mới, chưa bật lịch tự động.
