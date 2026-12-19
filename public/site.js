window.T = window.T || function (k) { return k; };
(function () {
  // Always open at the top: stop the browser restoring an old scroll position.
  // A hash link clicked inside the site (e.g. "Shop" from a product page) still jumps to its section.
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
  (function () {
    var nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
    var internal = document.referrer && document.referrer.indexOf(location.origin) === 0;
    var keepHash = location.hash && nav.type === 'navigate' && internal;
    if (!keepHash) {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
      window.scrollTo(0, 0);
    }
  })();
  window.addEventListener('pageshow', function (e) { if (e.persisted) window.scrollTo(0, 0); });
  // Cart lives in the browser as {productId: qty}. The server re-checks prices and stock at checkout.
  function read() { try { var c = JSON.parse(localStorage.getItem('cart') || '{}'); return c && typeof c === 'object' ? c : {}; } catch (e) { return {}; } }
  function write(c) { localStorage.setItem('cart', JSON.stringify(c)); show(); }
  window.Cart = { read: read, write: write };
  var n = document.getElementById('bagn');
  function show() {
    var t = 0, c = read();
    for (var k in c) t += Number(c[k]) || 0;
    if (n) n.textContent = t;
  }
  if (document.body.dataset.clearCart) localStorage.removeItem('cart');
  show();

  // brand intro: logo splash once per visit, home page only
  (function () {
    var logo = document.querySelector('.logo-img');
    var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!logo || calm || location.pathname !== '/' || sessionStorage.getItem('splash')) return;
    sessionStorage.setItem('splash', '1');
    var wm = document.querySelector('.wm');
    var d = document.createElement('div');
    d.className = 'splash';
    d.setAttribute('aria-hidden', 'true');
    var img = document.createElement('img');
    img.src = logo.getAttribute('src'); img.alt = '';
    var t = document.createElement('div');
    t.className = 'splash-t'; t.textContent = wm ? wm.textContent : '';
    d.appendChild(img); d.appendChild(t);
    document.body.appendChild(d);
    function done() { d.classList.add('out'); setTimeout(function () { d.remove(); }, 700); }
    d.addEventListener('click', done);
    setTimeout(done, 1500);
  })();

  // gentle reveal on scroll
  document.documentElement.classList.add('js');
  var rv = [].slice.call(document.querySelectorAll('.sec-head,.card,.prod,.story-img,.story-copy,.cta,.visit-info,.trust-in>div,.pdp>*'));
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { var t = e.target; t.classList.add('in'); io.unobserve(t); setTimeout(function () { t.style.transitionDelay = ''; }, 1000); } });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    rv.forEach(function (el, i) { el.classList.add('rv'); el.style.transitionDelay = (i % 4) * 70 + 'ms'; io.observe(el); });
    setTimeout(function () { rv.forEach(function (el) { el.classList.add('in'); }); }, 4000); // safety net
  }

  // mobile menu
  var burger = document.getElementById('burger'), nav = document.getElementById('nav');
  function closeMenu() { if (nav) { nav.classList.remove('open'); burger.setAttribute('aria-expanded', 'false'); } }
  if (burger && nav) {
    burger.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      burger.setAttribute('aria-expanded', open);
    });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) closeMenu(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
  }

  // shop filters: category, subcategory, search, sort
  var cat = 'All', sub = '';
  var grid = document.getElementById('grid'), q = document.getElementById('q'), sortSel = document.getElementById('sort'), none = document.getElementById('none');
  function apply() {
    if (!grid) return;
    var term = q ? q.value.trim().toLowerCase() : '';
    var shown = 0;
    var cards = [].slice.call(grid.querySelectorAll('.prod'));
    cards.forEach(function (p) {
      var ok = (cat === 'All' || p.dataset.cat === cat) && (!sub || p.dataset.sub === sub) && (!term || p.dataset.name.indexOf(term) > -1);
      p.hidden = !ok;
      if (ok) shown++;
    });
    var mode = sortSel ? sortSel.value : '';
    cards.sort(function (a, b) {
      if (mode === 'low') return a.dataset.price - b.dataset.price;
      if (mode === 'high') return b.dataset.price - a.dataset.price;
      if (mode === 'name') return a.dataset.name < b.dataset.name ? -1 : 1;
      return a.dataset.order - b.dataset.order;
    }).forEach(function (p) { grid.appendChild(p); });
    if (none) none.hidden = shown > 0;
    document.querySelectorAll('.tab').forEach(function (t) {
      var on = t.dataset.filter === cat;
      t.classList.toggle('on', on);
      t.setAttribute('aria-pressed', on);
    });
    document.querySelectorAll('.subs').forEach(function (r) {
      r.hidden = r.dataset.for !== cat;
      r.querySelectorAll('.chip').forEach(function (c) {
        var on = c.dataset.sub === sub;
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', on);
      });
    });
  }
  if (q) q.addEventListener('input', apply);
  if (sortSel) sortSel.addEventListener('change', apply);

  document.addEventListener('click', function (e) {
    var add = e.target.closest('.add');
    if (add && !add.disabled) {
      var box = add.closest('[data-id]');
      if (box) {
        var c = read();
        c[box.dataset.id] = (Number(c[box.dataset.id]) || 0) + 1;
        write(c);
        add.textContent = T('Added') + ' ✓';
        setTimeout(function () { add.textContent = T('Add to bag'); }, 1400);
      }
      return;
    }
    var chip = e.target.closest('.chip');
    if (chip) { sub = chip.dataset.sub; apply(); return; }
    var f = e.target.closest('[data-filter]');
    if (f) { cat = f.dataset.filter; sub = ''; apply(); }
  });
})();

// ---- extras: language, wishlist, gallery, forms, print, analytics consent ----
(function () {
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); });
  }
  function formData(f) { var o = {}; new FormData(f).forEach(function (v, k) { o[k] = v; }); return o; }

  var lb = document.getElementById('langbtn');
  if (lb) lb.addEventListener('click', function () {
    document.cookie = 'lang=' + lb.dataset.lang + '; path=/; max-age=31536000; SameSite=Lax';
    location.reload();
  });

  // wishlist (saved in this browser)
  function wl() { try { var a = JSON.parse(localStorage.getItem('wish') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function paintWish() {
    var list = wl(), n = document.getElementById('wln');
    if (n) { n.textContent = list.length; n.hidden = !list.length; }
    document.querySelectorAll('[data-wish]').forEach(function (b) {
      var on = list.indexOf(b.dataset.wish) > -1;
      b.setAttribute('aria-pressed', on);
      b.classList.toggle('on', on);
      var heart = on ? '\u2665' : '\u2661';
      b.innerHTML = b.classList.contains('wish-b') ? heart + ' ' + T('Save to wishlist') : heart;
    });
  }
  window.Wish = { read: wl, paint: paintWish, toggle: function (id) { var l = wl(), i = l.indexOf(id); if (i > -1) l.splice(i, 1); else l.push(id); localStorage.setItem('wish', JSON.stringify(l)); paintWish(); } };
  paintWish();
  document.addEventListener('click', function (e) {
    var w = e.target.closest('[data-wish]');
    if (w) { e.preventDefault(); window.Wish.toggle(w.dataset.wish); return; }
    var th = e.target.closest('.thumb');
    if (th) {
      var main = document.getElementById('pmain');
      if (main) main.src = th.dataset.src;
      document.querySelectorAll('.thumb').forEach(function (x) { x.classList.toggle('on', x === th); });
      return;
    }
    if (e.target.closest('[data-print]')) { window.print(); return; }
    var bk = e.target.closest('[data-back]');
    if (bk && history.length > 1) { e.preventDefault(); history.back(); }
  });

  function wire(id, url, okMsg, extra) {
    var f = document.getElementById(id);
    if (!f) return;
    var note = f.querySelector('.note'), btn = f.querySelector('button[type=submit]');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      note.textContent = ''; note.className = 'note'; btn.disabled = true;
      var body = formData(f); if (extra) extra(body, f);
      post(url, body).then(function (j) {
        if (j.redirect) { location.href = j.redirect; return; }
        note.textContent = T(okMsg); note.classList.add('ok'); f.reset();
      }).catch(function (err) { note.textContent = err.message; note.classList.add('bad'); }).then(function () { btn.disabled = false; });
    });
  }
  wire('enqform', '/api/enquiry', 'Thank you! We will reply soon.');
  wire('revform', '/api/review', 'Thank you! Your review will appear once we have checked it.', function (b, f) { b.productId = f.dataset.product; });
  wire('trackform', '/api/track', '');

  // analytics only after the visitor accepts
  if (document.body.dataset.analytics) {
    var box = document.getElementById('consent'), choice = localStorage.getItem('consent');
    function loadA() { var s = document.createElement('script'); s.src = '/analytics.js'; document.head.appendChild(s); }
    if (choice === 'yes') loadA();
    else if (!choice && box) {
      box.hidden = false;
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-consent]');
        if (!b) return;
        localStorage.setItem('consent', b.dataset.consent);
        box.hidden = true;
        if (b.dataset.consent === 'yes') loadA();
      });
    }
  }
})();
