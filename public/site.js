window.T = window.T || function (k) { return k; };
(function () {
  // New visits, reloads and link clicks open at the top. The Back button (and the browser's back/forward)
  // returns you to where you were, so Back from a product page lands on the product you left.
  // A hash link clicked inside the site (e.g. "Shop" from a product page) still jumps to its section.
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
  var SKEY = 'scroll:' + location.pathname + location.search;
  function saveScroll() { try { sessionStorage.setItem(SKEY, String(Math.round(window.scrollY))); } catch (e) {} }
  window.addEventListener('pagehide', saveScroll);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') saveScroll(); });
  (function () {
    var nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
    var internal = document.referrer && document.referrer.indexOf(location.origin) === 0;
    var keepHash = location.hash && nav.type === 'navigate' && internal;
    if (nav.type === 'back_forward') {
      var y = 0; try { y = Number(sessionStorage.getItem(SKEY)) || 0; } catch (e) {}
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
      if (y > 0) {
        var tries = 0, stop = false;
        ['wheel', 'touchstart', 'keydown'].forEach(function (ev) { window.addEventListener(ev, function () { stop = true; }, { once: true, passive: true }); });
        (function put() { if (stop) return; window.scrollTo({ top: y, behavior: 'instant' }); if (Math.abs(window.scrollY - y) > 2 && tries++ < 30) setTimeout(put, 100); })();
      } else window.scrollTo(0, 0);
      return;
    }
    if (!keepHash) {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
      window.scrollTo(0, 0);
    }
  })();
  // Cart lives in the browser as {productId: qty}. The server re-checks prices and stock at checkout.
  function read() { try { var c = JSON.parse(localStorage.getItem('cart') || '{}'); return c && typeof c === 'object' ? c : {}; } catch (e) { return {}; } }
  function write(c) { localStorage.setItem('cart', JSON.stringify(c)); show(); }
  window.Cart = { read: read, write: write };
  var n = document.getElementById('bagn');
  function show() {
    var t = 0, c = read();
    for (var k in c) t += Number(c[k]) || 0;
    if (n) n.textContent = t;
    if (window.SyncCards) window.SyncCards();
  }
  if (document.body.dataset.clearCart) localStorage.removeItem('cart');
  // quantity steppers replace "Add to bag" on any card whose product is already in the bag
  function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  window.SyncCards = function () {
    var c = read();
    document.querySelectorAll('.prod[data-id],.pinfo[data-id]').forEach(function (box) {
      var add = box.querySelector('.add'), st = box.querySelector('.stepper');
      if (!add || (add.disabled && !st)) return;
      var q = Math.floor(Number(c[box.dataset.id])) || 0, stock = Number(box.dataset.stock);
      if (q > 0) {
        if (!st) {
          st = mk('div', 'stepper'); st.setAttribute('role', 'group'); st.setAttribute('aria-label', T('In your bag'));
          var minus = mk('button', 'sbtn', '\u2212'), plus = mk('button', 'sbtn', '+'), num = mk('span', 'snum');
          minus.type = plus.type = 'button'; minus.dataset.step = '-1'; plus.dataset.step = '1';
          minus.setAttribute('aria-label', T('Less')); plus.setAttribute('aria-label', T('More')); num.setAttribute('aria-live', 'polite');
          st.appendChild(minus); st.appendChild(num); st.appendChild(plus);
          add.parentNode.insertBefore(st, add.nextSibling);
        }
        st.querySelector('.snum').textContent = q + ' ' + T('In your bag').toLowerCase();
        st.querySelector('[data-step="1"]').disabled = stock > 0 && q >= stock;
        add.hidden = true;
      } else { if (st) st.remove(); add.hidden = false; }
    });
  };
  show();
  // The bag in this browser can hold items that are no longer for sale (deleted, hidden, sold out, price removed).
  // Drop them and cap quantities at stock, so the number on the bag icon always matches what the bag page shows.
  function tidy() {
    var c = read();
    if (!Object.keys(c).length) return;
    fetch('/api/products').then(function (r) { return r.json(); }).then(function (j) {
      var byId = {}, changed = false;
      j.products.forEach(function (p) { byId[p.id] = p; });
      var now = read();
      Object.keys(now).forEach(function (id) {
        var p = byId[id], q = Math.floor(Number(now[id])) || 0;
        if (!p || p.cents <= 0 || p.stock <= 0 || q <= 0) { delete now[id]; changed = true; }
        else if (q > p.stock) { now[id] = p.stock; changed = true; }
        else if (q !== now[id]) { now[id] = q; changed = true; }
      });
      if (changed) write(now);
    }).catch(function () {});
  }
  if (!document.body.dataset.clearCart) tidy();
  window.addEventListener('pageshow', show); // fixes a stale count after the Back button
  window.addEventListener('storage', show);  // and when the bag changes in another tab

  // "add to bag" animation: a copy of the product photo flies into the bag icon
  function bump() {
    var bag = document.querySelector('.bag');
    if (!bag) return;
    bag.classList.remove('bump'); void bag.offsetWidth; bag.classList.add('bump');
    var b = document.getElementById('bagn'); if (b) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
  }
  function fly(box) {
    var bag = document.querySelector('.bag'), media = box.querySelector('.tile,.pdp-img') || box;
    if (!bag || !media.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { bump(); return; }
    var from = media.getBoundingClientRect(), to = bag.getBoundingClientRect();
    var size = Math.max(56, Math.min(110, from.width * 0.6));
    var d = mk('div', 'fly'), img = media.querySelector('img');
    d.style.cssText = 'width:' + size + 'px;height:' + size + 'px;left:' + (from.left + from.width / 2 - size / 2) + 'px;top:' + (from.top + Math.min(from.height / 2, 160) - size / 2) + 'px';
    if (img && img.getAttribute('src')) { var im = mk('img'); im.src = img.getAttribute('src'); im.alt = ''; d.appendChild(im); } else d.classList.add('gold');
    document.body.appendChild(d);
    var dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + Math.min(from.height / 2, 160));
    var a = d.animate([
      { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 },
      { transform: 'translate(' + dx * 0.55 + 'px,' + (dy * 0.55 - 80) + 'px) scale(.7) rotate(-10deg)', opacity: 1, offset: 0.5 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.12) rotate(16deg)', opacity: 0.5 }
    ], { duration: 800, easing: 'cubic-bezier(.45,0,.35,1)' });
    a.onfinish = function () { d.remove(); bump(); };
  }
  window.FlyToBag = fly;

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
  var cat = 'All', sub = '', band = null;
  var grid = document.getElementById('grid'), q = document.getElementById('q'), sortSel = document.getElementById('sort'), none = document.getElementById('none');
  function apply() {
    if (!grid) return;
    var term = q ? q.value.trim().toLowerCase() : '';
    var shown = 0;
    var cards = [].slice.call(grid.querySelectorAll('.prod'));
    cards.forEach(function (p) {
      var pc = Number(p.dataset.price) || 0;
      var ok = (cat === 'All' || (cat === '__trend' ? p.dataset.trend === '1' : p.dataset.cat === cat)) && (!sub || p.dataset.sub === sub) && (!term || p.dataset.name.indexOf(term) > -1) && (!band || (pc > 0 && pc >= band.min && (!band.max || pc < band.max)));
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
    var bn = document.getElementById('bandnote');
    if (bn) { bn.hidden = !band; if (band) bn.firstElementChild.textContent = band.label; }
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
    var step = e.target.closest('[data-step]');
    if (step && !step.disabled) {
      var sb = step.closest('[data-id]');
      if (sb) {
        var sc = read(), cur = Math.floor(Number(sc[sb.dataset.id])) || 0, lim = Number(sb.dataset.stock) || Infinity, nx = cur + Number(step.dataset.step);
        if (nx <= 0) delete sc[sb.dataset.id]; else sc[sb.dataset.id] = Math.min(nx, lim);
        write(sc);
      }
      return;
    }
    var add = e.target.closest('.add');
    if (add && !add.disabled) {
      var box = add.closest('[data-id]');
      if (box) {
        var c = read(), have = Math.floor(Number(c[box.dataset.id])) || 0, max = Number(box.dataset.stock) || Infinity;
        if (have >= max) return;
        c[box.dataset.id] = have + 1;
        write(c);
        fly(box);
      }
      return;
    }
    var bc = e.target.closest('[data-band]');
    if (bc) { var pr = bc.dataset.band.split(':'); band = { min: Number(pr[0]) || 0, max: Number(pr[1]) || 0, label: bc.dataset.label || '' }; cat = 'All'; sub = ''; apply(); return; }
    if (e.target.closest('[data-band-clear]')) { band = null; apply(); return; }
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
