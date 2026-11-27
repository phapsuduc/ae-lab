// Bộ sinh code PlatformIO cho xe ESP32 — dùng được trong trình duyệt (window.generateProject / window.makeZip) và trong node (module.exports)
(function (root) {
  'use strict';

  // ---------- Chuẩn hoá cấu hình ----------
  function norm(cfg) {
    cfg = cfg || {};
    const s = v => String(v || '').toLowerCase();
    const t = s(cfg.type || cfg.vehicle);
    const type = /rc/.test(t) ? 'rc' : (/4/.test(t) ? '4wd' : '2wd');
    const l = s(cfg.link);
    const link = /now/.test(l) ? 'espnow' : /wifi|wi-fi/.test(l) ? 'wifi' : /rf|nrf/.test(l) ? 'rf' : 'bt';
    const c = s(cfg.chip || 'esp32').replace(/\s/g, '');
    const chip = /8266/.test(c) ? 'ESP8266' : /s3/.test(c) ? 'ESP32-S3' : /c3/.test(c) ? 'ESP32-C3' : /c6/.test(c) ? 'ESP32-C6' : /s2/.test(c) ? 'ESP32-S2' : 'ESP32';
    const d = s(cfg.driver).toUpperCase();
    const driver = ['TB6612', 'DRV8833', 'DRV8871', 'MX1508', 'L9110', 'L298N', 'BTS7960', 'L293D', 'VNH2SP30', 'A4950'].find(k => d.includes(k.toUpperCase())) ||
      (/L298/.test(d) ? 'L298N' : /8833/.test(d) ? 'DRV8833' : 'TB6612');
    const raw = (cfg.addons || []).map(s).join(' ');
    const has = re => re.test(raw);
    const add = {
      line: has(/line|dò/), obstacle: has(/obstacle|vật cản|sr04|sonar/), imu: has(/imu|mpu|gyro/),
      encoder: has(/encoder/), display: has(/display|oled|màn/), power: has(/power|ina|pin|battery|dòng/), can: has(/\bcan\b|twai/)
    };
    return { type, link, chip, driver, add, name: cfg.name || 'xe-esp32',
      maxPwm: Math.max(60, Math.min(255, Math.round(+cfg.maxPwm || 255))),
      lineAnalog: !!cfg.lineAnalog, obstacle: cfg.obstacle === 'VL53' ? 'VL53' : 'HC-SR04',
      powerIc: String(cfg.powerIc || 'INA219').toUpperCase(), imuIc: String(cfg.imuIc || 'MPU6050').toUpperCase() };
  }

  // ---------- Mã ghép đôi ----------
  // Mã nguồn web ai cũng đọc được nên không dùng giá trị cố định: mỗi lần sinh project tạo một bộ riêng
  function makePair() {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';   // bỏ i l o 0 1 cho dễ đọc, dễ gõ
    const rnd = globalThis.crypto.getRandomValues(new Uint32Array(19));
    const str = (from, len) => Array.from(rnd.subarray(from, from + len), v => abc[v % abc.length]).join('');
    return {
      ssid: 'XE-ESP32-' + str(0, 4),   // tên WiFi riêng để điện thoại không nhầm mật khẩu giữa các xe
      pass: str(4, 10),
      rfAddr: 'X' + str(14, 4),        // nRF24: địa chỉ 5 byte
      key: '0x' + rnd[18].toString(16).padStart(8, '0').toUpperCase() + 'UL'   // ESP-NOW: mã ghép 32 bit
    };
  }

  // ---------- Chân ----------
  function pinTools(pins) {
    const P = {};
    (pins || []).forEach(p => { if (p && p.role != null && p.gpio != null && p.gpio !== '') P[String(p.role)] = p; });
    const g = r => (P[r] ? P[r].gpio : null);
    const id = r => 'PIN_' + String(r).toUpperCase().replace(/[^A-Z0-9]/g, '_');
    const lines = Object.keys(P).filter(r => /^line_\d+$/.test(r)).sort((a, b) => +a.split('_')[1] - +b.split('_')[1]);
    return { P, g, id, has: r => P[r] != null, lines };
  }

  const KNOWN = /^(motor[LR]2?_(PWM|IN1|IN2|EN)|STBY\d?|servo|enc[LR]_[AB]|I2C_SDA|I2C_SCL|SPI_SCK|SPI_MOSI|SPI_MISO|nrf_CS|nrf_CE|tft_CS|tft_DC|tft_RST|can_CS|can_INT|CAN_TX|CAN_RX|line_\d+|trig|echo|uart_TX|uart_RX|vbat|btn)$/;

  function pinsH(pt, n) {
    let o = '// pins.h — sơ đồ chân do web chọn linh kiện tạo ra. Đổi chân ở đây nếu đấu khác.\n#pragma once\n\n';
    o += `// Chip: ${n.chip} | Driver: ${n.driver} | Kiểu xe: ${n.type}\n`;
    Object.keys(pt.P).forEach(r => {
      const p = pt.P[r];
      const cmt = [p.dir, p.note].filter(Boolean).join(' — ');
      if (KNOWN.test(r)) o += `#define ${pt.id(r)} ${p.gpio}${cmt ? '   // ' + cmt : ''}\n`;
      else o += `// (vai trò chưa dùng trong code) #define ${pt.id(r)} ${p.gpio}${cmt ? '   // ' + cmt : ''}\n`;
    });
    o += `\n#define LINE_COUNT ${pt.lines.length}\n`;
    if (pt.lines.length) o += `static const int LINE_PINS[LINE_COUNT] = {${pt.lines.map(r => pt.id(r)).join(', ')}};\n`;
    else if (n.add.line && pt.has('line_i2c')) o += '// Dò line I2C: nối vào bus I2C (SDA/SCL), tool chưa sinh code đọc cho module này — dùng thư viện của nhà sản xuất\nstatic const int LINE_PINS[1] = {-1};\n';
    else if (n.add.line) o += '// CHƯA CÓ CHÂN cho thanh dò line (hết GPIO) — dò line sẽ không chạy\nstatic const int LINE_PINS[1] = {-1};\n';
    return o;
  }

  // Kiểu điều khiển driver: 'dirpwm' = PWM + IN1/IN2 (TB6612, L298N); 'dual' = 2 chân PWM (DRV8833, MX1508, L9110, BTS7960)
  const drvMode = d => (d === 'TB6612' || d === 'L298N' || d === 'L293D' || d === 'VNH2SP30') ? 'dirpwm' : 'dual';

  // INA: biểu thức đọc áp/dòng theo IC (rd = tên hàm đọc thanh ghi 16 bit có dấu)
  const inaName = n => /INA226/.test(n.powerIc) ? 'INA226' : /INA3221/.test(n.powerIc) ? 'INA3221 (kênh 1)' : 'INA219';
  function inaVolt(n, rd) {
    if (/INA226/.test(n.powerIc)) return `(uint16_t)${rd}(0x02) * 0.00125f   /* INA226: 1,25 mV/bit */`;
    if (/INA3221/.test(n.powerIc)) return `((uint16_t)${rd}(0x02) >> 3) * 0.008f   /* INA3221 kênh 1: 8 mV/bit */`;
    return `((uint16_t)${rd}(0x02) >> 3) * 0.004f   /* INA219: 4 mV/bit */`;
  }
  function inaAmp(n, rd) {
    if (/INA226/.test(n.powerIc)) return `${rd}(0x01) * 0.0000025f / 0.1f   /* 2,5 µV/bit ÷ shunt 0,1 Ω */`;
    if (/INA3221/.test(n.powerIc)) return `(${rd}(0x01) >> 3) * 0.00004f / 0.1f   /* 40 µV/bit ÷ shunt 0,1 Ω */`;
    return `${rd}(0x01) * 0.00001f / 0.1f   /* 10 µV/bit ÷ shunt 0,1 Ω */`;
  }
  // Khởi động mềm (giới hạn tốc độ thay đổi ga) + ngắt khi kẹt bánh nếu có encoder
  function softStart(A, rc) {
    let o = `  // Khởi động mềm: ga thay đổi tối đa RAMP_STEP mỗi vòng → dòng khởi động thấp, đỡ cháy driver (riêng dừng khẩn thì cắt ngay)
  static int curL = 0${rc ? '' : ', curR = 0'};
  curL += constrain(left - curL, -RAMP_STEP, RAMP_STEP);
${rc ? '' : '  curR += constrain(right - curR, -RAMP_STEP, RAMP_STEP);\n'}  // Dừng khẩn (mất lệnh / vật cản): về 0 NGAY, không ramp
  if (estop) { curL = 0;${rc ? '' : ' curR = 0;'} }
`;
    if (A.encoder) o += `  // Chống kẹt: đang cấp ga lớn mà encoder gần như không quay quá STALL_MS → ngắt motor 1 s
  static uint32_t stallSince = 0, stallUntil = 0;
  bool stalled = (abs(curL) > 150 && fabsf(encRate(0)) < STALL_RATE)${rc ? '' : ' || (abs(curR) > 150 && fabsf(encRate(1)) < STALL_RATE)'};
  if (stalled) { if (!stallSince) stallSince = millis(); } else stallSince = 0;
  if (stallSince && millis() - stallSince > STALL_MS) { stallUntil = millis() + 1000; stallSince = 0; Serial.println("KET BANH - ngat motor 1 s"); }
  if (millis() < stallUntil) { curL = 0;${rc ? '' : ' curR = 0;'} }
`;
    return o;
  }

  // ---------- platformio.ini ----------
  // Ghim bản Arduino core 3.x. Không dùng ".../download/stable/...": nó tự nhảy sang core 4.0.0, code và thư viện không build được trên C3/C6.
  // Đổi phiên bản thì phải build thật lại (Arduino + tay cầm).
  const ARDUINO_PLATFORM = 'https://github.com/pioarduino/platform-espressif32/releases/download/55.03.313/platform-espressif32.zip';
  // Serial qua cổng USB có sẵn trên chip. C3/C6 chỉ có USB Serial/JTAG nên phải đặt thêm ARDUINO_USB_MODE=1
  // (board S3 đã đặt sẵn); thiếu thì core tìm USBSerial không tồn tại và build lỗi.
  const usbFlags = board => 'build_flags = ' + (/-c[36]-/.test(board) ? '-DARDUINO_USB_MODE=1 ' : '') + '-DARDUINO_USB_CDC_ON_BOOT=1\n';
  function iniFor(n, style, libs) {
    const board = { 'ESP32': 'esp32dev', 'ESP32-S3': 'esp32-s3-devkitc-1', 'ESP32-C3': 'esp32-c3-devkitm-1', 'ESP32-C6': 'esp32-c6-devkitc-1', 'ESP32-S2': 'esp32-s2-saola-1', 'ESP8266': 'nodemcuv2' }[n.chip];
    let o = '; platformio.ini — mở thư mục này bằng VS Code + PlatformIO\n';
    o += `[env:${board}]\n`;
    if (n.chip === 'ESP8266') o += 'platform = espressif8266\n';
    else if (style === 'arduino') o += '; Arduino-ESP32 core 3.x (API ledcAttach/ledcWrite) — dùng bản pioarduino vì platform chính thức còn ở core 2.x\nplatform = ' + ARDUINO_PLATFORM + '\n';
    else o += '; ESP-IDF 5.x\nplatform = espressif32 @ ^6.9.0\n';
    o += `board = ${board}\nframework = ${style === 'espidf' ? 'espidf' : 'arduino'}\nmonitor_speed = 115200\n`;
    if (style === 'arduino' && /S3|C3|C6/.test(n.chip)) o += '; Cho Serial chạy qua cổng USB có sẵn trên chip (SuperMini, DevKit cổng USB)\n' + usbFlags(board);
    if (libs.length) o += 'lib_deps =\n' + libs.map(l => '    ' + l).join('\n') + '\n';
    return o;
  }

  function driverWarn(n, warn) {
    if (n.driver === 'L298N') warn.push('L298N sụt áp ~2V — motor sẽ yếu hơn so với TB6612/DRV8833.');
    if (n.driver === 'L298N') warn.push('L298N: TRƯỚC KHI cấp nguồn phải THÁO jumper ENA/ENB (để jumper thì GPIO bị nối thẳng 5V và dừng xe thành phanh); thêm điện trở 10k kéo ENA/ENB xuống GND; nguồn Vs > 12V thì tháo jumper 5V-EN của module; motor chỉ nhận khoảng Vpin − 2V.');
    if (n.driver === 'DRV8871') warn.push('DRV8871: không tháo/đổi điện trở ILIM trên module — nó đặt ngưỡng giới hạn dòng.');
    if (n.driver === 'DRV8833') warn.push('DRV8833: nối chân nSLEEP (EEP) lên 3.3V, nếu để hở motor có thể không chạy.');
    if (['TB6612','L298N','DRV8833','DRV8871','MX1508','L9110','BTS7960','A4950'].includes(n.driver)) warn.push('Thêm điện trở kéo xuống 10k–100k cho các chân PWM/IN/STBY/EN: lúc ESP32 khởi động hay reset các chân này thả nổi, motor có thể giật.');
  }
  // ======================= ARDUINO =======================
  function arduino(n, pt) {
    const files = {}, libs = [], warn = [];
    const is8266 = n.chip === 'ESP8266';
    let link = n.link;
    if (link === 'bt' && n.chip === 'ESP32-S2') { link = 'wifi'; warn.push('ESP32-S2 không có Bluetooth/BLE — đổi sang điều khiển WiFi.'); }
    if (link === 'bt' && is8266) { link = 'wifi'; warn.push('ESP8266 không có Bluetooth — đổi sang điều khiển WiFi.'); }
    if (link === 'espnow' && is8266) warn.push('ESP8266 dùng thư viện espnow.h cũ; tay cầm sinh ra là ESP32-C3 — vẫn nói chuyện được nhưng nên thử kỹ.');
    const classic = n.chip === 'ESP32';
    if (link === 'bt' && !classic) libs.push('h2zero/NimBLE-Arduino @ ^2.1.0');
    if (link === 'rf') libs.push('nrf24/RF24 @ ^1.4.10');
    if (n.add.display) libs.push('adafruit/Adafruit SSD1306 @ ^2.5.13', 'adafruit/Adafruit GFX Library @ ^1.11.11');
    const rc = n.type === 'rc';
    const mode = drvMode(n.driver);

    // config.h
    files['include/config.h'] = `// config.h — các thông số chỉnh nhanh
#pragma once
#define FAILSAFE_MS     500    // mất lệnh quá 500 ms thì dừng xe
#define PWM_FREQ        20000  // tần số PWM motor (Hz) — 20 kHz cho êm
#define PWM_BITS        8      // độ phân giải PWM: 0..255
#define MAX_PWM         ${n.maxPwm}    // ${n.maxPwm < 255 ? 'ĐÃ GIỚI HẠN: pin đầy cao hơn điện áp motor → duty tối đa ' + Math.round(n.maxPwm / 2.55) + '%' : 'pin không cao hơn điện áp motor nên dùng hết 255'}
#define RAMP_STEP       6      // khởi động mềm: tăng/giảm tối đa 6 đơn vị mỗi vòng 5 ms (~0,2 s từ 0 lên hết ga) → giảm dòng đỉnh
#define STOP_DISTANCE_CM 15    // tránh vật cản: dừng khi gần hơn
${link === 'wifi' ? `#define WIFI_AP_SSID    "${n.pair.ssid}"   // tên WiFi xe phát ra\n#define WIFI_AP_PASS    "${n.pair.pass}"   // mật khẩu ngẫu nhiên riêng của project này (đổi được, >= 8 ký tự)\n` : ''}${link === 'espnow' ? `#define PAIR_KEY        ${n.pair.key}   // mã ghép: xe chỉ nhận lệnh kèm đúng mã này (phải giống trong tay-cam/src/main.cpp)\n` : ''}${link === 'rf' ? `#define RF_ADDR         "${n.pair.rfAddr}"   // địa chỉ nRF24 riêng của project này (đúng 5 ký tự, tay cầm phải dùng giống)\n` : ''}${n.add.encoder ? '#define STALL_MS        500    // kẹt bánh: đang cấp ga mà encoder gần như đứng yên quá 0,5 s → ngắt motor 1 s\n#define STALL_RATE      20     // xung/giây — dưới mức này coi như bánh không quay\n' : ''}${n.add.line && n.lineAnalog ? '#define LINE_THRESHOLD  2000   // thanh dò line analog: giá trị ADC (0..4095) lớn hơn ngưỡng → thấy vạch. Chỉnh theo sàn thi\n' : ''}${rc ? '#define SERVO_CENTER_US 1500\n#define SERVO_RANGE_US  400    // lệch tối đa ±400 µs quanh tâm' : ''}
`;
    files['include/pins.h'] = pinsH(pt, n);

    // motor
    const sides = rc ? ['L'] : ['L', 'R'];
    // 4WD: mỗi bên có thể có thêm motor phụ (L2/R2) với chân riêng — chạy cùng lệnh với motor chính
    const phys = sd => [sd, sd + '2'].filter(x => x === sd || pt.has('motor' + x + '_IN1') || pt.has('motor' + x + '_PWM'));
    let mh = `// motor.h — điều khiển motor qua driver ${n.driver}
#pragma once
#include <Arduino.h>
void motorInit();
// speed: -255 (lùi hết cỡ) .. 255 (tiến hết cỡ)
void motorSet(char side, int speed);
void motorStop();
`;
    let mc = `#include "motor.h"\n#include "pins.h"\n#include "config.h"\n\n`;
    const pwmOut = is8266
      ? (pin, val) => `analogWrite(${pin}, ${val})`
      : (pin, val) => `ledcWrite(${pin}, ${val})`;
    const pwmSetup = pin => is8266 ? `pinMode(${pin}, OUTPUT)` : `ledcAttach(${pin}, PWM_FREQ, PWM_BITS)`;
    mc += 'void motorInit() {\n';
    if (is8266) mc += '  analogWriteRange(255);\n  analogWriteFreq(PWM_FREQ > 40000 ? 40000 : PWM_FREQ);\n';
    sides.flatMap(phys).forEach(sd => {
      const P = `PIN_MOTOR${sd}_`;
      if (mode === 'dirpwm') {
        mc += `  ${pwmSetup(P + 'PWM')};\n  pinMode(${P}IN1, OUTPUT);\n  pinMode(${P}IN2, OUTPUT);\n`;
      } else {
        mc += `  ${pwmSetup(P + 'IN1')};\n  ${pwmSetup(P + 'IN2')};\n`;
        if (n.driver === 'BTS7960' && pt.has(`motor${sd}_EN`)) mc += `  pinMode(${P}EN, OUTPUT);\n  digitalWrite(${P}EN, LOW);   // R_EN + L_EN nối chung; khởi động ở mức THẤP (motor thả trôi), motorSet() mới bật khi có ga\n`;
      }
    });
    mc += '  motorStop();   // đưa mọi chân IN/PWM về mức thấp TRƯỚC khi bật driver\n';
    if (pt.has('STBY')) mc += '  pinMode(PIN_STBY, OUTPUT);\n  digitalWrite(PIN_STBY, HIGH);   // TB6612: STBY phải ở mức cao thì motor mới chạy\n';
    if (pt.has('STBY2')) mc += '  pinMode(PIN_STBY2, OUTPUT);\n  digitalWrite(PIN_STBY2, HIGH);  // driver TB6612 thứ 2\n';
    mc += '}\n\n';
    mc += 'void motorSet(char side, int speed) {\n  speed = constrain(speed, -255, 255);\n  int duty = map(abs(speed), 0, 255, 0, MAX_PWM);\n';
    sides.forEach((sd, i) => {
      mc += `  ${i ? 'else ' : ''}if (side == '${sd}') {\n`;
      phys(sd).forEach((ps, j) => {
        const P = `PIN_MOTOR${ps}_`;
        if (j) mc += `    // motor phụ bên ${sd === 'L' ? 'trái' : 'phải'} (4 bánh) — cùng lệnh\n`;
        if (mode === 'dirpwm') {
          mc += `    // hạ chân đang cao xuống trước rồi mới nâng chân mới: không bao giờ có IN1 = IN2 = HIGH (phanh gấp)\n    if (duty == 0 || speed == 0) { digitalWrite(${P}IN1, LOW); digitalWrite(${P}IN2, LOW); }   // dừng = thả trôi\n    else if (speed > 0) { digitalWrite(${P}IN2, LOW); digitalWrite(${P}IN1, HIGH); }\n    else { digitalWrite(${P}IN1, LOW); digitalWrite(${P}IN2, HIGH); }\n    ${pwmOut(P + 'PWM', 'duty')};   // tốc độ\n`;
        } else {
          const bts = n.driver === 'BTS7960' && pt.has(`motor${ps}_EN`);
          mc += `    // ${n.driver}: 1 chân PWM, chân kia = 0 → quay; ${bts ? 'dừng thì hạ EN xuống LOW để thả trôi (PWM = 0 mà EN còn HIGH sẽ NỐI TẮT motor = phanh gấp, sinh xung dòng ngược, hỏng linh kiện)' : 'cả 2 = 0 → thả trôi'}\n    ${pwmOut(P + 'IN1', 'speed > 0 ? duty : 0')};\n    ${pwmOut(P + 'IN2', 'speed < 0 ? duty : 0')};\n`;
          if (bts) mc += `    digitalWrite(${P}EN, speed != 0 ? HIGH : LOW);   // R_EN + L_EN nối chung\n`;
        }
      });
      mc += '  }\n';
    });
    mc += '}\n\nvoid motorStop() {\n' + sides.map(sd => `  motorSet('${sd}', 0);\n`).join('') + '}\n';
    driverWarn(n, warn);
    files['src/motor.h'] = mh; files['src/motor.cpp'] = mc;

    // link
    let lh = `// link.h — nhận lệnh điều khiển (${ {bt: classic ? 'Bluetooth Classic' : 'BLE UART', wifi: 'WiFi web joystick', espnow: 'ESP-NOW', rf: 'nRF24L01'}[link] })
#pragma once
#include <Arduino.h>
// Gói lệnh dùng chung: x = rẽ (-127..127), y = ga (-127..127), buttons = bit nút bấm
typedef struct __attribute__((packed)) { int8_t x; int8_t y; uint8_t buttons; } Cmd;
extern volatile Cmd cmd;
extern volatile uint32_t lastCmdMs;   // thời điểm nhận lệnh cuối — để failsafe
void linkInit();
void linkLoop();
`;
    let lc = '#include "link.h"\n#include "pins.h"\n#include "config.h"\n';
    lc += 'volatile Cmd cmd = {0, 0, 0};\nvolatile uint32_t lastCmdMs = 0;\n\n';
    lc += `// Lệnh dạng chữ "x,y,nut\\n" (vd "0,100,0") — dùng cho Bluetooth
static void parseText(String s) {
  int a = s.indexOf(','), b = s.indexOf(',', a + 1);
  if (a < 0) return;
  cmd.x = constrain(s.substring(0, a).toInt(), -127, 127);
  cmd.y = constrain(s.substring(a + 1, b < 0 ? s.length() : b).toInt(), -127, 127);
  cmd.buttons = b < 0 ? 0 : s.substring(b + 1).toInt();
  lastCmdMs = millis();
}
`;
    if (link === 'bt' && classic) {
      lc += `#include "BluetoothSerial.h"
static BluetoothSerial bt;
static String buf;
void linkInit() { bt.begin("XE-ESP32"); Serial.println("Bluetooth Classic: ket noi app Serial Bluetooth voi ten XE-ESP32"); }
void linkLoop() {
  while (bt.available()) { char c = bt.read(); if (c == '\\n') { parseText(buf); buf = ""; } else if (c != '\\r') buf += c; }
}
`;
    } else if (link === 'bt') {
      lc += `#include <NimBLEDevice.h>
// BLE UART kiểu Nordic (NUS) — dùng app "Serial Bluetooth Terminal" (chế độ BLE) hoặc nRF Connect
#define NUS_SVC "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX  "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_TX  "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"
static String buf;
class RxCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c, NimBLEConnInfo &info) override {
    std::string v = c->getValue();
    for (char ch : v) { if (ch == '\\n') { parseText(buf); buf = ""; } else if (ch != '\\r') buf += ch; }
  }
};
void linkInit() {
  NimBLEDevice::init("XE-ESP32");
  NimBLEServer *srv = NimBLEDevice::createServer();
  NimBLEService *svc = srv->createService(NUS_SVC);
  svc->createCharacteristic(NUS_TX, NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic *rx = svc->createCharacteristic(NUS_RX, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  rx->setCallbacks(new RxCb());
  svc->start();
  NimBLEAdvertising *adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(NUS_SVC);
  adv->setName("XE-ESP32");
  adv->start();
  srv->advertiseOnDisconnect(true);
  Serial.println("BLE UART: tim thiet bi XE-ESP32, gui \\"x,y,nut\\" + xuong dong");
}
void linkLoop() {}
`;
    } else if (link === 'wifi') {
      lc += `${is8266 ? '#include <ESP8266WiFi.h>\n#include <ESP8266WebServer.h>\nstatic ESP8266WebServer web(80);' : '#include <WiFi.h>\n#include <WebServer.h>\nstatic WebServer web(80);'}
// Trang joystick: điện thoại kết nối WiFi (tên và mật khẩu trong include/config.h) rồi mở http://192.168.4.1
static const char PAGE[] PROGMEM = R"HTML(<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#111;color:#eee;font-family:sans-serif;text-align:center}#p{width:80vw;height:80vw;max-width:360px;max-height:360px;margin:20px auto;border-radius:50%;background:#333;position:relative;touch-action:none}#k{width:30%;height:30%;border-radius:50%;background:#e33;position:absolute;left:35%;top:35%}</style></head>
<body><h3>XE ESP32</h3><div id=p><div id=k></div></div><p id=s>0,0</p>
<script>let x=0,y=0,p=document.getElementById('p'),k=document.getElementById('k');
function mv(e){let r=p.getBoundingClientRect(),t=e.touches?e.touches[0]:e;let dx=(t.clientX-r.left)/r.width*2-1,dy=(t.clientY-r.top)/r.height*2-1;dx=Math.max(-1,Math.min(1,dx));dy=Math.max(-1,Math.min(1,dy));x=Math.round(dx*127);y=Math.round(-dy*127);k.style.left=(35+dx*35)+'%';k.style.top=(35+dy*35)+'%';e.preventDefault()}
function up(){x=0;y=0;k.style.left='35%';k.style.top='35%'}
p.addEventListener('touchmove',mv);p.addEventListener('touchstart',mv);p.addEventListener('touchend',up);p.addEventListener('touchcancel',up);p.addEventListener('mousemove',e=>{if(e.buttons)mv(e)});p.addEventListener('mouseup',up);
setInterval(()=>{document.getElementById('s').textContent=x+','+y;fetch('/cmd?x='+x+'&y='+y).catch(()=>{})},80);</script></body></html>)HTML";
void linkInit() {
  WiFi.mode(WIFI_AP);
  WiFi.softAP(WIFI_AP_SSID, WIFI_AP_PASS);
  web.on("/", []() { web.send_P(200, "text/html", PAGE); });
  web.on("/cmd", []() {
    cmd.x = constrain(web.arg("x").toInt(), -127, 127);
    cmd.y = constrain(web.arg("y").toInt(), -127, 127);
    cmd.buttons = web.arg("b").toInt();
    lastCmdMs = millis();
    web.send(200, "text/plain", "ok");
  });
  web.begin();
  Serial.println("WiFi: ket noi " WIFI_AP_SSID " / " WIFI_AP_PASS ", mo http://192.168.4.1");
}
void linkLoop() { web.handleClient(); }
`;
    } else if (link === 'espnow') {
      lc += is8266 ? `#include <ESP8266WiFi.h>
#include <espnow.h>
typedef struct __attribute__((packed)) { uint32_t key; Cmd c; } Packet;   // giống tay cầm
static void onRecv(uint8_t *mac, uint8_t *data, uint8_t len) {
  if (len != sizeof(Packet)) return;
  Packet p; memcpy(&p, data, sizeof(p));
  if (p.key != PAIR_KEY) return;   // không phải tay cầm của xe này
  memcpy((void *)&cmd, &p.c, sizeof(Cmd)); lastCmdMs = millis();
}
void linkInit() {
  WiFi.mode(WIFI_STA);
  esp_now_init();
  esp_now_set_self_role(ESP_NOW_ROLE_SLAVE);
  esp_now_register_recv_cb(onRecv);
  Serial.print("ESP-NOW: MAC cua xe = "); Serial.println(WiFi.macAddress());
}
void linkLoop() {}
` : `#include <WiFi.h>
#include <esp_now.h>
// Arduino-ESP32 core 3.x: callback nhận có dạng (esp_now_recv_info_t*, data, len)
typedef struct __attribute__((packed)) { uint32_t key; Cmd c; } Packet;   // giống tay cầm
static void onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len != sizeof(Packet)) return;
  Packet p; memcpy(&p, data, sizeof(p));
  if (p.key != PAIR_KEY) return;   // không phải tay cầm của xe này
  memcpy((void *)&cmd, &p.c, sizeof(Cmd)); lastCmdMs = millis();
}
void linkInit() {
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  if (esp_now_init() != ESP_OK) { Serial.println("ESP-NOW loi khoi tao"); return; }
  esp_now_register_recv_cb(onRecv);
  Serial.print("ESP-NOW: MAC cua xe = "); Serial.println(WiFi.macAddress());
}
void linkLoop() {}
`;
    } else { // rf
      lc += `#include <SPI.h>
#include <RF24.h>
static RF24 radio(PIN_NRF_CE, PIN_NRF_CS);
static const uint8_t ADDR[6] = RF_ADDR;
void linkInit() {
  ${pt.has('SPI_SCK') && !is8266 ? 'SPI.begin(PIN_SPI_SCK, PIN_SPI_MISO, PIN_SPI_MOSI, PIN_NRF_CS);' : 'SPI.begin();'}
  if (!radio.begin()) { Serial.println("nRF24 khong tra loi — kiem tra day va nguon 3.3V (nen co tu 10uF)"); return; }
  radio.setPALevel(RF24_PA_LOW);
  radio.setPayloadSize(sizeof(Cmd));
  radio.openReadingPipe(1, ADDR);
  radio.startListening();
}
void linkLoop() {
  while (radio.available()) { Cmd c; radio.read(&c, sizeof(c)); memcpy((void *)&cmd, &c, sizeof(c)); lastCmdMs = millis(); }
}
`;
      if (!pt.has('nrf_CE') || !pt.has('nrf_CS')) warn.push('Thiếu chân nrf_CE / nrf_CS trong sơ đồ chân.');
    }
    files['src/link.h'] = lh; files['src/link.cpp'] = lc;

    // sensors
    let sh = '// sensors.h — cảm biến theo chức năng đã chọn\n#pragma once\n#include <Arduino.h>\nvoid sensorsInit();\n';
    let sc = '#include "sensors.h"\n#include "pins.h"\n#include "config.h"\n';
    let init = '';
    const A = n.add;
    if (A.line) {
      sh += '// Đọc thanh dò line, trả về sai lệch -100..100 (0 = giữa line), lost=true nếu mất line\nint lineError(bool &lost);\n';
      if (!pt.lines.length) warn.push('Đã chọn dò line nhưng sơ đồ chân chưa có line_0..line_n.');
      sc += `
// Line: mỗi mắt trả 0/1 (${n.lineAnalog ? 'thanh analog: so với LINE_THRESHOLD trong config.h; nếu ngược thì đổi > thành <' : 'đa số module TCRT5000: thấy vạch đen → 1; nếu ngược thì đảo dấu !digitalRead'})
int lineError(bool &lost) {
  long sum = 0; int cnt = 0;
  for (int i = 0; i < LINE_COUNT; i++) {
    int v = ${n.lineAnalog ? 'analogRead(LINE_PINS[i]) > LINE_THRESHOLD' : 'digitalRead(LINE_PINS[i])'};
    if (v) { sum += (long)i * 200 / (LINE_COUNT > 1 ? LINE_COUNT - 1 : 1) - 100; cnt++; }
  }
  lost = (cnt == 0);
  return cnt ? sum / cnt : 0;
}
`;
      init += n.lineAnalog ? (n.chip === 'ESP8266' ? '' : '  analogReadResolution(12);   // ADC 0..4095\n') : '  for (int i = 0; i < LINE_COUNT; i++) pinMode(LINE_PINS[i], INPUT);\n';
    }
    if (A.obstacle && n.obstacle === 'VL53') {
      libs.push('pololu/VL53L0X @ ^1.3.1');
      sh += '// Khoảng cách cảm biến laser VL53L0X (cm, I2C 0x29), trả 999 nếu không đo được\nint distanceCm();\n';
      sc += `
#include <Wire.h>
#include <VL53L0X.h>
static VL53L0X tof;
static bool tofOk = false;
int distanceCm() {
  if (!tofOk) return 999;
  uint16_t mm = tof.readRangeContinuousMillimeters();
  if (tof.timeoutOccurred() || mm >= 8000) return 999;
  return mm / 10;
}
`;
      init += '  tof.setTimeout(50);\n  tofOk = tof.init();\n  if (tofOk) tof.startContinuous(30); else Serial.println("Khong thay VL53L0X (kiem tra day I2C)");\n';
    } else if (A.obstacle) {
      sh += '// Khoảng cách HC-SR04 (cm), trả 999 nếu không đo được\nint distanceCm();\n';
      sc += `
// HC-SR04: chân ECHO ra 5V — PHẢI chia áp (vd 1k + 2k) trước khi vào ESP
int distanceCm() {
  digitalWrite(PIN_TRIG, LOW); delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  unsigned long t = pulseIn(PIN_ECHO, HIGH, 25000UL);   // timeout 25 ms ≈ 4 m
  if (t == 0) return 999;
  return t / 58;
}
`;
      init += '  pinMode(PIN_TRIG, OUTPUT);\n  pinMode(PIN_ECHO, INPUT);\n';
      if (!pt.has('trig') || !pt.has('echo')) warn.push('Thiếu chân trig/echo cho HC-SR04.');
    }
    if (A.encoder) {
      const es = sides.filter(sd => pt.has(`enc${sd}_A`) && pt.has(`enc${sd}_B`));
      sh += '// Encoder: số xung tích luỹ và tốc độ (xung/giây) cập nhật mỗi 100 ms\nextern volatile long encCount[2];\nfloat encRate(int i);\nvoid encUpdate();\n';
      sh += `// PID tốc độ đơn giản (khung để các bạn chỉnh Kp, Ki, Kd)
struct PID { float kp, ki, kd, i = 0, prev = 0; float step(float target, float now, float dt) {
  float e = target - now; i += e * dt; i = constrain(i, -200, 200); float d = (e - prev) / dt; prev = e;
  return kp * e + ki * i + kd * d; } };
`;
      sc += `
volatile long encCount[2] = {0, 0};
static float rate[2] = {0, 0};
static long lastCnt[2] = {0, 0};
static uint32_t lastMs = 0;
${es.map((sd, i) => `static void IRAM_ATTR isr${sd}() { encCount[${i}] += digitalRead(PIN_ENC${sd}_B) ? 1 : -1; }   // kênh B cho biết chiều quay`).join('\n')}
float encRate(int i) { return rate[i]; }
void encUpdate() {
  uint32_t now = millis();
  if (now - lastMs < 100) return;
  float dt = (now - lastMs) / 1000.0f; lastMs = now;
  for (int i = 0; i < 2; i++) { long c = encCount[i]; rate[i] = (c - lastCnt[i]) / dt; lastCnt[i] = c; }
}
`;
      es.forEach(sd => { init += `  pinMode(PIN_ENC${sd}_A, INPUT_PULLUP);\n  pinMode(PIN_ENC${sd}_B, INPUT_PULLUP);\n  attachInterrupt(digitalPinToInterrupt(PIN_ENC${sd}_A), isr${sd}, RISING);\n`; });
      if (!es.length) warn.push('Đã chọn encoder nhưng sơ đồ chân chưa có encL_A/encL_B.');
    }
    const i2c = A.imu || A.power || A.display || (A.obstacle && n.obstacle === 'VL53');
    if (i2c) {
      sc += '#include <Wire.h>\n';
      init = (pt.has('I2C_SDA') ? '  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);\n' : '  Wire.begin();\n') + init;
    }
    if (A.imu && !/MPU|6050|6500|9250/.test(n.imuIc)) warn.push(`IMU ${n.imuIc} khác MPU6050 — code đọc thanh ghi kiểu MPU6050 (0x68), phải đổi sang thư viện của ${n.imuIc}.`);
    if (A.imu) {
      sh += '// IMU MPU6050 (I2C 0x68): gia tốc (g) và tốc độ góc (độ/giây)\nstruct Imu { float ax, ay, az, gx, gy, gz; };\nbool imuRead(Imu &m);\n';
      sc += `
// MPU6050 đọc thẳng thanh ghi, không cần thư viện. ICM/BNO thì phải đổi code.
static int16_t rd16() { return (int16_t)((Wire.read() << 8) | Wire.read()); }
bool imuRead(Imu &m) {
  Wire.beginTransmission(0x68); Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(0x68, 14) != 14) return false;
  m.ax = rd16() / 16384.0f; m.ay = rd16() / 16384.0f; m.az = rd16() / 16384.0f; rd16();  // bỏ nhiệt độ
  m.gx = rd16() / 131.0f; m.gy = rd16() / 131.0f; m.gz = rd16() / 131.0f;
  return true;
}
`;
      init += '  Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission();   // đánh thức MPU6050\n';
    }
    if (A.power) {
      sh += `// Điện áp pin (V) và dòng (A) — ${inaName(n)} địa chỉ 0x40, shunt 0.1 Ω trên module\nfloat batteryVolt();\nfloat batteryAmp();\n`;
      if (!/INA219|INA226|INA3221/.test(n.powerIc)) warn.push(`Module đo dòng ${n.powerIc} chưa có code riêng — code đang đọc theo INA219.`);
      sc += `
static int16_t inaReg(uint8_t r) {
  Wire.beginTransmission(0x40); Wire.write(r); Wire.endTransmission();
  Wire.requestFrom(0x40, 2); return (int16_t)((Wire.read() << 8) | Wire.read());
}
float batteryVolt() {
${pt.has('vbat') ? '  // Có chân VBAT qua cầu chia áp (vd 100k/33k → hệ số 4.03): đo bằng ADC\n  return analogReadMilliVolts(PIN_VBAT) / 1000.0f * 4.03f;' : '  return ' + inaVolt(n, 'inaReg') + ';'}
}
float batteryAmp() { return ${inaAmp(n, 'inaReg')}; }
`;
    }
    if (A.display) {
      sh += 'void displayShow(const char *line1, const char *line2);\n';
      sc += `
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
static Adafruit_SSD1306 oled(128, 64, &Wire, -1);
static bool oledOk = false;
void displayShow(const char *l1, const char *l2) {
  if (!oledOk) return;
  oled.clearDisplay(); oled.setTextSize(1); oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0); oled.println(l1); oled.setCursor(0, 16); oled.println(l2); oled.display();
}
`;
      init += '  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);   // địa chỉ OLED thường là 0x3C\n';
    }
    if (A.can) {
      if (is8266 || !pt.has('CAN_TX')) warn.push(is8266 ? 'ESP8266 không có bộ CAN (TWAI) — bỏ phần CAN.' : 'Thiếu chân CAN_TX/CAN_RX — bỏ phần CAN.');
      else {
        sh += '// CAN (TWAI có sẵn trong ESP32) + transceiver TJA1050/SN65HVD230, 500 kbit/s\nvoid canSendStatus(int16_t left, int16_t right, uint16_t mv);\n';
        sc += `
#include "driver/twai.h"
static bool canOk = false;
void canSendStatus(int16_t left, int16_t right, uint16_t mv) {
  if (!canOk) return;
  twai_message_t m = {};
  m.identifier = 0x100; m.data_length_code = 6;
  m.data[0] = left >> 8; m.data[1] = left; m.data[2] = right >> 8; m.data[3] = right; m.data[4] = mv >> 8; m.data[5] = mv;
  twai_transmit(&m, 0);   // không chờ — bus bận thì bỏ khung này
}
`;
        init += `  {
    twai_general_config_t g = TWAI_GENERAL_CONFIG_DEFAULT((gpio_num_t)PIN_CAN_TX, (gpio_num_t)PIN_CAN_RX, TWAI_MODE_NORMAL);
    twai_timing_config_t t = TWAI_TIMING_CONFIG_500KBITS();
    twai_filter_config_t f = TWAI_FILTER_CONFIG_ACCEPT_ALL();
    canOk = twai_driver_install(&g, &t, &f) == ESP_OK && twai_start() == ESP_OK;
  }
`;
      }
    }
    sc += '\nvoid sensorsInit() {\n' + init + '}\n';
    files['src/sensors.h'] = sh; files['src/sensors.cpp'] = sc;

    // main
    const canOn = A.can && !is8266 && pt.has('CAN_TX');
    let m = `// main.cpp — chương trình chính xe ${n.type === 'rc' ? 'RC (servo lái + motor kéo)' : (n.type === '4wd' ? '4 bánh vi sai' : '2 bánh vi sai')}
// Luồng: nhận lệnh → (tuỳ chọn) tự dò line / tránh vật cản → trộn lệnh ra tốc độ motor → failsafe
#include <Arduino.h>
#include "pins.h"
#include "config.h"
#include "motor.h"
#include "link.h"
#include "sensors.h"
${is8266 ? '' : '#include <esp_task_wdt.h>\n'}
`;
    if (rc) {
      m += `// Servo lái: ESP32 dùng LEDC 50 Hz, ESP8266 dùng thư viện Servo
${is8266 ? '#include <Servo.h>\nstatic Servo sv;\n' : ''}static void servoWriteUs(int us) {
${is8266 ? '  sv.writeMicroseconds(us);   // ESP8266: thư viện Servo (không đổi tần số PWM chung của motor)' : '  ledcWrite(PIN_SERVO, (uint32_t)us * 16383 / 20000);   // 14 bit, chu kỳ 20 ms'}
}
`;
      if (!pt.has('servo')) warn.push('Xe RC nhưng chưa có chân servo trong sơ đồ chân.');
    }
    m += `void setup() {
  motorInit();   // đưa chân motor về mức an toàn ngay đầu setup()
  Serial.begin(115200);
  delay(300);
${rc ? (is8266 ? '  sv.attach(PIN_SERVO, 500, 2500);\n  servoWriteUs(SERVO_CENTER_US);\n' : '  ledcAttach(PIN_SERVO, 50, 14);\n  servoWriteUs(SERVO_CENTER_US);\n') : ''}  sensorsInit();
  linkInit();
  // Watchdog: bật SAU khi WiFi/BLE/ESP-NOW khởi tạo xong (init lâu có thể > timeout). Loop treo >2 s → reset, chân motor về mức an toàn.
${is8266 ? '  ESP.wdtEnable(2000);   // ESP8266: watchdog phần mềm (loop() phải trả về / gọi delay)' : `  {
    esp_task_wdt_config_t wdt = { .timeout_ms = 2000, .idle_core_mask = 0, .trigger_panic = true };   // Arduino-ESP32 core 3.x (IDF 5)
    if (esp_task_wdt_reconfigure(&wdt) != ESP_OK) esp_task_wdt_init(&wdt);
    esp_task_wdt_add(NULL);   // đăng ký loopTask
  }`}
  Serial.println("Xe san sang");
}

void loop() {
${is8266 ? '  ESP.wdtFeed();' : '  esp_task_wdt_reset();'}
  linkLoop();
${A.encoder ? '  encUpdate();\n' : ''}  int x = cmd.x, y = cmd.y;   // -127..127
  bool alive = millis() - lastCmdMs < FAILSAFE_MS;
  bool estop = !alive;   // dừng khẩn: mất lệnh hoặc có vật cản → ga = 0 ngay, không ramp
`;
    if (A.line) m += `
  // Nút bit 0 bật chế độ tự dò line (P controller). Kp cần chỉnh theo xe.
  if (alive && (cmd.buttons & 1)) {
    bool lost; int e = lineError(lost);
    const float Kp = 0.9f;
    x = lost ? 0 : constrain((int)(Kp * e), -127, 127);
    y = lost ? 0 : 70;   // tốc độ cơ bản khi dò line
  }
`;
    m += `
  if (!alive) { x = 0; y = 0; }   // FAILSAFE: mất lệnh → dừng
`;
    if (A.obstacle) m += `
  static uint32_t tDist = 0; static int dist = 999;
  if (millis() - tDist > 60) { dist = distanceCm(); tDist = millis(); }   // đo 60 ms/lần để tránh dội âm
  if (y > 0 && dist < STOP_DISTANCE_CM) { y = 0; estop = true; }   // có vật cản phía trước → dừng ngay
`;
    if (rc) m += `
  // Xe RC: y → motor kéo, x → góc servo
  int left = constrain(y * 2, -255, 255), right = left;
  (void)right;   // xe RC chỉ có 1 motor kéo
${softStart(A, true)}  if (estop) motorStop(); else motorSet('L', curL);
  servoWriteUs(SERVO_CENTER_US + (long)x * SERVO_RANGE_US / 127);
`;
    else m += `
  // Trộn vi sai: rẽ phải → bánh trái nhanh hơn
  int left = constrain((y + x) * 2, -255, 255);
  int right = constrain((y - x) * 2, -255, 255);
${softStart(A, false)}  if (estop) motorStop();   // EN/IN về mức thấp ngay
  else { motorSet('L', curL); motorSet('R', curR); }${n.type === '4wd' ? '   // 4 bánh: motorSet bên trái/phải chạy luôn motor phụ cùng bên' : ''}
`;
    if (A.display || A.power || canOn || A.imu) {
      m += `
  static uint32_t tSlow = 0;
  if (millis() - tSlow > 200) {   // việc chậm: 5 lần/giây
    tSlow = millis();
`;
      if (A.power) m += '    float v = batteryVolt(); (void)v;   // điện áp pin (V)\n';
      if (A.imu) m += '    Imu im; if (imuRead(im)) { /* dùng im.gz để giữ hướng đi thẳng */ }\n';
      if (A.display) m += `    char a[24], b[24];
    snprintf(a, sizeof a, "%s x=%d y=%d", alive ? "OK" : "MAT LENH", x, y);
    snprintf(b, sizeof b, ${A.power ? '"Pin %.2fV", v' : '"L=%d R=%d", left, right'});
    displayShow(a, b);
`;
      if (canOn) m += `    canSendStatus(left, right, ${A.power ? '(uint16_t)(v * 1000)' : '0'});\n`;
      m += '  }\n';
    }
    m += '  delay(5);\n}\n';
    files['src/main.cpp'] = m;
    return { files, libs, warn, link };
  }

  // ======================= ESP-IDF =======================
  // ---------- Driver ESP-IDF viết gọn (file tĩnh, chỉ thêm vào project khi cần) ----------
  const IDF_BLE_H = String.raw`// ble_uart.h — BLE UART kiểu Nordic (NUS) trên NimBLE
#pragma once
typedef void (*ble_line_cb_t)(const char *line);
// Quảng bá tên "XE-ESP32"; mỗi dòng (kết thúc bằng xuống dòng) ghi vào đặc tính RX sẽ gọi cb()
void ble_uart_init(ble_line_cb_t cb);
`;
  const IDF_BLE_C = String.raw`// ble_uart.c — app "Serial Bluetooth Terminal" (chế độ BLE) hoặc nRF Connect gửi "x,y,nut" + xuống dòng
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include "ble_uart.h"
#include "esp_err.h"
#include "esp_log.h"
#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "host/ble_hs.h"
#include "services/gap/ble_svc_gap.h"
#include "services/gatt/ble_svc_gatt.h"

#define BLE_NAME "XE-ESP32"
static const char *TAG = "ble";
static ble_line_cb_t s_cb;
static uint8_t s_addr_type;

// UUID viết ngược byte: 6E40000x-B5A3-F393-E0A9-E50E24DCCA9E
#define NUS_UUID(x) BLE_UUID128_INIT(0x9E, 0xCA, 0xDC, 0x24, 0x0E, 0xE5, 0xA9, 0xE0, 0x93, 0xF3, 0xA3, 0xB5, (x), 0x00, 0x40, 0x6E)
static const ble_uuid128_t UUID_SVC = NUS_UUID(0x01);
static const ble_uuid128_t UUID_RX = NUS_UUID(0x02);
static const ble_uuid128_t UUID_TX = NUS_UUID(0x03);

// Ghép các gói BLE thành dòng; dòng dài quá bộ đệm thì bỏ cả dòng
static char s_line[32];
static size_t s_len = 0;
static void feed(char c) {
  if (c == '\n') {
    if (s_len < sizeof s_line) { s_line[s_len] = 0; s_cb(s_line); }
    s_len = 0;
  } else if (c != '\r') {
    if (s_len < sizeof s_line - 1) s_line[s_len++] = c; else s_len = sizeof s_line;
  }
}

static int chr_access(uint16_t conn, uint16_t attr, struct ble_gatt_access_ctxt *ctxt, void *arg) {
  if (ctxt->op != BLE_GATT_ACCESS_OP_WRITE_CHR) return BLE_ATT_ERR_UNLIKELY;
  for (struct os_mbuf *om = ctxt->om; om != NULL; om = SLIST_NEXT(om, om_next))
    for (int i = 0; i < om->om_len; i++) feed((char)om->om_data[i]);
  return 0;
}

static const struct ble_gatt_svc_def SVCS[] = {
  { .type = BLE_GATT_SVC_TYPE_PRIMARY, .uuid = &UUID_SVC.u,
    .characteristics = (struct ble_gatt_chr_def[]) {
      { .uuid = &UUID_RX.u, .access_cb = chr_access, .flags = BLE_GATT_CHR_F_WRITE | BLE_GATT_CHR_F_WRITE_NO_RSP },
      { .uuid = &UUID_TX.u, .access_cb = chr_access, .flags = BLE_GATT_CHR_F_NOTIFY },
      { 0 } } },
  { 0 }
};

static void advertise(void);
static int gap_event(struct ble_gap_event *ev, void *arg) {
  switch (ev->type) {
    case BLE_GAP_EVENT_CONNECT:
      if (ev->connect.status != 0) advertise(); else ESP_LOGI(TAG, "da ket noi");
      break;
    case BLE_GAP_EVENT_DISCONNECT: s_len = 0; advertise(); break;
    case BLE_GAP_EVENT_ADV_COMPLETE: advertise(); break;
    default: break;
  }
  return 0;
}

static void advertise(void) {
  // Gói quảng bá chỉ 31 byte: tên ở gói chính, UUID 128 bit ở gói trả lời quét
  struct ble_hs_adv_fields f = { 0 };
  f.flags = BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP;
  f.name = (const uint8_t *)BLE_NAME; f.name_len = strlen(BLE_NAME); f.name_is_complete = 1;
  struct ble_hs_adv_fields r = { 0 };
  r.uuids128 = &UUID_SVC; r.num_uuids128 = 1; r.uuids128_is_complete = 1;
  struct ble_gap_adv_params p = { .conn_mode = BLE_GAP_CONN_MODE_UND, .disc_mode = BLE_GAP_DISC_MODE_GEN };
  int rc = ble_gap_adv_set_fields(&f);
  if (rc == 0) rc = ble_gap_adv_rsp_set_fields(&r);
  if (rc == 0) rc = ble_gap_adv_start(s_addr_type, NULL, BLE_HS_FOREVER, &p, gap_event, NULL);
  if (rc != 0) ESP_LOGE(TAG, "quang ba loi %d", rc);
}

static void on_sync(void) {
  int rc = ble_hs_id_infer_auto(0, &s_addr_type);
  if (rc != 0) { ESP_LOGE(TAG, "khong lay duoc dia chi BLE %d", rc); return; }
  advertise();
}

static void host_task(void *arg) {
  nimble_port_run();   // chạy đến khi nimble_port_stop()
  nimble_port_freertos_deinit();
}

void ble_uart_init(ble_line_cb_t cb) {
  s_cb = cb;
  ESP_ERROR_CHECK(nimble_port_init());
  ble_hs_cfg.sync_cb = on_sync;
  ble_svc_gap_init();
  ble_svc_gatt_init();
  int rc = ble_gatts_count_cfg(SVCS);
  if (rc == 0) rc = ble_gatts_add_svcs(SVCS);
  if (rc != 0) { ESP_LOGE(TAG, "khoi tao GATT loi %d", rc); return; }
  ble_svc_gap_device_name_set(BLE_NAME);
  nimble_port_freertos_init(host_task);
  ESP_LOGI(TAG, "BLE UART: tim thiet bi %s, gui \"x,y,nut\" + xuong dong", BLE_NAME);
}
`;
  const IDF_NRF_H = String.raw`// nrf24.h — nhận gói nRF24L01 qua driver spi_master của ESP-IDF
#pragma once
#include <stdbool.h>
#include <stdint.h>
// Cấu hình khớp mặc định của thư viện RF24 (kênh 76, 1 Mbps, CRC 16 bit, auto-ack), PA_LOW, nghe pipe 1
bool nrf24_init(int sck, int miso, int mosi, int csn, int ce, const uint8_t addr[5], uint8_t payload);
// Lấy 1 gói (đúng payload byte) nếu có; trả false khi không có gói hoặc module không trả lời
bool nrf24_read(uint8_t *buf);
`;
  const IDF_NRF_C = String.raw`#include <string.h>
#include "nrf24.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static spi_device_handle_t s_spi;
static uint8_t s_payload;
static bool s_ok = false;

// Một giao dịch: byte lệnh + n byte dữ liệu (n <= 32). Trả về thanh ghi STATUS; rx (nếu có) nhận n byte
static uint8_t xfer(uint8_t cmd, const uint8_t *tx, uint8_t *rx, int n) {
  uint8_t out[33] = { cmd }, in[33] = { 0 };
  if (tx) memcpy(out + 1, tx, n); else memset(out + 1, 0xFF, n);
  spi_transaction_t t = { .length = 8 * (n + 1), .tx_buffer = out, .rx_buffer = in };
  if (spi_device_polling_transmit(s_spi, &t) != ESP_OK) return 0xFF;
  if (rx) memcpy(rx, in + 1, n);
  return in[0];
}
static void reg_write(uint8_t reg, uint8_t val) { xfer(0x20 | reg, &val, NULL, 1); }
static uint8_t reg_read(uint8_t reg) { uint8_t v = 0; xfer(reg, NULL, &v, 1); return v; }

bool nrf24_init(int sck, int miso, int mosi, int csn, int ce, const uint8_t addr[5], uint8_t payload) {
  if (sck < 0 || miso < 0 || mosi < 0 || csn < 0 || ce < 0 || payload < 1 || payload > 32) return false;
  s_payload = payload;
  gpio_reset_pin(ce); gpio_set_direction(ce, GPIO_MODE_OUTPUT); gpio_set_level(ce, 0);
  spi_bus_config_t bus = { .sclk_io_num = sck, .miso_io_num = miso, .mosi_io_num = mosi, .quadwp_io_num = -1, .quadhd_io_num = -1 };
  if (spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_DISABLED) != ESP_OK) return false;
  spi_device_interface_config_t dev = { .clock_speed_hz = 4 * 1000 * 1000, .mode = 0, .spics_io_num = csn, .queue_size = 1 };
  if (spi_bus_add_device(SPI2_HOST, &dev, &s_spi) != ESP_OK) return false;
  vTaskDelay(pdMS_TO_TICKS(100));   // chờ module khởi động
  reg_write(0x00, 0x0C);            // CONFIG: CRC 2 byte, đang tắt nguồn
  reg_write(0x01, 0x3F);            // EN_AA: auto-ack
  reg_write(0x02, 0x02);            // EN_RXADDR: chỉ pipe 1
  reg_write(0x03, 0x03);            // SETUP_AW: địa chỉ 5 byte
  reg_write(0x04, 0x5F);            // SETUP_RETR: 1,5 ms x 15 lần
  reg_write(0x05, 76);              // RF_CH
  reg_write(0x06, 0x03);            // RF_SETUP: 1 Mbps, PA_LOW
  reg_write(0x1C, 0x00);            // DYNPD: gói độ dài cố định
  reg_write(0x1D, 0x00);            // FEATURE
  reg_write(0x12, payload);         // RX_PW_P1
  xfer(0x20 | 0x0B, addr, NULL, 5); // RX_ADDR_P1
  xfer(0xE2, NULL, NULL, 0);        // FLUSH_RX
  xfer(0xE1, NULL, NULL, 0);        // FLUSH_TX
  reg_write(0x07, 0x70);            // xoá cờ trong STATUS
  if (reg_read(0x03) != 0x03 || reg_read(0x05) != 76) return false;   // đọc lại không khớp: không có module
  reg_write(0x00, 0x0F);            // PWR_UP + PRIM_RX
  vTaskDelay(pdMS_TO_TICKS(5));
  gpio_set_level(ce, 1);            // bắt đầu nghe
  s_ok = true;
  return true;
}

bool nrf24_read(uint8_t *buf) {
  if (!s_ok) return false;
  uint8_t st = xfer(0xFF, NULL, NULL, 0);   // NOP: chỉ đọc STATUS
  if (((st >> 1) & 7) != 1) return false;   // 7 = FIFO rỗng; MISO hở (0x00 / 0xFF) cũng bị loại
  xfer(0x61, NULL, buf, s_payload);         // R_RX_PAYLOAD
  reg_write(0x07, 0x40);                    // xoá cờ RX_DR
  return true;
}
`;
  const IDF_OLED_H = String.raw`// oled.h — màn hình OLED SSD1306 128x64 qua I2C (địa chỉ 0x3C), chữ 5x7, 21 ký tự mỗi dòng
#pragma once
#include <stdbool.h>
#include "driver/i2c_master.h"
bool oled_init(i2c_master_bus_handle_t bus);
void oled_show(const char *line1, const char *line2);   // chỉ ASCII (không dấu)
`;
  const IDF_OLED_C = String.raw`#include <stdint.h>
#include <string.h>
#include "oled.h"

static i2c_master_dev_handle_t s_dev;
static bool s_ok = false;

// Font 5x7 chuẩn, ASCII 32..126 — trích từ glcdfont.c của Adafruit GFX Library (giấy phép BSD)
static const uint8_t FONT[95][5] = {
  {0x00,0x00,0x00,0x00,0x00}, {0x00,0x00,0x5F,0x00,0x00}, {0x00,0x07,0x00,0x07,0x00}, {0x14,0x7F,0x14,0x7F,0x14}, {0x24,0x2A,0x7F,0x2A,0x12}, {0x23,0x13,0x08,0x64,0x62},
  {0x36,0x49,0x56,0x20,0x50}, {0x00,0x08,0x07,0x03,0x00}, {0x00,0x1C,0x22,0x41,0x00}, {0x00,0x41,0x22,0x1C,0x00}, {0x2A,0x1C,0x7F,0x1C,0x2A}, {0x08,0x08,0x3E,0x08,0x08},
  {0x00,0x80,0x70,0x30,0x00}, {0x08,0x08,0x08,0x08,0x08}, {0x00,0x00,0x60,0x60,0x00}, {0x20,0x10,0x08,0x04,0x02}, {0x3E,0x51,0x49,0x45,0x3E}, {0x00,0x42,0x7F,0x40,0x00},
  {0x72,0x49,0x49,0x49,0x46}, {0x21,0x41,0x49,0x4D,0x33}, {0x18,0x14,0x12,0x7F,0x10}, {0x27,0x45,0x45,0x45,0x39}, {0x3C,0x4A,0x49,0x49,0x31}, {0x41,0x21,0x11,0x09,0x07},
  {0x36,0x49,0x49,0x49,0x36}, {0x46,0x49,0x49,0x29,0x1E}, {0x00,0x00,0x14,0x00,0x00}, {0x00,0x40,0x34,0x00,0x00}, {0x00,0x08,0x14,0x22,0x41}, {0x14,0x14,0x14,0x14,0x14},
  {0x00,0x41,0x22,0x14,0x08}, {0x02,0x01,0x59,0x09,0x06}, {0x3E,0x41,0x5D,0x59,0x4E}, {0x7C,0x12,0x11,0x12,0x7C}, {0x7F,0x49,0x49,0x49,0x36}, {0x3E,0x41,0x41,0x41,0x22},
  {0x7F,0x41,0x41,0x41,0x3E}, {0x7F,0x49,0x49,0x49,0x41}, {0x7F,0x09,0x09,0x09,0x01}, {0x3E,0x41,0x41,0x51,0x73}, {0x7F,0x08,0x08,0x08,0x7F}, {0x00,0x41,0x7F,0x41,0x00},
  {0x20,0x40,0x41,0x3F,0x01}, {0x7F,0x08,0x14,0x22,0x41}, {0x7F,0x40,0x40,0x40,0x40}, {0x7F,0x02,0x1C,0x02,0x7F}, {0x7F,0x04,0x08,0x10,0x7F}, {0x3E,0x41,0x41,0x41,0x3E},
  {0x7F,0x09,0x09,0x09,0x06}, {0x3E,0x41,0x51,0x21,0x5E}, {0x7F,0x09,0x19,0x29,0x46}, {0x26,0x49,0x49,0x49,0x32}, {0x03,0x01,0x7F,0x01,0x03}, {0x3F,0x40,0x40,0x40,0x3F},
  {0x1F,0x20,0x40,0x20,0x1F}, {0x3F,0x40,0x38,0x40,0x3F}, {0x63,0x14,0x08,0x14,0x63}, {0x03,0x04,0x78,0x04,0x03}, {0x61,0x59,0x49,0x4D,0x43}, {0x00,0x7F,0x41,0x41,0x41},
  {0x02,0x04,0x08,0x10,0x20}, {0x00,0x41,0x41,0x41,0x7F}, {0x04,0x02,0x01,0x02,0x04}, {0x40,0x40,0x40,0x40,0x40}, {0x00,0x03,0x07,0x08,0x00}, {0x20,0x54,0x54,0x78,0x40},
  {0x7F,0x28,0x44,0x44,0x38}, {0x38,0x44,0x44,0x44,0x28}, {0x38,0x44,0x44,0x28,0x7F}, {0x38,0x54,0x54,0x54,0x18}, {0x00,0x08,0x7E,0x09,0x02}, {0x18,0xA4,0xA4,0x9C,0x78},
  {0x7F,0x08,0x04,0x04,0x78}, {0x00,0x44,0x7D,0x40,0x00}, {0x20,0x40,0x40,0x3D,0x00}, {0x7F,0x10,0x28,0x44,0x00}, {0x00,0x41,0x7F,0x40,0x00}, {0x7C,0x04,0x78,0x04,0x78},
  {0x7C,0x08,0x04,0x04,0x78}, {0x38,0x44,0x44,0x44,0x38}, {0xFC,0x18,0x24,0x24,0x18}, {0x18,0x24,0x24,0x18,0xFC}, {0x7C,0x08,0x04,0x04,0x08}, {0x48,0x54,0x54,0x54,0x24},
  {0x04,0x04,0x3F,0x44,0x24}, {0x3C,0x40,0x40,0x20,0x7C}, {0x1C,0x20,0x40,0x20,0x1C}, {0x3C,0x40,0x30,0x40,0x3C}, {0x44,0x28,0x10,0x28,0x44}, {0x4C,0x90,0x90,0x90,0x7C},
  {0x44,0x64,0x54,0x4C,0x44}, {0x00,0x08,0x36,0x41,0x00}, {0x00,0x00,0x77,0x00,0x00}, {0x00,0x41,0x36,0x08,0x00}, {0x02,0x01,0x02,0x04,0x02},
};

static bool tx(const uint8_t *b, size_t n) { return i2c_master_transmit(s_dev, b, n, 50) == ESP_OK; }

// Ghi 1 trang (8 điểm cao) = 1 dòng chữ; phần không có chữ được xoá
static bool page(uint8_t p, const char *s) {
  uint8_t buf[129] = { 0x40 };   // 0x40 = các byte sau là dữ liệu điểm ảnh
  for (int i = 0; s && i < 21 && s[i]; i++) {
    unsigned c = (uint8_t)s[i];
    if (c < 32 || c > 126) c = '?';
    memcpy(&buf[1 + i * 6], FONT[c - 32], 5);
  }
  const uint8_t window[] = { 0x00, 0x21, 0, 127, 0x22, p, p };   // cột 0..127, đúng trang p
  return tx(window, sizeof window) && tx(buf, sizeof buf);
}

bool oled_init(i2c_master_bus_handle_t bus) {
  if (!bus || i2c_master_probe(bus, 0x3C, 50) != ESP_OK) return false;
  i2c_device_config_t d = { .dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = 0x3C, .scl_speed_hz = 400000 };
  if (i2c_master_bus_add_device(bus, &d, &s_dev) != ESP_OK) return false;
  static const uint8_t INIT[] = { 0x00,   // 0x00 = các byte sau là lệnh
    0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40, 0x8D, 0x14, 0x20, 0x00, 0xA1, 0xC8,
    0xDA, 0x12, 0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0x2E, 0xAF };
  if (!tx(INIT, sizeof INIT)) return false;
  for (uint8_t p = 0; p < 8; p++) if (!page(p, "")) return false;
  s_ok = true;
  return true;
}

void oled_show(const char *line1, const char *line2) {
  if (!s_ok) return;
  page(0, line1);
  page(2, line2);
}
`;
  const IDF_VL53_H = String.raw`// vl53l0x.h — cảm biến khoảng cách laser VL53L0X qua I2C (địa chỉ 0x29)
#pragma once
#include <stdbool.h>
#include "driver/i2c_master.h"
bool vl53_init(i2c_master_bus_handle_t bus);   // khởi tạo và bật đo liên tục
int vl53_distance_cm(void);                    // cm; 999 nếu không đo được
`;
  const IDF_VL53_C = String.raw`// vl53l0x.c — bản rút gọn chuyển sang ESP-IDF từ thư viện pololu/vl53l0x-arduino
// (giấy phép MIT, Copyright (c) 2017-2022 Pololu Corporation), thư viện đó dựa trên API của STMicroelectronics
// (Copyright (c) 2016 STMicroelectronics International N.V., giấy phép BSD).
// Khác bản gốc: không đổi timing budget / chu kỳ VCSEL (giữ mặc định của cảm biến), đo back-to-back, không chặn khi đọc.
#include <stdint.h>
#include "vl53l0x.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static i2c_master_dev_handle_t s_dev;
static bool s_ok = false;
static uint16_t s_mm = 8190;
static int64_t s_mm_us = 0;

static void wr_multi(uint8_t reg, const uint8_t *src, int n) {   // n <= 6
  uint8_t b[7] = { reg };
  for (int i = 0; i < n; i++) b[1 + i] = src[i];
  i2c_master_transmit(s_dev, b, n + 1, 20);
}
static void wr(uint8_t reg, uint8_t v) { wr_multi(reg, &v, 1); }
static esp_err_t rd_multi(uint8_t reg, uint8_t *dst, int n) { return i2c_master_transmit_receive(s_dev, &reg, 1, dst, n, 20); }
static uint8_t rd(uint8_t reg) { uint8_t v = 0; rd_multi(reg, &v, 1); return v; }

// Chờ đến khi (thanh ghi & mask) khác 0, tối đa 100 ms
static bool wait_bits(uint8_t reg, uint8_t mask) {
  int64_t t0 = esp_timer_get_time();
  for (;;) {
    uint8_t v = 0;
    if (rd_multi(reg, &v, 1) == ESP_OK && (v & mask)) return true;
    if (esp_timer_get_time() - t0 > 100000) return false;
    vTaskDelay(1);
  }
}

// Số lượng và loại SPAD tham chiếu (lưu sẵn trong cảm biến)
static bool spad_info(uint8_t *count, bool *aperture) {
  wr(0x80, 0x01); wr(0xFF, 0x01); wr(0x00, 0x00);
  wr(0xFF, 0x06); wr(0x83, rd(0x83) | 0x04);
  wr(0xFF, 0x07); wr(0x81, 0x01);
  wr(0x80, 0x01);
  wr(0x94, 0x6B); wr(0x83, 0x00);
  if (!wait_bits(0x83, 0xFF)) return false;
  wr(0x83, 0x01);
  uint8_t tmp = rd(0x92);
  *count = tmp & 0x7F;
  *aperture = (tmp >> 7) & 0x01;
  wr(0x81, 0x00);
  wr(0xFF, 0x06); wr(0x83, rd(0x83) & ~0x04);
  wr(0xFF, 0x01); wr(0x00, 0x01);
  wr(0xFF, 0x00); wr(0x80, 0x00);
  return true;
}

static bool ref_calibration(uint8_t vhv_init_byte) {
  wr(0x00, 0x01 | vhv_init_byte);
  if (!wait_bits(0x13, 0x07)) return false;
  wr(0x0B, 0x01);
  wr(0x00, 0x00);
  return true;
}

// DefaultTuningSettings của ST (cặp thanh ghi, giá trị)
static const uint8_t TUNING[][2] = {
  {0xFF,0x01},{0x00,0x00},{0xFF,0x00},{0x09,0x00},{0x10,0x00},{0x11,0x00},{0x24,0x01},{0x25,0xFF},{0x75,0x00},
  {0xFF,0x01},{0x4E,0x2C},{0x48,0x00},{0x30,0x20},
  {0xFF,0x00},{0x30,0x09},{0x54,0x00},{0x31,0x04},{0x32,0x03},{0x40,0x83},{0x46,0x25},{0x60,0x00},{0x27,0x00},
  {0x50,0x06},{0x51,0x00},{0x52,0x96},{0x56,0x08},{0x57,0x30},{0x61,0x00},{0x62,0x00},{0x64,0x00},{0x65,0x00},{0x66,0xA0},
  {0xFF,0x01},{0x22,0x32},{0x47,0x14},{0x49,0xFF},{0x4A,0x00},
  {0xFF,0x00},{0x7A,0x0A},{0x7B,0x00},{0x78,0x21},
  {0xFF,0x01},{0x23,0x34},{0x42,0x00},{0x44,0xFF},{0x45,0x26},{0x46,0x05},{0x40,0x40},{0x0E,0x06},{0x20,0x1A},{0x43,0x40},
  {0xFF,0x00},{0x34,0x03},{0x35,0x44},
  {0xFF,0x01},{0x31,0x04},{0x4B,0x09},{0x4C,0x05},{0x4D,0x04},
  {0xFF,0x00},{0x44,0x00},{0x45,0x20},{0x47,0x08},{0x48,0x28},{0x67,0x00},{0x70,0x04},{0x71,0x01},{0x72,0xFE},{0x76,0x00},{0x77,0x00},
  {0xFF,0x01},{0x0D,0x01},{0xFF,0x00},{0x80,0x01},{0x01,0xF8},{0xFF,0x01},{0x8E,0x01},{0x00,0x01},{0xFF,0x00},{0x80,0x00}
};

bool vl53_init(i2c_master_bus_handle_t bus) {
  if (!bus || i2c_master_probe(bus, 0x29, 50) != ESP_OK) return false;
  i2c_device_config_t d = { .dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = 0x29, .scl_speed_hz = 400000 };
  if (i2c_master_bus_add_device(bus, &d, &s_dev) != ESP_OK) return false;
  if (rd(0xC0) != 0xEE) return false;   // mã model

  wr(0x89, rd(0x89) | 0x01);            // mức I/O 2V8
  wr(0x88, 0x00);
  wr(0x80, 0x01); wr(0xFF, 0x01); wr(0x00, 0x00);
  uint8_t stop_variable = rd(0x91);
  wr(0x00, 0x01); wr(0xFF, 0x00); wr(0x80, 0x00);
  wr(0x60, rd(0x60) | 0x12);            // tắt kiểm tra giới hạn MSRC và pre-range
  const uint8_t limit[2] = { 0x00, 0x20 };
  wr_multi(0x44, limit, 2);             // ngưỡng tín hiệu 0,25 MCPS (định dạng 9.7)
  wr(0x01, 0xFF);

  uint8_t count, map[6];
  bool aperture;
  if (!spad_info(&count, &aperture)) return false;
  if (rd_multi(0xB0, map, 6) != ESP_OK) return false;
  wr(0xFF, 0x01); wr(0x4F, 0x00); wr(0x4E, 0x2C); wr(0xFF, 0x00); wr(0xB6, 0xB4);
  uint8_t first = aperture ? 12 : 0, enabled = 0;
  for (int i = 0; i < 48; i++) {
    if (i < first || enabled == count) map[i / 8] &= ~(1 << (i % 8));
    else if ((map[i / 8] >> (i % 8)) & 0x01) enabled++;
  }
  wr_multi(0xB0, map, 6);

  for (size_t i = 0; i < sizeof TUNING / sizeof TUNING[0]; i++) wr(TUNING[i][0], TUNING[i][1]);

  wr(0x0A, 0x04);                       // báo ngắt khi có mẫu mới
  wr(0x84, rd(0x84) & ~0x10);
  wr(0x0B, 0x01);
  wr(0x01, 0xE8);                       // tắt MSRC và TCC

  wr(0x01, 0x01); if (!ref_calibration(0x40)) return false;
  wr(0x01, 0x02); if (!ref_calibration(0x00)) return false;
  wr(0x01, 0xE8);

  // đo liên tục back-to-back
  wr(0x80, 0x01); wr(0xFF, 0x01); wr(0x00, 0x00); wr(0x91, stop_variable); wr(0x00, 0x01); wr(0xFF, 0x00); wr(0x80, 0x00);
  wr(0x00, 0x02);
  s_ok = true;
  return true;
}

int vl53_distance_cm(void) {
  if (!s_ok) return 999;
  uint8_t st = 0, b[2];
  // có mẫu mới thì đọc; chưa có thì dùng mẫu trước (không chặn vòng điều khiển)
  if (rd_multi(0x13, &st, 1) == ESP_OK && (st & 0x07) && rd_multi(0x1E, b, 2) == ESP_OK) {
    s_mm = (uint16_t)(b[0] << 8 | b[1]);
    s_mm_us = esp_timer_get_time();
    wr(0x0B, 0x01);
  }
  if (esp_timer_get_time() - s_mm_us > 200000 || s_mm >= 8000) return 999;   // quá 200 ms không có mẫu mới
  return s_mm / 10;
}
`;

  function espidf(n, pt) {
    const files = {}, warn = [];
    let link = n.link;
    if (link === 'bt' && n.chip === 'ESP32-S2') { link = 'wifi'; warn.push('ESP32-S2 không có Bluetooth/BLE — đổi sang điều khiển WiFi.'); }
    if (link === 'bt' && n.chip === 'ESP32') warn.push('Bản ESP-IDF dùng BLE (không phải Bluetooth Classic như bản Arduino) — trong app chọn chế độ BLE.');
    if (link === 'rf' && ['SPI_SCK', 'SPI_MISO', 'SPI_MOSI', 'nrf_CS', 'nrf_CE'].some(r => !pt.has(r))) warn.push('Thiếu chân SPI / nrf_CE / nrf_CS trong sơ đồ chân — nRF24 sẽ không chạy.');
    driverWarn(n, warn);
    const rc = n.type === 'rc', A = Object.assign({}, n.add), mode = drvMode(n.driver);
    const wifi = link === 'wifi' || link === 'espnow';
    const vl53 = A.obstacle && n.obstacle === 'VL53', sonar = A.obstacle && !vl53;
    const needI2c = A.imu || A.power || A.display || vl53;
    const [sdaDef, sclDef] = { 'ESP32': [21, 22], 'ESP32-C6': [6, 7] }[n.chip] || [8, 9];   // mặc định theo chip, giống pins.js
    if (A.line && n.lineAnalog) warn.push('Bản ESP-IDF đọc thanh dò line analog như ngõ logic (gpio_get_level) — đủ cho vạch tương phản cao; muốn đọc mức ADC thì dùng adc_oneshot.');
    if (A.imu && !/MPU|6050|6500|9250/.test(n.imuIc)) warn.push(`IMU ${n.imuIc} khác MPU6050 — code đọc thanh ghi kiểu MPU6050, phải đổi.`);
    const sides = rc ? ['L'] : ['L', 'R'];
    const phys = sd => [sd, sd + '2'].filter(x => x === sd || pt.has('motor' + x + '_IN1') || pt.has('motor' + x + '_PWM'));
    files['include/pins.h'] = pinsH(pt, n);
    files['CMakeLists.txt'] = `cmake_minimum_required(VERSION 3.16)\ninclude($ENV{IDF_PATH}/tools/cmake/project.cmake)\nproject(${n.name.replace(/[^a-zA-Z0-9_-]/g, '_')})\n`;
    const srcs = ['main.c'];
    const driverFile = (name, h, c) => { files[`src/${name}.h`] = h; files[`src/${name}.c`] = c; srcs.push(name + '.c'); };
    if (link === 'bt') driverFile('ble_uart', IDF_BLE_H, IDF_BLE_C);
    if (link === 'rf') driverFile('nrf24', IDF_NRF_H, IDF_NRF_C);
    if (A.display) driverFile('oled', IDF_OLED_H, IDF_OLED_C);
    if (vl53) driverFile('vl53l0x', IDF_VL53_H, IDF_VL53_C);
    files['src/CMakeLists.txt'] = `idf_component_register(SRCS ${srcs.map(s => `"${s}"`).join(' ')} INCLUDE_DIRS "." "../include")\n`;
    files['sdkconfig.defaults'] = 'CONFIG_ESP_TASK_WDT_EN=y\nCONFIG_ESP_TASK_WDT_INIT=y\nCONFIG_ESP_TASK_WDT_TIMEOUT_S=2\nCONFIG_ESP_TASK_WDT_PANIC=y\nCONFIG_FREERTOS_HZ=1000\n' + (/C3|C6|S3/.test(n.chip) ? 'CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y\n' : '')   // log qua USB, không chiếm UART0
      + (link === 'bt' ? 'CONFIG_BT_ENABLED=y\nCONFIG_BT_NIMBLE_ENABLED=y\nCONFIG_BT_NIMBLE_MAX_CONNECTIONS=1\n' + (n.chip === 'ESP32' ? 'CONFIG_BTDM_CTRL_MODE_BLE_ONLY=y\n' : '') : '');

    // LEDC channel allocation
    const ch = []; // macro chân PWM theo thứ tự kênh LEDC
    const chOf = {}; // motor vật lý → [kênh PWM] hoặc [kênh IN1, kênh IN2]
    sides.flatMap(phys).forEach(sd => {
      chOf[sd] = [];
      if (mode === 'dirpwm') { chOf[sd].push(ch.length); ch.push(`PIN_MOTOR${sd}_PWM`); }
      else { chOf[sd].push(ch.length, ch.length + 1); ch.push(`PIN_MOTOR${sd}_IN1`, `PIN_MOTOR${sd}_IN2`); }
    });
    const servoCh = rc ? ch.length : -1;
    const maxCh = /C3|C6/.test(n.chip) ? 6 : 8;
    if (ch.length + (rc ? 1 : 0) > maxCh) warn.push(`Cần ${ch.length + (rc ? 1 : 0)} kênh LEDC nhưng ${n.chip} chỉ có ${maxCh} — ledc_channel_config() báo lỗi và ESP_ERROR_CHECK sẽ abort lúc khởi động. Giảm số motor/servo hoặc đổi sang ESP32/S2/S3.`);
    let c = `// main.c — xe ${n.type} trên ESP-IDF 5.x (${n.chip}, driver ${n.driver}, điều khiển ${link})
// Cấu trúc: task_control (50 Hz) đọc lệnh + cảm biến → motor; ${{ wifi: 'esp_http_server', espnow: 'ESP-NOW callback', bt: 'BLE UART (ble_uart.c)', rf: 'task_control hỏi nRF24 (nrf24.c)' }[link]} cập nhật lệnh.
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "esp_task_wdt.h"
#include "esp_err.h"
#include "nvs_flash.h"
${wifi ? '#include "esp_wifi.h"\n#include "esp_event.h"\n#include "esp_netif.h"\n' : ''}#include "driver/gpio.h"
#include "driver/ledc.h"
${{ wifi: '#include "esp_http_server.h"\n', espnow: '#include "esp_now.h"\n', bt: '#include "ble_uart.h"\n', rf: '#include "nrf24.h"\n' }[link]}${A.can && pt.has('CAN_TX') ? '#include "driver/twai.h"\n' : ''}${needI2c ? '#include "driver/i2c_master.h"\n' : ''}${A.display ? '#include "oled.h"\n' : ''}${vl53 ? '#include "vl53l0x.h"\n' : ''}#include "pins.h"

static const char *TAG = "xe";
#define FAILSAFE_US (500 * 1000)
${link === 'wifi' ? `#define WIFI_AP_SSID "${n.pair.ssid}"   // tên WiFi xe phát ra\n#define WIFI_AP_PASS "${n.pair.pass}"   // mật khẩu ngẫu nhiên riêng của project này (đổi được, >= 8 ký tự)\n` : ''}${link === 'espnow' ? `#define PAIR_KEY ${n.pair.key}   // mã ghép: xe chỉ nhận lệnh kèm đúng mã này (phải giống trong tay-cam/src/main.cpp)\n` : ''}#define MAX_PWM ${n.maxPwm}   // ${n.maxPwm < 255 ? 'đã giới hạn vì pin đầy cao hơn điện áp motor' : 'dùng hết dải'}
#define RAMP_STEP 24   // khởi động mềm: ga đổi tối đa 24/20 ms (~0,2 s lên hết ga)

typedef struct __attribute__((packed)) { int8_t x; int8_t y; uint8_t buttons; } cmd_t;
static volatile cmd_t s_cmd;
static volatile int64_t s_last_cmd_us = 0;

// ---------- PWM (LEDC) ----------
enum { ${ch.map((p, i) => `CH_${i}`).join(', ')}${rc ? ', CH_SERVO' : ''} };
static void pwm_init(void) {
  ledc_timer_config_t t = { .speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_8_BIT,
                            .timer_num = LEDC_TIMER_0, .freq_hz = 20000, .clk_cfg = LEDC_AUTO_CLK };
  ESP_ERROR_CHECK(ledc_timer_config(&t));
  const int pins[] = { ${ch.join(', ')} };
  for (int i = 0; i < ${ch.length}; i++) {
    if (pins[i] < 0) continue;   // chân chưa gán (pins.h = -1): bỏ qua thay vì ESP_ERROR_CHECK abort lúc boot
    ledc_channel_config_t c = { .gpio_num = pins[i], .speed_mode = LEDC_LOW_SPEED_MODE, .channel = (ledc_channel_t)i,
                                .timer_sel = LEDC_TIMER_0, .duty = 0, .hpoint = 0 };
    ESP_ERROR_CHECK(ledc_channel_config(&c));
  }
${rc ? `  // Servo: timer riêng 50 Hz, 14 bit
  ledc_timer_config_t ts = { .speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_14_BIT,
                             .timer_num = LEDC_TIMER_1, .freq_hz = 50, .clk_cfg = LEDC_AUTO_CLK };
  ESP_ERROR_CHECK(ledc_timer_config(&ts));
  ledc_channel_config_t cs = { .gpio_num = PIN_SERVO, .speed_mode = LEDC_LOW_SPEED_MODE, .channel = (ledc_channel_t)CH_SERVO,
                               .timer_sel = LEDC_TIMER_1, .duty = 0, .hpoint = 0 };
  ESP_ERROR_CHECK(ledc_channel_config(&cs));
` : ''}}
static void pwm_set(int ch, uint32_t duty) {
  ledc_set_duty(LEDC_LOW_SPEED_MODE, (ledc_channel_t)ch, duty);
  ledc_update_duty(LEDC_LOW_SPEED_MODE, (ledc_channel_t)ch);
}
${rc ? 'static void servo_us(int us) { pwm_set(CH_SERVO, (uint32_t)us * 16383 / 20000); }\n' : ''}
// ---------- Motor (${n.driver}) ----------
static void motor_init(void) {
  pwm_init();
${mode === 'dirpwm' ? sides.flatMap(phys).map(sd => `  gpio_set_direction(PIN_MOTOR${sd}_IN1, GPIO_MODE_OUTPUT); gpio_set_direction(PIN_MOTOR${sd}_IN2, GPIO_MODE_OUTPUT);\n`).join('') : ''}${n.driver === 'BTS7960' ? sides.flatMap(phys).filter(sd => pt.has(`motor${sd}_EN`)).map(sd => `  gpio_set_direction(PIN_MOTOR${sd}_EN, GPIO_MODE_OUTPUT); gpio_set_level(PIN_MOTOR${sd}_EN, 0);   // EN thấp = thả trôi; motor_set() bật khi có ga\n`).join('') : ''}${mode === 'dirpwm' ? sides.flatMap(phys).map(sd => `  gpio_set_level(PIN_MOTOR${sd}_IN1, 0); gpio_set_level(PIN_MOTOR${sd}_IN2, 0);\n`).join('') : ''}${pt.has('STBY') ? '  gpio_set_direction(PIN_STBY, GPIO_MODE_OUTPUT); gpio_set_level(PIN_STBY, 1);   // bật driver SAU khi IN đã ở mức thấp\n' : ''}${pt.has('STBY2') ? '  gpio_set_direction(PIN_STBY2, GPIO_MODE_OUTPUT); gpio_set_level(PIN_STBY2, 1);\n' : ''}}
static void motor_set(int side, int speed) {   // side 0 = trái, 1 = phải; speed -255..255
  if (speed > 255) speed = 255;
  if (speed < -255) speed = -255;
  uint32_t d = (uint32_t)abs(speed) * MAX_PWM / 255;
${sides.map((sd, i) => phys(sd).map(ps => {
      const k = chOf[ps];
      if (mode === 'dirpwm') return `  if (side == ${i}) {\n    if (d == 0 || speed == 0) { gpio_set_level(PIN_MOTOR${ps}_IN1, 0); gpio_set_level(PIN_MOTOR${ps}_IN2, 0); }   // dừng = thả trôi\n    else if (speed > 0) { gpio_set_level(PIN_MOTOR${ps}_IN2, 0); gpio_set_level(PIN_MOTOR${ps}_IN1, 1); }   // hạ chân cũ trước, không bao giờ IN1 = IN2 = 1\n    else { gpio_set_level(PIN_MOTOR${ps}_IN1, 0); gpio_set_level(PIN_MOTOR${ps}_IN2, 1); }\n    pwm_set(CH_${k[0]}, d);\n  }`;
      const en = n.driver === 'BTS7960' && pt.has(`motor${ps}_EN`) ? ` gpio_set_level(PIN_MOTOR${ps}_EN, speed != 0);` : '';   // dừng → EN thấp, thả trôi (EN cao + PWM 0 = phanh gấp)
      return `  if (side == ${i}) { pwm_set(CH_${k[0]}, speed > 0 ? d : 0); pwm_set(CH_${k[1]}, speed < 0 ? d : 0);${en} }`;
    }).join('\n')).join('\n')}
}
`;
    // link
    if (link === 'wifi' || link === 'bt') c += `
static int clamp127(int v) { return v > 127 ? 127 : (v < -127 ? -127 : v); }
`;
    if (wifi) c += `
// ---------- WiFi chung ----------
static void wifi_base(wifi_mode_t mode) {
  ESP_ERROR_CHECK(esp_netif_init());
  ESP_ERROR_CHECK(esp_event_loop_create_default());
  ${link === 'wifi' ? 'esp_netif_create_default_wifi_ap();' : 'esp_netif_create_default_wifi_sta();'}
  wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
  ESP_ERROR_CHECK(esp_wifi_init(&cfg));
  ESP_ERROR_CHECK(esp_wifi_set_mode(mode));
}
`;
    if (link === 'espnow') c += `
// ---------- ESP-NOW ----------
typedef struct __attribute__((packed)) { uint32_t key; cmd_t c; } packet_t;   // giống tay cầm
static void on_recv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len != sizeof(packet_t)) return;
  packet_t p; memcpy(&p, data, sizeof(p));
  if (p.key != PAIR_KEY) return;   // không phải tay cầm của xe này
  memcpy((void *)&s_cmd, &p.c, sizeof(cmd_t)); s_last_cmd_us = esp_timer_get_time();
}
static void link_init(void) {
  wifi_base(WIFI_MODE_STA);
  ESP_ERROR_CHECK(esp_wifi_start());
  ESP_ERROR_CHECK(esp_now_init());
  ESP_ERROR_CHECK(esp_now_register_recv_cb(on_recv));
  uint8_t mac[6]; esp_wifi_get_mac(WIFI_IF_STA, mac);
  ESP_LOGI(TAG, "ESP-NOW san sang, MAC xe = %02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
}
`;
    if (link === 'wifi') c += `
// ---------- WiFi AP + web joystick: kết nối WIFI_AP_SSID / WIFI_AP_PASS, mở http://192.168.4.1 ----------
static const char PAGE[] = "<!doctype html><meta name=viewport content='width=device-width'><body style='background:#111;color:#eee;text-align:center'>"
  "<h3>XE ESP32</h3><input id=x type=range min=-127 max=127 value=0 style='width:80%'><br>re<br><input id=y type=range min=-127 max=127 value=0 style='width:80%'><br>ga"
  "<script>setInterval(()=>fetch('/cmd?x='+x.value+'&y='+y.value),80);"
  "for(const e of [x,y])e.onpointerup=e.onpointercancel=()=>e.value=0</script>";
static esp_err_t h_root(httpd_req_t *r) { return httpd_resp_send(r, PAGE, HTTPD_RESP_USE_STRLEN); }
static esp_err_t h_cmd(httpd_req_t *r) {
  char q[48], v[8];
  if (httpd_req_get_url_query_str(r, q, sizeof q) == ESP_OK) {
    if (httpd_query_key_value(q, "x", v, sizeof v) == ESP_OK) s_cmd.x = clamp127(atoi(v));
    if (httpd_query_key_value(q, "y", v, sizeof v) == ESP_OK) s_cmd.y = clamp127(atoi(v));
    s_last_cmd_us = esp_timer_get_time();
  }
  return httpd_resp_sendstr(r, "ok");
}
static void link_init(void) {
  wifi_base(WIFI_MODE_AP);
  wifi_config_t ap = { .ap = { .ssid = WIFI_AP_SSID, .password = WIFI_AP_PASS, .max_connection = 2, .authmode = WIFI_AUTH_WPA2_PSK } };
  ap.ap.ssid_len = strlen(WIFI_AP_SSID);
  ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP, &ap));
  ESP_ERROR_CHECK(esp_wifi_start());
  httpd_handle_t s = NULL; httpd_config_t hc = HTTPD_DEFAULT_CONFIG();
  ESP_ERROR_CHECK(httpd_start(&s, &hc));
  httpd_uri_t u1 = { .uri = "/", .method = HTTP_GET, .handler = h_root };
  httpd_uri_t u2 = { .uri = "/cmd", .method = HTTP_GET, .handler = h_cmd };
  httpd_register_uri_handler(s, &u1); httpd_register_uri_handler(s, &u2);
  ESP_LOGI(TAG, "WiFi AP " WIFI_AP_SSID " san sang, mat khau " WIFI_AP_PASS);
}
`;
    if (link === 'bt') c += `
// ---------- BLE UART: mỗi dòng "x,y,nut" (vd "0,100,0") ----------
static void on_line(const char *s) {
  const char *a = strchr(s, ',');
  if (!a) return;
  const char *b = strchr(a + 1, ',');
  s_cmd.x = clamp127(atoi(s));
  s_cmd.y = clamp127(atoi(a + 1));
  s_cmd.buttons = b ? atoi(b + 1) : 0;
  s_last_cmd_us = esp_timer_get_time();
}
static void link_init(void) { ble_uart_init(on_line); }
`;
    if (link === 'rf') c += `
// ---------- nRF24L01: địa chỉ "${n.pair.rfAddr}" (riêng của project này), gói 3 byte x,y,nút ----------
static void link_init(void) {
  static const uint8_t ADDR[5] = { ${[...n.pair.rfAddr].map(c => `'${c}'`).join(', ')} };
  if (!nrf24_init(PIN_SPI_SCK, PIN_SPI_MISO, PIN_SPI_MOSI, PIN_NRF_CS, PIN_NRF_CE, ADDR, sizeof(cmd_t)))
    ESP_LOGE(TAG, "nRF24 khong tra loi - kiem tra day va nguon 3.3V (nen co tu 10uF)");
  else ESP_LOGI(TAG, "nRF24 san sang");
}
static void link_poll(void) {
  uint8_t b[sizeof(cmd_t)];
  for (int i = 0; i < 8 && nrf24_read(b); i++) { memcpy((void *)&s_cmd, b, sizeof(cmd_t)); s_last_cmd_us = esp_timer_get_time(); }
}
`;
    // sensors
    let sinit = '';
    if (A.line) {
      c += `
// ---------- Dò line ----------
static int line_error(int *lost) {
  long sum = 0; int cnt = 0;
  for (int i = 0; i < LINE_COUNT; i++) if (gpio_get_level(LINE_PINS[i])) { sum += (long)i * 200 / (LINE_COUNT > 1 ? LINE_COUNT - 1 : 1) - 100; cnt++; }
  *lost = (cnt == 0);
  return cnt ? sum / cnt : 0;
}
`;
      sinit += '  for (int i = 0; i < LINE_COUNT; i++) { gpio_reset_pin(LINE_PINS[i]); gpio_set_direction(LINE_PINS[i], GPIO_MODE_INPUT); }\n';
    }
    if (needI2c) {
      c += `
// ---------- I2C (driver/i2c_master.h) ----------
static i2c_master_bus_handle_t s_i2c;
static void i2c_init(void) {
  i2c_master_bus_config_t c = { .i2c_port = I2C_NUM_0, .sda_io_num = ${pt.has('I2C_SDA') ? 'PIN_I2C_SDA' : sdaDef}, .scl_io_num = ${pt.has('I2C_SCL') ? 'PIN_I2C_SCL' : sclDef},
                                .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7, .flags.enable_internal_pullup = true };
  if (i2c_new_master_bus(&c, &s_i2c) != ESP_OK) { s_i2c = NULL; ESP_LOGE(TAG, "I2C khoi tao loi"); }
}
`;
      sinit += '  i2c_init();\n';
      if (A.imu || A.power) c += `static i2c_master_dev_handle_t i2c_add(uint8_t addr) {
  i2c_device_config_t d = { .dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = addr, .scl_speed_hz = 400000 };
  i2c_master_dev_handle_t h = NULL;
  if (s_i2c) i2c_master_bus_add_device(s_i2c, &d, &h);
  return h;
}
static esp_err_t i2c_rd(i2c_master_dev_handle_t dev, uint8_t reg, uint8_t *buf, size_t n) {
  if (!dev) return ESP_FAIL;
  return i2c_master_transmit_receive(dev, &reg, 1, buf, n, 20);
}
`;
      if (A.imu) {
        c += 'static i2c_master_dev_handle_t s_imu;\nstatic float imu_gz(void) { uint8_t b[2]; if (i2c_rd(s_imu, 0x47, b, 2) != ESP_OK) return 0; return (int16_t)(b[0] << 8 | b[1]) / 131.0f; }\n';
        sinit += '  s_imu = i2c_add(0x68);\n  if (s_imu) { const uint8_t w[2] = {0x6B, 0}; i2c_master_transmit(s_imu, w, 2, 20); }   // đánh thức MPU6050\n';
      }
      if (A.power) {
        c += `static i2c_master_dev_handle_t s_ina;
static int16_t ina_rd(uint8_t reg) { uint8_t b[2]; if (i2c_rd(s_ina, reg, b, 2) != ESP_OK) return 0; return (int16_t)(b[0] << 8 | b[1]); }
static float bat_volt(void) { return ${inaVolt(n, 'ina_rd')}; }   // ${inaName(n)}
`;
        sinit += '  s_ina = i2c_add(0x40);\n';
      }
      if (A.display) sinit += '  if (!oled_init(s_i2c)) ESP_LOGW(TAG, "Khong thay OLED 0x3C (kiem tra day I2C)");\n';
    }
    if (vl53) sinit += '  if (!vl53_init(s_i2c)) ESP_LOGW(TAG, "Khong thay VL53L0X (kiem tra day I2C)");\n';
    if (sonar) {
      c += `
// ---------- HC-SR04 (ECHO 5V → chia áp!) ----------
static int distance_cm(void) {
  gpio_set_level(PIN_TRIG, 1); esp_rom_delay_us(10); gpio_set_level(PIN_TRIG, 0);
  int64_t t0 = esp_timer_get_time();
  while (!gpio_get_level(PIN_ECHO)) if (esp_timer_get_time() - t0 > 25000) return 999;
  int64_t t1 = esp_timer_get_time();
  while (gpio_get_level(PIN_ECHO)) if (esp_timer_get_time() - t1 > 25000) return 999;
  return (int)((esp_timer_get_time() - t1) / 58);
}
`;
      c = c.replace('#include "driver/gpio.h"', '#include "driver/gpio.h"\n#include "esp_rom_sys.h"');
      sinit += '  gpio_set_direction(PIN_TRIG, GPIO_MODE_OUTPUT); gpio_set_direction(PIN_ECHO, GPIO_MODE_INPUT);\n';
    }
    if (A.encoder) {
      const es = sides.filter(sd => pt.has(`enc${sd}_A`) && pt.has(`enc${sd}_B`));
      c += `
// ---------- Encoder (ngắt GPIO) + PID ----------
static volatile long s_enc[2];   // số xung encoder — dùng với pid_step() để giữ tốc độ
${es.map((sd, i) => `static void IRAM_ATTR isr_${sd}(void *a) { s_enc[${i}] += gpio_get_level(PIN_ENC${sd}_B) ? 1 : -1; }`).join('\n')}
typedef struct { float kp, ki, kd, i, prev; } pid_t_;
__attribute__((unused)) static float pid_step(pid_t_ *p, float target, float now, float dt) {
  float e = target - now;
  p->i += e * dt;
  if (p->i > 200) p->i = 200;
  if (p->i < -200) p->i = -200;
  float d = (e - p->prev) / dt; p->prev = e; return p->kp * e + p->ki * p->i + p->kd * d;
}
`;
      sinit += '  gpio_install_isr_service(0);\n' + es.map(sd => `  { gpio_config_t g = { .pin_bit_mask = (1ULL << PIN_ENC${sd}_A) | (1ULL << PIN_ENC${sd}_B), .mode = GPIO_MODE_INPUT, .pull_up_en = 1, .intr_type = GPIO_INTR_DISABLE };
    gpio_config(&g); gpio_set_intr_type(PIN_ENC${sd}_A, GPIO_INTR_POSEDGE); gpio_isr_handler_add(PIN_ENC${sd}_A, isr_${sd}, NULL); }\n`).join('');
    }
    const canOn = A.can && pt.has('CAN_TX');
    if (A.can && !canOn) warn.push('Thiếu chân CAN_TX/CAN_RX — bỏ phần CAN.');
    if (canOn) {
      c += `
// ---------- CAN (TWAI) 500 kbit/s ----------
static int s_can_ok = 0;
static void can_init(void) {
  twai_general_config_t g = TWAI_GENERAL_CONFIG_DEFAULT(PIN_CAN_TX, PIN_CAN_RX, TWAI_MODE_NORMAL);
  twai_timing_config_t t = TWAI_TIMING_CONFIG_500KBITS();
  twai_filter_config_t f = TWAI_FILTER_CONFIG_ACCEPT_ALL();
  s_can_ok = twai_driver_install(&g, &t, &f) == ESP_OK && twai_start() == ESP_OK;
  ESP_LOGI(TAG, "CAN %s", s_can_ok ? "OK" : "LOI");
}
static void can_status(int16_t l, int16_t r, uint16_t mv) {
  if (!s_can_ok) return;
  twai_message_t m = { .identifier = 0x100, .data_length_code = 6 };
  m.data[0] = (uint8_t)(l >> 8); m.data[1] = (uint8_t)l; m.data[2] = (uint8_t)(r >> 8);
  m.data[3] = (uint8_t)r; m.data[4] = (uint8_t)(mv >> 8); m.data[5] = (uint8_t)mv;
  twai_transmit(&m, 0);
}
`;
      sinit += '  can_init();\n';
    }
    // control task
    c += `
// ---------- Task điều khiển 50 Hz ----------
static void task_control(void *arg) {
  TickType_t last = xTaskGetTickCount();
${A.obstacle ? '  int dist = 999;\n' : ''}  int k = 0, cur_l = 0${rc ? '' : ', cur_r = 0'};
  esp_task_wdt_add(NULL);   // đăng ký watchdog (task tạo SAU khi WiFi/link init xong); treo >2 s → panic/reset
  for (;;) {
    esp_task_wdt_reset();
${link === 'rf' ? '    link_poll();\n' : ''}    int x = s_cmd.x, y = s_cmd.y;
    int alive = esp_timer_get_time() - s_last_cmd_us < FAILSAFE_US;
${A.line ? `    if (alive && (s_cmd.buttons & 1)) { int lost; int e = line_error(&lost); x = lost ? 0 : e * 9 / 10; y = lost ? 0 : 70; }
` : ''}    int estop = !alive;   // dừng khẩn: ga = 0 ngay, không ramp
    if (!alive) { x = 0; y = 0; }
${A.obstacle ? `    if (k % 3 == 0) dist = ${vl53 ? 'vl53_distance_cm' : 'distance_cm'}();\n    if (y > 0 && dist < 15) { y = 0; estop = 1; }\n` : ''}${rc ? `    int left = y * 2, right = left;
` : `    int left = (y + x) * 2, right = (y - x) * 2;
`}    // khởi động mềm (riêng dừng khẩn thì cắt ngay)
    cur_l += left > cur_l + RAMP_STEP ? RAMP_STEP : (left < cur_l - RAMP_STEP ? -RAMP_STEP : left - cur_l);
${rc ? '' : '    cur_r += right > cur_r + RAMP_STEP ? RAMP_STEP : (right < cur_r - RAMP_STEP ? -RAMP_STEP : right - cur_r);\n'}    if (estop) { cur_l = 0;${rc ? '' : ' cur_r = 0;'} }
${rc ? `    motor_set(0, cur_l);
    servo_us(1500 + x * 400 / 127);
` : `    motor_set(0, cur_l); motor_set(1, cur_r);
`}    if (++k % 10 == 0) {
${A.power ? '      float v = bat_volt();\n' : ''}      ESP_LOGI(TAG, "%s x=%d y=%d L=%d R=%d${A.power ? ' pin=%.2fV' : ''}", alive ? "OK" : "MAT LENH", x, y, left, right${A.power ? ', v' : ''});
${canOn ? `      can_status(left, right, ${A.power ? '(uint16_t)(v * 1000)' : '0'});\n` : ''}${A.imu ? '      ESP_LOGI(TAG, "gz=%.1f do/s", imu_gz());\n' : ''}${A.display ? `      char a[40], b[40];
      snprintf(a, sizeof a, "%s x=%d y=%d", alive ? "OK" : "MAT LENH", x, y);
      snprintf(b, sizeof b, ${A.power ? '"Pin %.2fV", v' : '"L=%d R=%d", left, right'});
      oled_show(a, b);
` : ''}    }
    vTaskDelayUntil(&last, pdMS_TO_TICKS(20));
  }
}

void app_main(void) {
  esp_err_t e = nvs_flash_init();
  if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) { nvs_flash_erase(); nvs_flash_init(); }
  motor_init();
${rc ? '  servo_us(1500);\n' : ''}${sinit}  link_init();
  xTaskCreate(task_control, "control", 6144, NULL, 5, NULL);
  ESP_LOGI(TAG, "Xe san sang");
}
`;
    files['src/main.c'] = c;
    return { files, libs: [], warn, link };
  }

  // ---------- Tay cầm ESP-NOW ----------
  // Tay cầm cùng dòng chip với xe (ESP-NOW cần WiFi: ESP32, S2, S3, C3, C6). Chân ADC1, tránh chân strapping.
  // ESP8266 chỉ có 1 ngõ ADC nên không làm tay cầm 2 trục được -> dùng ESP32-C3.
  const PADS = {
    'ESP32':    { board: 'esp32dev', jx: 34, jy: 35, btn: 27, cdc: false, name: 'ESP32 DevKit' },
    'ESP32-S2': { board: 'esp32-s2-saola-1', jx: 1, jy: 2, btn: 4, cdc: false, name: 'ESP32-S2' },
    'ESP32-S3': { board: 'esp32-s3-devkitc-1', jx: 1, jy: 2, btn: 4, cdc: true, name: 'ESP32-S3' },
    'ESP32-C3': { board: 'esp32-c3-devkitm-1', jx: 0, jy: 1, btn: 3, cdc: true, name: 'ESP32-C3 SuperMini' },
    'ESP32-C6': { board: 'esp32-c6-devkitc-1', jx: 0, jy: 1, btn: 3, cdc: true, name: 'ESP32-C6' }
  };
  function padFor(chip) { return PADS[chip] || PADS['ESP32-C3']; }
  function controller(chip, key) {
    const f = {}, P = padFor(chip);
    f['tay-cam/platformio.ini'] = `; Tay cầm ESP-NOW — ${P.name}
[env:tay-cam]
platform = ${ARDUINO_PLATFORM}
board = ${P.board}
framework = arduino
monitor_speed = 115200
${P.cdc ? usbFlags(P.board) : ''}`;
    f['tay-cam/src/main.cpp'] = `// Tay cầm ESP-NOW: joystick X → GPIO${P.jx}, Y → GPIO${P.jy} (ADC1), nút → GPIO${P.btn} (nối xuống GND)
// Gửi broadcast kèm PAIR_KEY: chỉ xe có cùng mã (sinh cùng lần tải) nhận lệnh, không cần điền MAC.
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>

#define PIN_JX ${P.jx}
#define PIN_JY ${P.jy}
#define PIN_BTN ${P.btn}
#define PAIR_KEY ${key}   // mã ghép: phải giống PAIR_KEY của xe
uint8_t XE_MAC[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};   // FF... = broadcast

typedef struct __attribute__((packed)) { int8_t x; int8_t y; uint8_t buttons; } Cmd;
typedef struct __attribute__((packed)) { uint32_t key; Cmd c; } Packet;   // giống xe
static int cx = 2048, cy = 2048;   // tâm joystick, đo lúc khởi động
static bool lastBtn = false; static uint8_t mode = 0;

static int8_t axis(int raw, int center) {
  int v = (raw - center) * 127 / 2048;
  if (abs(v) < 8) v = 0;   // vùng chết quanh tâm
  return (int8_t)constrain(v, -127, 127);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BTN, INPUT_PULLUP);
  analogReadResolution(12);
  delay(200);
  cx = analogRead(PIN_JX); cy = analogRead(PIN_JY);   // đừng chạm joystick khi bật
  WiFi.mode(WIFI_STA);
  if (esp_now_init() != ESP_OK) { Serial.println("ESP-NOW loi"); return; }
  esp_now_peer_info_t p = {};
  memcpy(p.peer_addr, XE_MAC, 6); p.channel = 0; p.encrypt = false;
  esp_now_add_peer(&p);
  Serial.print("Tay cam MAC = "); Serial.println(WiFi.macAddress());
}

void loop() {
  bool b = digitalRead(PIN_BTN) == LOW;
  if (b && !lastBtn) mode ^= 1;   // bấm nút: bật/tắt chế độ tự dò line (bit 0)
  lastBtn = b;
  Packet pk = { PAIR_KEY, { axis(analogRead(PIN_JX), cx), axis(analogRead(PIN_JY), cy), mode } };
  esp_now_send(XE_MAC, (uint8_t *)&pk, sizeof(pk));
  delay(20);   // 50 lần/giây
}
`;
    return f;
  }

  // ---------- README ----------
  function readme(n, pt, style, warn, libs, link) {
    const rows = Object.keys(pt.P).map(r => { const p = pt.P[r]; return `| ${r} | GPIO${p.gpio} | ${p.dir || ''} | ${p.note || ''} |`; }).join('\n');
    const linkTxt = { bt: n.chip === 'ESP32' && style !== 'espidf' ? 'Bluetooth Classic (app "Serial Bluetooth Terminal", gửi `x,y,nut` + xuống dòng, vd `0,100,0`)' : 'BLE UART (app "Serial Bluetooth Terminal" chế độ BLE hoặc nRF Connect, gửi `x,y,nut`)', wifi: `WiFi: điện thoại kết nối mạng \`${n.pair.ssid}\` (mật khẩu \`${n.pair.pass}\`) rồi mở http://192.168.4.1`, espnow: 'ESP-NOW với tay cầm trong thư mục `tay-cam/`', rf: `nRF24L01 (địa chỉ "${n.pair.rfAddr}", gói 3 byte x,y,nút)` }[link];
    return `# ${n.name} — code sinh tự động

- Chip: **${n.chip}** · Driver: **${n.driver}** · Kiểu xe: **${n.type}** · Kiểu code: **${style === 'espidf' ? 'ESP-IDF 5.x' : 'Arduino (core 3.x)'}**
- Điều khiển: ${linkTxt}
- Chức năng: ${Object.keys(n.add).filter(k => n.add[k]).join(', ') || 'chỉ chạy tay'}

## Đấu dây
| Vai trò | Chân | Hướng | Ghi chú |
|---|---|---|---|
${rows || '| (chưa có sơ đồ chân) | | | |'}

Đổi chân trong \`include/pins.h\` nếu đấu khác.

## Mở và nạp code
1. Cài VS Code + extension **PlatformIO IDE**.
2. File → Open Folder → chọn thư mục này (thư mục có \`platformio.ini\`).
3. Lần đầu PlatformIO tự tải toolchain${libs.length ? ' và thư viện (' + libs.join(', ') + ')' : ''} — cần mạng, chờ vài phút.
4. Cắm board, bấm ✓ (Build) rồi → (Upload). Mở Serial Monitor 115200 để xem log.
${style === 'arduino' && n.chip !== 'ESP8266' ? '\n> Code dùng **Arduino-ESP32 core 3.x** (hàm `ledcAttach`/`ledcWrite(pin, duty)`). platformio.ini đã trỏ tới bản pioarduino; nếu dùng platform `espressif32` chính thức (core 2.x) sẽ báo lỗi ledcAttach.\n' : ''}
${link === 'espnow' ? `## Tay cầm ESP-NOW (thư mục \`tay-cam/\`)
- Tay cầm dùng board ${padFor(n.padChip || n.chip).name} (${n.padChip ? 'chip tay cầm do anh chọn, độc lập với chip xe' : 'cùng dòng chip với xe; ESP8266 không có đủ ngõ ADC nên dùng ESP32-C3'}): joystick X → GPIO${padFor(n.padChip || n.chip).jx}, Y → GPIO${padFor(n.padChip || n.chip).jy}, nút → GPIO${padFor(n.padChip || n.chip).btn} (nối GND khi bấm).
- Mở \`tay-cam/\` thành project riêng trong VS Code rồi nạp như trên.
- Tay cầm gửi **broadcast** kèm mã ghép \`PAIR_KEY\`; xe chỉ nhận đúng mã nên không cần điền MAC và các xe không lẫn lệnh. **Xe và tay cầm phải nạp từ cùng một lần tải** (hoặc đặt \`PAIR_KEY\` hai bên giống nhau).
- Giữ yên joystick lúc bật tay cầm (để đo tâm). Bấm nút: bật/tắt chế độ tự dò line.
` : ''}
## An toàn
- **Motor lấy điện từ pin qua driver, KHÔNG lấy từ USB/5V của ESP.**
- **Nối chung GND** giữa pin, driver, ESP và cảm biến.
- HC-SR04: chân **ECHO ra 5V** — chia áp (vd 1 kΩ nối tiếp + 2 kΩ xuống GND) trước khi vào ESP.
- Lần đầu chạy thử: kê bánh xe lên khỏi mặt bàn. Mất lệnh quá 0,5 s hoặc gặp vật cản thì xe **dừng ngay** (không ramp); có watchdog 2 s tự reset nếu vòng lặp bị treo (chân motor khởi động ở mức an toàn).
- \`MAX_PWM\` = **${n.maxPwm}**${n.maxPwm < 255 ? ' (đã tự giới hạn vì pin đầy cao hơn điện áp motor — đừng tăng lên 255)' : ''}. Đổi pin cao áp hơn thì giảm lại.
${link === 'wifi' ? '- **Bảo mật WiFi:** mật khẩu được tạo ngẫu nhiên cho riêng project này (`WIFI_AP_PASS` trong Arduino: `include/config.h`; ESP-IDF: đầu `src/main.c`). Ai biết mật khẩu và đứng gần xe đều điều khiển được, nên đừng đăng README hay file code lên chỗ công khai. Tải lại project thì tên WiFi và mật khẩu đổi theo.\n' : ''}${link === 'espnow' ? '- **Bảo mật ESP-NOW:** xe chỉ nhận lệnh có đúng `PAIR_KEY` (tạo ngẫu nhiên cho project này). Gói tin **không mã hóa**: người dùng thiết bị bắt sóng vẫn đọc được mã và giả lệnh, nên đây là chống điều khiển nhầm/phá chơi, không phải bảo mật tuyệt đối. Tải lại project thì mã đổi, phải nạp lại cả xe và tay cầm.\n' : ''}${link === 'rf' ? '- **Địa chỉ nRF24:** mỗi project một địa chỉ ngẫu nhiên nên các xe không lẫn nhau; tay cầm phải dùng đúng địa chỉ này. Sóng **không mã hóa**, người bắt sóng vẫn dò ra được địa chỉ. Tải lại project thì địa chỉ đổi.\n' : ''}- **Pin yếu / quá dòng chỉ ghi log, KHÔNG tự cắt:** code chỉ in cảnh báo điện áp pin thấp hoặc dòng cao ra Serial/log, không tự ngắt motor. Tự theo dõi pin (Li-ion không xả dưới ~3,0 V/cell) và dừng xe khi pin yếu hoặc driver nóng.
- Code có **khởi động mềm** (\`RAMP_STEP\`): ga tăng dần ~0,2 s để giảm dòng đỉnh qua driver.${n.add.encoder ? ' Có **chống kẹt bánh**: cấp ga mà encoder không quay quá 0,5 s thì ngắt motor 1 s.' : ' Không có encoder nên không tự phát hiện kẹt bánh — đừng giữ ga khi xe bị chặn.'}
${warn.length ? '\n## Lưu ý khi sinh code\n' + warn.map(w => '- ' + w).join('\n') + '\n' : ''}`;
  }

  // ---------- API ----------
  // Vai trò chân của pins.js (web) → tên vai trò dùng trong code
  const MOT = ['L', 'R', 'L2', 'R2'];
  function mapRole(r) {
    r = String(r); let m;
    if ((m = /^motor(\d)_(pwm|in1|in2|en)$/i.exec(r))) return 'motor' + (MOT[+m[1]] || m[1]) + '_' + m[2].toUpperCase();
    if ((m = /^stby(\d)$/i.exec(r))) return m[1] === '1' ? 'STBY' : 'STBY' + m[1];
    if ((m = /^enc(\d)_(a|b)$/i.exec(r))) return 'enc' + (MOT[+m[1]] || m[1]) + '_' + m[2].toUpperCase();
    if ((m = /^line(\d+)$/i.exec(r))) return 'line_' + m[1];
    const t = { i2c_sda: 'I2C_SDA', i2c_scl: 'I2C_SCL', us_trig: 'trig', us_echo: 'echo', spi_sck: 'SPI_SCK', spi_miso: 'SPI_MISO', spi_mosi: 'SPI_MOSI', rf_csn: 'nrf_CS', rf_ce: 'nrf_CE', can_tx: 'CAN_TX', can_rx: 'CAN_RX' };
    return t[r] || r;
  }
  // Chuẩn hoá đầu vào: chấp nhận cả APP_STATE của web ({cfg:{...form, pinCfg}, pins:{pins:[...]}, bom:[{key,label,qty,item}]})
  function adapt(o) {
    const cfg = Object.assign({}, o.cfg || {});
    const pc = cfg.pinCfg || {};
    ['chip', 'driver'].forEach(k => { if (pc[k] && !cfg[k]) cfg[k] = pc[k]; });
    if (pc.line && cfg.lineAnalog == null) cfg.lineAnalog = !!pc.line.analog;
    if (pc.obstacle && !cfg.obstacle) cfg.obstacle = pc.obstacle;
    let pins = o.pins;
    if (pins && !Array.isArray(pins)) pins = pins.pins || [];
    pins = (pins || []).filter(p => p && typeof p.gpio === 'number').map(p => Object.assign({}, p, { role: mapRole(p.role) }));
    const bom = (o.bom || []).map(b => { const it = b.item || {}; return { key: b.key, label: b.label, qty: b.qty || 1, name: b.name || it.n || '', price: b.price || it.p || '', shop: b.shop || it.shop || '', link: b.link || it.u || '', item: it }; });
    const get = k => (bom.find(b => b.key === k) || {}).item || null;
    if (!cfg.powerIc && get('power')) cfg.powerIc = (get('power').ic || get('power').n || '');
    if (!cfg.imuIc && get('imu')) cfg.imuIc = (get('imu').ic || get('imu').n || '');
    // Giới hạn duty khi pin đầy cao hơn điện áp motor (giống cảnh báo của bộ tính)
    if (cfg.maxPwm == null) {
      const mot = get('motor'), bat = get('battery'), batQ = (bom.find(b => b.key === 'battery') || {}).qty || 1;
      const Vm = mot ? (+mot.v || 6) : null;   // như bộ tính: motor không ghi áp thì coi là 6 V
      const S = bat ? (bat.s > 1 ? bat.s : (bat.s === 1 ? batQ : null)) : null;
      cfg.maxPwm = Vm && S && S * 4.2 > Vm * 1.25 ? Math.round(255 * Vm / (S * 4.2)) : 255;
    }
    return { cfg, pins, bom };
  }

  function generateProject(o) {
    o = Object.assign({}, o || {}, adapt(o || {}));
    const n = norm(o.cfg);
    n.padChip = /^ESP32(-(S2|S3|C3|C6))?$/.test(o.padChip || '') ? o.padChip : '';
    let style = o.style === 'espidf' ? 'espidf' : 'arduino';
    const extraWarn = [];
    if (style === 'espidf' && n.chip === 'ESP8266') { style = 'arduino'; extraWarn.push('ESP8266 không chạy ESP-IDF 5 — tự chuyển sang Arduino.'); }
    n.pair = makePair();
    const pt = pinTools(o.pins);
    const r = style === 'espidf' ? espidf(n, pt) : arduino(n, pt);
    const warn = extraWarn.concat(r.warn);
    const files = {};
    files['platformio.ini'] = iniFor(n, style, r.libs);
    Object.assign(files, r.files);
    if (r.link === 'espnow') Object.assign(files, controller(n.padChip || n.chip, n.pair.key));
    if (o.bom && o.bom.length) files['BOM.csv'] = 'hang_muc,ten,so_luong,don_gia,shop,link\n' + o.bom.map(b => [b.label || b.key, b.name || b.n, b.qty || 1, b.price || b.p || '', b.shop || '', b.link || ''].map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n';
    // Chân code cần mà sơ đồ chân không có (thường do hết GPIO): khai báo -1 để vẫn build được + cảnh báo rõ
    if (files['include/pins.h']) {
      const defd = new Set([...files['include/pins.h'].matchAll(/^#define (PIN_\w+)/gm)].map(x => x[1]));
      const miss = new Set();
      Object.keys(files).forEach(k => { if (/\.(c|cpp|h)$/.test(k) && !/^tay-cam\//.test(k)) (files[k].match(/\bPIN_[A-Z0-9_]+\b/g) || []).forEach(p => { if (!defd.has(p) && !new RegExp('#define ' + p + '\\b').test(files[k])) miss.add(p); }); });
      if (miss.size) {
        files['include/pins.h'] += '\n// ===== CHƯA CÓ CHÂN (hết GPIO trống trên chip này) — chức năng dùng các chân dưới đây sẽ KHÔNG chạy =====\n' +
          [...miss].map(p => `#define ${p} -1\n#warning "${p} chua co chan GPIO - xem README"`).join('\n') + '\n';
        warn.push(`Thiếu GPIO cho: ${[...miss].join(', ')} — chip không đủ chân cho tất cả chức năng đã chọn. Bớt chức năng hoặc chọn ESP32/ESP32-S3 DevKit nhiều chân hơn.`);
      }
    }
    files['README.md'] = readme(n, pt, style, warn, r.libs, r.link);
    const name = (n.name + '-' + n.chip + '-' + style).toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const pref = {};
    Object.keys(files).forEach(k => pref[name + '/' + k] = files[k]);
    return { name, files: pref, warnings: warn };
  }

  // ---------- ZIP (STORE) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function makeZip(files) {
    const enc = new TextEncoder();
    const d = new Date();
    const dtime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const ddate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const chunks = [], central = []; let off = 0;
    const u16 = (a, v) => a.push(v & 255, (v >> 8) & 255);
    const u32 = (a, v) => a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
    Object.keys(files).forEach(path => {
      const nm = enc.encode(path), data = typeof files[path] === 'string' ? enc.encode(files[path]) : files[path];
      const crc = crc32(data);
      const h = []; u32(h, 0x04034b50); u16(h, 20); u16(h, 0x0800); u16(h, 0); u16(h, dtime); u16(h, ddate); u32(h, crc); u32(h, data.length); u32(h, data.length); u16(h, nm.length); u16(h, 0);
      chunks.push(new Uint8Array(h), nm, data);
      const c = []; u32(c, 0x02014b50); u16(c, 20); u16(c, 20); u16(c, 0x0800); u16(c, 0); u16(c, dtime); u16(c, ddate); u32(c, crc); u32(c, data.length); u32(c, data.length); u16(c, nm.length); u16(c, 0); u16(c, 0); u16(c, 0); u16(c, 0); u32(c, 0); u32(c, off);
      central.push(new Uint8Array(c), nm);
      off += h.length + nm.length + data.length;
    });
    const cdSize = central.reduce((s, a) => s + a.length, 0);
    const e = []; u32(e, 0x06054b50); u16(e, 0); u16(e, 0); u16(e, Object.keys(files).length); u16(e, Object.keys(files).length); u32(e, cdSize); u32(e, off); u16(e, 0);
    const all = chunks.concat(central, [new Uint8Array(e)]);
    if (typeof Blob !== 'undefined' && typeof window !== 'undefined') return new Blob(all, { type: 'application/zip' });
    const tot = all.reduce((s, a) => s + a.length, 0), out = new Uint8Array(tot); let p = 0;
    all.forEach(a => { out.set(a, p); p += a.length; });
    return out;
  }

  const api = { generateProject, makeZip, crc32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') { window.generateProject = generateProject; window.makeZip = makeZip; }
})(this);
