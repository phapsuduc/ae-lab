// Bộ máy chọn linh kiện — dùng chung cho trang web và test bằng node
function selectParts(D, inp) {
  // không sửa D gốc; bỏ hàng hết/lỗi, hàng "old" (giá chưa kiểm) bị xếp sau
  const D0 = D; D = {};
  Object.keys(D0).forEach(k => { D[k] = Array.isArray(D0[k]) ? D0[k].filter(o => o.st !== 'out') : D0[k]; });
  ["Motor","Driver","Pin","Sạc & BMS","Nguồn","Cảm biến","Truyền thông","Màn hình","ESP"].forEach(k => D[k] = D[k] || []);
  inp = Object.assign({}, inp, { addons: Array.isArray(inp.addons) ? inp.addons : [] });
  const g = 9.81, CRR = 0.05, ACC = 1.0, SF = 1.5, RPM_MARGIN = 1.3, RPM_TOL = 0.85, ETA = 0.5;
  const W = []; // cảnh báo
  const F = []; // các bước tính (hiển thị trong "Cách tính")
  const rc = inp.type === 'rc';
  const nMot = rc ? 1 : (inp.nMot || (inp.type === 'diff4' ? 4 : 2));
  const m = +inp.mass > 0 ? +inp.mass : 1, Dm = (+inp.wheel > 0 ? +inp.wheel : 65) / 1000, v = +inp.speed > 0 ? +inp.speed : 1, slope = (+inp.slope || 0) / 100;
  const th = Math.atan(slope);
  const rpmReq = v / (Math.PI * Dm) * 60;
  const rpmTarget = rpmReq * RPM_MARGIN;
  const Ftot = m * g * (CRR * Math.cos(th) + Math.sin(th)) + m * ACC;
  const Tmot = Ftot * (Dm / 2) / nMot * SF;            // N·m mỗi motor (đỉnh, có gia tốc)
  const kgReq = Tmot / g * 100;                         // kg·cm (đỉnh)
  const Fcont = m * g * (CRR * Math.cos(th) + Math.sin(th));
  const kgCont = Fcont * (Dm / 2) / nMot * SF / g * 100; // kg·cm liên tục (không gia tốc)
  const Pmot = Ftot * v / nMot;                         // W mỗi motor (cơ)
  F.push(['Tốc độ bánh cần', `n = v / (π·D) × 60 = ${v} / (π × ${Dm}) × 60 = ${rpmReq.toFixed(0)} vòng/phút; nhân dư 1.3 → ${rpmTarget.toFixed(0)} vòng/phút`]);
  F.push(['Lực kéo tổng', `F = m·g·(Crr·cosθ + sinθ) + m·a = ${m}×9.81×(${CRR}×cosθ + ${Math.sin(th).toFixed(3)}) + ${m}×${ACC} ≈ ${Ftot.toFixed(2)} N (Crr≈0.05, a≈1 m/s², dốc ${(slope*100).toFixed(0)}%)`]);
  F.push(['Mô-men mỗi motor', `T = F·r / số motor × 1.5 = ${Ftot.toFixed(2)} × ${(Dm/2).toFixed(4)} / ${nMot} × 1.5 = ${Tmot.toFixed(3)} N·m ≈ ${kgReq.toFixed(2)} kg·cm`]);
  F.push(['So với datasheet motor', `Mô-men liên tục cần (lăn + dốc, ×1.5) = ${kgCont.toFixed(2)} kg·cm so với mô-men làm việc (rated) của motor; mô-men đỉnh khi tăng tốc (dư 20%) ${(kgReq / SF * 1.2).toFixed(2)} kg·cm so với 60% mô-men kẹt (stall)`]);
  F.push(['Công suất mỗi motor', `P = F·v / số motor = ${Pmot.toFixed(2)} W (cơ); dòng chạy ước tính I ≈ P / (V·η) với η≈0.5`]);

  const by = (a, f) => a.slice().sort((x, y) => f(x) - f(y));
  const price = o => (o.p || 1e9) + (['old', 'fail', 'chk'].includes(o.st) ? 80000 : 0);   // giá chưa kiểm chứng / nghi sai: xếp sau
  const slots = [];
  const add = (key, label, qty, list, why) => { slots.push({ key, label, qty, opts: list.slice(0, 40), total: list.length, why }); };

  // ---- Motor kéo
  D.Motor.forEach(o => { if (o.kgStall == null) { const mm = /Kẹt\s*([\d.]+)\s*kg/i.exec(o.gc || ''); o.kgStall = mm ? +mm[1] : null; } });
  let mots = D.Motor.filter(o => !o.servo && o.rpm && /giảm tốc|DC/i.test(o.kind) && !/Stepper|BLDC/i.test(o.kind));
  const rpmLo = rpmTarget * RPM_TOL; // cho phép motor chậm hơn mục tiêu (đã dư 30%) tối đa 15%, sẽ có cảnh báo
  let inWin = mots.filter(o => o.rpm >= rpmLo && o.rpm <= rpmTarget * 3);
  const kgPk = kgReq / SF * 1.2; // mô-men đỉnh khi tăng tốc, dư 20%
  const torqueNum = o => o.kg != null && !o.kgEst ? (o.kg >= kgCont && (o.kgStall == null || o.kgStall * 0.6 >= kgPk)) : o.kgStall != null ? o.kgStall * 0.6 >= kgPk : (o.kg != null ? o.kg >= kgReq : null);
  // kgUnsure = số mô-men ghi nước đôi: yếu thì vẫn loại, còn đủ cũng chỉ coi là chưa xác nhận
  const torqueOK = o => { const ok = torqueNum(o); return o.kgUnsure && ok === true ? null : ok; };
  inWin = inWin.filter(o => torqueOK(o) !== false);
  const known = inWin.filter(o => torqueOK(o) === true);
  if (inp.addons.includes('encoder')) { const e = inWin.filter(o => o.enc); if (e.length) inWin = e; else W.push('Không có motor có encoder trong khoảng tốc độ cần — chọn motor thường + gắn encoder rời, hoặc nới tốc độ.'); }
  const vPref = inp.vmotor ? +inp.vmotor : null;
  if (vPref) { const f = inWin.filter(o => o.v === vPref); if (f.length) inWin = f; else if (inWin.length) W.push(`Không có motor ${vPref} V phù hợp trong thư viện — đang gợi ý motor ${inWin[0].v || '?'} V.`); }
  // Motor đã xác nhận đủ mô-men luôn đứng trước motor chưa có số (+100 điểm phạt)
  const motScore = o => Math.abs(Math.log(o.rpm / (rpmTarget * 1.5))) * 3 + (torqueOK(o) === true ? (o.kgEst ? 0.3 : 0) : 100) + (o.v == null ? 0.5 : 0) + price(o) / 400000 + (o.v > 12 ? 0.5 : 0) + (o.kgUnsure ? 50 : 0);   // mô-men chưa chắc: sau cả motor chưa có số
  inWin = by(inWin, motScore).map(o => o.kgUnsure ? Object.assign({}, o, { n: '(mô-men chưa chắc) ' + o.n }) : o);
  const noKnownMotor = inWin.length > 0 && !inWin.some(o => torqueOK(o) === true);
  if (noKnownMotor) W.unshift(`⚠ QUAN TRỌNG: thư viện chưa có motor nào đã xác nhận đủ mô-men (≥ ${kgCont.toFixed(2)} kg·cm ở ${rpmLo.toFixed(0)}–${(rpmTarget*3).toFixed(0)} vòng/phút) cho cấu hình này. Các motor đang hiện CHƯA có số mô-men${inWin.some(o => o.kgUnsure) ? ' (hoặc số chưa chắc)' : ''} và rất có thể yếu — đừng mua khi chưa xem datasheet. Thử giảm tốc độ, giảm khối lượng hoặc đổi bánh nhỏ hơn.`);
  if (!inWin.length) W.push(`Không tìm thấy motor có tốc độ ${rpmLo.toFixed(0)}–${(rpmTarget*3).toFixed(0)} vòng/phút trong thư viện — thử đổi đường kính bánh hoặc tốc độ.`);
  add('motor', rc ? 'Motor kéo' : 'Motor bánh', nMot, inWin, `Cần ≥ ${rpmLo.toFixed(0)} vòng/phút, ≥ ${kgCont.toFixed(2)} kg·cm${noKnownMotor ? ' — ⚠ chưa có motor nào đủ mô-men đã xác nhận' : ''}`);
  const mot = inWin[0];
  if (mot && mot.rpm < rpmTarget) { const vReal = mot.rpm * Math.PI * Dm / 60 * 3.6; W.push(`Motor đề xuất ${mot.rpm} vòng/phút thấp hơn mức mục tiêu ${rpmTarget.toFixed(0)} (đã dư 30%) khoảng ${Math.round((1 - mot.rpm / rpmTarget) * 100)}%. Ở tốc độ định mức xe đạt ~${vReal.toFixed(1)} km/h (bạn muốn ${(v * 3.6).toFixed(1)} km/h); khi có tải tốc độ thực thường thấp hơn nên độ dư ít hơn dự kiến. Cần chạy nhanh hơn thì tăng đường kính bánh.`); }
  const Vm = mot ? (mot.v || 6) : 6;
  const Irun = Math.max(0.3, Pmot / (Vm * ETA));
  const stallGuess = o => !o ? Irun * 4 : (o.istall || (/N20|GA12/i.test(o.n) ? 0.7 : /TT|vàng|giảm tốc 3-6/i.test(o.n) ? 1.5 : /GA25|25GA|370/i.test(o.n) ? 3 : /37|JGB|GB37|ZGA/i.test(o.n) ? 5 : /RS|775|550|5840/i.test(o.n) ? 10 : Irun * 4));
  const Istall = Math.max(stallGuess(mot), Irun * 1.3);
  if (mot && stallGuess(mot) < Irun) W.push(`⚠ Dòng chạy ước tính ${Irun.toFixed(1)} A vượt cỡ motor đề xuất (kẹt ~${stallGuess(mot)} A): motor quá nhỏ cho tải này — chọn motor lớn hơn hoặc giảm tải/tốc độ.`);
  F.push(['Dòng motor', `I_chạy ≈ ${Pmot.toFixed(2)} / (${Vm} × 0.5) = ${Irun.toFixed(2)} A (tối thiểu 0.3 A); dòng kẹt ${mot && mot.istall ? 'theo thư viện' : 'ước tính theo cỡ motor (N20≈0.7 A, TT≈1.5 A, GA25≈3 A, 37mm≈5 A)'} = ${Istall.toFixed(2)} A`]);
  if (mot && mot.kgEst) W.push('Mô-men motor đề xuất là ước tính = 1/4 mô-men kẹt trong datasheet (nhà sản xuất không ghi mô-men làm việc).');
  if (mot && mot.kgUnsure) W.push('⚠ Motor đề xuất có mô-men chưa chắc (shop không ghi rõ định mức hay tối đa, hoặc thông số lệch nhau) — đọc ghi chú của món và hỏi shop trước khi mua.');
  else if (mot && torqueOK(mot) !== true) W.push('Motor đề xuất chưa có số mô-men trong thư viện ("chưa có mô-men") — kiểm tra datasheet trước khi mua.');

  // ---- Driver
  const needI = Irun * 1.5;
  // Dòng đỉnh mỗi kênh theo datasheet IC (A)
  const PEAK = [[/BTS7960/i, 43], [/DRV8871/i, 3.6], [/DRV8833/i, 2], [/A4950/i, 3.5], [/TB6612/i, 3.2], [/L298/i, 3], [/MX1508/i, 2.5], [/L9110/i, 1.5], [/L293/i, 1.2], [/ZK-BM1|10A/i, 15]];
  const peakOf = o => { let h = PEAK.find(p => p[0].test(o.ic || '')) || PEAK.find(p => p[0].test(o.n)); return h ? h[1] : (o.ich ? o.ich * 1.5 : null); };
  const Sb = Math.max(1, Math.round(Vm / 3.7)), Vbat = Sb * 4.2; // điện áp pin đầy cấp thẳng cho driver
  const fixIc = o => /DRV8833/i.test(o.n) && !/DRV8833/i.test(o.ic || '') ? Object.assign({}, o, { ic: 'DRV8833', vmax: Math.min(o.vmax || 10.8, 10.8), ich: Math.min(o.ich || 1.5, 1.5) }) : o;
  let drv0 = D.Driver.map(fixIc).filter(o => /cầu H|2 chiều/i.test(o.kind) && !/biến trở/i.test(o.note) && o.ich != null)
    .filter(o => o.ich >= needI * 0.98 && (o.vmax == null || o.vmax >= Vbat) && (o.vmin == null || o.vmin <= Vm))
    .map(o => Object.assign({}, o, { ipk: peakOf(o) }));
  let drv = drv0.filter(o => o.ipk >= Istall);
  let stallWarn = false;
  if (!drv.length) { drv = drv0; stallWarn = true; }
  const chNeed = nMot;
  const drvScore = o => price(o) * Math.ceil(chNeed / (o.ch || 1)) / 100000 + (/L29[38]/i.test(o.ic) ? 1 : 0) + (/TB6612|DRV88/i.test(o.ic) ? -0.3 : 0) + (/I2C/i.test(o.ctl) ? 0.5 : 0) + (o.ich > needI * 6 ? 0.5 : 0);
  drv = by(drv, drvScore).map(o => Object.assign({}, o, { qty: Math.ceil(chNeed / (o.ch || 1)) }));
  F.push(['Driver', `Dòng liên tục mỗi kênh ≥ 1.5 × I_chạy = ${needI.toFixed(2)} A và dòng đỉnh (datasheet IC) ≥ dòng kẹt motor ${Istall.toFixed(2)} A; chịu được điện áp pin đầy ${Vbat.toFixed(1)} V (pin ${Sb}S cấp thẳng); số kênh cần = ${chNeed}`]);
  if (!drv.length) W.push('Không có driver phù hợp dòng/điện áp trong thư viện.');
  add('driver', 'Driver motor', drv[0] ? drv[0].qty : 1, drv, `≥ ${needI.toFixed(2)} A/kênh, ${chNeed} kênh`);
  if (stallWarn && drv[0]) W.push(`⚠ QUAN TRỌNG: không driver nào trong thư viện chịu được dòng kẹt ${Istall.toFixed(1)} A của motor ở điện áp này. Driver đề xuất chỉ chịu đỉnh ~${drv[0].ipk} A — bắt buộc giới hạn dòng trong code (tăng PWM từ từ, ngắt khi kẹt bánh > 0.5 s) hoặc đổi motor nhỏ hơn.`);

  // ---- Servo lái (RC)
  let servoKg = 0;
  if (rc) {
    servoKg = Math.max(2.5, 1.5 * m);
    F.push(['Servo lái', `Quy tắc kinh nghiệm: mô-men servo ≥ max(2.5, 1.5 × khối lượng) = ${servoKg.toFixed(1)} kg·cm`]);
    let sv = D.Motor.filter(o => o.servo && !o.r360 && o.kg != null && o.kg >= servoKg);
    sv = by(sv, o => price(o) / 100000 + (o.kg > servoKg * 4 ? 0.5 : 0));
    add('servo', 'Servo lái', 1, sv, `≥ ${servoKg.toFixed(1)} kg·cm, 180°`);
  }

  // ---- Pin
  const S = Math.max(1, Math.round(Vm / 3.7));
  const Iall = nMot * Irun * 2 + (rc ? 1.5 : 0) + 0.5;
  F.push(['Pin', `Số cell nối tiếp S = làm tròn(${Vm} / 3.7) = ${S}S (${(S*3.7).toFixed(1)} V danh định, ${(S*4.2).toFixed(1)} V đầy). Dòng xả cần ≈ 2 × tổng dòng chạy + servo + mạch = ${Iall.toFixed(1)} A`]);
  if (S * 4.2 > Vm * 1.25) W.push(`Pin ${S}S đầy (${(S*4.2).toFixed(1)} V) cao hơn điện áp motor ${Vm} V — giới hạn duty PWM ≤ ${Math.round(Vm / (S*4.2) * 100)}% trong code.`);
  const iaOf = o => o.ia != null ? o.ia : (o.mah ? o.mah / 1000 : null);   // thiếu datasheet: ước tính bảo thủ 1C
  let packs = D.Pin.filter(o => o.s === S && (iaOf(o) == null || iaOf(o) >= Iall));
  let cells = D.Pin.filter(o => S > 1 && o.s === 1 && /18650|21700/.test(o.cell + o.n) && iaOf(o) != null && iaOf(o) >= Iall)
    .map(o => Object.assign({}, o, { qty: S, n: o.n + ` (×${S} cell tự ghép ${S}S)` }));
  let pins = by(packs.concat(cells), o => price(o) * (o.qty || 1) / 100000 + (o.ia == null ? 0.3 : 0) - (o.mah || 0) / 5000);
  add('battery', 'Pin', pins[0] && pins[0].qty ? pins[0].qty : 1, pins, `${S}S, xả ≥ ${Iall.toFixed(1)} A`);
  if (pins[0] && pins[0].ia == null) W.push(`Pin ${pins[0].n} chưa có dòng xả trong thư viện (ước ~1C) — kiểm tra datasheet trước khi mua (cần ≥ ${Iall.toFixed(1)} A).`);
  if (S * 3.7 < Vm * 0.85) W.push(`Pin ${S}S (${(S*3.7).toFixed(1)} V danh định) thấp hơn điện áp motor ${Vm} V: motor chạy chậm/yếu hơn số liệu datasheet (~${Math.round(S*3.7/Vm*100)}%). Cân nhắc ${S+1}S.`);
  const lipo = pins[0] && /lipo/i.test(pins[0].chem + pins[0].n);

  // ---- BMS / sạc
  let bms;
  if (lipo) {
    bms = by(D['Sạc & BMS'].filter(o => /sạc rời|cân bằng|imax|b6|b3/i.test(o.kind + o.n)), price);
    add('bms', 'Bộ sạc cân bằng (LiPo)', 1, bms, 'Pin LiPo nên sạc bằng sạc cân bằng, không dùng BMS');
  } else {
    bms = D['Sạc & BMS'].filter(o => o.s === S && /bms|bảo vệ|cân bằng/i.test(o.kind + o.n) && (o.a == null || o.a >= Iall));
    if (S === 1) bms = D['Sạc & BMS'].filter(o => /TP4056|IP2312/i.test(o.ic + o.n) && (o.a == null || o.a >= Iall));
    bms = by(bms, o => price(o) / 100000 + (o.a == null ? 0.3 : 0) + (/cân bằng/i.test(o.n) ? -0.2 : 0));
    add('bms', `Mạch bảo vệ/BMS ${S}S`, 1, bms, `${S}S, ≥ ${Iall.toFixed(1)} A`);
  }

  // ---- Buck 5V cho ESP (+servo)
  const Ibuck = 0.6 + (rc ? 1.5 : 0) + 0.3;
  const vinMax = S * 4.2;
  const not5 = o => { const mm = /^(\d+(?:\.\d+)?)\s*V/.exec(o.vout || ''); return !!mm && Math.abs(+mm[1] - 5) > 0.3; };   // vout cố định khác 5V
  let bk = D['Nguồn'].filter(o => /buck/i.test(o.kind) && !not5(o) && (o.a == null || o.a >= Ibuck * 1.3) && (o.vin_max == null || o.vin_max >= vinMax) && (o.vin_min == null || o.vin_min <= S * 3.3));
  if (S === 1) bk = D['Nguồn'].filter(o => /boost/i.test(o.kind) && !not5(o) && (o.a == null || o.a >= Ibuck * 1.3));
  bk = by(bk, o => price(o) / 100000 + (o.a == null ? 0.3 : 0) + (/5V/.test(o.vout + o.n) ? -0.2 : 0));
  F.push(['Nguồn 5V', `Dòng cần ≈ ESP 0.6 A + ${rc ? 'servo 1.5 A + ' : ''}cảm biến 0.3 A = ${Ibuck.toFixed(1)} A, chọn mạch ≥ 1.3× = ${(Ibuck*1.3).toFixed(1)} A; Vin tối đa ≥ ${vinMax.toFixed(1)} V`]);
  add('buck', S === 1 ? 'Mạch tăng áp 5V' : 'Mạch hạ áp 5V', 1, bk, `≥ ${(Ibuck*1.3).toFixed(1)} A, Vin ${S === 1 ? '3–4.2' : '≤ ' + vinMax.toFixed(1)} V`);

  // ---- Cảm biến / phụ kiện
  let pins_ = 0, i2c = false;
  const drvO = drv[0];
  const drv3 = drvO && (/PWM.*\+|ENA|\+ PWM/i.test(drvO.ctl || '') || /BTS7960/i.test((drvO.ic || '') + (drvO.n || '')));   // BTS7960: RPWM + LPWM + EN
  pins_ += drv3 ? 3 * nMot : 2 * nMot;
  if (rc) pins_ += 1;
  const sen = D['Cảm biến'];
  const pick = (re, f) => by(sen.filter(o => re.test(o.kind + ' ' + o.ic + ' ' + o.n) && (!f || f(o))), price);
  if (inp.addons.includes('line')) { const l = by(sen.filter(o => /dò line/i.test(o.kind + ' ' + o.n) && /([4-9])\s*(mắt|kênh|led|ch)|thanh|QTR|BFD/i.test(o.n)), price); add('line', 'Cảm biến dò line', 1, l, 'Thanh nhiều mắt'); pins_ += 5; }
  if (inp.addons.includes('obstacle')) {
    const l = by(sen.filter(o => /siêu âm|HC-SR04|VL53|ToF|khoảng cách/i.test(o.kind + ' ' + o.ic + ' ' + o.n) && !/E3F|E18|tiệm cận công nghiệp/i.test(o.n)), o => price(o) / 100000 + (/VL53L0X|HC-SR04|SR04/i.test(o.ic + o.n) ? -0.3 : 0));
    add('obstacle', 'Cảm biến tránh vật cản', 1, l, 'Siêu âm hoặc ToF laser'); pins_ += 2;
    if (l[0] && /SR04|siêu âm/i.test(l[0].ic + l[0].n) && !/3\.3/.test(l[0].vcc)) W.push('Cảm biến siêu âm 5V: chân ECHO ra 5V — dùng cầu chia áp (vd 1k/2k) trước khi vào ESP32 (3.3V).');
  }
  if (inp.addons.includes('imu')) { add('imu', 'IMU', 1, pick(/MPU|ICM|BNO|BMI|IMU/i), 'I2C'); i2c = true; }
  if (inp.addons.includes('encoder') && mot && !mot.enc) { W.push('Motor đề xuất không có encoder — đổi sang phương án có encoder trong danh sách motor nếu cần PID tốc độ.'); }
  if (inp.addons.includes('encoder')) pins_ += 2 * nMot;
  if (inp.addons.includes('display')) { add('display', 'Màn hình', 1, by(D['Màn hình'].filter(o => /OLED/i.test(o.kind + o.n) && /I2C|IIC/i.test(o.bus + o.n)), o => price(o) / 100000 + (/128x64/.test(o.res + o.n) ? 0 : 0.3)), 'OLED I2C'); i2c = true; }
  if (inp.addons.includes('power')) { add('power', 'Đo pin/dòng', 1, pick(/INA2|INA3/i), 'INA219/INA226 I2C'); i2c = true; }
  if (inp.addons.includes('can')) { add('can', 'CAN transceiver', 1, by(D['Truyền thông'].filter(o => /CAN/i.test(o.kind) && /TJA105|SN65HVD23/i.test(o.ic + o.n)), price), 'Nối TWAI có sẵn của ESP32'); pins_ += 2; }
  if (i2c) pins_ += 2;
  if (inp.link === 'RF') { add('rf', 'Module RF (×2: xe + tay cầm)', 2, by(D['Truyền thông'].filter(o => /^nRF24/i.test(o.ic || '') && !/UART|E34|adapter|AMS1117/i.test(o.n + (o.ic || ''))), price), 'nRF24L01 SPI'); pins_ += 5; }

  // ---- ESP
  F.push(['Số chân GPIO', `Ước tính cần ${pins_} chân (driver ${drv3 ? 3 : 2}/motor${rc ? ', servo 1' : ''}${inp.addons.includes('line') ? ', dò line 5' : ''}${inp.addons.includes('obstacle') ? ', tránh vật cản 2' : ''}${inp.addons.includes('encoder') ? ', encoder 2/motor' : ''}${i2c ? ', I2C 2' : ''}${inp.link === 'RF' ? ', nRF24 5' : ''}) + dư 4`]);
  const need = pins_ + 4;
  let esp = D.ESP.filter(o => !/module|WROOM|WROVER/i.test(o.form) || /devkit|mini|board/i.test(o.form));
  esp = esp.filter(o => {
    const c = o.chip;
    if (inp.link === 'WiFi' || inp.link === 'ESP-NOW') { if (/H2/.test(c) || /^Không/.test(o.wifi)) return false; }
    if (inp.link === 'Bluetooth') { if (/S2|8266/.test(c) || /^Không/.test(o.bt)) return false; }
    if (/H2|C5|8285/.test(c)) return false;   // chưa có bảng chân cho các chip này
    if (inp.addons.includes('can') && /8266/.test(c)) return false;
    return true;
  });
  const gp = o => o.gpio || ({ 'ESP32': 26, 'ESP32-S3': 36, 'ESP32-C3': 15, 'ESP32-C6': 22, 'ESP32-S2': 34, 'ESP32-C5': 22, 'ESP32-H2': 19, 'ESP8266': 11 }[o.chip] || 0);
  const espLink = esp; // đã lọc theo kiểu liên kết / CAN, chưa lọc số chân
  esp = esp.filter(o => gp(o) >= need);
  if (/mini/i.test(inp.espSize || '')) {} // dự phòng
  const espScore = o => price(o) / 100000 + (/devkit/i.test(o.form) ? -0.2 : 0) + (o.chip === 'ESP32' && inp.link === 'Bluetooth' ? -0.3 : 0) + (/CAM/i.test(o.n) ? 2 : 0) + (/8266/.test(o.chip) ? 0.6 : 0) + (/cần kiểm tra|bất thường/i.test(o.gc) ? 1 : 0);
  esp = by(esp, espScore);
  // Đếm GPIO thô chưa trừ chân strapping/flash/chỉ-vào: gán thử bằng pins.js, bỏ chip còn thiếu chân.
  // Bảng chân theo loại chip nên mỗi loại chỉ gán một lần. Trên web pins.js nạp sau file này → lấy lúc gọi.
  const P = typeof module !== 'undefined' && typeof require === 'function' ? require('./pins.js')
    : typeof assignPins === 'function' ? { assignPins, cfgFrom } : null;
  if (P) {
    const memo = {};
    const missing = o => memo[o.chip] || (memo[o.chip] = P.assignPins(P.cfgFrom(inp, { slots: slots.concat({ key: 'esp', opts: [o] }), calc: { nMot } })).warnings
      .map(w => (/^Hết chân trống cho (.+?)\. Chọn/.exec(w) || [])[1]).filter(Boolean));
    let ok = esp.filter(o => !missing(o).length);
    if (!ok.length) ok = by(espLink, espScore).filter(o => !missing(o).length);   // đếm thô loại (vì dư 4) nhưng gán vẫn đủ
    if (ok.length) esp = ok;
    else if (espLink.length) {
      const least = Math.min(...espLink.map(o => missing(o).length));
      esp = by(espLink.filter(o => missing(o).length === least), espScore);   // chỉ giữ nhóm ít thiếu nhất (kể cả khi tự đổi cho vừa ngân sách)
      W.unshift(`⚠ QUAN TRỌNG: thiếu chân GPIO — không chip ESP nào trong thư viện đủ chân cho cấu hình này. ${esp[0].chip} (ít thiếu nhất) còn thiếu ${missing(esp[0]).length} chân: ${missing(esp[0]).join('; ')}. Bớt chức năng, dùng module I2C (dò line/mở rộng chân) hoặc thêm vi điều khiển phụ.`);
    }
  }
  add('esp', 'Vi điều khiển ESP', 1, esp, `≥ ${need} GPIO, hỗ trợ ${inp.link}`);
  // ---- Tay cầm (ESP-NOW / RF)
  if (inp.link === 'ESP-NOW' || inp.link === 'RF') {
    const tc = by(D.ESP.filter(o => /C3/.test(o.chip) && /mini/i.test(o.n + o.form) && !/oled|cần kiểm tra/i.test(o.n + o.gc)), price);
    const tc2 = by(D.ESP.filter(o => !/H2|8266/.test(o.chip) && /mini|devkit/i.test(o.form) && !/C3/.test(o.chip)), price);
    add('ctl_esp', 'Tay cầm · ESP', 1, tc.concat(tc2), 'ESP32-C3 SuperMini: nhỏ, rẻ, có Wi-Fi/ESP-NOW');
    let js = by(D['Cảm biến'].filter(o => /joystick/i.test(o.n)), price);
    if (!js.length) js = [{ id: '—', n: 'Joystick 2 trục (chưa có trong thư viện)', shop: '', p: null, u: '', note: '', gc: '' }];
    add('ctl_joy', 'Tay cầm · Joystick', inp.type === 'rc' ? 2 : 1, js, inp.type === 'rc' ? '1 cần ga + 1 cần lái' : '1 joystick 2 trục (X lái, Y ga)');
    const c1 = by(D.Pin.filter(o => o.s === 1 && /18650/.test(o.cell + o.n)), o => price(o) / 100000 - (o.mah || 0) / 10000);
    add('ctl_bat', 'Tay cầm · Pin 1S', 1, c1, '1 cell 18650');
    const ch = by(D['Sạc & BMS'].filter(o => /TP4056/i.test(o.ic + o.n) && /bảo vệ/i.test(o.n)), price);
    add('ctl_chg', 'Tay cầm · Sạc TP4056', 1, ch, 'Sạc + bảo vệ 1S; C3 SuperMini có LDO 3.3V nên cấp thẳng 3.7–4.2V vào chân 5V được');
    if (inp.link === 'RF') W.push('Tay cầm RF: module nRF24 thứ 2 đã tính trong dòng "Module RF (×2)"; ESP tay cầm nối nRF24 qua SPI.');
  }
  if (inp.link === 'Bluetooth') W.push('Bluetooth: ESP32 gốc có cả BT Classic (SPP, dùng app "Bluetooth Serial") và BLE; S3/C3/C6 chỉ có BLE — app điện thoại phải dùng BLE.');

  // ---- Cảnh báo chung
  slots.forEach(s => {
    const o = s.opts[0];
    if (!o) { W.push(`Chưa có lựa chọn cho "${s.label}" trong thư viện.`); return; }
    if (['old', 'fail', 'chk'].includes(o.st)) W.push(`${o.n}: giá/tồn kho chưa được kiểm tra tự động hoặc nghi sai — xác nhận lại trước khi mua.`);
    if (/sụt áp/i.test(o.note + o.gc)) W.push(`${o.n}: L298 sụt áp ~2–3 V, hiệu suất thấp — nên dùng TB6612/DRV8833 nếu dòng cho phép.`);
  });
  slots.forEach(s => s.opts.forEach(o => { if (/^5(\.0)?$/.test(String(o.vcc || '')) && !/OLED|LCD/.test(o.n) && s.key !== 'obstacle') o.warn5v = true; }));

  let total = 0;
  slots.forEach(s => { const o = s.opts[0]; if (o && o.p) total += o.p * (o.qty || s.qty); });
  if (inp.budget && total > inp.budget) W.push(`Tổng ${total.toLocaleString('vi-VN')}đ vượt ngân sách ${(+inp.budget).toLocaleString('vi-VN')}đ — đổi sang phương án rẻ hơn ở từng dòng.`);
  return { calc: { rpmReq, rpmTarget, Ftot, Tmot, kgReq, kgCont, nMot, Pmot, Irun, Istall, S, Iall, servoKg, need }, slots, warnings: W, formulas: F, total };
}
if (typeof module !== 'undefined') module.exports = { selectParts };
