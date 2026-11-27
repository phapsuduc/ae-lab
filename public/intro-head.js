/* Intro chỉ hiện 1 lần mỗi phiên (sessionStorage); lỗi storage thì vẫn hiện bình thường */
(function () {
  try { if (sessionStorage.getItem('ae-intro')) return; sessionStorage.setItem('ae-intro', '1'); } catch (e) {}
  document.documentElement.classList.add('intro-on');
})();
