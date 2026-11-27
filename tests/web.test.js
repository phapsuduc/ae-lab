// Kiem phan web: gia tri tu link/AI, link chia se luu id, va CSP khong cho script viet thang trong HTML.
// Chay: node tests/web.test.js
const fs = require('fs'), path = require('path');
const { cleanFields, choiceIds, resolveChoices, cheaperBeyondTop, MIN, MAX } = require('../public/form.js');
const { selectParts } = require('../public/engine.js');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('HONG:', name); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// gia tri ngoai khoang / sai kieu bi bo
check('so qua lon', same(cleanFields({ mass: 1e308, wheel: 1e9, speed: 1e308, slope: 999, budget: 1e308 }), {}));
check('so am, rong, doi tuong', same(cleanFields({ mass: -1, wheel: '', speed: { toString: 1 }, slope: -2, budget: null }), {}));
check('so hop le', same(cleanFields({ mass: '2.5', wheel: 65, speed: 3.6, slope: 0, budget: 0, vmotor: 12 }), { mass: 2.5, wheel: 65, speed: 3.6, slope: 0, vmotor: '12', budget: 0 }));
check('khoa prototype', same(cleanFields(JSON.parse('{"constructor":1,"toString":2,"__proto__":{"mass":3}}')), {}));
check('kieu va dieu khien la', same(cleanFields({ type: 'x"],body', link: 'LoRa', vmotor: '9' }), {}));
check('chuc nang toan gia tri la thi giu nguyen form', !('ad' in cleanFields({ ad: ['unknown'] })));
check('chuc nang loc gia tri la', same(cleanFields({ ad: ['line', 'x'] }), { ad: ['line'] }));
check('bo het chuc nang van hop le', same(cleanFields({ ad: [] }), { ad: [] }));
check('khong phai doi tuong', same(cleanFields(null), {}) && same(cleanFields('abc'), {}));

// lien ket chia se
const slots = [{ key: 'motor', label: 'Motor', opts: [{ id: 'A' }, { id: 'B' }, { id: 'C' }] }, { key: 'driver', label: 'Driver', opts: [{ id: 'D' }] }];
const ids = choiceIds(slots, { motor: 1 });
check('luu id', same(ids, { motor: 'B' }));
const moved = [{ ...slots[0], opts: [{ id: 'B' }, { id: 'A' }] }, slots[1]];
check('doi thu hang van dung mon', same(resolveChoices(moved, ids), { choice: { motor: 0 }, missing: [] }));
check('mon bien mat thi bao', same(resolveChoices(slots, { motor: 'Z' }), { choice: {}, missing: ['Motor'] }));
check('link cu dung so thu tu', same(resolveChoices(slots, { motor: 2 }), { choice: { motor: 2 }, missing: [] }));
for (const v of [-1, 3, 1.5, 'constructor', 'length', null, {}]) check('lua chon la ' + JSON.stringify(v), same(resolveChoices(slots, { motor: v }), { choice: {}, missing: ['Motor'] }));
check('ch khong phai doi tuong', same(resolveChoices(slots, 5), { choice: {}, missing: [] }));

// canh bao ngan sach: chi ra muc con mon re hon ngoai 4 goi y dau
const o = (...p) => p.map(x => ({ p: x }));
const bs = [{ key: 'a', label: 'A', qty: 2, opts: o(50, 60, 70, 80, 40) }, { key: 'b', label: 'B', qty: 1, opts: o(50, 60, 70, 80, 90) }, { key: 'c', label: 'C', qty: 1, opts: o(50, 60) },
  { key: 'd', label: 'D', qty: 4, opts: [...o(20, 20, 20, 20), { p: 70, qty: 1 }] }, { key: 'e', label: 'E', qty: 1, opts: o(50, 60, 70, 80, 0) }];
check('muc con re hon', same(cheaperBeyondTop(bs, () => false), ['A', 'D']));
check('bo muc da co / da chon', same(cheaperBeyondTop(bs, k => k === 'a'), ['D']));

// du lieu that: id trong moi muc khong trung, va tran gia tri khong lam engine loi
const D = {};
require('../public/data.json').forEach(g => D[g.k] = g.items);
check('so qua nho', same(cleanFields({ mass: 1e-308, wheel: 1e-308, speed: 1e-308 }), {}));
for (const type of ['diff2', 'diff4', 'rc']) {
  // moi to hop san / tran cua tung o deu phai cho ket qua huu han
  for (let m = 0; m < 8; m++) {
    const pick = (k, bit) => (m & bit ? MAX : MIN)[k];
    const r = selectParts(D, { type, mass: pick('mass', 1), wheel: pick('wheel', 2), speed: pick('speed', 4) / 3.6, slope: m & 1 ? 100 : 0, link: 'WiFi', addons: ['line', 'obstacle', 'imu', 'encoder', 'display', 'power', 'can'], vmotor: '', budget: MAX.budget });
    check(`san/tran ${type} ${m}`, [r.calc.rpmTarget, r.calc.kgReq, r.calc.Iall].every(Number.isFinite));
    check(`id khong trung ${type} ${m}`, r.slots.every(s => new Set(s.opts.map(o => o.id)).size === s.opts.length));
  }
}

// CSP
const pub = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const headers = fs.readFileSync(path.join(pub, '_headers'), 'utf8');
check('script-src khong co unsafe-inline', /script-src 'self';/.test(headers));
check('khong co script viet thang', !/<script(?![^>]*\ssrc=)[^>]*>/i.test(html));
check('khong co thuoc tinh onxxx', !/<[^>]+\son[a-z]+\s*=/i.test(html));
for (const m of html.matchAll(/<script src="([^"]+)"/g)) {
  const f = path.join(pub, m[1]);
  let ok = fs.existsSync(f);
  if (ok) try { new (require('vm').Script)(fs.readFileSync(f, 'utf8'), { filename: m[1] }); } catch (e) { ok = false; console.log(e.message); }
  check('file script ' + m[1], ok);
}

console.log({ n, bad });
if (bad) { console.error('FAIL: web'); process.exit(1); }
