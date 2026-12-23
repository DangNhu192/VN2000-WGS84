# team.md — Bộ Nhớ Chung Đội Ngũ AI `VN2000-WGS84`

> Mọi agent PHẢI đọc file này trước khi bắt đầu làm việc. `Lead` cập nhật phần lịch sử & bài học sau mỗi lần chạy.

## 1. Mục tiêu của chủ sản phẩm
- **Vai trò chủ sản phẩm**: Chủ sản phẩm kiêm người dùng thực tế của ứng dụng `VN2000-WGS84` Pro PWA.
- **Nhiệm vụ ưu tiên tháng này**: Nâng cấp tính năng và giao diện đồng bộ, liên tục trên **toàn bộ** phân hệ của app.
- **Thước đo thành công**:
  1. Người dùng cảm thấy dễ sử dụng, dịu mắt, thống nhất giữa các màn hình.
  2. Tích hợp **AI nhận file và câu lệnh** để thực hiện trực tiếp các yêu cầu liên quan đến chức năng của app.
  3. Giữ nguyên cô lập giao diện (`AGENTS.md §2`) và chế độ Thực địa (`body.field-mode`).
  4. Chạy liên tục theo yêu cầu (on-demand), báo cáo gọn đúng 5 dòng.

## 2. Đội ngũ 5 Agent
- **Lead** — Điều phối, giao tiếp duy nhất với chủ sản phẩm, cập nhật `team.md`, báo cáo 5 dòng.
- **Auditor** — Quét kỹ thuật chỉ đọc (phiên bản, cô lập UI, khả năng AI nhận file/lệnh, CSS). Chạy song song với Scout.
- **Scout** — Quét trải nghiệm người dùng, tính liên tục giữa các màn hình & đặc tả luồng AI thân thiện. Chạy song song với Auditor.
- **Builder** — Tổng hợp bản thiết kế triển khai tối giản, tái sử dụng module có sẵn + kế hoạch test.
- **Checker** — Thẩm định độc lập, chấm `1–5` từng agent theo `done_means`, tối đa 2 vòng sửa, chỉ cho qua `>= 4/5`.

## 3. Quyết định kiến trúc đã chốt
- `2026-12-22`: Chọn **BUILD MODE** (`ai-team/` thuần Node.js 22, 0 gói npm thêm) để chạy thật bằng 1 lệnh, lưu log mỗi lần chạy trong `ai-team/runs/`.
- `2026-12-22`: Tách rõ **bước quét/lập kế hoạch an toàn** (chạy tự động ngay) và **bước sửa code / push GitHub / bật lịch** (luôn hỏi trước).
- `2026-12-22`: Không bật lịch chạy tự động cho đến khi chủ sản phẩm duyệt rõ ngày/giờ.

## 4. Bài học tích lũy
- Khi người dùng phàn nàn giao diện chưa thân thiện, lỗi thật thường nằm ở: emoji hệ điều hành mờ, "nút cầu vồng" cạnh nhau, chữ hoa lạnh lẽo và cắt chữ ở cột hẹp — phải kiểm tra ảnh thật Desktop + Mobile, không chỉ đếm test PASS.
- Đã hoàn tất P0 trong `v2.8.75`: `#aiPanel` có `#aiDataFile` (nhận `.csv/.txt/.tsv/.json/.geojson/.kml/.gpx/.wkt`), chip xem trước `#aiFileChip`, kéo thả thật `.ai-drop-overlay` / `.ai-panel.ai-drop-active`, guard chống prompt injection, xác nhận trước khi lưu Sổ đo và chuẩn hóa CSV dấu chấm thập phân trước khi gọi `Vn2000MiniAI.extractCoordinates()`.
- Bài học từ v1 → v2: regex `/drop|dragover/i` của Scout v1 từng bắt nhầm `backdrop` trong `ui-assistant.css`; đã sửa bằng `detectRealDropZone(css, js)` và đối chiếu chéo `Scout ⇄ Auditor` ở Checker v2. Đồng thời `makeRunId()` cần thêm mili-giây + hậu tố ngẫu nhiên để tránh va chạm khi test nội bộ gọi `runTeam()` cùng giây với lần chạy bên ngoài.
- Đã hoàn tất P1 trong `v2.8.76` (`F-029`): mở rộng `#aiPanel` nhận `.kmz` (phát hiện & sửa lỗi `fileIntake` cũ bỏ sót `f.rings` / `crs: 'projected'` của `GisIO`), `.xlsx/.xls` (phát hiện & sửa `extractPointsFromWorkbook` thiếu header không dấu `ten diem/ten moc/ten dinh` khiến cột `X` bị dùng làm tên mốc), ảnh OCR (`Tesseract.js` + `appOcr` + `#aiFileProgress` + nút `Mở bảng sửa OCR` + guard `navigator.onLine`). Dọn sạch `#screen-transform` & `#screen-profile` xuống `0` emoji & `0` màu/nền inline (nợ toàn app giảm từ `257`→`124` emoji, `203`→`64` inline color/bg).
- Đã hoàn tất đợt 2 P1 trong `v2.8.77` (`F-030`): dọn sạch 6 màn hình (`#screen-stakeout`, `#screen-camera`, `#screen-datamgmt`, `#screen-geodesy`, `#screen-about`, `#screen-routing`) xuống `0` emoji & `0` màu/nền inline (**8/9 màn hình sạch**), thêm SVG Lucide cho `#screen-routing` & `#screen-camera`. Kiểm tra ảnh thật bắt được `.install-device-card` cứng nền tối trong Light Mode và `.abt-logo` phóng lớn trong `body.field-mode` → đã sửa triệt để. **Phát hiện quan trọng cho Scout v3**: regex non-greedy `<section id="...">[\s\S]*?</section>` cắt sớm ở thẻ con lồng nhau trong `#screen-menu` (bỏ sót `69` emoji & `28` inline màu/nền ở dòng 260–974); cần nâng cấp sang hàm đếm độ sâu `<section>` cân bằng ở lần tới.
- Đã hoàn tất **9/9 màn hình** & **Scout v3** trong `v2.8.78` (`F-031`): dọn nốt `#screen-menu` (`69`→`0` emoji, gồm `⭐`; `28`→`0` inline màu/nền), thêm `extractBalancedSection()` đếm độ sâu `<section>` cân bằng vào cả `runScout()` và `runAuditor()` (`agents.json` `3.0.0`), khóa hồi quy bằng test 4 trong `tests/ai_team_runner.test.js` và test 5 (9/9) trong `tests/ai_file_intake.test.js`.
- Đã hoàn tất **P2** trong `v2.8.79` (`F-032`): `#aiPanel` có nút & lệnh chat **`Hoàn tác lần lưu cuối`** (`captureSaveSnapshot` bất biến, batch save chụp 1 snapshot trước vòng lặp) và Menu chức năng đã liên thông đủ 4 mục bị tách rời (`drawerItem_export`, `drawerItem_map_layout`, `drawerItem_ai`, `drawerItem_settings_all` → 25 mục), thêm phụ đề **Bước 1→4** và gỡ hết emoji sót trong `app-shell.js`.

## 5. Lịch sử chạy (tự động cập nhật bởi Lead)
| Run ID | Phiên bản app | Nhiệm vụ | Điểm Checker TB | Trạng thái | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| `20261222-152843` | v2.8.74 | Rà soát tính đồng bộ toàn bộ giao diện và thiết kế luồng AI nhận  | 5/5 | PASS | Phát hiện thiếu ô file dữ liệu #aiPanel |
| `20261222-161207-781-3yqo` | v2.8.75 | Xác minh P0 AI nhận file + câu lệnh và đối chiếu Scout/Checker v2 | 5/5 | PASS | Đã có ô file AI |
| `20261222-231716-275-a751` | v2.8.76 | Xác minh P1 AI .xlsx/.kmz/OCR và dọn sạch emoji + inline màu #scr | 5/5 | PASS | Đã có ô file AI |
| `20261222-235353-328-5ni9` | v2.8.77 | Nghiệm thu v2.8.77 (F-030) P1 dọn emoji & inline màu trên 6 màn h | 5/5 | PASS | Đã có ô file AI |
| `20261223-013739-757-mi56` | v2.8.78 | Nghiệm thu v2.8.78 (F-031): dọn sạch #screen-menu (9/9 màn hình)  | 5/5 | PASS | Đã có ô file AI |
| `20261223-024047-357-9eat` | v2.8.79 | Nghiệm thu v2.8.79 (F-032): P2 Hoàn tác lần lưu cuối #aiPanel & t | 5/5 | PASS | Đã có ô file AI |
