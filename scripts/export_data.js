#!/usr/bin/env node
// Xuất public/data.json từ bản chụp Sheet "Thư viện linh kiện" (scripts/sheet-snapshot/*.json).
// Chỉ dùng thư viện chuẩn của Node. Cách dùng: xem mục "Xuất data.json từ Sheet" trong README.
//
//   node scripts/export_data.js           ghi public/data.json
//   node scripts/export_data.js --check   không ghi; liệt kê khác biệt, exit 1 nếu có
//   node scripts/export_data.js --pin     ghi export-overrides.json theo data.json hiện tại (sau khi sửa tay)
//
// Thứ tự ưu tiên của từng trường:
//   1. p, pd, st của món đã có trên web: giữ của data.json cũ (bot giá quản).
//   2. export-overrides.json: sửa tay trên web, áp khi giá trị suy ra từ Sheet vẫn như lúc ghim.
//   3. Giá trị suy ra từ Sheet theo các quy tắc dưới đây.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'public', 'data.json');
const SNAP = path.join(__dirname, 'sheet-snapshot');
const OVR = path.join(__dirname, 'export-overrides.json');
// Không đưa món bán trên Shopee lên web (Đức quyết 27/11/2026: giá Shopee đổi liên tục, bot không kiểm được, link hay chết)
const EXCLUDE_SHOP = /^shopee/i;
const BOT_FIELDS = ['p', 'pd', 'st'];

// ---------------------------------------------------------------- đọc ô và tách chữ
// Ô Sheet -> giá trị: số có định dạng {number, shown} -> số; chữ bắt đầu bằng ' là dấu giữ dạng chữ.
function cell(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object') {
    if ('formula' in v) return cell(v.value);
    if ('number' in v) return v.number;
    if ('markdown' in v) return v.markdown;
    return v.date || v.time || v.dateTime || null;
  }
  if (typeof v === 'string') return v.replace(/^'/, '').trim() || null;
  return v;
}
const NUM = '(\\d+(?:\\.\\d+)?)';
const pyFloat = x => (Number.isInteger(x) ? x.toFixed(1) : String(x));           // 5 -> "5.0" (như bản xuất gốc)
const str = x => (x === null ? '' : typeof x === 'number' ? pyFloat(x) : x);
const num = x => (typeof x === 'number' ? x : null);
// "5.0", "2–9.6" -> [min, max]; "≤46 (IC)…" -> [null, null]
function range(x) {
  if (typeof x === 'number') return [x, x];
  const m = new RegExp(`^${NUM}\\s*[–-]\\s*${NUM}`).exec(x || '');
  return m ? [+m[1], +m[2]] : [null, null];
}
// số đứng đầu chuỗi: "1.5 (đỉnh 2)" -> 1.5, "30 max" -> 30, "≤1A" -> 1
function leading(x) {
  if (typeof x === 'number') return x;
  const m = new RegExp(`^[≤~]?\\s*${NUM}`).exec(x || '');
  return m ? +m[1] : null;
}
// "2S" -> 2, "2–6S" -> 6, "1S/2S" -> 1
const cells = x => { const m = /(\d+)\s*S/i.exec(x || ''); return m ? +m[1] : null; };
// "Kẹt 27 kg·cm", "Kẹt ≤15 kg·cm?" -> mô-men kẹt (lấy số đầu tiên sau chữ "Kẹt")
const stall = gc => { const m = new RegExp(`Kẹt\\s*[≤~]?\\s*${NUM}\\s*kg`, 'i').exec(gc); return m ? +m[1] : null; };

// ghi chú mô-men nước đôi: "Kẹt ≤15 kg·cm?", "không rõ định mức hay tối đa", "hỏi shop"
const UNSURE = /Kẹt\s*≤?\s*\d+(?:\.\d+)?\s*kg[·.]?cm\?|không rõ định mức hay tối đa|hỏi (?:lại )?shop/i;

// ---------------------------------------------------------------- bảng đổi cột Sheet -> trường web
const COMMON = { n: 'ten_model', shop: 'shop', p: 'gia_vnd', u: 'link', note: 'ly_do', gc: 'ghi_chu' };

// Mỗi nhóm: cols = cột cần có trong Sheet; make(r) = các trường riêng, theo đúng thứ tự xuất.
const GROUPS = [
  {
    k: 'Motor', file: 'motor.json',
    cols: ['kieu', 'dien_ap_dinh_muc_V', 'toc_do_khong_tai_rpm', 'momen_kg.cm (servo: theo tên)', 'dong_khong_tai_A', 'dong_ket_A', 'duong_kinh_truc_mm', 'co_encoder', 'nguon_thong_so'],
    make(r, base) {
      const gc = base.gc, rawV = r.dien_ap_dinh_muc_V;
      const [lo, v] = range(rawV);
      // áp tối thiểu: dải ghi trong ô điện áp; nếu ô là 1 số thì tìm dải "a–bV" trong ghi chú có b = V
      let vmin = lo;
      if (typeof rawV === 'number') {
        for (const m of gc.matchAll(new RegExp(`${NUM}\\s*[–-]\\s*${NUM}\\s*V`, 'g'))) if (+m[2] === rawV) { vmin = +m[1]; break; }
      }
      const ds = /^Datasheet/.test(r.nguon_thong_so || '');
      const kgStall = stall(gc);
      let kg = num(r['momen_kg.cm (servo: theo tên)']), kgEst = false;
      // datasheet chỉ cho mô-men kẹt: mô-men làm việc ước = 1/4 mô-men kẹt
      if (kg === null && ds && kgStall !== null && r.kieu !== 'Servo') { kg = +(kgStall / 4).toFixed(2); kgEst = true; }
      let rpm = num(r.toc_do_khong_tai_rpm);
      if (rpm === null && r.kieu !== 'Servo') { const m = /(\d+)\s*rpm/i.exec(base.n); if (m) rpm = +m[1]; }
      const servo = r.kieu === 'Servo' || /\bservo\b/i.test(base.n);
      const out = {
        kind: r.kieu, v, vmin, rpm, kg,
        i0: num(r.dong_khong_tai_A), istall: num(r.dong_ket_A), enc: r.co_encoder === 'Có',
        shaft: num(r.duong_kinh_truc_mm), kgEst, ds, servo, r360: servo && /360/.test(base.n + ' ' + gc),
      };
      // trường kgStall chỉ ghi cho số lấy từ trang shop; dòng datasheet đã có kg làm việc (engine vẫn tự đọc gc)
      if (kgStall !== null && !ds) out.kgStall = kgStall;
      // có số mô-men nhưng chưa chắc: engine coi là chưa xác nhận (servo không dùng cờ này)
      if (!servo && (kg !== null || kgStall !== null) && UNSURE.test(gc)) out.kgUnsure = true;
      return out;
    },
  },
  {
    k: 'ESP', file: 'esp.json',
    cols: ['chip', 'dang', 'wifi', 'ble/bt_classic', 'esp_now', 'so_gpio', 'cong_usb', 'psram_MB'],
    make: r => ({ chip: r.chip, form: str(r.dang), wifi: str(r.wifi), bt: str(r['ble/bt_classic']), espnow: str(r.esp_now), gpio: num(r.so_gpio), usb: str(r.cong_usb), psram: num(r.psram_MB) }),
  },
  {
    k: 'Driver', file: 'driver.json',
    cols: ['loai_driver', 'ic', 'so_kenh', 'dong_moi_kenh_A', 'dong_dinh_A (theo tên SP)', 'dien_ap_motor_V', 'dien_ap_logic_V', 'dieu_khien'],
    make(r) {
      const [vmin, vmax] = range(r.dien_ap_motor_V);
      const ich = leading(r.dong_moi_kenh_A);
      return { kind: r.loai_driver, ic: str(r.ic), ch: num(r.so_kenh), ich: ich !== null ? ich : num(r['dong_dinh_A (theo tên SP)']), vmin, vmax, logic: str(r.dien_ap_logic_V), ctl: str(r.dieu_khien) };
    },
  },
  {
    k: 'Nguồn', file: 'nguon.json',
    cols: ['kieu', 'ic', 'vin_min_V', 'vin_max_V', 'vout', 'dong_max_A'],
    make: r => ({ kind: r.kieu, ic: str(r.ic), vin_min: num(r.vin_min_V), vin_max: num(r.vin_max_V), vout: str(r.vout), a: num(r.dong_max_A) }),
  },
  {
    k: 'Sạc & BMS', file: 'sac-bms.json',
    cols: ['loai_mach', 'ic', 'cau_hinh', 'dong_A', 'cong_vao'],
    // "18W" là công suất, không phải ampe
    make: r => ({ kind: r.loai_mach, ic: str(r.ic), s: cells(r.cau_hinh), a: /^[\d.]+\s*W/i.test(r.dong_A || '') ? null : leading(r.dong_A), in: str(r.cong_vao) }),
  },
  {
    k: 'Cảm biến', file: 'cam-bien.json',
    cols: ['loai_cam_bien', 'ic', 'giao_tiep', 'dien_ap_V', 'tam_do'],
    make: r => ({ kind: r.loai_cam_bien, ic: str(r.ic), bus: str(r.giao_tiep), vcc: str(r.dien_ap_V), range: str(r.tam_do) }),
  },
  {
    k: 'Truyền thông', file: 'truyen-thong.json',
    cols: ['loai_module', 'ic', 'giao_tiep', 'dien_ap_V', 'tam_xa'],
    make: r => ({ kind: r.loai_module, ic: str(r.ic), bus: str(r.giao_tiep), vcc: str(r.dien_ap_V), range: str(r.tam_xa) }),
  },
  {
    k: 'Pin', file: 'pin.json',
    cols: ['hoa_hoc', 'kieu_cell', 'cau_hinh', 'dien_ap_V', 'dung_luong_mAh', 'dong_xa (C/A)', 'bms_kem_theo', 'jack'],
    make(r) {
      const x = r['dong_xa (C/A)'], mah = num(r.dung_luong_mAh);
      const cm = new RegExp(`^${NUM}\\s*C$`, 'i').exec(x || ''), am = new RegExp(`^${NUM}\\s*A$`, 'i').exec(x || '');
      const c = cm ? +cm[1] : null;
      // dòng xả (A): ghi thẳng "10A", hoặc C × dung lượng
      const ia = am ? +am[1] : c !== null && mah !== null ? +(c * mah / 1000).toFixed(1) : null;
      return { chem: r.hoa_hoc, cell: r.kieu_cell === null ? '' : String(r.kieu_cell), s: cells(r.cau_hinh), v: num(r.dien_ap_V), mah, c, ia, jack: str(r.jack), bms: str(r.bms_kem_theo) };
    },
  },
  {
    k: 'Màn hình', file: 'man-hinh.json',
    cols: ['loai_man_hinh', 'ic', 'kich_thuoc_inch', 'do_phan_giai', 'giao_tiep'],
    make: r => ({ kind: r.loai_man_hinh, ic: str(r.ic), inch: num(r.kich_thuoc_inch), res: str(r.do_phan_giai), bus: str(r.giao_tiep) }),
  },
];

// Trường số mà bản xuất gốc ghi kiểu thực (12.0). Món cũ giữ đúng cách viết đang có trong data.json.
const FLOATS = {
  'Motor': ['v', 'vmin', 'rpm', 'kg', 'kgStall', 'i0', 'istall', 'shaft'], 'ESP': ['gpio', 'psram'],
  'Driver': ['ch', 'ich', 'vmin', 'vmax'], 'Nguồn': ['a', 'vin_min', 'vin_max'], 'Sạc & BMS': ['a'],
  'Pin': ['v', 'mah', 'c', 'ia'], 'Màn hình': ['inch'],
};

// ---------------------------------------------------------------- đọc dữ liệu
function readSheet(g) {
  const s = JSON.parse(fs.readFileSync(path.join(SNAP, g.file), 'utf8'));
  if (s.sheet !== g.k) throw new Error(`${g.file}: tab là "${s.sheet}", cần "${g.k}"`);
  const head = s.rows['1'];
  const missing = ['id', 'danh_gia_project', ...Object.values(COMMON), ...g.cols].filter(c => !head.includes(c));
  if (missing.length) throw new Error(`Tab "${g.k}" thiếu cột: ${missing.join(', ')} (Sheet đổi tên cột?)`);
  const rows = Object.keys(s.rows).map(Number).filter(n => n > 1).sort((a, b) => a - b)
    .map(n => Object.fromEntries(head.map((c, i) => [c, cell(s.rows[n][i])])))
    .filter(r => r.id !== null);
  return { revision: s.revision, rows };
}

// Suy một dòng Sheet thành item (chưa tính overrides và trường của bot)
function fromRow(g, r) {
  const base = { id: r.id, n: str(r.ten_model), shop: str(r.shop), p: num(r.gia_vnd), u: str(r.link), note: str(r.ly_do), gc: str(r.ghi_chu) };
  return Object.assign(base, g.make(r, base));
}

// Đọc data.json cũ, nhớ cách viết số (12 hay 12.0) của từng món (JSON.parse có ctx.source; đã chạy trên Node 26).
function readOld(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const literal = new WeakMap();
  const data = JSON.parse(raw, function (key, value, ctx) {
    if (typeof value === 'number' && ctx && ctx.source) {
      if (!literal.has(this)) literal.set(this, {});
      literal.get(this)[key] = ctx.source;
    }
    return value;
  });
  const items = new Map();
  for (const g of data) for (const it of g.items) items.set(it.id, { it, group: g.k, literal: literal.get(it) || {} });
  return { raw, items };
}

// JSON gọn giống json.dump(..., ensure_ascii=False, separators=(',', ':')) của bot giá
function serialize(groups, old) {
  const J = JSON.stringify;
  return '[' + groups.map(({ k, items }) => `{"k":${J(k)},"items":[` + items.map(it => {
    const o = old.items.get(it.id);
    return '{' + Object.entries(it).map(([key, v]) => {
      let s = J(v);
      if (typeof v === 'number') {
        if (o && o.it[key] === v && o.literal[key]) s = o.literal[key];
        else if ((FLOATS[k] || []).includes(key)) s = pyFloat(v);
      }
      return `${J(key)}:${s}`;
    }).join(',') + '}';
  }).join(',') + ']}').join(',') + ']';
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);   // undefined (không có trường) cũng so được

// ---------------------------------------------------------------- xuất
function build(old, overrides) {
  const report = { revisions: new Set(), counts: {}, added: [], excluded: [], dropped: [], changed: [], stale: [], priceDiff: 0, linkChanged: [] };
  const seen = new Set();
  const groups = GROUPS.map(g => {
    const sheet = readSheet(g);
    report.revisions.add(sheet.revision);
    const items = [];
    for (const r of sheet.rows) {
      if (seen.has(r.id)) throw new Error(`Trùng id ${r.id} trong Sheet`);
      seen.add(r.id);
      if (EXCLUDE_SHOP.test(String(r.shop || '')) || /shopee./i.test(String(r.link || ''))) { report.excluded.push(`${r.id}: Shopee`); continue; }
      if (overrides.exclude[r.id]) { report.excluded.push(`${r.id}: ${overrides.exclude[r.id]}`); continue; }
      if (r.danh_gia_project !== null && r.danh_gia_project !== 'Giữ') { report.excluded.push(`${r.id}: danh_gia_project = ${r.danh_gia_project}`); continue; }
      const it = fromRow(g, r);
      const o = old.items.get(r.id);
      for (const [key, ov] of Object.entries(overrides.fields[r.id] || {})) {
        if (!same(it[key], ov.sheet)) { report.stale.push(`${r.id}.${key}: Sheet đổi ${JSON.stringify(ov.sheet)} -> ${JSON.stringify(it[key])}; bỏ giá trị ghim ${JSON.stringify(ov.web)}`); continue; }
        if (ov.web === undefined) delete it[key]; else it[key] = ov.web;
      }
      if (!o) {
        it.st = 'old';   // món mới: giá chưa được bot kiểm
        items.push(it);
        report.added.push(r.id);
        continue;
      }
      if (it.p !== o.it.p) report.priceDiff++;
      for (const key of BOT_FIELDS) { if (key in o.it) it[key] = o.it[key]; else delete it[key]; }
      if (it.u !== o.it.u) report.linkChanged.push(r.id);
      for (const key of new Set([...Object.keys(o.it), ...Object.keys(it)])) {
        if (!same(it[key], o.it[key])) report.changed.push(`${r.id}.${key}: ${JSON.stringify(o.it[key])} -> ${JSON.stringify(it[key])}`);
      }
      // giữ thứ tự trường của món cũ để diff gọn
      const ordered = {};
      for (const key of Object.keys(o.it)) if (key in it) ordered[key] = it[key];
      for (const key of Object.keys(it)) if (!(key in ordered)) ordered[key] = it[key];
      items.push(ordered);
    }
    report.counts[g.k] = { sheet: sheet.rows.length, web: items.length };
    return { k: g.k, items };
  });
  const outIds = new Set(groups.flatMap(g => g.items.map(i => i.id)));
  report.dropped = [...old.items.keys()].filter(id => !outIds.has(id));
  return { groups, report };
}

// Ghim: mọi trường (trừ trường của bot) mà data.json đang khác với quy tắc -> export-overrides.json
function pin(old, overrides) {
  const fields = {};
  for (const g of GROUPS) {
    for (const r of readSheet(g).rows) {
      const o = old.items.get(r.id);
      if (!o) continue;
      const it = fromRow(g, r);
      for (const key of new Set([...Object.keys(it), ...Object.keys(o.it)])) {
        if (BOT_FIELDS.includes(key) || same(it[key], o.it[key])) continue;
        (fields[r.id] = fields[r.id] || {})[key] = { sheet: it[key], web: o.it[key] };
      }
    }
  }
  return { exclude: overrides.exclude, fields };
}

// mỗi món một dòng để xem diff trong git
function writeOverrides(o) {
  const block = obj => Object.entries(obj).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  fs.writeFileSync(OVR, `{\n  "exclude": {\n${block(o.exclude)}\n  },\n  "fields": {\n${block(o.fields)}\n  }\n}\n`);
}

function main(argv) {
  const known = ['--check', '--pin'];
  const bad = argv.filter(a => !known.includes(a));
  if (bad.length) { console.error(`Tham số lạ: ${bad.join(' ')}. Dùng: node scripts/export_data.js [--check | --pin]`); process.exit(2); }
  const old = readOld(DATA);
  const overrides = fs.existsSync(OVR) ? JSON.parse(fs.readFileSync(OVR, 'utf8')) : { exclude: {}, fields: {} };

  if (argv.includes('--pin')) {
    const o = pin(old, overrides);
    writeOverrides(o);
    console.log(`Đã ghim ${Object.values(o.fields).reduce((a, f) => a + Object.keys(f).length, 0)} trường của ${Object.keys(o.fields).length} món vào ${path.relative(ROOT, OVR)}`);
    return;
  }

  const { groups, report } = build(old, overrides);
  const out = serialize(groups, old);
  JSON.parse(out);
  const total = groups.reduce((a, g) => a + g.items.length, 0);
  console.log(`Sheet revision ${[...report.revisions].join(', ')}`);
  if (report.revisions.size > 1) console.log('⚠ Các tab được chụp ở revision khác nhau.');
  for (const [k, c] of Object.entries(report.counts)) console.log(`  ${k}: ${c.sheet} dòng Sheet -> ${c.web} món`);
  console.log(`Tổng: ${old.items.size} -> ${total} món`);
  const list = (title, a, max = 40) => { if (a.length) console.log(`${title} (${a.length}):\n  ` + a.slice(0, max).join('\n  ') + (a.length > max ? `\n  … còn ${a.length - max}` : '')); };
  list('Món mới', report.added);
  list('Loại không xuất', report.excluded);
  list('⚠ Có trên web nhưng sẽ bị bỏ', report.dropped);
  list('⚠ Trường của món cũ sẽ đổi', report.changed);
  list('⚠ Ghi đè hết hiệu lực', report.stale);
  list('⚠ Đổi link nhưng vẫn giữ giá của bot', report.linkChanged);
  console.log(`Món cũ có giá Sheet khác giá web (giữ giá web): ${report.priceDiff}`);

  if (argv.includes('--check')) {
    const identical = out === old.raw;
    console.log(identical ? 'data.json khớp từng byte.' : 'data.json KHÁC bản xuất.');
    process.exit(identical ? 0 : 1);
  }
  fs.writeFileSync(DATA + '.tmp', out);
  fs.renameSync(DATA + '.tmp', DATA);
  console.log(`Đã ghi ${path.relative(ROOT, DATA)}`);
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { build, pin, serialize, readOld, fromRow, GROUPS };
