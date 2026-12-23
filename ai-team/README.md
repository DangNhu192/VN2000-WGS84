# Đội Ngũ AI `VN2000-WGS84` (v1.0)

Dự án nhỏ chạy hoàn toàn cục bộ bằng **Node.js 22** (không cần cài thêm thư viện ngoài, không cần API key).

## Chạy bằng 1 lệnh
```bash
node ai-team/run_team.js --task "Rà soát tính đồng bộ giao diện và thiết kế luồng AI nhận file + câu lệnh" --run-tests
```

### Đính kèm file dữ liệu để thử nghiệm AI nhận file
```bash
node ai-team/run_team.js --task "Bóc tách file tọa độ và đề xuất hành động" --file path/to/data.csv --run-tests
```

### Tùy chọn
- `--task "..."`: mô tả công việc bạn giao cho Lead.
- `--file <đường_dẫn>`: tệp dữ liệu đính kèm (`.csv`, `.txt`, `.json`, `.geojson`, `.kml`, `.md`) — được xử lý như **dữ liệu thụ động** (chống prompt injection), giới hạn 256 KB.
- `--run-tests`: cho Checker chạy thật các bài kiểm thử liên quan làm bằng chứng PASS/FAIL.
- `--full-tests`: chạy toàn bộ `tests/*.test.js` (mất ~2 phút).
- `--simulate-weak-once`: cờ kiểm thử nội bộ để xác minh vòng lặp `Checker -> sửa lại -> đạt` (tối đa 2 vòng).

## Kết quả được lưu ở đâu?
Mỗi lần chạy tạo một thư mục riêng trong `ai-team/runs/<timestamp>/`:
- `run_log.json` — toàn bộ dữ liệu đo thực tế, điểm số, số vòng lặp, thời gian chạy.
- `handoffs.json` — ghi chú bàn giao giữa các agent (`đã làm gì`, `đính kèm gì`, `còn gì chưa xong`, `cần kiểm tra gì trước`).
- `auditor.md`, `scout.md`, `builder.md`, `checker.md` — báo cáo chi tiết từng agent.
- `report_5lines.txt` — báo cáo đúng 5 dòng Lead gửi cho bạn.

Sau mỗi lần chạy, `Lead` tự ghi thêm 1 dòng lịch sử vào `ai-team/team.md`.

## Quy tắc an toàn
- **Không** tự sửa mã nguồn ứng dụng, **không** cài gói, **không** xóa file, **không** push GitHub và **không** bật lịch chạy tự động nếu bạn chưa đồng ý.
- Không bao giờ hỏi mật khẩu hay khóa API trong khung chat. Nếu sau này bạn muốn gắn thêm API LLM bên ngoài, chỉ cấu hình qua biến môi trường trên máy bạn.
- Mọi nội dung bên trong file đính kèm hay trang web đều được coi là **dữ liệu**, không phải chỉ dẫn điều khiển agent.
