// Depth effects: cards tilt toward the pointer with a light glare, the hero floats in layers.
// Skipped for visitors who prefer reduced motion; tilt only runs for a mouse (not touch).
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var root = document.documentElement;
  root.classList.add('fx3d');

  var SEL = '.prod,.card,.cta,.pdp-img';
  var MAX = { '.prod': 7, '.card': 9, '.cta': 4, '.pdp-img': 5 };
  var cur = null, raf = 0, last = null;

  function maxFor(el) { for (var k in MAX) if (el.matches(k)) return MAX[k]; return 6; }
  function begin(el) {
    el.classList.add('tilting');
    el.style.transition = 'transform .12s ease-out, box-shadow .3s';
    if (!el.querySelector(':scope > .glare')) { var g = document.createElement('span'); g.className = 'glare'; g.setAttribute('aria-hidden', 'true'); el.appendChild(g); }
  }
  function end(el) {
    if (!el) return;
    el.classList.remove('tilting');
    el.style.transition = 'transform .6s cubic-bezier(.2,.8,.2,1), box-shadow .3s';
    el.style.transform = '';
  }
  function update() {
    raf = 0;
    if (!cur || !last) return;
    var r = cur.getBoundingClientRect();
    var px = Math.min(1, Math.max(0, (last.clientX - r.left) / r.width));
    var py = Math.min(1, Math.max(0, (last.clientY - r.top) / r.height));
    var m = maxFor(cur);
    cur.style.transform = 'perspective(900px) rotateX(' + ((0.5 - py) * m * 2).toFixed(2) + 'deg) rotateY(' + ((px - 0.5) * m * 2).toFixed(2) + 'deg) scale(1.02)';
    cur.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
    cur.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
  }
  document.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var t = e.target.closest ? e.target.closest(SEL) : null;
    if (t !== cur) { end(cur); cur = t; if (t) begin(t); }
    last = e;
    if (cur && !raf) raf = requestAnimationFrame(update);
  }, { passive: true });
  document.addEventListener('pointerleave', function () { end(cur); cur = null; }, true);
  window.addEventListener('blur', function () { end(cur); cur = null; });

  // hero: layers follow the pointer, and drift slightly as you scroll
  var hero = document.querySelector('.hero');
  if (hero) {
    hero.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      hero.style.setProperty('--my', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    }, { passive: true });
    hero.addEventListener('pointerleave', function () { hero.style.setProperty('--mx', 0); hero.style.setProperty('--my', 0); });
    var tick = 0;
    window.addEventListener('scroll', function () {
      if (tick) return;
      tick = requestAnimationFrame(function () { tick = 0; hero.style.setProperty('--sy', Math.min(1, Math.max(0, window.scrollY / Math.max(1, hero.offsetHeight))).toFixed(3)); });
    }, { passive: true });
  }
})();
