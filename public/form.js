// Kiểm các giá trị đến từ bên ngoài form: link chia sẻ, cấu hình đã lưu, trợ lý AI. Không đụng DOM.
(function (root) {
  const MIN = { mass: 0.01, wheel: 5, speed: 0.05, slope: 0, budget: 0 };   // sàn: số quá nhỏ cũng làm kết quả thành Infinity
  const MAX = { mass: 200, wheel: 1000, speed: 200, slope: 45, budget: 1e10 };
  const LISTS = {
    type: ['diff2', 'diff4', 'rc'],
    link: ['Bluetooth', 'WiFi', 'ESP-NOW', 'RF'],
    vmotor: ['', '6', '12', '24'],
    ad: ['line', 'obstacle', 'imu', 'encoder', 'display', 'power', 'can']
  };
  const KEYS = ['type', 'mass', 'wheel', 'speed', 'slope', 'vmotor', 'budget', 'link', 'ad'];
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // Số (hoặc chuỗi số) nằm trong khoảng MIN..MAX
  function inRange(k, v) {
    if (!(typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''))) return false;
    const n = +v;
    return Number.isFinite(n) && n >= MIN[k] && n <= MAX[k];
  }

  // Chỉ giữ các mục hợp lệ; mục lạ hoặc ngoài khoảng bị bỏ
  function cleanFields(f) {
    const out = {};
    if (!f || typeof f !== 'object') return out;
    KEYS.forEach(k => {
      if (!has(f, k)) return;
      const v = f[k];
      if (k === 'type' || k === 'link') { if (LISTS[k].includes(v)) out[k] = v; }
      else if (k === 'vmotor') { if ((typeof v === 'string' || typeof v === 'number') && LISTS.vmotor.includes(String(v))) out[k] = String(v); }
      else if (k === 'ad') {
        if (!Array.isArray(v)) return;
        const known = v.filter(x => LISTS.ad.includes(x));
        if (known.length || !v.length) out[k] = known;   // danh sách toàn giá trị lạ thì bỏ, không bỏ chọn hết
      } else if (inRange(k, v)) out[k] = +v;
    });
    return out;
  }

  // Link chia sẻ lưu id linh kiện, vì thứ hạng trong danh sách đổi khi giá đổi
  function choiceIds(slots, choice) {
    const out = {};
    slots.forEach(s => { if (has(choice, s.key) && s.opts[choice[s.key]]) out[s.key] = s.opts[choice[s.key]].id; });
    return out;
  }

  // Đổi phần "ch" của link về vị trí trong danh sách hiện tại. Link cũ lưu số thứ tự: vẫn nhận nếu nằm trong danh sách
  function resolveChoices(slots, ch) {
    const choice = {}, missing = [];
    if (!ch || typeof ch !== 'object') return { choice, missing };
    slots.forEach(s => {
      if (!has(ch, s.key)) return;
      const v = ch[s.key];
      const i = typeof v === 'string' ? s.opts.findIndex(o => o.id === v)
        : Number.isInteger(v) && v >= 0 && v < s.opts.length ? v : -1;
      if (i >= 0) choice[s.key] = i; else missing.push(s.label);
    });
    return { choice, missing };
  }

  // Tên các mục còn món rẻ hơn nằm ngoài nhóm gợi ý đầu (phần tự chọn theo ngân sách chỉ xét nhóm đầu)
  function cheaperBeyondTop(slots, skip, top = 4) {
    return slots.filter(s => {
      if (skip(s.key)) return false;
      const prices = list => list.filter(o => o.p).map(o => o.p * (o.qty || s.qty));
      const head = prices(s.opts.slice(0, top)), rest = prices(s.opts.slice(top));
      return head.length > 0 && rest.length > 0 && Math.min(...rest) < Math.min(...head);
    }).map(s => s.label);
  }

  const api = { MIN, MAX, inRange, cleanFields, choiceIds, resolveChoices, cheaperBeyondTop };
  if (typeof module !== 'undefined') module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
