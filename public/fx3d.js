// 3D showroom: the page behaves like a curved gallery wall. Every block is placed in 3D space and leans,
// sinks and fades according to where it is on screen, so scrolling feels like moving a camera.
// Plus: gold sparkle layers at different depths, an orbiting ring around the logo, and pointer/touch tilt.
// Everything is switched off for visitors who ask for reduced motion.
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var root = document.documentElement;
  root.classList.add('fx3d');

  var TRACK = '.sec-head,.card,.prod,.story-img,.story-copy,.cta,.visit-info,.trust-in>div,.pdp-img,.pinfo,.rev,.revform,.igrid a,.cl,.cartgrid>div,.hero-copy,.hero-img';
  var HOVER = '.prod,.card,.cta,.pdp-img,.story-img,.igrid a';
  var items = [], vw = innerWidth, vh = innerHeight, sy = scrollY, mx = 0, my = 0, ticking = false;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- placing blocks in 3D ---------- */
  function collect() {
    var seen = new Set(items.map(function (i) { return i.el; }));
    document.querySelectorAll(TRACK).forEach(function (el) {
      if (seen.has(el) || el.closest('.splash')) return;
      el.classList.remove('rv'); el.classList.add('s3d');
      items.push({ el: el, cx: 0, cy: 0, w: 0 });
    });
  }
  function measure() {
    vw = innerWidth; vh = innerHeight;
    root.classList.add('measuring'); // flatten everything while we read positions
    items.forEach(function (it) {
      var r = it.el.getBoundingClientRect();
      it.cx = r.left + r.width / 2 + scrollX;
      it.cy = r.top + r.height / 2 + scrollY;
      it.w = r.width;
    });
    root.classList.remove('measuring');
    frame();
  }
  function frame() {
    ticking = false;
    sy = scrollY;
    var strength = vw < 640 ? 0.85 : 1; // same look on phones, slightly gentler angles so text stays readable
    for (var i = 0; i < items.length; i++) {
      var it = items[i], st = it.el.style;
      var dy = (it.cy - sy - vh / 2) / (vh / 2);
      if (dy < -2.2 || dy > 2.2) { st.setProperty('--vis', 0); continue; }
      var dx = (it.cx - scrollX - vw / 2) / (vw / 2);
      var wide = it.w > vw * 0.7; // full-width blocks should not swing sideways
      var ry = wide ? 0 : -dx * 17 * strength;
      var rx = dy * 11 * strength;
      var tz = -(dx * dx * 90 + dy * dy * 170);
      st.setProperty('--ry', ry.toFixed(2) + 'deg');
      st.setProperty('--rx', rx.toFixed(2) + 'deg');
      st.setProperty('--tz', tz.toFixed(1) + 'px');
      st.setProperty('--op', clamp(1.25 - Math.abs(dy) * 0.55, 0.2, 1).toFixed(2));
      st.setProperty('--vis', 1);
    }
    moveSparkles();
    var hero = document.querySelector('.hero');
    if (hero) hero.style.setProperty('--sy', clamp(sy / Math.max(1, hero.offsetHeight), 0, 1).toFixed(3));
  }
  function request() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }

  /* ---------- sparkle layers (different speeds = depth) ---------- */
  var sparks = [];
  function makeSparkles() {
    var box = document.createElement('div');
    box.className = 'sparkles'; box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 26; i++) {
      var d = 0.08 + Math.random() * 0.9; // depth: 0 far, 1 near
      var s = document.createElement('i'), size = 3 + d * 12;
      s.style.cssText = 'left:' + (Math.random() * 100).toFixed(1) + '%;width:' + size.toFixed(1) + 'px;height:' + size.toFixed(1) + 'px;opacity:' + (0.12 + d * 0.4).toFixed(2) + ';filter:blur(' + (d > 0.7 ? 2.5 : d < 0.25 ? 0.6 : 0) + 'px);animation-delay:-' + (Math.random() * 8).toFixed(1) + 's';
      box.appendChild(s);
      sparks.push({ el: s, d: d, y: Math.random() * 100 });
    }
    document.body.appendChild(box);
  }
  function moveSparkles() {
    for (var i = 0; i < sparks.length; i++) {
      var p = sparks[i];
      var y = (((p.y / 100) * vh - sy * (0.15 + p.d * 0.7)) % (vh + 60) + (vh + 60)) % (vh + 60) - 30;
      p.el.style.transform = 'translate3d(' + (mx * p.d * 46).toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
    }
  }

  /* ---------- orbiting ring around the hero logo ---------- */
  function orbit() {
    var logo = document.querySelector('.hero-logo');
    if (!logo || logo.parentNode.classList.contains('logo-stage')) return;
    var stage = document.createElement('div');
    stage.className = 'logo-stage';
    logo.parentNode.insertBefore(stage, logo);
    stage.appendChild(logo);
    [['a', 0], ['b', 60]].forEach(function (cfg) {
      var ring = document.createElement('div');
      ring.className = 'orbit ' + cfg[0]; ring.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < 9; i++) { var g = document.createElement('span'); g.style.setProperty('--a', (i * 40) + 'deg'); ring.appendChild(g); }
      stage.appendChild(ring);
    });
  }

  /* ---------- pointer / touch tilt on a single card ---------- */
  var cur = null, last = null, raf = 0;
  function begin(el) { el.classList.add('tilting'); if (!el.querySelector(':scope > .glare')) { var g = document.createElement('span'); g.className = 'glare'; g.setAttribute('aria-hidden', 'true'); el.appendChild(g); } }
  function end(el) { if (!el) return; el.classList.remove('tilting'); el.style.setProperty('--hx', '0deg'); el.style.setProperty('--hy', '0deg'); el.style.setProperty('--hs', 1); el.style.setProperty('--hz', '0px'); }
  function upd() {
    raf = 0;
    if (!cur || !last) return;
    var r = cur.getBoundingClientRect();
    var px = clamp((last.clientX - r.left) / r.width, 0, 1), py = clamp((last.clientY - r.top) / r.height, 0, 1);
    cur.style.setProperty('--hx', ((0.5 - py) * 18).toFixed(2) + 'deg');
    cur.style.setProperty('--hy', ((px - 0.5) * 22).toFixed(2) + 'deg');
    cur.style.setProperty('--hs', 1.03);
    cur.style.setProperty('--hz', '40px');
    cur.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
    cur.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
  }
  function point(e) {
    mx = (e.clientX / vw) * 2 - 1; my = (e.clientY / vh) * 2 - 1;
    var hero = document.querySelector('.hero');
    if (hero) { hero.style.setProperty('--mx', mx.toFixed(3)); hero.style.setProperty('--my', my.toFixed(3)); }
    var t = e.target.closest ? e.target.closest(HOVER) : null;
    if (t !== cur) { end(cur); cur = t; if (t) begin(t); }
    last = e;
    if (cur && !raf) raf = requestAnimationFrame(upd);
    request();
  }
  document.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.pointerType === 'pen') point(e); }, { passive: true });
  // touch: the card under the finger leans toward it while pressed
  document.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (t) { mx = (t.clientX / vw) * 2 - 1; request(); } }, { passive: true });
  document.addEventListener('pointerleave', function () { end(cur); cur = null; }, true);
  window.addEventListener('blur', function () { end(cur); cur = null; });

  /* ---------- go ---------- */
  collect(); orbit(); makeSparkles(); measure();
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', measure);
  addEventListener('load', measure);
  if ('ResizeObserver' in window) { var ro = new ResizeObserver(function () { collect(); measure(); }); ro.observe(document.body); }
  document.addEventListener('click', function () { setTimeout(function () { collect(); measure(); }, 120); });
  document.addEventListener('input', function () { setTimeout(measure, 120); });
  setTimeout(measure, 600); setTimeout(measure, 1800); // after fonts and images settle
})();
