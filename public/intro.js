/* Tự tắt intro sau ~1.7s (0.9s nếu giảm chuyển động); bấm / phím bất kỳ để bỏ qua ngay */
(function () {
  var el = document.getElementById('intro'), root = document.documentElement;
  if (!el || !root.classList.contains('intro-on')) return;
  var done = false, calm = false;
  try { calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  function close() {
    if (done) return; done = true;
    el.classList.add('leave');
    setTimeout(function () { root.classList.remove('intro-on'); el.remove(); }, calm ? 0 : 500);
  }
  el.addEventListener('click', close);
  document.addEventListener('keydown', close, { once: true });
  setTimeout(close, calm ? 900 : 1750);
})();
