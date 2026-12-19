// Product turntable: the photos sit on a ring that you drag to rotate (mouse, finger, arrow keys or the buttons).
// It turns slowly by itself until you touch it, then eases to rest facing a photo.
(function () {
  var box = document.getElementById('turn');
  if (!box) return;
  var ring = box.querySelector('.turn-ring'), n = Number(box.dataset.n) || 1, step = 360 / n;
  var dots = [].slice.call(document.querySelectorAll('.tdot'));
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var rot = 0, vel = 0, tilt = 0, target = null, dragging = false, auto = !calm, visible = true, lastX = 0, lastY = 0, raf = 0;

  function size() {
    var r = n < 3 ? 3 : (box.clientWidth / 2) / Math.tan(Math.PI / n);
    box.style.setProperty('--r', r.toFixed(1) + 'px');
    box.style.setProperty('--step', step + 'deg');
    box.dataset.r = r;
    draw();
  }
  function draw() {
    var r = Number(box.dataset.r) || 0;
    ring.style.transform = 'translateZ(' + (-r).toFixed(1) + 'px) rotateX(' + tilt.toFixed(2) + 'deg) rotateY(' + rot.toFixed(2) + 'deg)';
    var idx = ((-Math.round(rot / step)) % n + n) % n;
    dots.forEach(function (d, i) { d.classList.toggle('on', i === idx); });
  }
  function used() { auto = false; box.classList.add('used'); }
  function go(i) { // rotate the shortest way to face photo i
    used();
    var t = -i * step, k = Math.round((rot - t) / 360);
    target = t + k * 360; vel = 0; loop();
  }
  function loop() { if (!raf) raf = requestAnimationFrame(tick); }
  function tick() {
    raf = 0;
    var move = false;
    if (dragging) { move = true; }
    else if (target !== null) { var d = target - rot; if (Math.abs(d) < 0.05) { rot = target; target = null; } else { rot += d * 0.14; move = true; } }
    else if (Math.abs(vel) > 0.03) { rot += vel; vel *= 0.94; move = true; if (Math.abs(vel) <= 0.03) target = Math.round(rot / step) * step; }
    else if (auto && visible && !document.hidden) { rot -= 0.25; move = true; }
    if (!dragging && Math.abs(tilt) > 0.05) { tilt *= 0.9; move = true; }
    draw();
    if (move || (auto && visible)) loop();
  }

  box.addEventListener('pointerdown', function (e) {
    if (e.button > 0) return;
    dragging = true; used(); target = null; vel = 0; lastX = e.clientX; lastY = e.clientY;
    box.classList.add('drag');
    try { box.setPointerCapture(e.pointerId); } catch (x) {}
    loop();
  });
  box.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    var k = 360 / Math.max(260, box.clientWidth * 1.1); // about one photo width per quarter turn
    rot += dx * k * (n < 3 ? 1.6 : 1.1); vel = dx * k * 0.9;
    tilt = Math.max(-10, Math.min(10, tilt - dy * 0.12));
    loop();
  });
  function up() { if (!dragging) return; dragging = false; box.classList.remove('drag'); if (Math.abs(vel) <= 0.6) target = Math.round(rot / step) * step; loop(); }
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(((-Math.round(rot / step) - 1) % n + n) % n); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(((-Math.round(rot / step) + 1) % n + n) % n); }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-turn]');
    if (b) go(((-Math.round(rot / step) + Number(b.dataset.turn)) % n + n) % n);
    var d = e.target.closest('[data-go]');
    if (d) go(Number(d.dataset.go));
  });
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) loop(); }, { threshold: 0.1 }).observe(box);
  document.addEventListener('visibilitychange', loop);
  window.addEventListener('resize', size);
  size(); loop();
})();

