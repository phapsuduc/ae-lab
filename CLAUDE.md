# AE Lab — ghi chú bàn giao cho Claude Code

Tool nội bộ CLB Nghiên cứu Khoa học AE (UTE): chọn linh kiện xe ESP32 từ ~1.769 món, bảng đấu chân, sinh project PlatformIO (Arduino / ESP-IDF), trợ lý AI (Gemini qua Cloudflare Worker).
Live: https://ae-lab.aeclb.workers.dev · Repo: phapsuduc/ae-lab (private). Người dùng: Võ Minh Đức. Trả lời bằng tiếng Việt.

## Cấu trúc
- `public/index.html` khung và CSS; `app.js` giao diện + preset; `form.js` kiểm giá trị từ link/AI (CSP cấm script viết thẳng trong HTML). `engine.js` chọn linh kiện + tính tải. `pins.js` gán chân theo chip/driver. `codegen.js` sinh project + README + tay cầm ESP-NOW. `data.json` thư viện (mảng `{k, items}`).
- `src/worker.js` + `wrangler.toml`: chỉ route `/ask` (Gemini). Secret `GEMINI_API_KEY` nằm trên Cloudflare, không có trong repo.
- `scripts/check_prices.py` + `.github/workflows/price-check.yml`: bot kiểm giá thứ Hai, commit lên `main` dưới tên `ae-lab-bot`.
- `new-motors/*.json`: dữ liệu thô theo shop. `price-report.txt`: báo cáo giá.
- `tests/`: `sh tests/run-all.sh` (fuzz engine 4000 ca + sinh code 200 tổ hợp). CHỈ kiểm sinh code, KHÔNG phải build.

## Quy ước phải nhớ
- Push lên `main` = Cloudflare Workers Builds tự deploy (~3–5 phút). Bot cũng commit lên main, nên luôn `git pull --rebase` trước khi push.
- Độ dốc: ô web nhập **độ**; `readInp()` đổi sang **%** (`tan·100`) trước khi vào engine. Gọi `selectParts` trực tiếp thì truyền %.
- `st` của item: `ok` / `out` (engine bỏ hẳn) / `old`, `chk`, `fail` (còn chọn được nhưng xếp sau, +80.000đ, có cảnh báo). `kgEst:true` = mô-men ước tính, phải nói rõ trong `gc`.
- Sửa `data.json`: không bịa số; ghi URL nguồn vào `gc`; giữ nguyên id/p/pd/st/u; JSON hợp lệ. Số lượng item hiện 1769. Sửa tay xong chạy `node scripts/export_data.js --pin` (xem README, mục "Xuất data.json từ Sheet").
- `generateProject({cfg, bom, pins, style, padChip})`. Cảnh báo driver ở `driverWarn()` dùng chung Arduino/ESP-IDF. Tay cầm ESP-NOW chọn chip độc lập (`padChip`); ESP8266 không làm tay cầm (1 ADC) → mặc định C3.
- An toàn H-bridge đã rà (BTS7960 EN thấp = thả trôi, TB6612 STBY sau khi IN thấp, L298N phải tháo jumper ENA/ENB...). Đừng đổi thứ tự init motor khi chưa hiểu lý do.
- Commit kết thúc bằng 2 dòng `Co-Authored-By` + `Claude-Session` theo hướng dẫn của phiên.

## Việc nên làm tiếp (theo thứ tự)
1. **Build thật bằng PlatformIO** (chưa từng làm; phiên cloud bị proxy chặn registry). Sinh ~5–10 project tiêu biểu (ESP32+Arduino, ESP32+ESP-IDF, ESP8266+RF, S2+WiFi, C3, S3+tay cầm C3) rồi `pio run`. Lỗi lộ ra là lỗi thật. Đã kiểm bằng stub: ESP-IDF sạch; Arduino từng có lỗi ESP8266+RF `SPI.begin` và S2+BLE (đã sửa, chưa build thật).
2. **Thử khung AI thật** (`/ask`). Gemini trả 503 mọi lần thử trước nên chưa thấy lần thành công; model `gemini-3.1-flash-lite` chưa xác nhận chạy.
3. Kiểm giao diện live sau các sửa gần đây (ô "Chip tay cầm" ở Bước 3, preset reset vmotor/ngân sách), console 0 lỗi, mobile không tràn ngang.
4. Bổ sung mô-men cho ~40 motor và vài servo còn thiếu (trang shop thường chỉ ghi trong ảnh; cần datasheet hãng).
5. (Xong 27/11) Đức quyết bỏ toàn bộ món Shopee.

## Xuất từ Sheet
- `scripts/export_data.js` + `scripts/sheet-snapshot/` + `scripts/export-overrides.json` dựng lại `data.json` từ Sheet "Thư viện linh kiện" (artifact Claude Sheets, chỉ đọc). `--check` phải khớp trước khi commit data. `check_prices.py` chỉ cập nhật trường giá, không ghi về Sheet.

## Việc chỉ Đức làm được
- WAF rate limit cho `/ask` trên Cloudflare; quota Google AI Studio.
- Viết phần "Giới thiệu CLB" và 4 chỗ `<!-- TODO (anh Đức tự điền) -->` trong README.
- Thử khung AI trên Android Chrome.

## Hạn chế đã biết
- ESP-IDF đã có BLE (NimBLE), nRF24, OLED SSD1306, VL53L0X từ 1a25286: 26/27 tổ hợp `pio run` đạt ngày 27/11; chưa nạp mạch thật. Tổ hợp S3 4WD + BLE + dò line + encoder + HC-SR04 bị internal compiler error trong esp_lcd_panel_rgb.c của ESP-IDF (không phải code sinh ra), chưa rõ nguyên nhân.
- Chip hết GPIO → pin gán -1, build vẫn qua nhưng xe không chạy đúng. `engine.js` đã gán thử bằng `pins.js` và bỏ chip thiếu chân; nếu không chip nào đủ (vd S3 4WD + dò line + encoder + HC-SR04) thì cảnh báo ⚠ "thiếu chân GPIO" ở đầu danh sách. Còn lại: engine chỉ thử với lựa chọn đầu của driver/cảm biến (đổi tay hoặc tự đổi cho vừa ngân sách thì xem cảnh báo dưới bảng chân); `pins.js` tính theo chip, chưa theo board (bản Mini/CAM có thể không đưa ra đủ chân, chưa kiểm).
- Comment "Firebase" ở `app.js` là sót cũ, không có code Firebase.
