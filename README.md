# AE Lab – Chọn linh kiện xe ESP32

Tool nội bộ của CLB Nghiên cứu Khoa học AE (Khoa Giao thông và Năng lượng, UTE). Nhập thông số xe, tool chọn motor, driver, pin, mạch nguồn, cảm biến, kèm giá và link mua ở shop trong nước, rồi xuất luôn project PlatformIO đấu đúng chân.

Link: https://ae-lab.aeclb.workers.dev

## Vì sao làm cái này

Năm nào CLB cũng lặp lại một chuyện: thành viên mới muốn làm xe điều khiển nhưng không biết chọn motor bao nhiêu vòng/phút, driver chịu được bao nhiêu ampe, pin mấy cell. Hỏi anh chị thì mỗi người nói một kiểu, lên Shopee thì thông số ghi lung tung. Kết quả là mua sai, cháy driver, hoặc xe không leo nổi cái dốc nhỏ.

Ý tưởng ban đầu là của anh Phát: thay vì mỗi lần lại đi mò, làm một cái tool tính sẵn, sau này đứa nào cũng xài được. Mình nhận làm.

## Tool làm được gì

- Nhập kiểu xe (2 bánh vi sai, 4 bánh vi sai, RC có servo lái + 1 motor kéo), khối lượng, đường kính bánh, tốc độ (km/h), độ dốc (độ), điện áp motor ưu tiên, ngân sách, cách điều khiển (Bluetooth / WiFi / ESP-NOW / RF nRF24) và chức năng thêm (dò line, tránh vật cản, IMU, encoder, màn hình, đo pin/dòng, CAN bus). Có sẵn 3 preset: xe dò line, xe RC, xe 4WD địa hình.
- Chọn linh kiện theo tải: tính tốc độ bánh, lực kéo, mô-men, dòng, số cell pin, rồi lọc thư viện ra motor, driver, pin, mạch sạc/BMS, mạch nguồn, cảm biến, module truyền thông, màn hình, ESP đủ yêu cầu. Mỗi hạng mục có vài phương án để đổi, kèm giá, link shop và cảnh báo (vd L298 sụt áp, chân 5V với ESP 3,3V, giá chưa kiểm chứng).
- Bảng chân (`pins.js`): gán GPIO theo chip ESP được chọn (ESP32, S3, C3, C6, S2, ESP8266), tránh chân strapping / chân flash, kèm ghi chú đấu dây. Hết chân thì báo thẳng.
- Sinh project PlatformIO (`codegen.js`): Arduino (core 3.x, cho năm 1–2) hoặc ESP-IDF 5.x (năm 3–4), đúng danh sách đồ và bảng chân; kèm firmware tay cầm ESP-NOW (ESP32-C3 SuperMini) và README trong project.
- An toàn trong code sinh ra: TB6612 bật STBY sau khi chân IN đã ở mức thấp; BTS7960 nối R_EN+L_EN vào 1 chân GPIO, khởi động ở mức thấp (thả trôi), dừng thì hạ EN (không để EN cao + PWM 0 gây phanh gấp); giới hạn duty PWM khi pin đầy cao hơn áp motor; failsafe: mất lệnh quá 0,5 s thì xe tự dừng; cảnh báo điện trở kéo xuống cho chân PWM/IN/STBY/EN và tháo jumper ENA/ENB của L298N.
- Ước tính thời gian chạy pin; ô "Đã có" để trừ món CLB có sẵn; copy danh sách / link cấu hình để gửi team qua Zalo.
- Trợ lý AI (Gemini, gọi qua Worker `/ask`): điền form bằng lời, giải thích kết quả, gỡ lỗi. Chỉ là phần phụ, tool vẫn chạy khi trợ lý lỗi.

Thư viện hiện có khoảng 1.770 linh kiện (Motor, ESP, Driver, Nguồn, Sạc & BMS, Cảm biến, Truyền thông, Pin, Màn hình) thu thập từ thegioiic, Hshop, icdayroi, dientutuyetnga, Nshop, Shopee… (giá ngày 24–25/11/2026). Giá được tự cập nhật mỗi sáng thứ Hai bằng GitHub Actions (`scripts/check_prices.py`, không dùng AI; bỏ qua Shopee nên các dòng Shopee giữ giá cũ). Báo cáo mỗi lần chạy nằm ở `price-report.txt`.

## Cách tính (tóm tắt)

Phần này mình muốn ghi rõ vì đây là chỗ dễ sai nhất.

- Tốc độ bánh: `n = v / (π·D) × 60`, nhân dư 1,3.
- Lực kéo: `F = m·g·(Crr·cosθ + sinθ) + m·a`, lấy Crr ≈ 0,05 (bánh cao su trên sàn), a ≈ 1 m/s².
- Mô-men mỗi motor: `T = F·r / số motor × 1,5` (hệ số an toàn).
- Motor phải đạt mô-men liên tục ở trên, và 60% mô-men kẹt phải lớn hơn mô-men đỉnh lúc tăng tốc.
- Driver: dòng liên tục mỗi kênh ≥ 1,5 × dòng chạy, dòng đỉnh theo datasheet IC ≥ dòng kẹt motor, chịu được điện áp pin đầy.
- Pin: số cell = làm tròn(V motor / 3,7). Nếu pin đầy cao hơn áp motor thì code tự giới hạn duty PWM.

Đây là ước tính để chọn đồ, không thay được đo thực tế (xem phần bên dưới).

## Những chỗ còn yếu (biết mà chưa sửa xong)

- Rất nhiều motor giá rẻ không có số mô-men. Ban đầu tool cho mấy motor này lọt qua bộ lọc, có lúc còn xếp lên đầu. Đã sửa: motor chưa có số luôn đứng sau, và nếu không có motor nào đủ khỏe thì tool báo thẳng thay vì gợi ý bừa.
- Xe RC tốc độ cao (~11 km/h, bánh 85 mm) gần như không có motor phù hợp trong mấy shop quen. Motor 370/520 ở trên 1000 vòng/phút chỉ còn 0,1–0,4 kg·cm. Đang bổ sung motor 775/555 có hộp số.
- ESP-IDF đã có BLE (NimBLE; ESP32 thường cũng dùng BLE, không phải Bluetooth Classic như bản Arduino), nRF24, OLED SSD1306 và VL53L0X bằng driver viết gọn trong `codegen.js`. 26/27 tổ hợp thử (ESP32, S3, C3, C6, S2) `pio run` đạt với espressif32 6.13.0; tổ hợp S3 4WD + BLE + dò line + encoder + HC-SR04 chưa đạt vì trình biên dịch bị lỗi nội bộ trong file `esp_lcd` của chính ESP-IDF. Các driver này chưa nạp lên mạch thật.
- C3 + TB6612 + nRF24 không đủ chân (thiếu CE): build qua nhưng RF không chạy; dùng driver 2 chân mỗi motor (vd A4950) hoặc chip nhiều chân hơn.
- Code Arduino và tay cầm ESP-NOW mới soát cú pháp trong đợt này; chưa nạp thử tổ hợp nào lên mạch. <!-- TODO (anh Đức tự điền): cập nhật khi build/nạp thật -->

## Kiểm chứng thực tế

<!-- TODO (anh Đức tự điền): phần quan trọng nhất. Lắp 1 xe theo đúng danh sách tool đưa ra, đo rồi điền bảng. -->

| | Tool dự đoán | Đo thực tế | Ghi chú |
|---|---|---|---|
| Tốc độ (km/h) | | | |
| Dòng khi chạy (A) | | | đo bằng INA219 |
| Thời gian chạy pin (phút) | | | |
| Leo dốc tối đa (độ) | | | |

## Cấu trúc

```
public/                 phần web (Cloudflare Workers Static Assets)
  index.html            khung trang và CSS
  app.js                giao diện + preset (intro-head.js, intro.js: màn chào)
  form.js               kiểm giá trị từ link chia sẻ và trợ lý AI
  engine.js             bộ tính toán + chọn linh kiện (selectParts)
  pins.js               gán chân GPIO theo chip
  codegen.js            sinh project PlatformIO (Arduino / ESP-IDF)
  data.json             thư viện linh kiện (1 dòng, bot giá ghi đè)
  _headers, logo.jpg
src/worker.js           Worker: chỉ xử lý POST /ask, giữ API key Gemini
src/ai-instruct.md      hướng dẫn cho trợ lý AI (đóng gói vào Worker, không public)
wrangler.toml           cấu hình Worker, biến môi trường, thư mục public
scripts/check_prices.py bot kiểm tra giá (chỉ dùng thư viện chuẩn của Python)
scripts/export_data.js  xuất data.json từ bản chụp Sheet (chỉ cần Node)
scripts/export-overrides.json  món loại không xuất + trường sửa tay trên web
scripts/sheet-snapshot/ bản chụp thô 9 tab của Sheet "Thư viện linh kiện"
.github/workflows/price-check.yml  chạy bot mỗi thứ Hai 07:00 (giờ VN)
new-motors/             file JSON motor thu thập theo từng shop (dữ liệu trung gian, web không đọc)
price-report.txt        báo cáo lần kiểm giá gần nhất
deploy.ps1              script deploy lần đầu trên Windows
```

## Deploy

Web chạy ở https://ae-lab.aeclb.workers.dev trên Cloudflare Workers (`wrangler.toml`: Worker `src/worker.js`, file tĩnh trong `public/`, chỉ đường `/ask` đi qua Worker). Khi repo được nối với Cloudflare Workers qua tích hợp GitHub (Workers Builds), mỗi lần push lên `main` Cloudflare tự build và deploy. Bot giá commit lên `main` mỗi thứ Hai khi có giá đổi, nên cũng kéo theo một lần deploy. Nếu chưa nối GitHub thì deploy tay bằng `npx wrangler deploy`.

Lần đầu có thể chạy `deploy.ps1` (Windows PowerShell): tạo repo GitHub private, đăng nhập Cloudflare, đặt secret Gemini rồi deploy. Script dừng khi một bước lỗi; nếu nó sửa `ALLOWED_ORIGIN` trong `wrangler.toml` thì bạn tự xem lại, commit và push.

## Thiết lập

Biến cấu hình của Worker (xem `wrangler.toml`, `src/worker.js`):

| Tên | Loại | Ý nghĩa |
|---|---|---|
| `GEMINI_API_KEY` | secret | Key lấy ở https://aistudio.google.com/apikey. Không ghi vào file. Đặt: `npx wrangler secret put GEMINI_API_KEY` (hoặc trong Cloudflare: Settings → Variables and Secrets) |
| `GEMINI_MODEL` | biến, đang là `gemini-3.1-flash-lite` | Tên model Gemini; đổi model chỉ cần sửa biến này |
| `ALLOWED_ORIGIN` | biến | Địa chỉ web, hiện `https://ae-lab.aeclb.workers.dev`. Worker từ chối `/ask` nếu `Origin` không khớp hoặc biến bị thiếu |
| `DAILY_LIMIT` | biến, mặc định 40 | Số câu hỏi tối đa mỗi IP mỗi ngày |

Chạy local:

1. `npm i -g wrangler` hoặc dùng `npx wrangler`.
2. Tạo file `.dev.vars` ở thư mục gốc (đã nằm trong `.gitignore`):
   ```
   GEMINI_API_KEY=...
   ALLOWED_ORIGIN=http://localhost:8787
   ```
3. `npx wrangler dev`, mở http://localhost:8787. Phần chọn linh kiện không cần key; chỉ trợ lý AI cần.

Chạy kiểm tra giá thủ công: trên GitHub vào Actions → "Kiem tra gia hang tuan" → Run workflow (`workflow_dispatch`), hoặc chạy local `python scripts/check_prices.py` từ thư mục gốc repo (ghi đè `public/data.json` và `price-report.txt`).

## Thêm / sửa linh kiện

Sửa trên Sheet rồi xuất lại (mục "Xuất data.json từ Sheet"), hoặc sửa tay `public/data.json` rồi chạy `node scripts/export_data.js --pin`. File là mảng các nhóm `{"k": "Motor", "items": [...]}`. Tên nhóm hiện có: Motor, ESP, Driver, Nguồn, Sạc & BMS, Cảm biến, Truyền thông, Pin, Màn hình. Trường chung của mỗi linh kiện:

| Trường | Ý nghĩa |
|---|---|
| `id` | Mã duy nhất, vd `MOT-001` |
| `n` | Tên hiển thị |
| `shop` | Tên shop |
| `p` | Giá (đồng) |
| `u` | Link sản phẩm (bot giá đọc giá từ link này) |
| `pd` | Ngày giá được cập nhật (YYYY-MM-DD) |
| `st` | Trạng thái giá/tồn kho (xem dưới) |
| `note`, `gc` | Ghi chú; ghi chú về nguồn thông số (vd mô-men lấy ở đâu) |

Mỗi nhóm có thêm trường riêng, vd Motor: `v`, `rpm`, `kg` (mô-men định mức, kg·cm), `kgStall`, `enc`, `servo`; ESP: `chip`, `gpio`, `wifi`, `bt`, `espnow`; Driver: `ic`, `ch`, `ich`, `vmax`, `ctl`; Pin: `cell`, `mah`, `c`, `chem`. Cách nhanh nhất: copy một dòng cùng nhóm rồi sửa. File nằm trên 1 dòng nên khi sửa tay cần pull trước, kẻo xung đột với bot giá.

Quy ước `st`:

- `ok`: bot vừa đọc được giá, còn hàng.
- `out`: bot thấy hết hàng. Engine bỏ hẳn các dòng `out`.
- `old`: giá chưa được bot kiểm (Shopee và shop khác). Vẫn được chọn nhưng xếp sau (cộng thêm 80.000đ khi xếp hạng) và có cảnh báo.
- `chk`: giá mới lệch quá nhiều so với giá cũ (ngoài 0,4–2,5 lần) nên bot không tự cập nhật; cần người xem lại. Xếp sau và có cảnh báo như `old`.
- `fail`: bot không đọc được giá (link chết, đổi giao diện). Xếp sau và có cảnh báo như `old`.

Kiểm tra bằng node (không cần cài gì), chạy ở thư mục gốc repo:

```
node -e "const D={};require('./public/data.json').forEach(g=>D[g.k]=g.items);
const r=require('./public/engine.js').selectParts(D,{type:'diff2',mass:2,wheel:65,speed:5,slope:0,link:'Bluetooth',addons:[]});
console.log(r.warnings, r.slots.map(s=>s.label+': '+(s.opts[0]&&s.opts[0].n)), r.total)"
```

`type` là `diff2` / `diff4` / `rc`; `link` là `Bluetooth` / `WiFi` / `ESP-NOW` / `RF`; `addons` gồm `line`, `obstacle`, `imu`, `encoder`, `display`, `power`, `can`. Kết quả trả về `calc`, `slots`, `warnings`, `formulas`, `total`. Tương tự, `pins.js` và `codegen.js` đều `require` được trong node.

## Xuất data.json từ Sheet

Sheet "Thư viện linh kiện" là thư viện gốc; `public/data.json` là bản web đọc. Chạy ở thư mục gốc repo (Node, không cần cài thêm gì; đã chạy trên Node 26):

```
git pull --rebase                      # lấy giá mới nhất của bot trước
node scripts/export_data.js            # ghi public/data.json
node scripts/export_data.js --check    # không ghi; exit 1 nếu data.json khác bản xuất
node scripts/export_data.js --pin      # ghim sửa tay trong data.json vào export-overrides.json
```

Đọc báo cáo in ra trước khi commit, nhất là các mục có dấu ⚠ (trường món cũ sẽ đổi, món sẽ bị bỏ, ghi đè hết hiệu lực), rồi chạy `sh tests/run-all.sh`.

Mỗi trường lấy theo thứ tự ưu tiên:

1. `p`, `pd`, `st` của món đã có trên web: giữ của `data.json` cũ (bot giá quản; Sheet không được bot ghi về). Món mới lấy giá Sheet, `st: "old"`, chờ bot kiểm lần sau.
2. `export-overrides.json` → `fields`: `{"sheet": giá trị suy ra từ Sheet, "web": giá trị muốn giữ}` (thiếu khóa = không có trường đó). Chỉ áp khi Sheet vẫn cho ra đúng giá trị `sheet`; nếu ô Sheet đã đổi thì lấy Sheet và báo "ghi đè hết hiệu lực". Muốn nhận giá trị Sheet cho một trường thì xóa mục của nó.
3. Quy tắc đổi cột ở bảng dưới.

`export-overrides.json` → `exclude` liệt kê món không đưa lên web: link chết (404) hoặc trùng link với món khác. Hết hàng thì **không** loại: bot ghi `st: "out"` và engine tự bỏ. Dòng có `danh_gia_project` khác `Giữ` cũng bị loại.

Sửa tay `data.json` thì chạy `--pin` ngay sau đó, **trước khi** cập nhật bản chụp Sheet (ghim sau khi đổi bản chụp sẽ giữ nhầm giá trị cũ đè lên Sheet mới).

### Cập nhật bản chụp Sheet

Script không tự tải Sheet. Nhờ Claude đọc 9 tab bằng connector Claude Docs (`readCells`, chỉ đọc) và ghi vào `scripts/sheet-snapshot/*.json`, dạng `{"revision", "sheet", "range", "rows": {"1": [tên cột], "2": [...]}}`, giữ nguyên giá trị ô như connector trả về. Tên file: `motor`, `esp`, `driver`, `nguon`, `sac-bms`, `cam-bien`, `truyen-thong`, `pin`, `man-hinh`.

### Cột Sheet → trường

Chung: `id`→`id`, `ten_model`→`n`, `shop`→`shop`, `gia_vnd`→`p`, `link`→`u`, `ly_do`→`note`, `ghi_chu`→`gc`. Ô chữ trống thành `""`, ô số trống thành `null`.

| Tab | Cột → trường |
|---|---|
| Motor | `kieu`→`kind`; `dien_ap_dinh_muc_V`→`v`, `vmin`; `toc_do_khong_tai_rpm`→`rpm`; `momen_kg.cm (servo: theo tên)`→`kg`; `dong_khong_tai_A`→`i0`; `dong_ket_A`→`istall`; `co_encoder`→`enc`; `duong_kinh_truc_mm`→`shaft`; `nguon_thong_so`→`ds`; suy ra `kgEst`, `servo`, `r360`, `kgStall` |
| ESP | `chip`→`chip`; `dang`→`form`; `wifi`; `ble/bt_classic`→`bt`; `esp_now`→`espnow`; `so_gpio`→`gpio`; `cong_usb`→`usb`; `psram_MB`→`psram` |
| Driver | `loai_driver`→`kind`; `ic`; `so_kenh`→`ch`; `dong_moi_kenh_A` (trống thì `dong_dinh_A (theo tên SP)`)→`ich`; `dien_ap_motor_V`→`vmin`, `vmax`; `dien_ap_logic_V`→`logic`; `dieu_khien`→`ctl` |
| Nguồn | `kieu`→`kind`; `ic`; `vin_min_V`→`vin_min`; `vin_max_V`→`vin_max`; `vout`; `dong_max_A`→`a` |
| Sạc & BMS | `loai_mach`→`kind`; `ic`; `cau_hinh`→`s`; `dong_A`→`a`; `cong_vao`→`in` |
| Cảm biến | `loai_cam_bien`→`kind`; `ic`; `giao_tiep`→`bus`; `dien_ap_V`→`vcc`; `tam_do`→`range` |
| Truyền thông | `loai_module`→`kind`; `ic`; `giao_tiep`→`bus`; `dien_ap_V`→`vcc`; `tam_xa`→`range` |
| Pin | `hoa_hoc`→`chem`; `kieu_cell`→`cell`; `cau_hinh`→`s`; `dien_ap_V`→`v`; `dung_luong_mAh`→`mah`; `dong_xa (C/A)`→`c`, `ia`; `jack`; `bms_kem_theo`→`bms` |
| Màn hình | `loai_man_hinh`→`kind`; `ic`; `kich_thuoc_inch`→`inch`; `do_phan_giai`→`res`; `giao_tiep`→`bus` |

Quy tắc tách chữ:

| Trường | Quy tắc | Ví dụ |
|---|---|---|
| `kgStall` | số sau chữ "Kẹt" (cho phép `≤`, `~`) trong `ghi_chu`, trừ dòng nguồn Datasheet | "Kẹt 27 kg·cm" → 27; "Kẹt ≤15 kg·cm?" → 15 |
| `kg`, `kgEst` | nguồn Datasheet, ô mô-men trống mà có "Kẹt X": `kg` = X/4, `kgEst` = true | "Kẹt 0.8 kg·cm" → 0.2 |
| `kgUnsure` | motor (không phải servo) có số mô-men mà ghi chú nước đôi: "Kẹt ≤X kg·cm?", "không rõ định mức hay tối đa" hoặc "hỏi shop". Engine coi là chưa xác nhận: yếu thì vẫn loại, đủ thì xếp sau mọi motor khác, tên có "(mô-men chưa chắc)". Hỏi được shop rồi thì sửa `ghi_chu` trên Sheet và xuất lại | "Kẹt ≤3.7 kg·cm? …" → true |
| Motor `v`, `vmin` | ô là dải: lấy hai đầu; ô là một số: `vmin` lấy từ dải "a–bV" trong ghi chú nếu b = số đó | "3–6" → 3, 6; 12 + "6–12V" → 6, 12 |
| `rpm` | ô trống thì đọc "…RPM" trong tên (trừ servo) | |
| `ds`, `enc` | `nguon_thong_so` bắt đầu bằng "Datasheet"; `co_encoder` = "Có" | |
| `servo`, `r360` | kiểu Servo hoặc tên có chữ "servo"; servo và có "360" | |
| Driver `ich` | số đứng đầu chuỗi | "1.5 (đỉnh 2)" → 1.5 |
| Driver `vmin`, `vmax` | dải ở đầu chuỗi, không phải dải thì trống | "2–9.6" → 2, 9.6; "≤50" → trống |
| `s` | số đầu tiên đứng trước chữ S | "1S" → 1; "2–6S" → 6 |
| Pin `c`, `ia` | "12C": `c` = 12, `ia` = c × mAh / 1000; "10A": `ia` = 10 | "12C", 2500mAh → 30 A |
| BMS `a` | số đứng đầu; ghi công suất (W) thì trống | "≤1A" → 1; "100W" → trống |

## Bảo mật

- `/ask` giới hạn theo IP: 20 lần gọi mỗi phút và `DAILY_LIMIT` (40) lần mỗi ngày, sang ngày mới lúc 00:00 UTC. Số đếm nằm trong Durable Object `AskCounter` (mỗi IP một object; IPv6 tính theo dải /64). Ngoài ra có trần chung cho cả web: `GLOBAL_DAILY_LIMIT` (500) câu mỗi ngày. Người dùng chung một mạng (cùng IPv4 hoặc cùng /64) dùng chung giới hạn theo IP; thấy chật thì tăng `DAILY_LIMIT` trong `wrangler.toml` hoặc `PER_MINUTE` trong `src/worker.js`.
- Giới hạn theo IP không chặn được người gọi từ nhiều IP. Gói Free của Durable Objects có hạn mức mỗi ngày; vượt hạn mức thì trợ lý AI báo lỗi và không gọi Gemini.
- WAF Rate limiting rules gắn theo tên miền (zone) của mình; muốn dùng thì cần gắn tên miền riêng thay cho `*.workers.dev`.
- Nên đặt quota / giới hạn chi tiêu cho key trong Google AI Studio, phòng khi bị lạm dụng.
- `GEMINI_API_KEY` chỉ nằm trong secret của Cloudflare và `.dev.vars` (đã ignore), không commit. `ALLOWED_ORIGIN` chỉ chặn trình duyệt web khác gọi `/ask`, không thay được rate limit.

## Về việc dùng AI

Mình làm project này cùng Claude. Nói rõ phần nào là của ai cho công bằng:

- Mình: ý tưởng sản phẩm cùng anh Phát, chọn hướng (tool chọn đồ + sinh code thay vì để AI viết code từng dòng), quyết định cách tính và hệ số, duyệt thư viện linh kiện, test và phát hiện lỗi, <!-- TODO (anh Đức tự điền): phần mình tự viết tay, vd module tính pin / firmware đo dòng -->
- Claude: viết phần lớn code giao diện và bộ sinh code, thu thập dữ liệu từ các shop theo quy tắc mình đặt ra.

Mọi công thức trong engine mình đều đọc và giải thích được; có chỗ nào thấy sai thì mở issue giúp mình.

## Đóng góp

Thành viên CLB thấy giá sai, link chết, hoặc muốn thêm linh kiện thì nhắn mình hoặc sửa trực tiếp trên sheet thư viện (xin quyền trước).

---
<!-- TODO (anh Đức tự điền): tên, năm, liên hệ -->
