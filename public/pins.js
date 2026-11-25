// Tự gán chân GPIO cho ESP theo cấu hình xe — dùng chung cho trang web và test bằng node
(function (root) {
  // Bảng chân theo chip. pref: chân an toàn (ưu tiên); strap: chân strapping (dùng sau cùng);
  // inOnly: chỉ vào; adc: chân ADC dùng được khi bật Wi-Fi; i2c/spi/uart mặc định của Arduino core.
  const CHIPS = {
    'ESP32': {
      pref: [13, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 4, 14],   // GPIO14 xuất PWM ngắn lúc boot → để cuối
      strap: [5, 15, 2, 0, 12], inOnly: [34, 35, 36, 39], adc: [32, 33, 34, 35, 36, 39],
      i2c: [21, 22], spi: { sck: 18, miso: 19, mosi: 23 }, uart2: [16, 17], pwmCh: 16,
      notes: { 12: 'GPIO12 là strapping (điện áp flash) — không kéo lên lúc khởi động', 0: 'GPIO0 strapping/nút BOOT', 2: 'GPIO2 strapping, nối LED onboard', 15: 'GPIO15 strapping (log khởi động)', 5: 'GPIO5 strapping (thường ổn khi dùng làm CS)' },
      avoidNote: 'Đã tránh GPIO6–11 (flash), GPIO1/3 (UART0 nạp code); ADC2 không dùng được khi bật Wi-Fi nên analog chỉ gán vào ADC1 (32–39).'
    },
    'ESP32-S3': {
      pref: [4, 5, 6, 7, 15, 16, 17, 18, 8, 9, 10, 11, 12, 13, 14, 1, 2, 21, 38, 39, 40, 41, 42, 47, 48],
      strap: [0, 3, 45, 46], inOnly: [], adc: [1, 2, 4, 5, 6, 7, 8, 9, 10],
      i2c: [8, 9], spi: { sck: 12, miso: 13, mosi: 11 }, uart2: [17, 18], pwmCh: 8,
      notes: { 0: 'GPIO0 strapping/nút BOOT', 3: 'GPIO3 strapping (JTAG)', 45: 'GPIO45 strapping (điện áp flash)', 46: 'GPIO46 strapping' },
      avoidNote: 'GPIO48 nối LED RGB trên DevKitC-1 v1.0 (v1.1 là GPIO38). Đã tránh GPIO19/20 (USB), GPIO26–32 (flash), GPIO33–37 (PSRAM octal trên bản N16R8/N8R8), GPIO43/44 (UART0).'
    },
    'ESP32-C3': {
      pref: [0, 1, 3, 4, 5, 6, 7, 10, 20, 21],
      strap: [8, 9, 2], inOnly: [], adc: [0, 1, 2, 3, 4], console: [20, 21],
      i2c: [8, 9], spi: { sck: 4, miso: 5, mosi: 6 }, uart2: [20, 21], pwmCh: 6,
      notes: { 8: 'GPIO8 strapping + LED onboard — phải ở mức cao lúc khởi động (I2C có điện trở kéo lên là ổn)', 9: 'GPIO9 strapping/nút BOOT', 2: 'GPIO2 strapping — không kéo xuống lúc khởi động' },
      avoidNote: 'Đã tránh GPIO18/19 (USB), GPIO12–17 (flash). GPIO20/21 là UART0 — SuperMini nạp qua USB nên vẫn dùng được.'
    },
    'ESP32-C6': {
      pref: [0, 1, 2, 3, 6, 7, 10, 11, 18, 19, 20, 21, 22, 23],
      strap: [4, 5, 8, 9, 15], inOnly: [], adc: [0, 1, 2, 3, 4, 5, 6],
      i2c: [6, 7], spi: { sck: 21, miso: 20, mosi: 19 }, uart2: [16, 17], pwmCh: 6,
      notes: { 8: 'GPIO8 strapping + LED RGB', 9: 'GPIO9 strapping/nút BOOT', 4: 'GPIO4 strapping', 5: 'GPIO5 strapping', 15: 'GPIO15 strapping' },
      avoidNote: 'Đã tránh GPIO12/13 (USB), GPIO16/17 (UART0), GPIO24–30 (flash).'
    },
    'ESP8266': {
      pref: [5, 4, 14, 12, 13],
      strap: [16, 15, 0, 2], inOnly: [], adc: ['A0'],
      i2c: [4, 5], spi: { sck: 14, miso: 12, mosi: 13 }, uart2: [], pwmCh: 8,
      notes: { 16: 'GPIO16 (D0) không có PWM/ngắt', 15: 'GPIO15 (D8) strapping — phải ở mức thấp lúc khởi động', 0: 'GPIO0 (D3) strapping — phải cao lúc khởi động', 2: 'GPIO2 (D4) strapping + LED' },
      avoidNote: 'ESP8266 rất ít chân: chỉ 1 ADC (A0), không có CAN; nên dùng ESP32 nếu cần nhiều cảm biến.'
    }
  };
  CHIPS['ESP32-S2'] = Object.assign({}, CHIPS['ESP32-S3'], {
    pref: [4, 5, 6, 7, 15, 16, 17, 18, 8, 9, 10, 11, 12, 13, 14, 1, 2, 21, 38, 39, 40, 41, 42, 3],
    strap: [0, 45, 46], inOnly: [46], pwmCh: 8,
    notes: { 0: 'GPIO0 strapping/nút BOOT', 45: 'GPIO45 strapping (điện áp VDD_SPI)', 46: 'GPIO46 chỉ-vào, strapping (phải thả nổi/mức thấp lúc nạp code)' },
    avoidNote: 'Đã tránh GPIO19/20 (USB), GPIO26–32 (flash/PSRAM), GPIO33–37 (octal), GPIO43/44 (UART0). GPIO46 chỉ-vào.'
  });

  function cfgFrom(inp, res, pick) {
    // inp: form; res: kết quả selectParts; pick(slot) -> lựa chọn đang chọn
    const get = k => { const s = res.slots.find(x => x.key === k); return s ? (pick ? pick(s) : s.opts[0]) : null; };
    const esp = get('esp') || {};
    const drv = get('driver') || {};
    const line = get('line'), obs = get('obstacle');
    const ic = (drv.ic || '') + ' ' + (drv.n || '');
    const driver = /TB6612/i.test(drv.ic || '') ? 'TB6612' : /L298/i.test(ic) ? 'L298N' : /BTS7960/i.test(ic) ? 'BTS7960' : /DRV8871/i.test(ic) ? 'DRV8871' : /MX1508|DRV8833|L9110/i.test(ic) ? (ic.match(/MX1508|DRV8833|L9110/i)[0].toUpperCase()) : /TB6612/i.test(ic) ? 'TB6612' : 'DRV8833';
    const i2c = [];
    if ((inp.addons || []).includes('imu')) i2c.push((get('imu') || {}).ic || 'IMU');
    if ((inp.addons || []).includes('display')) i2c.push('OLED');
    if ((inp.addons || []).includes('power')) i2c.push((get('power') || {}).ic || 'INA219');
    let obstacle = null;
    if (obs) { if (/VL53|ToF|laser/i.test(obs.ic + ' ' + obs.n)) { obstacle = 'VL53'; i2c.push('VL53L0X'); } else obstacle = 'HC-SR04'; }
    let lineN = 0, lineAnalog = false;
    if (line) { const m = /(\d)\s*(mắt|kênh|led|ch)/i.exec(line.n); lineN = m ? +m[1] : (/QTR-8|8 Led/i.test(line.n) ? 8 : 5); lineAnalog = /analog|QTR-\d+A|-A\b/i.test(line.n + ' ' + (line.bus || '')); }
    return {
      chip: esp.chip || 'ESP32', octal: /N\d+R8|R8\b|octal/i.test(esp.n || '') || /8/.test(String(esp.psram || '')),
      driver, nMot: res.calc.nMot || (inp.type === 'diff4' ? 4 : inp.type === 'rc' ? 1 : 2), drvCh: drv.ch || 2,
      servo: inp.type === 'rc', encoder: (inp.addons || []).includes('encoder'),
      line: lineN ? { n: lineN, analog: lineAnalog } : null, obstacle, i2c,
      rf: inp.link === 'RF', can: (inp.addons || []).includes('can'), link: inp.link
    };
  }

  function assignPins(cfg) {
    const C = CHIPS[cfg.chip];
    if (!C) return { pins: [], warnings: [`Chưa có bảng chân cho ${cfg.chip} — chưa gán chân tự động được, hãy chọn ESP32 / S2 / S3 / C3 / C6.`], unused: [], note: '', chip: cfg.chip };
    const pins = [], warnings = [];
    const used = new Set();
    const free = C.pref.concat(C.strap);
    let pwmUsed = 0;
    // Giữ trước các chân bus cố định (I2C, SPI) để motor không chiếm mất
    if (cfg.i2c && cfg.i2c.length) C.i2c.forEach(g => used.add(g));
    if (cfg.rf) [C.spi.sck, C.spi.miso, C.spi.mosi].forEach(g => used.add(g));
    const take = (dir, opts = {}) => {
      // dir: 'out' | 'in' | 'adc'
      const pool = [];
      if (dir === 'adc') pool.push(...C.adc);
      else {
        if (dir === 'in' && C.inOnly.length) pool.push(...C.inOnly.filter(p => !(opts.noStrap && C.strap.includes(p))));
        pool.push(...C.pref);
        if (!opts.noStrap) pool.push(...C.strap.filter(p => dir === 'in' || !C.inOnly.includes(p)));
      }
      const g = pool.find(p => !used.has(p) && !(opts.noIrq && cfg.chip === 'ESP8266' && p === 16) && !(opts.pwm && cfg.chip === 'ESP8266' && p === 16));
      if (g === undefined) return null;
      used.add(g);
      return g;
    };
    const put = (comp, pin, role, dir, opts = {}) => {
      const g = opts.gpio !== undefined ? opts.gpio : take(dir === 'in' && opts.adc ? 'adc' : dir, opts);
      if (opts.gpio !== undefined) used.add(opts.gpio);
      if (g === null || g === undefined) { warnings.push(`Hết chân trống cho ${comp} – ${pin}. Chọn ESP nhiều chân hơn (ESP32/ESP32-S3 DevKit) hoặc bớt chức năng.`); return; }
      if (opts.pwm) pwmUsed++;
      const n = [opts.note, C.notes[g] && C.strap.includes(g) ? C.notes[g] : ''].filter(Boolean).join('; ');
      pins.push({ comp, pin, role, gpio: g, dir: dir === 'out' ? 'OUT' : 'IN', note: n });
    };

    // ---- Motor
    const M = cfg.nMot || 2;
    const motName = i => (M === 1 ? 'Motor kéo' : `Motor ${['trái', 'phải', 'trái sau', 'phải sau'][i] || i + 1}`);
    const chPerBoard = cfg.driver === 'BTS7960' || cfg.driver === 'DRV8871' ? 1 : 2;
    const ab = ['A', 'B'];
    for (let i = 0; i < M; i++) {
      const board = Math.floor(i / chPerBoard) + 1, ch = chPerBoard === 1 ? '' : ab[i % chPerBoard];
      const comp = `Driver ${cfg.driver}${Math.ceil(M / chPerBoard) > 1 ? ' #' + board : ''} (${motName(i)})`;
      switch (cfg.driver) {
        case 'TB6612':
          put(comp, `PWM${ch}`, `motor${i}_pwm`, 'out', { pwm: true, noStrap: true });
          put(comp, `${ch}IN1`, `motor${i}_in1`, 'out', { noStrap: true });
          put(comp, `${ch}IN2`, `motor${i}_in2`, 'out', { noStrap: true });
          if (i % 2 === 1 || i === M - 1) put(`Driver TB6612${Math.ceil(M / 2) > 1 ? ' #' + board : ''}`, 'STBY', `stby${board}`, 'out', { noStrap: true, note: 'HIGH = chạy, LOW = ngắt cầu H (thả trôi). Nên dùng GPIO + điện trở kéo xuống 100k; chỉ nối cứng 3.3V khi hết chân (mất khả năng ngắt cứng)' });
          break;
        case 'L298N':
          put(comp, i % 2 ? 'ENB' : 'ENA', `motor${i}_pwm`, 'out', { pwm: true, noStrap: true, note: 'BẮT BUỘC tháo jumper ENA/ENB (để jumper thì chân GPIO bị nối thẳng 5V, PWM vô tác dụng, dừng thành phanh). Nên thêm điện trở 10k từ ENA/ENB xuống GND để motor không giật lúc ESP khởi động' });
          put(comp, i % 2 ? 'IN3' : 'IN1', `motor${i}_in1`, 'out', { noStrap: true });
          put(comp, i % 2 ? 'IN4' : 'IN2', `motor${i}_in2`, 'out', { noStrap: true });
          break;
        case 'BTS7960':
          put(comp, 'RPWM', `motor${i}_in1`, 'out', { pwm: true, noStrap: true });
          put(comp, 'LPWM', `motor${i}_in2`, 'out', { pwm: true, noStrap: true });
          put(comp, 'R_EN + L_EN', `motor${i}_en`, 'out', { noStrap: true, note: 'Nối chung R_EN và L_EN vào 1 chân này. HIGH = chạy, LOW = ngắt hẳn cầu H (motor thả trôi). KHÔNG nối cứng 3.3V: khi PWM = 0 mà EN còn bật thì 2 MOSFET dưới nối tắt motor → phanh gấp → xung dòng ngược làm hỏng linh kiện' });
          break;
        default: // DRV8833, MX1508, L9110, DRV8871: 2 chân PWM mỗi motor
          put(comp, `${ch}IN1`, `motor${i}_in1`, 'out', { pwm: true, noStrap: true });
          put(comp, `${ch}IN2`, `motor${i}_in2`, 'out', { pwm: true, noStrap: true });
      }
    }
    if (cfg.driver === 'DRV8833') pins.push({ comp: 'Driver DRV8833', pin: 'nSLEEP (EEP)', role: 'sleep', gpio: '3V3', dir: '—', note: 'Nối 3.3V để luôn bật (module thường đã kéo lên sẵn)' });

    // ---- Servo lái
    if (cfg.servo) put('Servo lái', 'Tín hiệu (dây cam/vàng)', 'servo', 'out', { pwm: true, noStrap: true, note: 'Nguồn servo lấy từ mạch hạ áp 5–6V riêng, nối chung GND với ESP' });

    // ---- Encoder
    if (cfg.encoder) for (let i = 0; i < M; i++) {
      put(`Encoder ${motName(i)}`, 'Kênh A', `enc${i}_a`, 'in', { noIrq: true, noStrap: true, note: 'Ngắt (interrupt); encoder 5V cần chia áp hoặc cấp 3.3V' });
      put(`Encoder ${motName(i)}`, 'Kênh B', `enc${i}_b`, 'in', { noIrq: true, noStrap: true });
    }

    // ---- I2C (dùng chung)
    if (cfg.i2c && cfg.i2c.length) {
      const [sda, scl] = C.i2c;
      const comp = 'Bus I2C (' + [...new Set(cfg.i2c)].join(', ') + ')';
      put(comp, 'SDA', 'i2c_sda', 'out', { gpio: sda, note: 'Bus chung: nối song song SDA tất cả module I2C' });
      put(comp, 'SCL', 'i2c_scl', 'out', { gpio: scl, note: 'Module thường có sẵn điện trở kéo lên; nếu dài dây thêm 4.7k lên 3.3V' });
    }

    // ---- Dò line
    if (cfg.line) {
      const adcFree = C.adc.filter(g => !used.has(g)).length;
      if (cfg.line.analog && adcFree < cfg.line.n) { warnings.push(`Không đủ ${cfg.line.n} chân ADC1 cho dò line analog — chuyển sang đọc digital.`); cfg = Object.assign({}, cfg, { line: { n: cfg.line.n, analog: false } }); }
      if (cfg.line.analog) {
        for (let k = 0; k < cfg.line.n; k++) put('Cảm biến dò line', `OUT${k + 1} (analog)`, `line${k}`, 'in', { adc: true, note: k === 0 ? 'ADC1 — dùng được khi bật Wi-Fi' : '' });
        if (cfg.chip === 'ESP8266') warnings.push('ESP8266 chỉ có 1 ADC — thanh dò line analog cần bộ ADC ngoài (ADS1115) hoặc dùng bản digital.');
      } else {
        for (let k = 0; k < cfg.line.n; k++) put('Cảm biến dò line', `OUT${k + 1}`, `line${k}`, 'in', { noStrap: true, note: k === 0 ? 'Ngõ ra digital (so sánh LM393); cấp module 3.3V để mức logic an toàn' : '' });
      }
    }

    // ---- Tránh vật cản
    if (cfg.obstacle === 'HC-SR04') {
      put('HC-SR04', 'TRIG', 'us_trig', 'out', { noStrap: true });
      put('HC-SR04', 'ECHO', 'us_echo', 'in', { note: 'ECHO ra 5V → cầu chia áp 1k/2k trước khi vào ESP (3.3V)' });
    }

    // ---- SPI (nRF24)
    if (cfg.rf) {
      const comp = 'nRF24L01';
      put(comp, 'SCK', 'spi_sck', 'out', { gpio: C.spi.sck });
      put(comp, 'MISO', 'spi_miso', 'in', { gpio: C.spi.miso });
      put(comp, 'MOSI', 'spi_mosi', 'out', { gpio: C.spi.mosi });
      put(comp, 'CSN', 'rf_csn', 'out', {});
      put(comp, 'CE', 'rf_ce', 'out', { noStrap: true, note: 'Cấp 3.3V + tụ 10–100µF sát module' });
    }

    // ---- CAN (TWAI)
    if (cfg.can) {
      if (cfg.chip === 'ESP8266') warnings.push('ESP8266 không có bộ CAN (TWAI) — dùng MCP2515 SPI hoặc đổi sang ESP32.');
      else {
        put('CAN transceiver', 'TXD', 'can_tx', 'out', { noStrap: true });
        put('CAN transceiver', 'RXD', 'can_rx', 'in', { noStrap: true, note: 'TJA1050 cần 5V: RXD ra 5V → chia áp; SN65HVD230 dùng 3.3V trực tiếp' });
      }
    }

    // ---- Kiểm tra
    if (pwmUsed > C.pwmCh) warnings.push(`Cần ${pwmUsed} kênh PWM nhưng ${cfg.chip} chỉ có ${C.pwmCh} kênh LEDC — giảm số chân PWM hoặc đổi chip.`);
    pins.filter(p => typeof p.gpio === 'number' && C.strap.includes(p.gpio)).forEach(p => warnings.push(`${p.comp} – ${p.pin} dùng GPIO${p.gpio} (strapping): ${C.notes[p.gpio] || 'kiểm tra mức logic lúc khởi động'}.`));
    if (cfg.octal && cfg.chip === 'ESP32-S3') warnings.push('Bản PSRAM octal (N16R8/N8R8): GPIO33–37 không dùng được — đã loại khỏi danh sách.');
    pins.filter(p => typeof p.gpio === 'number' && (C.console || []).includes(p.gpio)).forEach(p => warnings.push(`${p.comp} – ${p.pin} dùng GPIO${p.gpio} (UART0): bootloader và log ESP-IDF mặc định in ra đây lúc khởi động → chân bị giật/nhiễu. Ưu tiên đổi chân khác nếu còn; với ESP-IDF đặt CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y.`));
    const unused = free.filter(g => !used.has(g));
    return { pins, warnings, unused, note: C.avoidNote, chip: cfg.chip };
  }

  const api = { assignPins, cfgFrom, CHIPS };
  if (typeof module !== 'undefined') module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
