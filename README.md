# AE Lab – Chọn linh kiện xe ESP32

Tool nội bộ của CLB Nghiên cứu Khoa học AE (Khoa Giao thông và Năng lượng, UTE). Nhập thông số xe, tool chọn motor, driver, pin, mạch nguồn, cảm biến, kèm giá và link mua ở shop trong nước, rồi xuất luôn project PlatformIO đấu đúng chân.

Link: <!-- TODO: dán link Cloudflare sau khi deploy -->

## Vì sao làm cái này

Năm nào CLB cũng lặp lại một chuyện: thành viên mới muốn làm xe điều khiển nhưng không biết chọn motor bao nhiêu vòng/phút, driver chịu được bao nhiêu ampe, pin mấy cell. Hỏi anh chị thì mỗi người nói một kiểu, lên Shopee thì thông số ghi lung tung. Kết quả là mua sai, cháy driver, hoặc xe không leo nổi cái dốc nhỏ.

Ý tưởng ban đầu là của anh Phát: thay vì mỗi lần lại đi mò, làm một cái tool tính sẵn, sau này đứa nào cũng xài được. Mình nhận làm.

## Tool làm được gì

- Nhập kiểu xe (2 bánh, 4 bánh, RC có servo lái), khối lượng, bánh, tốc độ (km/h), độ dốc (độ), cách điều khiển (Bluetooth / WiFi / ESP-NOW / nRF24) và các chức năng thêm.
- Tính tốc độ bánh, mô-men, dòng, số cell pin, rồi lọc thư viện ra linh kiện đủ yêu cầu. Mỗi hạng mục có vài lựa chọn để đổi, có giá và link shop.
- Gán chân GPIO theo chip ESP được chọn, tránh mấy chân strapping / chân flash.
- Ước tính thời gian chạy pin.
- Xuất project PlatformIO (Arduino cho năm 1–2, ESP-IDF cho năm 3–4) theo đúng danh sách đồ và bảng chân.
- Ô "Đã có" để trừ món CLB có sẵn, nút gửi danh sách cho team qua Zalo.

Thư viện hiện có khoảng 1.750 linh kiện thu thập từ thegioiic, Hshop, icdayroi, dientutuyetnga, Nshop… (giá ngày 24–25/11/2026). Giá được tự cập nhật mỗi sáng thứ Hai bằng GitHub Actions (`scripts/check_prices.py`, không dùng AI; bỏ qua Shopee nên các dòng Shopee giữ giá cũ). Báo cáo mỗi lần chạy nằm ở `price-report.txt`.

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
- Code ESP-IDF chưa hỗ trợ BLE, nRF24, OLED, VL53L0X.
- Code sinh ra mới soát cú pháp, <!-- TODO: cập nhật khi build/nạp thật -->chưa nạp thử hết các tổ hợp.

## Kiểm chứng thực tế

<!-- TODO: phần quan trọng nhất. Lắp 1 xe theo đúng danh sách tool đưa ra, đo rồi điền bảng. -->

| | Tool dự đoán | Đo thực tế | Ghi chú |
|---|---|---|---|
| Tốc độ (km/h) | | | |
| Dòng khi chạy (A) | | | đo bằng INA219 |
| Thời gian chạy pin (phút) | | | |
| Leo dốc tối đa (độ) | | | |

## Cấu trúc

```
index.html    giao diện
engine.js     bộ tính toán + chọn linh kiện
pins.js       gán chân GPIO theo chip
codegen.js    sinh project PlatformIO
data.json     thư viện linh kiện (xuất từ Google Sheet của CLB)
worker.js     Cloudflare Worker: host web, giữ API key cho phần trợ lý AI
ai-instruct.md  hướng dẫn cho trợ lý AI (điền form bằng lời, giải thích, gỡ lỗi)
```

Giá được kiểm tra lại mỗi tuần bằng GitHub Actions.

## Về việc dùng AI

Mình làm project này cùng Claude. Nói rõ phần nào là của ai cho công bằng:

- Mình: ý tưởng sản phẩm cùng anh Phát, chọn hướng (tool chọn đồ + sinh code thay vì để AI viết code từng dòng), quyết định cách tính và hệ số, duyệt thư viện linh kiện, test và phát hiện lỗi, <!-- TODO: phần mình tự viết tay, vd module tính pin / firmware đo dòng --> .
- Claude: viết phần lớn code giao diện và bộ sinh code, thu thập dữ liệu từ các shop theo quy tắc mình đặt ra.

Mọi công thức trong engine mình đều đọc và giải thích được; có chỗ nào thấy sai thì mở issue giúp mình.

## Đóng góp

Thành viên CLB thấy giá sai, link chết, hoặc muốn thêm linh kiện thì nhắn mình hoặc sửa trực tiếp trên sheet thư viện (xin quyền trước).

---
<!-- TODO: tên, năm, liên hệ -->


## Web chạy ở đâu

https://ae-lab.aeclb.workers.dev (Cloudflare Workers, tự deploy mỗi lần push lên `main`).
