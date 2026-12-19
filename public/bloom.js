// Gold bloom: (1) the logo beside the hero picture turns like a 3D gold coin and blooms with stars and coins,
// (2) a softer version of the same bloom floats over the whole site. Off for visitors who prefer reduced motion.
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF6CF"/><stop offset=".55" stop-color="#E2B857"/><stop offset="1" stop-color="#B8892D"/></linearGradient></defs><path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z" fill="url(#sg)"/></svg>';
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  function el(tag, cls, css) { var e = document.createElement(tag); if (cls) e.className = cls; if (css) e.style.cssText = css; return e; }

  // one particle: a star, a spinning coin, or a soft glow orb
  function particle(kind) {
    var p = el('span', 'pt k-' + kind);
    if (kind === 'star') p.innerHTML = STAR;
    else if (kind === 'coin') p.appendChild(el('i', 'coin'));
    return p;
  }

  /* ---- hero logo: 3D gold coin + bloom ---- */
  var logo = document.querySelector('.hero-logo');
  if (logo && !logo.closest('.logo-stage')) {
    var stage = el('div', 'logo-stage'), tilt = el('div', 'coin-tilt'), spin = el('div', 'coin-spin');
    var front = el('div', 'cface front'), back = el('div', 'cface back'), clone = logo.cloneNode(false);
    clone.removeAttribute('id'); clone.className = 'hero-logo'; clone.setAttribute('aria-hidden', 'true'); clone.alt = '';
    logo.parentNode.insertBefore(stage, logo);
    var halo = el('div', 'halo'), burst = el('div', 'burst');
    front.appendChild(logo); back.appendChild(clone);
    for (var k = 1; k <= 7; k++) spin.appendChild(el('div', 'rim', 'transform:translateZ(' + (-k) + 'px)'));
    spin.appendChild(front); spin.appendChild(back);
    tilt.appendChild(spin);
    stage.appendChild(halo); stage.appendChild(burst); stage.appendChild(tilt);
    var N = innerWidth < 640 ? 16 : 26;
    for (var i = 0; i < N; i++) {
      var a = rnd(0, Math.PI * 2), r = rnd(0.9, 2.1), kind = i % 3 === 0 ? 'coin' : 'star';
      var p = particle(kind);
      p.style.cssText = '--dx:' + (Math.cos(a) * r).toFixed(2) + ';--dy:' + (Math.sin(a) * r * 0.85).toFixed(2) + ';--s:' + (kind === 'coin' ? rnd(10, 17) : rnd(9, 21)).toFixed(1) + 'px;--d:' + rnd(3.2, 6.5).toFixed(2) + 's;animation-delay:-' + rnd(0, 6).toFixed(2) + 's';
      burst.appendChild(p);
    }
    var hero = logo.closest('.hero');
    if (hero) hero.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      var r = hero.getBoundingClientRect();
      tilt.style.setProperty('--tx', (((e.clientY - r.top) / r.height) * 2 - 1) * -14 + 'deg');
      tilt.style.setProperty('--ty', (((e.clientX - r.left) / r.width) * 2 - 1) * 22 + 'deg');
    }, { passive: true });
  }

  /* ---- site-wide bloom ---- */
  var layer = el('div', 'bg-bloom'); layer.setAttribute('aria-hidden', 'true');
  var M = innerWidth < 640 ? 14 : 26;
  for (var j = 0; j < M; j++) {
    var kd = j % 7 === 0 ? 'orb' : j % 3 === 0 ? 'coin' : 'star';
    var q = particle(kd);
    q.style.cssText = 'left:' + rnd(2, 98).toFixed(1) + '%;top:' + rnd(2, 98).toFixed(1) + '%;--s:' + (kd === 'orb' ? rnd(46, 120) : kd === 'coin' ? rnd(9, 15) : rnd(8, 18)).toFixed(1) + 'px;--d:' + rnd(6, 12).toFixed(2) + 's;--dr:' + rnd(-26, 26).toFixed(0) + 'px;animation-delay:-' + rnd(0, 12).toFixed(2) + 's';
    layer.appendChild(q);
  }
  document.body.appendChild(layer);
})();
