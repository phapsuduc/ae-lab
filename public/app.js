{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Chỉ nhận link http(s) từ thư viện; link lạ (javascript:, data:...) coi như không có link
const safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const vnd = n => n ? Math.round(n).toLocaleString('vi-VN') + 'đ' : '—';
let D = null, last = null;
const choice = {};
const owned = new Set();
const saveOwned = () => { try { localStorage.setItem('xe-own', JSON.stringify([...owned])); } catch (e) {} };
const PRESETS = {
  line: {type:'diff2', mass:1.5, wheel:65, speed:3.6, slope:0, link:'Bluetooth', ad:['line','obstacle'], vmotor:'', budget:0},
  rc: {type:'rc', mass:2.5, wheel:85, speed:11, slope:6, link:'ESP-NOW', ad:['imu','encoder','power'], vmotor:'', budget:0},
  '4wd': {type:'diff4', mass:4, wheel:100, speed:5.4, slope:11, link:'WiFi', ad:['encoder','imu','display'], vmotor:'', budget:0}
};
// Số tiền: chỉ giữ chữ số, chèn dấu chấm mỗi 3 số (1.000.000)
const digits = v => String(v ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
const fmtDots = v => digits(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
// Ô trống / số <= 0 thì tính bằng giá trị mặc định, và báo cho người dùng biết
const FALLBACK = { mass: 1, wheel: 65, speed: 3.6 };
const positive = k => { const v = $('#' + k).value; return inRange(k, v) ? +v : FALLBACK[k]; };
function checkInputs() {
  const bad = [];
  const mark = (k, isBad, text) => { const el = $('#' + k); isBad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid'); if (isBad) bad.push(text); };
  const names = { mass: 'Khối lượng', wheel: 'Đường kính bánh', speed: 'Tốc độ' };
  Object.keys(FALLBACK).forEach(k => mark(k, !inRange(k, $('#' + k).value), `${names[k]} trống hoặc ngoài khoảng ${MIN[k]}–${MAX[k]}, đang tính tạm ${String(FALLBACK[k]).replace('.', ',')}`));
  const sl = $('#slope'), s = +sl.value;
  mark('slope', sl.validity.badInput || s < 0 || s > 45, 'Dốc chỉ tính trong khoảng 0–45 độ');
  $('#fNote').textContent = bad.length ? bad.join('. ') + '.' : '';
  $('#fNote').hidden = !bad.length;
}
// Giá trị đúng như người dùng nhập (km/h, độ)
function readForm() {
  return {
    type: document.querySelector('[name=type]:checked').value,
    mass: positive('mass'), wheel: positive('wheel'), speed: positive('speed'),
    slope: Math.min(Math.max(+$('#slope').value || 0, 0), 45), vmotor: $('#vmotor').value, budget: Math.min(+digits($('#budget').value) || 0, MAX.budget),
    link: document.querySelector('[name=link]:checked').value,
    ad: [...document.querySelectorAll('[name=ad]:checked')].map(x => x.value)
  };
}
// Đổi sang đơn vị bộ tính: m/s và độ dốc %
function readInp() {
  const f = readForm();
  return {
    type: f.type, mass: f.mass, wheel: f.wheel, speed: f.speed / 3.6,
    slope: Math.tan(f.slope * Math.PI / 180) * 100, vmotor: f.vmotor, budget: f.budget,
    link: f.link, addons: f.ad
  };
}
// Điền form từ cấu hình đã lưu / link / mẫu; mục không hợp lệ thì giữ nguyên giá trị đang có
function setInp(p) {
  const c = cleanFields(p);
  ['type', 'link'].forEach(k => { if (k in c) document.querySelector(`[name=${k}][value="${c[k]}"]`).checked = true; });
  ['mass','wheel','speed','slope','vmotor'].forEach(k => { if (k in c) $('#' + k).value = c[k]; });
  if ('ad' in c) document.querySelectorAll('[name=ad]').forEach(x => x.checked = c.ad.includes(x.value));
  if ('budget' in c) $('#budget').value = c.budget ? fmtDots(Math.round(c.budget)) : '';
}
let formSig = '';
// Chỉ tính lại khi thông số thật sự đổi: sự kiện change lúc rời ô, hay đổi ô "Chip tay cầm" / "Kiểu code",
// không được xoá lựa chọn linh kiện người dùng đã đổi tay
function onForm() {
  checkInputs();
  const sig = JSON.stringify(readForm());
  if (sig === formSig) return;
  formSig = sig;
  run();
}
function run() {
  checkInputs();
  formSig = JSON.stringify(readForm());
  if (!D) return;
  const inp = readInp();
  try { localStorage.setItem('xe-form', JSON.stringify(readForm())); } catch (e) {}
  last = selectParts(D, inp);
  Object.keys(choice).forEach(k => delete choice[k]);
  linkNotes = [];
  render(inp);
}
let linkNotes = [];  // cảnh báo khi mở link chia sẻ, mất khi đổi form
const autoPick = {};  // phuong an tu chon de vua ngan sach (khong ghi de lua chon tay cua nguoi dung)
function effIdx(s) { return choice[s.key] !== undefined ? choice[s.key] : (autoPick[s.key] || 0); }
function picked(s) { return s.opts[effIdx(s)] || s.opts[0]; }
// Co ngan sach: tu doi sang phuong an re hon (trong 4 goi y tot nhat) o dong tiet kiem duoc nhieu nhat cho den khi vua
function fitBudget(r, budget) {
  Object.keys(autoPick).forEach(k => delete autoPick[k]);
  const val = (o, s) => ((o && o.p) || 0) * ((o && o.qty) || s.qty);
  const sum = () => r.slots.reduce((t, s) => owned.has(s.key) ? t : t + val(picked(s), s), 0);
  let total = sum(), min = total;
  if (!budget) return { total, min, fitted: false };
  r.slots.forEach(s => { if (!owned.has(s.key) && choice[s.key] === undefined) { const c = s.opts.slice(0, 4).filter(o => o.p).map(o => val(o, s)); if (c.length) min -= val(picked(s), s) - Math.min(...c); } });
  let fitted = false;
  while (total > budget) {
    let best = null;
    r.slots.forEach(s => {
      if (owned.has(s.key) || choice[s.key] !== undefined) return;
      const cur = val(picked(s), s);
      s.opts.slice(0, 4).forEach((o, i) => { const sv = cur - val(o, s); if (o.p && sv > 0 && (!best || sv > best.sv)) best = { s, i, sv }; });
    });
    if (!best) break;
    autoPick[best.s.key] = best.i; fitted = true; total = sum();
  }
  return { total, min, fitted };
}
const TYPE_N = { diff2: '2 bánh vi sai', diff4: '4 bánh vi sai', rc: 'RC servo lái' };
function cfgLink() {
  const st = { f: readForm(), o: [...owned], ch: last ? choiceIds(last.slots, choice) : {} };
  return location.href.split('#')[0] + '#c=' + encodeURIComponent(JSON.stringify(st));
}
// Mở bằng link chia sẻ (#c=...) rồi sửa tiếp: cập nhật link trên thanh địa chỉ, để tải lại trang không quay về cấu hình cũ
function syncHash() {
  if (!location.hash.startsWith('#c=')) return;
  try { history.replaceState(null, '', cfgLink()); } catch (e) {}
}
function shareText() {
  const f = readForm(), r = last; if (!r) return '';
  const buy = [], have = []; let total = 0;
  r.slots.forEach(s => {
    const o = picked(s); if (!o) return;
    const q = o.qty || s.qty;
    if (owned.has(s.key)) { have.push(`- ${s.label}: ${o.n}`); return; }
    total += (o.p || 0) * q;
    buy.push(`${buy.length + 1}. ${s.label}: ${o.n} ×${q} – ${vnd(o.p * q)}${o.shop ? ' (' + o.shop + ')' : ''}${safeUrl(o.u) ? '\n   ' + safeUrl(o.u) : ''}`);
  });
  const lines = ['AE Lab – Danh sách mua xe ESP32',
    `Cấu hình: ${TYPE_N[f.type] || f.type} · ${f.mass} kg · bánh ${f.wheel} mm · ${f.speed} km/h · dốc ${f.slope}° · ${f.link}`, '', ...buy];
  if (have.length) lines.push('', 'Đã có (không tính tiền):', ...have);
  lines.push('', `Tổng cần mua: ${vnd(total)}`, `Mở đúng cấu hình: ${cfgLink()}`);
  return lines.join('\n');
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (_) {}
  try {
    const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); if (ok) return true;
  } catch (_) {}
  return false;
}
function render(inp) {
  const r = last, c = r.calc;
  // Thời gian chạy pin: dùng 80% dung lượng, dòng = motor chạy + servo + ESP/cảm biến
  const batSlot = r.slots.find(s => s.key === 'battery'), bat = batSlot && picked(batSlot);
  const Iavg = c.nMot * c.Irun + (inp.type === 'rc' ? 0.3 : 0) + 0.3;
  const runMin = bat && bat.mah ? bat.mah / 1000 * 0.8 / Iavg * 60 : null;
  const runTxt = runMin == null ? '—' : runMin >= 120 ? '≥ 2 giờ' : '≈ ' + Math.round(runMin) + ' phút';
  const runF = runMin == null ? ['Thời gian chạy', 'Pin đang chọn chưa có dung lượng (mAh) trong thư viện nên chưa tính được.'] : ['Thời gian chạy', `t = dung lượng × 80% / dòng trung bình = ${bat.mah} mAh × 0.8 / (${c.nMot} × ${c.Irun.toFixed(2)} A motor${inp.type === 'rc' ? ' + 0.3 A servo' : ''} + 0.3 A ESP, cảm biến) = ${(bat.mah / 1000 * 0.8).toFixed(2)} Ah / ${Iavg.toFixed(2)} A ≈ ${Math.round(runMin)} phút. Đây là chạy liên tục ở tốc độ đặt; chạy – dừng xen kẽ thì được lâu hơn, leo dốc hoặc kẹt bánh thì nhanh hết hơn.`];
  const fit = fitBudget(r, inp.budget);
  let total = 0, ownedSum = 0;
  r.slots.forEach(s => { const o = picked(s); if (!o || !o.p) return; const v = o.p * (o.qty || s.qty); if (owned.has(s.key)) ownedSum += v; else total += v; });
  $('#barT').textContent = vnd(total);
  const rows = r.slots.map(s => {
    const o = picked(s);
    if (!o) return `<tr><td data-l="Hạng mục"><b>${esc(s.label)}</b><span class="why">${esc(s.why)}</span></td><td data-l="Chọn" colspan="4"><i>Chưa có trong thư viện</i></td></tr>`;
    const q = o.qty || s.qty;
    const optHtml = (x, i) => `<option value="${i}"${i === effIdx(s) ? ' selected' : ''}>${esc(x.n.slice(0, 60))} – ${esc(vnd(x.p))}${x.shop ? ' · ' + esc(x.shop) : ''}${x.st === 'old' ? ' · giá cũ' : ''}</option>`;
    const nAll = s.total || s.opts.length;
    const sel = s.opts.length > 1 ? `<select data-k="${esc(s.key)}" aria-label="Đổi ${esc(s.label)}"><optgroup label="Gợi ý tốt nhất">${s.opts.slice(0, 4).map(optHtml).join('')}</optgroup>${s.opts.length > 4 ? `<optgroup label="Phù hợp khác (${s.opts.length - 4})">${s.opts.slice(4).map((x, i) => optHtml(x, i + 4)).join('')}</optgroup>` : ''}</select><span class="why">${nAll} lựa chọn phù hợp${nAll > s.opts.length ? ` · hiện ${s.opts.length} cái tốt nhất, xem thêm trong sheet` : ''}</span>` : '';
    const tags = [o.kg ? o.kg + ' kg·cm' : '', o.rpm ? o.rpm + ' v/p' : '', o.ich ? o.ich + ' A/kênh' : '', o.ia ? 'xả ' + Math.round(o.ia) + ' A' : '', o.enc ? 'encoder' : '', o.chip || '', o.st === 'old' ? 'giá cũ' : ''].filter(Boolean).map(t => `<span class="tag">${esc(t)}</span>`).join('');
    const own = owned.has(s.key);
    return `<tr${own ? ' class="owned"' : ''}>
      <td data-l="Hạng mục"><b>${esc(s.label)}</b><span class="why">${esc(s.why)}</span><label class="own"><input type="checkbox" data-own="${esc(s.key)}"${own ? ' checked' : ''}> Đã có</label></td>
      <td data-l="Linh kiện">${safeUrl(o.u) ? `<a href="${esc(safeUrl(o.u))}" target="_blank" rel="noopener noreferrer">${esc(o.n)}</a>` : esc(o.n)}${tags}<span class="why">${esc(o.shop)} · ${esc(o.id)}${o.gc ? ' · ' + esc(o.gc) : ''}</span>${sel}</td>
      <td data-l="SL" class="num">${q}</td>
      <td data-l="Đơn giá" class="num">${vnd(o.p)}</td>
      <td data-l="Thành tiền" class="num">${own ? '<span class="tag">đã có</span>' : vnd(o.p * q)}</td></tr>`;
  }).join('');
  const cfg = cfgFrom(inp, r, picked);
  const pm = assignPins(cfg);
  window.APP_STATE = { cfg: Object.assign({}, inp, { pinCfg: cfg }), bom: r.slots.map(s => ({ key: s.key, label: s.label, qty: (picked(s) && picked(s).qty) || s.qty, item: picked(s) || null })), pins: pm, result: r };
  if (typeof window.onCodegen === 'function') window.onCodegen(window.APP_STATE);
  const pinRows = pm.pins.map(p => `<tr><td data-l="Linh kiện">${esc(p.comp)}</td><td data-l="Chân">${esc(p.pin)}</td><td data-l="GPIO" class="gp">${p.label ? esc(p.label) : typeof p.gpio === 'number' ? 'GPIO' + p.gpio : esc(p.gpio)}</td><td data-l="Ghi chú">${esc(p.note)}</td></tr>`).join('');
  const warns = linkNotes.concat(r.warnings);
  for (let i = warns.length - 1; i >= 0; i--) if (/vượt ngân sách/.test(warns[i])) warns.splice(i, 1);
  if (inp.budget && fit.fitted && total <= inp.budget) warns.push(`Đã tự chọn phương án rẻ hơn để vừa ngân sách ${vnd(inp.budget)} (bạn vẫn đổi được từng dòng). Kiểm tra lại mô-men/dòng nếu đổi motor, driver hay pin.`);
  if (inp.budget && total > inp.budget) {
    const more = cheaperBeyondTop(r.slots, k => owned.has(k) || choice[k] !== undefined);
    const hint = more.length ? ` Mục ${more.join(', ')} còn món rẻ hơn ở nhóm "Phù hợp khác": đổi tay được, nhưng tự kiểm điện áp, dòng và bảng chân của món đó.` : '';
    warns.push(`Không vừa ngân sách ${vnd(inp.budget)}: tự chọn trong 4 gợi ý đầu mỗi mục thì rẻ nhất khoảng ${vnd(Math.max(fit.min, 0))}.${hint} Cũng có thể giảm khối lượng/tốc độ/dốc, bỏ cảm biến, hoặc tick "Đã có" cho món CLB có sẵn.`);
  }
  // render() thay toàn bộ khung kết quả: nhớ ô đang chọn và mục "Cách tính" đang mở để khôi phục
  const act = document.activeElement, inOut = act && $('#out').contains(act);
  // select: chỉ trả focus cho người dùng bàn phím, tránh điện thoại bật lại bảng chọn
  const focusAt = inOut && (act.dataset.k ? act.matches(':focus-visible') && ['select[data-k]', 'k', act.dataset.k] : act.dataset.own ? ['input[data-own]', 'own', act.dataset.own] : null);
  const calcOpen = !!$('#out details[open]');
  $('#out').innerHTML = `
    <div class="kpis">
      <div class="kpi total"><span>Tổng cần mua${ownedSum ? ' · đã có ' + vnd(ownedSum) : ''}</span><b>${vnd(total)}</b></div>
      <div class="kpi"><span>Tốc độ bánh cần</span><b>${Math.round(c.rpmTarget)} v/p</b></div>
      <div class="kpi"><span>Mô-men mỗi motor</span><b>${c.kgReq.toFixed(2)} kg·cm</b></div>
      <div class="kpi"><span>Pin · dòng xả</span><b>${c.S}S · ${c.Iall.toFixed(1)} A</b></div>
      <div class="kpi"><span>Chạy được (ước tính)</span><b>${runTxt}</b></div>
    </div>
    <div class="acts"><button type="button" class="pri" data-act="share">Gửi danh sách cho team</button><button type="button" data-act="link">Copy link cấu hình</button></div>
    <p class="note" id="shareMsg" role="status" style="margin:0"></p>
    <textarea id="shareBox" hidden readonly aria-label="Nội dung để copy"></textarea>
    <h2>Bước 2 · Danh sách mua</h2>
    <p class="note" style="margin-top:-4px">Tick “Đã có” cho món CLB hoặc bạn có sẵn — món đó không tính vào tổng tiền.</p>
    <div class="tw"><table class="stack bom"><thead><tr><th>Hạng mục</th><th>Linh kiện (bấm để mở trang shop)</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">Giá theo thư viện CLB, thu thập 24/11/2026; thông số nhiều món lấy từ tên sản phẩm của shop — xem cột nguồn trong sheet trước khi mua. Chưa gồm khung xe, bánh, dây, công tắc, cầu chì.</p>
    <h2>Sơ đồ chân / bảng đấu dây · ${esc(pm.chip)}</h2>
    <div class="tw"><table class="stack pins"><thead><tr><th>Linh kiện</th><th>Chân linh kiện</th><th>GPIO</th><th>Ghi chú</th></tr></thead><tbody>${pinRows}</tbody></table></div>
    <p class="note">Nguồn: GND tất cả module nối chung; VCC cảm biến lấy 3.3V của ESP (trừ HC-SR04/TJA1050 cần 5V từ mạch hạ áp). ${esc(pm.note)}</p>
    ${pm.warnings.length ? `<ul class="warn">${pm.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    <h2>Cần để ý</h2>
    ${warns.length ? `<ul class="warn">${warns.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<p class="note">Không có cảnh báo.</p>'}
    <details><summary>Cách tính</summary><dl class="calc">${r.formulas.concat([runF]).map(f => `<dt>${esc(f[0])}</dt><dd>${esc(f[1])}</dd>`).join('')}</dl>
    <p class="note">Hệ số dùng: Crr ≈ 0.05 (bánh cao su trên sàn), gia tốc 1 m/s², hệ số an toàn mô-men 1.5, dư tốc độ 1.3, hiệu suất motor + hộp số ≈ 0.5. Đây là ước tính để chọn đồ, không thay cho đo thực tế.</p></details>`;
  if (calcOpen) $('#out details').open = true;
  if (focusAt) { const el = [...$('#out').querySelectorAll(focusAt[0])].find(x => x.dataset[focusAt[1]] === focusAt[2]); if (el) el.focus({ preventScroll: true }); }
  announce(`Tổng cần mua ${vnd(total)}. ${warns.length + pm.warnings.length} cảnh báo.`);
  syncHash();
}
// Trình đọc màn hình chỉ nghe một câu tóm tắt, không phải cả bảng kết quả sau mỗi phím gõ
let liveTimer = 0;
function announce(t) { clearTimeout(liveTimer); liveTimer = setTimeout(() => { $('#live').textContent = t; }, 800); }
function enableCodegen() {
  if (typeof window.generateProject !== 'function' || typeof window.makeZip !== 'function') {
    $('#s3note').textContent = 'Không tải được phần sinh code — tải lại trang để thử lại. Bảng đấu dây vẫn dùng được.'; return;
  }
  $('#step3').classList.remove('step3'); $('#style').disabled = false; $('#dl').disabled = false;
  $('#s3note').textContent = 'Sinh project PlatformIO theo đúng danh sách đồ và bảng chân hiện tại. Mở bằng VS Code + PlatformIO.';
}
$('#dl').addEventListener('click', async () => {
  const st = window.APP_STATE; if (!st || typeof window.generateProject !== 'function') return;
  $('#dl').disabled = true;
  try {
    const proj = await window.generateProject({ cfg: st.cfg, bom: st.bom, pins: st.pins, style: $('#style').value, padChip: $('#padchip').value });
    const blob = await window.makeZip(proj.files);
    const fname = (proj.name || 'xe-esp32') + '.zip';
    // Trong trình xem artifact của Claude: dùng capability downloads; ngoài đó (Firebase): link tải thường
    let dl = null;
    try { dl = window.claude && window.claude.use ? await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 1500))]) : null; } catch (_) { dl = null; }
    if (dl) {
      try { await dl.save({ filename: fname, data: blob }); $('#s3note').textContent = 'Đã gửi file ' + fname + ' để tải về.'; }
      catch (e) { $('#s3note').textContent = 'Chưa tải được (' + (e.code || e.message) + ').'; }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      $('#s3note').textContent = 'Đã tạo file ' + fname + ' — xem trong mục Tải xuống của máy.';
    }
  } catch (e) { $('#s3note').textContent = 'Lỗi sinh code: ' + e.message; }
  finally { $('#dl').disabled = false; }
});
$('#out').addEventListener('change', e => {
  const t = e.target;
  if (t.matches('select[data-k]')) { choice[t.dataset.k] = +t.value; render(readInp()); }
  if (t.matches('input[data-own]')) { t.checked ? owned.add(t.dataset.own) : owned.delete(t.dataset.own); saveOwned(); render(readInp()); }
});
$('#out').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  if (b.dataset.act === 'retry') return loadData();
  const msg = $('#shareMsg'), box = $('#shareBox');
  const isLink = b.dataset.act === 'link';
  const t = isLink ? cfgLink() : shareText();
  if (!isLink && navigator.share) {
    try { await navigator.share({ title: 'Danh sách mua xe ESP32', text: t }); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  if (await copyText(t)) { box.hidden = true; msg.textContent = isLink ? 'Đã copy link cấu hình.' : 'Đã copy danh sách — dán vào Zalo/Messenger là được.'; }
  else { box.hidden = false; box.value = t; box.focus(); box.select(); msg.textContent = 'Trình duyệt chặn copy tự động — bấm giữ vào ô dưới để copy.'; }
});
$('#barGo').addEventListener('click', () => $('#out').scrollIntoView({ behavior: 'smooth', block: 'start' }));
if ('IntersectionObserver' in window) new IntersectionObserver(es => $('#bar').classList.toggle('hide', es[0].isIntersecting)).observe($('#out'));
// ---- Trợ lý AI (Gemini qua Cloudflare Worker) ----
const AI_URL = '/ask'; // Worker cùng tên miền với web
const aiHist = []; // vài lượt gần nhất để hỏi tiếp được
const F_LABEL = { type: 'Kiểu xe', mass: 'Khối lượng', wheel: 'Bánh', speed: 'Tốc độ', slope: 'Dốc', vmotor: 'Điện áp motor', budget: 'Ngân sách', link: 'Điều khiển', ad: 'Chức năng' };
const F_VAL = { diff2: '2 bánh vi sai', diff4: '4 bánh vi sai', rc: 'RC servo lái', line: 'dò line', obstacle: 'tránh vật cản', imu: 'IMU', encoder: 'encoder', display: 'màn hình', power: 'đo pin/dòng', can: 'CAN' };
function fmtField(k, v) {
  if (k === 'ad') return (Array.isArray(v) ? v : []).map(x => F_VAL[x] || x).join(', ') || 'không thêm';
  if (k === 'type') return F_VAL[v] || v;
  if (k === 'mass') return v + ' kg';
  if (k === 'wheel') return v + ' mm';
  if (k === 'speed') return v + ' km/h';
  if (k === 'slope') return v + '°';
  if (k === 'vmotor') return v ? v + ' V' : 'tự chọn';
  if (k === 'budget') return +v ? fmtDots(Math.round(+v)) + 'đ' : 'không giới hạn';
  return String(v);
}
function applyFields(fields) {
  const f = cleanFields(fields), changed = new Set();
  ['type', 'link'].forEach(k => { if (k in f) { const el = document.querySelector(`[name=${k}][value="${f[k]}"]`); el.checked = true; changed.add(el.closest('fieldset')); } });
  ['mass', 'wheel', 'speed', 'slope', 'vmotor'].forEach(k => { if (k in f) { $('#' + k).value = f[k]; changed.add($('#' + k)); } });
  if ('budget' in f) { $('#budget').value = f.budget ? fmtDots(Math.round(f.budget)) : ''; changed.add($('#budget')); }
  if ('ad' in f) { document.querySelectorAll('[name=ad]').forEach(x => x.checked = f.ad.includes(x.value)); changed.add(document.querySelector('[name=ad]').closest('fieldset')); }
  changed.forEach(el => { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); });
  return Object.keys(f).length;
}
function aiMsg(role, html) {
  const d = document.createElement('div'); d.className = 'm ' + role; d.innerHTML = html;
  $('#aiLog').appendChild(d); $('#aiLog').scrollTop = $('#aiLog').scrollHeight; return d;
}
function aiChips() {
  const list = window.APP_STATE
    ? ['Giải thích motor đang chọn', 'Pin chạy được bao lâu?', 'Sao chọn driver này?', 'Xe không chạy, kiểm tra gì?', 'Đấu dây sao cho đúng?']
    : ['Xe dò line đi thi, ngân sách 800k', 'Xe RC lái bằng tay cầm'];
  $('#aiChips').innerHTML = list.map(t => `<button type="button" data-q="${esc(t)}">${esc(t)}</button>`).join('');
}
function aiState() {
  const st = window.APP_STATE; if (!st) return null;
  const slim = o => o && { n: o.n, p: o.p, shop: o.shop, v: o.v, rpm: o.rpm, kg: o.kg, kgStall: o.kgStall, enc: o.enc, ic: o.ic, ich: o.ich, ch: o.ch, chip: o.chip, s: o.s, mah: o.mah, ia: o.ia };
  return { bom: st.bom.map(b => ({ label: b.label, qty: b.qty, owned: owned.has(b.key), item: slim(b.item) })), pins: st.pins, result: { formulas: st.result.formulas, warnings: st.result.warnings } };
}
let aiBusy = false;
async function aiSend(q) {
  q = String(q || '').trim(); if (!q || aiBusy) return;
  aiBusy = true;
  aiMsg('u', esc(q)); $('#aiIn').value = '';
  const box = aiMsg('a', '<i>Đang nghĩ…</i>'); $('#aiSend').disabled = true;
  try {
    if (!AI_URL) throw new Error('Trợ lý chưa được kết nối (CLB đang cấu hình). Tạm thời bạn dùng 3 nút mẫu ở đầu form nhé.');
    const r = await fetch(AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: q, form: readForm(), state: aiState(), history: aiHist.slice(-6) }), signal: AbortSignal.timeout ? AbortSignal.timeout(60000) : undefined })
      .catch(err => { throw new Error(err && err.name === 'TimeoutError' ? 'Trợ lý phản hồi quá lâu, thử lại sau ít phút.' : 'Không kết nối được trợ lý — kiểm tra mạng rồi thử lại.'); });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || 'Trợ lý đang lỗi (' + r.status + '), thử lại sau ít phút.');
    const res = d.result || {};
    let html = esc(res.reply || '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const f = cleanFields(res.fields);
    const keys = Object.keys(f);
    if (keys.length) {
      html += `<ul class="chg">${keys.map(k => `<li>${F_LABEL[k]}: <b>${esc(fmtField(k, f[k]))}</b></li>`).join('')}</ul>`;
      if (Array.isArray(res.assumptions) && res.assumptions.length) html += `<p class="note">Mình tự giả định: ${esc(res.assumptions.join('; '))}.</p>`;
      html += `<button type="button" class="pri" data-apply="${esc(JSON.stringify(f))}">Áp dụng vào form</button>`;
    }
    if (res.question) html += `<p><b>${esc(res.question)}</b></p>`;
    box.innerHTML = html || 'Mình chưa hiểu ý bạn, bạn nói rõ hơn được không?';
    aiHist.push({ role: 'user', text: q.slice(0, 600) }, { role: 'ai', text: [res.reply, res.question].filter(Boolean).join(' ').slice(0, 600) });
  } catch (e) {
    box.textContent = e.message;
    if (!$('#aiIn').value) $('#aiIn').value = q; // giữ lại câu hỏi để gửi lại, khỏi gõ lại
  }
  finally { aiBusy = false; $('#aiSend').disabled = false; $('#aiLog').scrollTop = $('#aiLog').scrollHeight; }
}
function aiOpen(open) {
  $('#aiPanel').hidden = !open; $('#aiBtn').hidden = open; $('#aiBtn').setAttribute('aria-expanded', String(open));
  if (open) {
    if (!$('#aiLog').children.length) aiMsg('a', 'Chào bạn! Mô tả xe bạn muốn làm (loại xe, nặng cỡ nào, chạy nhanh không, ngân sách…) mình điền form giúp. Có kết quả rồi thì hỏi mình về motor, pin, đấu dây hay lỗi xe cũng được.');
    aiChips(); (matchMedia('(pointer:coarse)').matches ? $('#aiPanel') : $('#aiIn')).focus(); // điện thoại: không tự bật bàn phím
  } else $('#aiBtn').focus();
  document.body.classList.toggle('aiopen', open); aiFit();
}
// Mobile: khi ban phim mo, khung AI bam theo vung nhin thay (visualViewport) de khong bi day len/khuat
function aiFit() {
  const p = $('#aiPanel'), v = window.visualViewport;
  if (!v || p.hidden) { p.classList.remove('kb'); return; }
  const kb = window.innerHeight - v.height > 120 && matchMedia('(max-width:600px)').matches;
  p.classList.toggle('kb', kb);
  p.style.setProperty('--vvh', v.height + 'px'); p.style.setProperty('--vvt', v.offsetTop + 'px');
  if (kb) $('#aiLog').scrollTop = $('#aiLog').scrollHeight;
}
if (window.visualViewport) { visualViewport.addEventListener('resize', aiFit); visualViewport.addEventListener('scroll', aiFit); }
$('#aiBtn').addEventListener('click', () => aiOpen(true));
$('#aiClose').addEventListener('click', () => aiOpen(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#aiPanel').hidden) aiOpen(false); });
$('#aiForm').addEventListener('submit', e => { e.preventDefault(); aiSend($('#aiIn').value); });
$('#aiIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); aiSend($('#aiIn').value); } });
$('#aiChips').addEventListener('click', e => { const b = e.target.closest('button[data-q]'); if (b) aiSend(b.dataset.q); });
$('#aiLog').addEventListener('click', e => {
  const b = e.target.closest('button[data-apply]'); if (!b) return;
  let f; try { f = JSON.parse(b.dataset.apply); } catch (_) { return; }
  const n = applyFields(f); run(); aiChips();
  b.disabled = true; b.textContent = `Đã áp dụng ${n} mục — kiểm tra lại form nhé`;
});
$('#f').addEventListener('input', onForm);
$('#f').addEventListener('change', onForm);
document.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => { owned.clear(); saveOwned(); setInp(PRESETS[b.dataset.p]); run(); }));
$('#budget').addEventListener('input', e => {
  const el = e.target, pos = el.selectionStart ?? el.value.length;
  const right = el.value.slice(pos).replace(/\D/g, '').length;
  el.value = fmtDots(el.value);
  let i = el.value.length, c = 0;
  while (i > 0 && c < right) { i--; if (/\d/.test(el.value[i])) c++; }
  try { el.setSelectionRange(i, i); } catch (_) {}
});
try { const s = JSON.parse(localStorage.getItem('xe-form') || 'null'); if (s) setInp(s); } catch (e) {}
try { JSON.parse(localStorage.getItem('xe-own') || '[]').forEach(k => owned.add(k)); } catch (e) {}
// Link chia sẻ (#c=...) ưu tiên hơn cấu hình đã lưu trên máy
let fromHash = null;
try {
  const m = location.hash.match(/^#c=(.+)$/);
  if (m) { fromHash = JSON.parse(decodeURIComponent(m[1])); if (fromHash.f) setInp(fromHash.f); owned.clear(); (Array.isArray(fromHash.o) ? fromHash.o : []).forEach(k => owned.add(k)); }
} catch (e) { fromHash = null; }
formSig = JSON.stringify(readForm());
checkInputs();
function showError(text) {
  $('#barT').textContent = 'lỗi tải dữ liệu';
  $('#out').innerHTML = `<div class="empty" role="alert">${esc(text)}<br><button type="button" class="pri" data-act="retry">Thử lại</button></div>`;
}
// Sau khi có dữ liệu: chọn lại đúng món theo link, và nói rõ phần nào của link không dùng được
function applyShared(shared) {
  const got = resolveChoices(last.slots, shared.ch);
  Object.assign(choice, got.choice);
  const f = shared.f && typeof shared.f === 'object' ? shared.f : {};
  const ok = cleanFields(f), bad = Object.keys(F_LABEL).filter(k => Object.prototype.hasOwnProperty.call(f, k) && !(k in ok));
  if (bad.length) linkNotes.push(`Link chia sẻ có giá trị không hợp lệ ở mục ${bad.map(k => F_LABEL[k]).join(', ')}, đã bỏ qua.`);
  if (got.missing.length) linkNotes.push(`Link chia sẻ chọn món không còn trong gợi ý ở mục ${got.missing.join(', ')}, đang dùng gợi ý mặc định.`);
  render(readInp());
}
function loadData() {
  $('#out').innerHTML = '<div class="empty" role="status">Đang tải thư viện linh kiện…</div>';
  $('#barT').textContent = '—';
  fetch('data.json', { signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(arr => {
      try {
        D = {}; arr.forEach(x => D[x.k] = x.items); run();
        if (fromHash) applyShared(fromHash);
        enableCodegen();
      } catch (e) { console.error(e); showError('Lỗi khi tính cấu hình: ' + e.message); }
    }, e => { console.warn(e); showError('Không tải được thư viện linh kiện (data.json). Kiểm tra mạng rồi bấm Thử lại.'); });
}
loadData();
// Dán link chia sẻ vào tab đang mở: tải lại để đọc link mới (replaceState ở syncHash không kích hoạt sự kiện này)
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#c=')) location.reload(); });
}
