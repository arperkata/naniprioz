(function () {
  var app = document.getElementById('app');
  var data = null, tab = 'overview', msg = null, dirty = false, need2fa = false, installEvt = null, pulse = null, pulseT = 0;
  var ui = { pq: '', pcat: '', pf: 'all', sel: {}, selMode: false, oq: '', of: 'open', range: 14 };
  var baseTitle = document.title;

  // Safe DOM builder: text always goes in as text, never as HTML.
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = v;
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach(function (n) { if (n != null && n !== false) el.appendChild(typeof n === 'string' ? document.createTextNode(n) : n); });
    }
    return el;
  }

  // replaceChildren that accepts arrays and skips empty values
  function fill(el) {
    var kids = [];
    (function add(list) { list.forEach(function (c) { if (Array.isArray(c)) add(c); else if (c != null && c !== false) kids.push(c); }); })([].slice.call(arguments, 1));
    el.replaceChildren.apply(el, kids);
  }
  function call(method, url, body, raw) {
    var headers = { 'X-Requested-With': 'admin' };
    var opts = { method: method, headers: headers, credentials: 'same-origin' };
    if (raw) { headers['Content-Type'] = raw.type; opts.body = raw; }
    else if (body) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) {
      return r.json().then(function (j) {
        if (r.status === 401 && url !== '/api/login') { data = null; render(); }
        if (!r.ok) { var er = new Error(j.error || 'Request failed'); er.data = j; throw er; }
        return j;
      });
    });
  }
  var toastEl = null, toastT = 0;
  function toast(text, bad) {
    if (!toastEl) { toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toastEl); }
    toastEl.textContent = text; toastEl.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.className = 'toast'; }, bad ? 7000 : 4000);
  }
  // Messages float over the page, so a failed save never wipes what you typed.
  function flash(text, bad) { if (!data) { msg = { text: text, bad: bad }; render(); return; } toast(text, bad); }
  function fail(e) { flash(e.message, true); }
  app.addEventListener('input', markDirty); app.addEventListener('change', markDirty);
  function markDirty(e) { if (e.target.closest && e.target.closest('main') && !e.target.closest('[data-nodirty]')) dirty = true; }
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  function go(k) { if (dirty && !confirm('You have changes that are not saved. Leave without saving?')) return; tab = k; msg = null; render(); window.scrollTo(0, 0); }

  function load() {
    return call('GET', '/api/admin/data').then(function (d) { data = d; render(); startPulse(); }, function () { render(); });
  }

  /* ---- login ---- */
  function loginView() {
    var pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password' });
    var un = h('input', { type: 'text', id: 'un', autocomplete: 'username', placeholder: 'Leave empty if you are the owner' });
    var code = h('input', { type: 'text', id: 'cd', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '8', placeholder: '123456' });
    var box = h('form', { class: 'login', onsubmit: function (e) {
      e.preventDefault();
      if (!need2fa) { lastUser = un.value; lastPw = pw.value; }
      call('POST', '/api/login', { username: lastUser, password: lastPw, code: need2fa ? code.value : '' }).then(function () { need2fa = false; lastPw = ''; return load(); }, function (er) {
        if (er.data && er.data.need2fa) { need2fa = true; msg = code.value ? { text: er.message, bad: true } : null; render(); var c = document.getElementById('cd'); if (c) c.focus(); } else fail(er);
      });
    } },
      h('h2', {}, 'Shop admin'),
      msg ? h('div', { class: 'msg err', role: 'alert' }, msg.text) : null,
      need2fa ? [h('p', { class: 'muted' }, 'Enter the 6-digit code from your authenticator app.'), h('label', { for: 'cd' }, 'Code', code)]
        : [h('label', { for: 'un' }, 'Username (staff only)', un), h('label', { for: 'pw' }, 'Password', pw)],
      h('button', { class: 'btn pri', type: 'submit' }, need2fa ? 'Verify' : 'Sign in'));
    return box;
  }
  var lastUser = '', lastPw = '';

  /* ---- image field ---- */
  // Big phone photos are shrunk before upload so they are quick on mobile data.
  function shrink(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return resolve(file);
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var max = 1600, w = img.naturalWidth, hgt = img.naturalHeight;
        if (w <= max && hgt <= max && file.size < 1.5 * 1024 * 1024) return resolve(file);
        var k = Math.min(1, max / Math.max(w, hgt)), c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(hgt * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, type, 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function imageField(label, current, onChange) {
    var img = current ? h('img', { src: current, alt: '' }) : h('div', { class: 'muted' }, 'No image');
    function pick(inp) {
      var f = inp.files[0];
      if (!f) return;
      toast('Uploading photo...');
      shrink(f).then(function (b) {
        if (b.size > 5 * 1024 * 1024) throw new Error('Image must be under 5 MB.');
        return call('POST', '/api/admin/upload', null, b);
      }).then(function (r) { dirty = true; onChange(r.url); toast('Photo added. Remember to save.'); }, fail);
    }
    var input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', 'aria-label': label + ' file', onchange: function () { pick(input); } });
    var cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: 'hidden', 'aria-label': 'Take a photo', onchange: function () { pick(cam); } });
    var wrap = h('div', { class: 'pimg' }, img, h('div', {}, h('div', { class: 'muted' }, label), input, cam,
      h('div', { class: 'row', style: 'margin-top:6px' },
        h('button', { class: 'btn sm cambtn', type: 'button', onclick: function () { cam.click(); } }, 'Take photo'),
        current ? h('button', { class: 'btn sm', type: 'button', onclick: function () { dirty = true; onChange(''); } }, 'Remove image') : null)));
    return wrap;
  }

  /* ---- products ---- */
  function catPicker(f, id) {
    var sub = h('select', { id: id + 'sub', onchange: function () { f.subId = sub.value; } });
    var cat = h('select', { id: id + 'cat', onchange: function () { f.categoryId = cat.value; f.subId = ''; fillSubs(); } },
      h('option', { value: '' }, 'No category'), data.categories.map(function (c) { return h('option', { value: c.id }, c.name); }));
    function fillSubs() {
      var c = data.categories.filter(function (x) { return x.id === f.categoryId; })[0];
      sub.replaceChildren(h('option', { value: '' }, c ? 'No subcategory' : 'Pick a category first'));
      if (c) c.subs.forEach(function (x) { sub.appendChild(h('option', { value: x.id }, x.name)); });
      sub.value = f.subId || '';
      sub.disabled = !c;
    }
    cat.value = f.categoryId || '';
    fillSubs();
    return h('div', { class: 'grid2' }, h('label', { for: id + 'cat' }, 'Category', cat), h('label', { for: id + 'sub' }, 'Subcategory', sub));
  }
  function productCard(p, idx) {
    var f = { trending: !!p.trending, tiers: (p.tiers || []).map(function (t) { return { min: t.min, price: t.price }; }), name: p.name, price: p.price, stock: p.stock, categoryId: p.categoryId, subId: p.subId, description: p.description, image: p.image, images: (p.images || []).slice(), nameAr: p.nameAr || '', descAr: p.descAr || '', visible: p.visible };
    var id = 'p' + p.id;
    function field(key, label, tag) {
      var el = h(tag || 'input', { id: id + key, value: f[key], oninput: function () { f[key] = el.value; } });
      return h('label', { for: id + key }, label, el);
    }
    var vis = h('input', { type: 'checkbox', id: id + 'v', checked: f.visible, onchange: function () { f.visible = vis.checked; } });
    var trend = h('input', { type: 'checkbox', id: id + 't', checked: f.trending, onchange: function () { f.trending = trend.checked; } });
    var imgBox = h('div', {});
    function paintImg() {
      imgBox.replaceChildren(imageField('Product photo', f.image, function (u) { f.image = u; paintImg(); }));
    }
    paintImg();
    var extra = h('div', {});
    function paintExtra() {
      fill(extra, h('div', { class: 'muted' }, 'More photos (up to 5, shown as a gallery)'),
        f.images.map(function (u, i) { return imageField('Photo ' + (i + 2), u, function (nu) { if (nu) f.images[i] = nu; else f.images.splice(i, 1); paintExtra(); }); }),
        f.images.length < 5 ? imageField('Add another photo', '', function (nu) { if (nu) { f.images.push(nu); paintExtra(); } }) : null);
    }
    paintExtra();
    var tierBox = h('div', {});
    function paintTiers() {
      dirty = true;
      fill(tierBox, h('div', { class: 'muted' }, 'Bulk prices: a lower price each when a shopper buys at least this many. Shown on the product page and applied in the bag automatically.'),
        f.tiers.map(function (t, i) {
          return h('div', { class: 'row nowrap tier' }, h('label', {}, 'Buy at least', h('input', { type: 'text', inputmode: 'numeric', value: t.min, oninput: function (e) { t.min = e.target.value; } })),
            h('label', {}, 'Price each', h('input', { type: 'text', inputmode: 'decimal', value: t.price, oninput: function (e) { t.price = e.target.value; } })),
            h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Remove bulk price', onclick: function () { f.tiers.splice(i, 1); paintTiers(); } }, 'Remove'));
        }),
        f.tiers.length < 5 ? h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: function () { f.tiers.push({ min: f.tiers.length ? Number(f.tiers[f.tiers.length - 1].min || 0) * 2 || 50 : 25, price: '' }); paintTiers(); } }, 'Add bulk price')) : null);
    }
    paintTiers();
    var sum = h('summary', {}, f.image ? h('img', { src: f.image, alt: '' }) : h('span', { class: 'noimg' }),
      h('span', { class: 'ptxt' }, h('b', {}, p.name || 'Untitled'), h('span', { class: 'muted' }, (data.settings.currency || '') + (p.price || 0) + ' \u00b7 ' + p.stock + ' in stock' + (p.visible === false ? ' \u00b7 hidden' : ''))),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '\u25be'));
    var cb = ui.selMode ? h('input', { type: 'checkbox', class: 'pick', 'data-nodirty': '1', checked: !!ui.sel[p.id], 'aria-label': 'Select ' + p.name, onchange: function () { if (cb.checked) ui.sel[p.id] = 1; else delete ui.sel[p.id]; paintBulk(); } }) : null;
    var handle = h('button', { class: 'drag', type: 'button', 'aria-label': 'Drag to reorder ' + p.name, title: 'Drag to reorder' }, '\u2630');
    var sum = h('summary', {}, cb, handle, f.image ? h('img', { src: f.image, alt: '' }) : h('span', { class: 'noimg' }),
      h('span', { class: 'ptxt' }, h('b', {}, p.name || 'Untitled'), h('span', { class: 'muted' }, (data.settings.currency || '') + (p.price || 0) + ' \u00b7 ' + p.stock + ' in stock' + (p.visible === false ? ' \u00b7 hidden' : '') + (!p.image ? ' \u00b7 no photo' : ''))),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '\u25be'));
    var body = h('div', { class: 'pbody' },
      h('div', { class: 'grid2' }, field('name', 'Name'), field('price', 'Price (numbers only)'), field('stock', 'Stock (units)'), catPicker(f, id)),
      field('description', 'Description', 'textarea'),
      h('div', { class: 'grid2' }, field('nameAr', 'Name in Arabic (optional)'), field('descAr', 'Description in Arabic (optional)', 'textarea')),
      imgBox, extra, tierBox,
      h('div', { class: 'row actions' },
        h('label', { for: id + 'v', style: 'flex-direction:row;align-items:center;gap:8px' }, vis, 'Show on site'),
        h('label', { for: id + 't', style: 'flex-direction:row;align-items:center;gap:8px' }, trend, 'Mark as Trending'),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { move(p.id, -1); }, 'aria-label': 'Move up' }, 'Up'),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { move(p.id, 1); }, 'aria-label': 'Move down' }, 'Down'),
        h('button', { class: 'btn pri sm', type: 'button', onclick: function () {
          call('PUT', '/api/admin/products/' + p.id, f).then(function () { return load(); }).then(function () { flash('Saved ' + (f.name || 'product') + '.'); }, fail);
        } }, 'Save'),
        h('button', { class: 'btn del sm', type: 'button', onclick: function () {
          if (confirm('Delete "' + p.name + '"? You can restore it from Recently deleted.')) call('DELETE', '/api/admin/products/' + p.id).then(load).then(function () { flash('Deleted. You can restore it from "Recently deleted" below.'); }, fail);
        } }, 'Delete')));
    // quick edit: change price and stock without opening the card
    var qp = h('input', { type: 'text', inputmode: 'decimal', value: p.price, 'aria-label': 'Price for ' + p.name, 'data-nodirty': '1' });
    var qs = h('input', { type: 'text', inputmode: 'numeric', value: p.stock, 'aria-label': 'Stock for ' + p.name, 'data-nodirty': '1', class: 'qs' });
    function step(n) { qs.value = Math.max(0, (parseInt(qs.value, 10) || 0) + n); }
    function patch(extra, okText) { call('PUT', '/api/admin/products/' + p.id, Object.assign({}, p, extra)).then(load).then(function () { flash(okText); }, fail); }
    var quick = h('div', { class: 'quick' },
      h('label', {}, 'Price', qp),
      h('div', { class: 'stk' }, h('span', { class: 'lbl' }, 'Stock'), h('div', { class: 'row nowrap' },
        h('button', { class: 'btn sm', type: 'button', 'aria-label': 'One less', onclick: function () { step(-1); } }, '\u2212'), qs,
        h('button', { class: 'btn sm', type: 'button', 'aria-label': 'One more', onclick: function () { step(1); } }, '+'))),
      h('button', { class: 'btn pri sm', type: 'button', onclick: function () { patch({ price: qp.value, stock: qs.value }, 'Updated ' + p.name + '.'); } }, 'Update'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { patch({ visible: p.visible === false }, p.visible === false ? 'Now shown on the site.' : 'Hidden from the site.'); } }, p.visible === false ? 'Show' : 'Hide'));
    return h('div', { class: 'card pcard' + (p.visible === false ? ' off' : ''), 'data-id': p.id },
      h('details', { class: 'pdet', open: p.name === 'New product' ? 'open' : null }, sum, body), quick);
  }
  var PF = [['all', 'All'], ['low', 'Low stock'], ['soldout', 'Sold out'], ['hidden', 'Hidden'], ['nophoto', 'No photo']];
  function filteredProducts() {
    var q = ui.pq.trim().toLowerCase(), lim = Number(data.settings.lowStock) || 5;
    return data.products.filter(function (p) {
      if (q && (p.name + ' ' + (p.nameAr || '')).toLowerCase().indexOf(q) < 0) return false;
      if (ui.pcat && p.categoryId !== ui.pcat) return false;
      if (ui.pf === 'hidden' && p.visible !== false) return false;
      if (ui.pf === 'low' && !(p.stock <= lim && p.stock > 0)) return false;
      if (ui.pf === 'soldout' && p.stock > 0) return false;
      if (ui.pf === 'nophoto' && p.image) return false;
      return true;
    });
  }
  var plist = null, bulkBox = null;
  function paintBulk() {
    var ids = Object.keys(ui.sel);
    if (!bulkBox) return;
    bulkBox.replaceChildren();
    bulkBox.hidden = !(ui.selMode && ids.length);
    if (bulkBox.hidden) return;
    var cat = h('select', { 'aria-label': 'Move selected to category', 'data-nodirty': '1' }, h('option', { value: '__' }, 'Move to category...'), h('option', { value: '' }, 'No category'), data.categories.map(function (c) { return h('option', { value: c.id }, c.name); }));
    function run(action, value, okText) { call('POST', '/api/admin/bulk', { ids: ids, action: action, value: value }).then(function () { ui.sel = {}; return load(); }).then(function () { flash(okText); }, fail); }
    bulkBox.appendChild(h('div', { class: 'row' }, h('b', {}, ids.length + ' selected'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { run('show', '', 'Shown on the site.'); } }, 'Show'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { run('hide', '', 'Hidden from the site.'); } }, 'Hide'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () {
        var v = prompt('Change the price of ' + ids.length + ' product(s) by what percent?\nExample: 10 raises prices by 10%, -15 lowers them by 15%.');
        if (v === null || v.trim() === '') return;
        if (!isFinite(Number(v))) return toast('Please type a number.', true);
        run('percent', Number(v), 'Prices changed by ' + Number(v) + '%.');
      } }, 'Change price %'),
      cat, h('button', { class: 'btn sm', type: 'button', onclick: function () { if (cat.value !== '__') run('category', cat.value, 'Category updated.'); else toast('Choose a category first.', true); } }, 'Move'),
      h('button', { class: 'btn del sm', type: 'button', onclick: function () { if (confirm('Delete ' + ids.length + ' product(s)? You can restore them from Recently deleted.')) run('delete', '', 'Deleted. Restore from "Recently deleted" if needed.'); } }, 'Delete')));
  }
  function saveOrder() {
    var sub = [].map.call(plist.children, function (c) { return c.getAttribute('data-id'); }), inSub = {}, k = 0;
    sub.forEach(function (id) { inSub[id] = 1; });
    var full = data.products.map(function (x) { return inSub[x.id] ? sub[k++] : x.id; });
    call('POST', '/api/admin/reorder', { ids: full }).then(function () {
      var by = {}; data.products.forEach(function (x) { by[x.id] = x; });
      data.products = full.map(function (id) { return by[id]; });
      toast('Order saved. The shop shows products in this order.');
    }, fail);
  }
  function enableDrag(list) {
    list.addEventListener('pointerdown', function (e) {
      var hd = e.target.closest && e.target.closest('.drag');
      if (!hd) return;
      e.preventDefault();
      var card = hd.closest('.pcard'); card.classList.add('dragging');
      function mv(ev) {
        var el = document.elementFromPoint(ev.clientX, ev.clientY), over = el && el.closest && el.closest('.pcard');
        if (over && over !== card && over.parentNode === list) { var r = over.getBoundingClientRect(); list.insertBefore(card, ev.clientY < r.top + r.height / 2 ? over : over.nextSibling); }
        if (ev.clientY < 80) window.scrollBy(0, -16); else if (ev.clientY > innerHeight - 80) window.scrollBy(0, 16);
      }
      function up() { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); card.classList.remove('dragging'); saveOrder(); }
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
    });
  }
  function paintList() {
    var rows = filteredProducts();
    fill(plist, rows.map(function (p) { return productCard(p); }));
    count.textContent = rows.length === data.products.length ? data.products.length + ' products' : rows.length + ' of ' + data.products.length + ' products';
    empty.hidden = rows.length > 0;
  }
  var count = null, empty = null;
  function productsView() {
    ui.sel = {};
    var q = h('input', { type: 'search', placeholder: 'Search products', 'aria-label': 'Search products', value: ui.pq, 'data-nodirty': '1', oninput: function () { ui.pq = q.value; paintList(); } });
    var cat = h('select', { 'aria-label': 'Filter by category', 'data-nodirty': '1', onchange: function () { ui.pcat = cat.value; paintList(); } }, h('option', { value: '' }, 'All categories'), data.categories.map(function (c) { return h('option', { value: c.id }, c.name); }));
    cat.value = ui.pcat;
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter' }, PF.map(function (x) {
      return h('button', { type: 'button', class: 'chip' + (ui.pf === x[0] ? ' on' : ''), 'data-nodirty': '1', onclick: function (e) { ui.pf = x[0]; [].forEach.call(chips.children, function (c) { c.classList.remove('on'); }); e.currentTarget.classList.add('on'); paintList(); } }, x[1]);
    }));
    plist = h('div', { class: 'plist' });
    count = h('span', { class: 'muted' });
    empty = h('p', { class: 'muted', hidden: 'hidden' }, 'No products match. Clear the search or filters.');
    bulkBox = h('div', { class: 'bulkbar', hidden: 'hidden' });
    enableDrag(plist);
    var selBtn = h('button', { class: 'btn sm', type: 'button', 'data-nodirty': '1', onclick: function () { ui.selMode = !ui.selMode; render(); } }, ui.selMode ? 'Done selecting' : 'Select several');
    var root = h('div', {},
      h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:12px' }, h('h2', { style: 'margin:0' }, 'Products'),
        h('button', { class: 'btn pri', type: 'button', onclick: function () {
          call('POST', '/api/admin/products', { name: 'New product' }).then(function () { ui.pq = ''; ui.pcat = ''; ui.pf = 'all'; return load(); }).then(function () {
            flash('Product added but hidden. Fill in the details, tick "Show on site" and save.');
            var all = document.querySelectorAll('.pcard'); var last = all[all.length - 1]; if (last) last.scrollIntoView({ block: 'start' });
          }, fail);
        } }, 'Add product')),
      h('div', { class: 'toolbar' }, q, cat), chips,
      h('div', { class: 'row', style: 'justify-content:space-between' }, count, h('span', { class: 'row' },
        ui.selMode ? h('button', { class: 'btn sm', type: 'button', 'data-nodirty': '1', onclick: function () { filteredProducts().forEach(function (x) { ui.sel[x.id] = 1; }); [].forEach.call(plist.querySelectorAll('.pick'), function (c) { c.checked = true; }); paintBulk(); } }, 'Select all shown') : null, selBtn)),
      h('p', { class: 'muted' }, 'Tip: use the \u2630 handle to drag products into the order you want shoppers to see.'),
      plist, empty, bulkBox);
    paintList(); paintBulk();
    var tr = data.trash || [];
    if (tr.length) root.appendChild(h('details', { class: 'card trash' }, h('summary', {}, 'Recently deleted (' + tr.length + ')'),
      h('p', { class: 'muted' }, 'Restore a product you deleted by mistake. The last 30 are kept.'),
      tr.map(function (x) {
        return h('div', { class: 'row' }, h('span', { style: 'flex:1' }, x.name + ' \u00b7 ' + new Date(x.deletedAt).toLocaleDateString()),
          h('button', { class: 'btn sm', type: 'button', onclick: function () { call('POST', '/api/admin/restore', { id: x.id }).then(load).then(function () { flash('Restored ' + x.name + '.'); }, fail); } }, 'Restore'));
      })));
    return root;
  }
  function move(id, dir) { call('POST', '/api/admin/move', { id: id, dir: dir }).then(load, fail); }

  /* ---- layout & content ---- */
  var TEXT = [
    ['name', 'Shop name'], ['currency', 'Currency symbol (shown to customers)'], ['currencyCode', 'Currency code for card payments, e.g. usd, eur, inr'], ['shippingFlat', 'Shipping fee'], ['freeOver', 'Free shipping over (blank = never)'], ['announcement', 'Announcement bar (blank to hide)'],
    ['heroLabel', 'Hero small label'], ['heroTitle', 'Hero headline'], ['heroText', 'Hero text', 'textarea'],
    ['storyLabel', 'Story small label'], ['storyTitle', 'Story headline'], ['storyText', 'Story text', 'textarea'],
    ['seoTitle', 'Home page title in Google (e.g. Premium return gifts & home decor in the UAE)'], ['instagram', 'Instagram username (no @)'], ['address', 'Address', 'textarea'], ['hours', 'Opening hours', 'textarea'], ['email', 'Contact email']
  ];
  var SECNAME = { bands: 'Shop by price', why: 'Why choose us', how: 'How it works', hero: 'Hero and trust strip', collections: 'Shop by category', shop: 'Product grid', story: 'Our story', instagram: 'Instagram photos', visit: 'Visit and contact' };
  function layoutView() {
    var s = JSON.parse(JSON.stringify(data.settings));
    var root = h('div', {});
    function paint() {
      dirty = true;
      root.replaceChildren(
        h('h2', {}, 'Layout & content'),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Section order'),
          h('div', { class: 'muted' }, 'Reorder or hide the sections of the home page.'),
          s.sections.map(function (sec, i) {
            return h('div', { class: 'sec' }, h('b', {}, SECNAME[sec.id] || sec.id),
              h('label', { style: 'flex-direction:row;align-items:center;gap:6px' },
                h('input', { type: 'checkbox', checked: sec.visible, onchange: function (e) { sec.visible = e.target.checked; } }), 'Visible'),
              h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Move ' + sec.id + ' up', onclick: function () { swap(i, i - 1); } }, 'Up'),
              h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Move ' + sec.id + ' down', onclick: function () { swap(i, i + 1); } }, 'Down'));
          })),
        h('div', { class: 'card' },
          h('div', { class: 'grid2' },
            h('label', { for: 'hl' }, 'Hero layout', (function () {
              var sel = h('select', { id: 'hl', onchange: function () { s.heroLayout = sel.value; } },
                h('option', { value: 'image-right' }, 'Image on the right'), h('option', { value: 'image-left' }, 'Image on the left'), h('option', { value: 'centered' }, 'Centered'));
              sel.value = s.heroLayout; return sel;
            })()),
            h('label', { for: 'ac' }, 'Accent color', h('input', { id: 'ac', type: 'color', value: s.accent, style: 'height:44px;width:100%', oninput: function (e) { s.accent = e.target.value; } }))),
          imageField('Logo (shown in the site header instead of the shop name; a transparent PNG works best)', s.logo, function (u) { s.logo = u; paint(); }),
          imageField('Hero image', s.heroImage, function (u) { s.heroImage = u; paint(); }),
          imageField('Story image', s.storyImage, function (u) { s.storyImage = u; paint(); })),
        h('div', { class: 'card' },
          h('h3', { style: 'margin:0' }, 'Order emails'),
          h('div', { class: data.emailReady ? 'msg ok' : 'msg err' }, data.emailReady ? 'Email server connected.' : 'Email server not set up yet. Set the SMTP_ variables on the server (see README), then restart.'),
          h('label', { for: 'ne' }, 'Send new-order alerts to', h('input', { id: 'ne', type: 'email', value: s.notifyEmail || '', placeholder: 'you@example.com', oninput: function (e) { s.notifyEmail = e.target.value; } })),
          h('label', { style: 'flex-direction:row;align-items:center;gap:8px' },
            h('input', { type: 'checkbox', checked: s.emailCustomer !== false, onchange: function (e) { s.emailCustomer = e.target.checked; } }), 'Also email the customer an order confirmation'),
          h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: function () {
            call('PUT', '/api/admin/settings', s).then(function () { return call('POST', '/api/admin/test-email'); }).then(function () { flash('Test email sent to ' + s.notifyEmail + '.'); }, fail);
          } }, 'Save and send test email'))),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Shop by price'),
          h('label', { for: 'pb' }, 'Price cut-offs, separated by commas (blank hides the section). Example: 20,50 makes Under 20, 20-50 and Above 50.', h('input', { id: 'pb', value: s.priceBands || '', inputmode: 'decimal', oninput: function (e) { s.priceBands = e.target.value; } }))),
        listEditor('How it works (up to 3 steps)', 'how', s, 3), listEditor('Why choose us (up to 6 tiles)', 'why', s, 6),
        h('div', { class: 'card' }, TEXT.map(function (t) {
          var el = h(t[2] || 'input', { id: 't_' + t[0], value: s[t[0]], oninput: function () { s[t[0]] = el.value; } });
          return h('label', { for: 't_' + t[0] }, t[1], el);
        })),
        h('div', { class: 'savebar' }, h('button', { class: 'btn pri', type: 'button', onclick: function () {
          call('PUT', '/api/admin/settings', s).then(load).then(function () { flash('Site updated. View it at /'); }, fail);
        } }, 'Save changes')));
    }
    function swap(i, j) { if (j < 0 || j >= s.sections.length) return; var t = s.sections[i]; s.sections[i] = s.sections[j]; s.sections[j] = t; paint(); }
    paint();
    return root;
  }

  // editable list of title + text pairs (with optional Arabic) for the home page sections
  function listEditor(heading, key, s, max) {
    var box = h('div', { class: 'card' });
    function paint() {
      dirty = true;
      s[key] = s[key] || [];
      fill(box, h('h3', { style: 'margin:0' }, heading), h('div', { class: 'muted' }, 'Starter text: please change it so it is true for your shop. Arabic is optional.'),
        s[key].map(function (x, i) {
          function inp(k, label, tag) { var el = h(tag || 'input', { value: x[k] || '', oninput: function () { x[k] = el.value; } }); return h('label', {}, label, el); }
          return h('div', { class: 'card inner' }, h('div', { class: 'grid2' }, inp('title', 'Title'), inp('titleAr', 'Title in Arabic (optional)')), h('div', { class: 'grid2' }, inp('text', 'Text', 'textarea'), inp('textAr', 'Text in Arabic (optional)', 'textarea')),
            h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: function () { s[key].splice(i, 1); paint(); } }, 'Remove')));
        }),
        s[key].length < max ? h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: function () { s[key].push({ title: '', text: '', titleAr: '', textAr: '' }); paint(); } }, 'Add')) : null);
    }
    paint();
    return box;
  }

  /* ---- categories ---- */
  function categoriesView() {
    var cats = JSON.parse(JSON.stringify(data.categories));
    var root = h('div', {});
    function paint() {
      dirty = true;
      root.replaceChildren(h('h2', {}, 'Categories'),
        h('p', { class: 'muted' }, 'Create categories and subcategories here. They appear on the shop as tabs and filters, and you pick them when editing a product. Deleting one never deletes products; they just become uncategorized.'),
        h('div', {}, cats.map(function (c, i) {
          return h('div', { class: 'card' },
            h('div', { class: 'row' },
              h('label', { style: 'flex:1', for: 'cn' + i }, 'Category name', h('input', { id: 'cn' + i, value: c.name, oninput: function (e) { c.name = e.target.value; } })),
              h('button', { class: 'btn del sm', type: 'button', onclick: function () {
                var n = data.products.filter(function (p) { return p.categoryId === c.id; }).length;
                if (confirm('Remove "' + (c.name || 'this category') + '"' + (n ? '? ' + n + ' product(s) will become uncategorized.' : '?'))) { cats.splice(i, 1); paint(); }
              } }, 'Remove category')),
            h('div', { class: 'muted' }, 'Subcategories'),
            c.subs.map(function (x, j) {
              return h('div', { class: 'row' },
                h('input', { value: x.name, 'aria-label': 'Subcategory name', style: 'flex:1', oninput: function (e) { x.name = e.target.value; } }),
                h('button', { class: 'btn sm', type: 'button', onclick: function () { c.subs.splice(j, 1); paint(); } }, 'Remove'));
            }),
            h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: function () { c.subs.push({ name: '' }); paint(); } }, 'Add subcategory')));
        })),
        h('div', { class: 'row savebar' },
          h('button', { class: 'btn', type: 'button', onclick: function () { cats.push({ name: '', subs: [] }); paint(); } }, 'Add category'),
          h('button', { class: 'btn pri', type: 'button', onclick: function () {
            call('PUT', '/api/admin/categories', { categories: cats }).then(load).then(function () { flash('Categories saved. They are live on the shop.'); }, fail);
          } }, 'Save categories')));
    }
    paint();
    return root;
  }

  /* ---- orders ---- */
  function csvCell(v) { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
  function exportCsv() {
    var cur = data.settings.currency;
    var rows = [['Order', 'Date', 'Status', 'Payment', 'Customer', 'Email', 'Phone', 'Address', 'Items', 'Subtotal', 'Discount', 'Shipping', 'VAT', 'Total', 'Tracking']];
    data.orders.forEach(function (o) {
      var c = o.customer;
      rows.push([o.number, o.created, o.status, o.payment, c.name, c.email, c.phone, [c.address1, c.address2, c.city, c.region, c.country].filter(Boolean).join(', '),
        o.items.map(function (i) { return i.qty + 'x ' + i.name; }).join('; '), (o.subtotalCents / 100).toFixed(2), ((o.discountCents || 0) / 100).toFixed(2), (o.shippingCents / 100).toFixed(2), ((o.vatCents || 0) / 100).toFixed(2), (o.totalCents / 100).toFixed(2), o.tracking ? (o.tracking.courier + ' ' + o.tracking.number) : '']);
    });
    var blob = new Blob(['\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n')], { type: 'text/csv' });
    var a = h('a', { href: URL.createObjectURL(blob), download: 'orders-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function waNum(ph) { var d = String(ph || '').replace(/\D/g, ''); if (d.slice(0, 2) === '00') d = d.slice(2); else if (d.charAt(0) === '0') d = '971' + d.slice(1); return d; }
  function orderText(o) {
    var c = o.customer, cur = data.settings.currency;
    return ['Order ' + o.number + ' (' + o.status + ')', c.name + (c.phone ? ' \u00b7 ' + c.phone : ''),
      o.method === 'pickup' ? 'Store pickup' : [c.address1, c.address2, c.city, c.region, c.postcode, c.country].filter(Boolean).join(', '), '']
      .concat(o.items.map(function (i) { return i.qty + ' x ' + i.name; })).concat(['', 'Total ' + cur + (o.totalCents / 100).toFixed(2) + (o.payment === 'cod' ? ' (collect on delivery)' : ' (paid by card)')]).join('\n');
  }
  function shareOrder(o) {
    var t = orderText(o);
    if (navigator.share) navigator.share({ title: 'Order ' + o.number, text: t }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast('Order details copied. Paste them into a message.'); }, function () { toast('Could not copy.', true); });
  }
  var OF = [['open', 'Open'], ['shipped', 'Shipped'], ['cancelled', 'Cancelled'], ['all', 'All']];
  function orderMatches(o, f) { return f === 'all' ? true : f === 'open' ? (o.status === 'pending' || o.status === 'paid') : o.status === f; }
  function ordersView() {
    var cur = data.settings.currency;
    var all = data.orders.slice().reverse();
    var list = h('div', {});
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter orders' }, OF.map(function (x) {
      var n = all.filter(function (o) { return orderMatches(o, x[0]); }).length;
      return h('button', { type: 'button', class: 'chip' + (ui.of === x[0] ? ' on' : ''), 'data-nodirty': '1', onclick: function (e) { ui.of = x[0]; [].forEach.call(chips.children, function (c) { c.classList.remove('on'); }); e.currentTarget.classList.add('on'); paint(); } }, x[1] + ' (' + n + ')');
    }));
    var q = h('input', { type: 'search', placeholder: 'Search by order, name, phone or email', 'aria-label': 'Search orders', value: ui.oq, 'data-nodirty': '1', oninput: function () { ui.oq = q.value; paint(); } });
    function paint() {
      var term = ui.oq.trim().toLowerCase();
      var rows = all.filter(function (o) {
        if (!term) return orderMatches(o, ui.of);
        return (o.number + ' ' + o.customer.name + ' ' + o.customer.email + ' ' + o.customer.phone).toLowerCase().indexOf(term) >= 0; // searching looks at every status
      });
      fill(list, rows.length ? null : h('p', { class: 'muted' }, all.length ? 'No orders here.' : 'No orders yet.'), rows.map(card));
    }
    function card(o) {
      var c = o.customer;
      var sel = h('select', { 'aria-label': 'Status of order ' + o.number, disabled: o.status === 'cancelled' ? 'disabled' : null },
        ['pending', 'paid', 'shipped', 'cancelled'].map(function (st) { return h('option', { value: st }, st); }));
      sel.value = o.status;
      var tr = o.tracking || {};
      var cour = h('input', { value: tr.courier || '', placeholder: 'Courier', 'aria-label': 'Courier', style: 'max-width:150px' });
      var tno = h('input', { value: tr.number || '', placeholder: 'Tracking number', 'aria-label': 'Tracking number', style: 'max-width:190px' });
      var turl = h('input', { value: tr.url || '', placeholder: 'Tracking link (optional)', 'aria-label': 'Tracking link', style: 'flex:1;min-width:150px' });
      function save(status) {
        if (status === 'cancelled' && !confirm('Cancel order ' + o.number + '? Stock will be returned.')) return;
        call('PUT', '/api/admin/orders/' + o.id, { status: status, tracking: { courier: cour.value, number: tno.value, url: turl.value } }).then(load).then(function () { flash('Order ' + o.number + ' updated.' + (status === 'shipped' && o.status !== 'shipped' ? ' The customer was emailed.' : '')); }, fail);
      }
      var ph = waNum(c.phone);
      var done = o.status === 'shipped' || o.status === 'cancelled';
      return h('div', { class: 'card ord' },
        h('div', { class: 'row ohead' }, h('b', {}, o.number), h('span', { class: 'pill ' + o.status }, o.status), h('span', { class: 'muted' }, new Date(o.created).toLocaleString()),
          h('span', { class: 'muted' }, (o.payment === 'card' ? 'Card' : 'Pay on delivery') + (o.method === 'pickup' ? ' \u00b7 Pickup' : '')), h('span', { style: 'flex:1' }),
          h('b', {}, cur + (o.totalCents / 100).toFixed(2))),
        h('div', {}, o.items.map(function (i) { return h('div', {}, i.qty + ' \u00d7 ' + i.name + '  (' + cur + (i.cents / 100).toFixed(2) + ')'); })),
        o.discountCents ? h('div', { class: 'muted' }, 'Discount ' + o.coupon + ': -' + cur + (o.discountCents / 100).toFixed(2)) : null,
        o.vatCents ? h('div', { class: 'muted' }, 'VAT ' + o.vatRate + '%: ' + cur + (o.vatCents / 100).toFixed(2)) : null,
        h('div', {}, h('b', {}, c.name), h('span', { class: 'muted' }, ' \u00b7 ' + c.email + (c.phone ? ' \u00b7 ' + c.phone : ''))),
        h('div', { class: 'muted' }, o.method === 'pickup' ? 'Store pickup' : [c.address1, c.address2, c.city, c.region, c.postcode, c.country].filter(Boolean).join(', ')),
        h('div', { class: 'row contact' },
          ph.length >= 8 ? h('a', { class: 'btn sm wa', href: 'https://wa.me/' + ph + '?text=' + encodeURIComponent('Hello ' + c.name + ', this is ' + (data.settings.name || 'the shop') + ' about your order ' + o.number + '.'), target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
          c.phone ? h('a', { class: 'btn sm', href: 'tel:' + c.phone.replace(/[^\d+]/g, '') }, 'Call') : null,
          c.email ? h('a', { class: 'btn sm', href: 'mailto:' + c.email + '?subject=' + encodeURIComponent('Your order ' + o.number) }, 'Email') : null,
          h('button', { class: 'btn sm', type: 'button', onclick: function () { shareOrder(o); } }, 'Share details')),
        h('div', { class: 'row' }, h('label', { style: 'flex-direction:row;align-items:center;gap:8px' }, 'Status', sel),
          h('button', { class: 'btn pri sm', type: 'button', onclick: function () { save(sel.value); } }, 'Update'),
          !done ? h('button', { class: 'btn sm ship', type: 'button', onclick: function () { if (confirm('Mark ' + o.number + ' as shipped? The customer will be emailed.')) save('shipped'); } }, 'Mark shipped') : null),
        h('details', { class: 'trk', open: tr.number ? 'open' : null }, h('summary', {}, 'Tracking details'), h('div', { class: 'row' }, cour, tno, turl)),
        h('div', { class: 'row' },
          h('a', { class: 'btn sm', href: '/order/' + o.id + '/invoice', target: '_blank', rel: 'noopener' }, 'Invoice'),
          h('a', { class: 'btn sm', href: '/order/' + o.id + '/invoice?slip=1', target: '_blank', rel: 'noopener' }, 'Packing slip (print)')));
    }
    var root = h('div', {}, h('div', { class: 'row', style: 'justify-content:space-between' }, h('h2', {}, 'Orders'), all.length ? h('button', { class: 'btn sm', type: 'button', onclick: exportCsv }, 'Export to spreadsheet (CSV)') : null),
      h('div', { class: 'toolbar' }, q), chips, list);
    paint();
    return root;
  }

  /* ---- payments ---- */
  function paymentsView() {
    var root = h('div', {}, h('h2', {}, 'Payments'), h('p', { class: 'muted' }, 'Loading...'));
    call('GET', '/api/admin/payments').then(function (st) { paint(st); }, fail);
    function paint(st) {
      var cod = h('input', { type: 'checkbox', id: 'pcod', checked: st.codEnabled });
      var card = h('input', { type: 'checkbox', id: 'pcard', checked: st.cardEnabled });
      var key = h('input', { type: 'password', id: 'pkey', autocomplete: 'off', placeholder: st.stripeConfigured ? 'Saved (' + st.keyHint + '). Paste a new key to replace it.' : 'sk_test_... or sk_live_...', disabled: st.envKey ? 'disabled' : null });
      var wh = h('input', { type: 'password', id: 'pwh', autocomplete: 'off', placeholder: st.webhookConfigured ? 'Saved. Paste a new secret to replace it.' : 'whsec_... (optional)', disabled: st.envWebhook ? 'disabled' : null });
      var site = h('input', { type: 'text', id: 'psite', value: st.siteUrl, placeholder: 'https://www.yourshop.com', disabled: st.envSite ? 'disabled' : null });
      var live = st.stripeConfigured && st.keyMode === 'live';
      var tid = h('input', { type: 'text', id: 'ptid', value: st.telrStore || '', placeholder: 'e.g. 12345', disabled: st.envTelr ? 'disabled' : null });
      var tkey = h('input', { type: 'password', id: 'ptkey', autocomplete: 'off', placeholder: st.telrConfigured ? 'Saved. Paste a new key to replace it.' : 'Remote API authentication key', disabled: st.envTelr ? 'disabled' : null });
      var ttest = h('input', { type: 'checkbox', id: 'pttest', checked: st.telrTest });
      var gw = h('select', { id: 'pgw' }, h('option', { value: 'stripe', selected: st.gateway === 'stripe' ? 'selected' : null }, 'Stripe'), h('option', { value: 'telr', selected: st.gateway === 'telr' ? 'selected' : null }, 'Telr'), h('option', { value: 'razorpay', selected: st.gateway === 'razorpay' ? 'selected' : null }, 'Razorpay'), h('option', { value: 'phonepe', selected: st.gateway === 'phonepe' ? 'selected' : null }, 'PhonePe'));
      var rid = h('input', { type: 'text', id: 'prid', value: st.rzpId || '', placeholder: 'rzp_test_...', disabled: st.envRzp ? 'disabled' : null });
      var rsec = h('input', { type: 'password', id: 'prsec', autocomplete: 'off', placeholder: st.rzpConfigured ? 'Saved. Paste a new secret to replace it.' : 'Key Secret', disabled: st.envRzp ? 'disabled' : null });
      var ppid = h('input', { type: 'text', id: 'ppid', value: st.ppId || '', placeholder: 'Client ID', disabled: st.envPp ? 'disabled' : null });
      var ppsec = h('input', { type: 'password', id: 'ppsec', autocomplete: 'off', placeholder: st.ppConfigured ? 'Saved. Paste a new secret to replace it.' : 'Client Secret', disabled: st.envPp ? 'disabled' : null });
      var ppver = h('input', { type: 'text', id: 'ppver', value: st.ppVersion || '1', style: 'max-width:100px' });
      var pptest = h('input', { type: 'checkbox', id: 'pptest', checked: st.ppTest });
      var banner = !st.gateway
        ? h('div', { class: 'msg err' }, 'Card payments are OFF, so customers only see Pay on delivery. Add PhonePe, Razorpay, Telr or Stripe details below to turn card payments on.')
        : h('div', { class: 'msg ok' }, (st.gateway === 'telr' ? 'Telr' : st.gateway === 'razorpay' ? 'Razorpay' : st.gateway === 'phonepe' ? 'PhonePe' : 'Stripe') + ' is the active card gateway' + (st.cardEnabled ? '. Card payments are ON.' : ', but card payments are switched off below.'));
      root.replaceChildren(h('h2', {}, 'Payments'), banner,
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Payment methods customers can use'),
          h('label', { for: 'pcod', style: 'flex-direction:row;align-items:center;gap:8px' }, cod, 'Pay on delivery'),
          h('label', { for: 'pcard', style: 'flex-direction:row;align-items:center;gap:8px' }, card, 'Credit / debit card'),
          [st.stripeConfigured, st.telrConfigured, st.rzpConfigured, st.ppConfigured].filter(Boolean).length > 1 ? h('label', { for: 'pgw' }, 'Card gateway to use', gw) : null),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'PhonePe connection'),
          h('ol', { class: 'muted', style: 'margin:0;padding-left:20px' },
            h('li', {}, 'In the PhonePe Business dashboard open Developer settings and copy the Client ID, Client Secret and Client Version.'),
            h('li', {}, 'Paste them below and save. Keep "Test mode" ticked to use the PhonePe sandbox until you are ready to go live.'),
            h('li', {}, 'PhonePe works in Indian rupees for Indian businesses. Set the currency code to inr, and check with PhonePe whether your account can be used from the UAE.')),
          h('label', { for: 'ppid' }, 'Client ID', ppid),
          h('label', { for: 'ppsec' }, 'Client Secret', ppsec),
          h('label', { for: 'ppver' }, 'Client Version', ppver),
          h('label', { for: 'pptest', style: 'flex-direction:row;align-items:center;gap:8px' }, pptest, 'Test mode (PhonePe sandbox)'),
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', type: 'button', onclick: function () {
              call('PUT', '/api/admin/payments', { ppId: ppid.value, ppSecret: ppsec.value, ppVersion: ppver.value, ppTest: pptest.checked, siteUrl: site.value, codEnabled: cod.checked, cardEnabled: card.checked, gateway: 'phonepe' })
                .then(function (n) { paint(n); flash('PhonePe settings saved.'); }, fail);
            } }, 'Save PhonePe'),
            h('button', { class: 'btn', type: 'button', onclick: function () {
              call('POST', '/api/admin/payments/test-pp').then(function (r) { flash('PhonePe accepted the details (' + (r.test ? 'sandbox' : 'live') + ').'); }, fail);
            } }, 'Test connection'),
            st.ppConfigured && !st.envPp ? h('button', { class: 'btn del', type: 'button', onclick: function () {
              if (confirm('Remove the saved PhonePe details?')) call('PUT', '/api/admin/payments', { clearPp: true, codEnabled: true }).then(function (n) { paint(n); flash('PhonePe details removed.'); }, fail);
            } }, 'Remove PhonePe') : null)),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Razorpay connection'),
          h('ol', { class: 'muted', style: 'margin:0;padding-left:20px' },
            h('li', {}, 'In the Razorpay dashboard go to Account & Settings > API keys and generate a key (use Test mode first).'),
            h('li', {}, 'Paste the Key ID and Key Secret below and save. Razorpay shows the secret only once.'),
            h('li', {}, 'Razorpay settles in INR. To take AED it must enable international payments for your account, so check this with Razorpay before going live.')),
          h('label', { for: 'prid' }, 'Key ID', rid),
          h('label', { for: 'prsec' }, 'Key Secret', rsec),
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', type: 'button', onclick: function () {
              call('PUT', '/api/admin/payments', { rzpId: rid.value, rzpSecret: rsec.value, siteUrl: site.value, codEnabled: cod.checked, cardEnabled: card.checked, gateway: 'razorpay' })
                .then(function (n) { paint(n); flash('Razorpay settings saved.'); }, fail);
            } }, 'Save Razorpay'),
            h('button', { class: 'btn', type: 'button', onclick: function () {
              call('POST', '/api/admin/payments/test-rzp').then(function (r) { flash('Razorpay keys accepted (' + (r.live ? 'live' : 'test') + ' mode).'); }, fail);
            } }, 'Test connection'),
            st.rzpConfigured && !st.envRzp ? h('button', { class: 'btn del', type: 'button', onclick: function () {
              if (confirm('Remove the saved Razorpay keys?')) call('PUT', '/api/admin/payments', { clearRzp: true, codEnabled: true }).then(function (n) { paint(n); flash('Razorpay keys removed.'); }, fail);
            } }, 'Remove Razorpay') : null)),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Telr connection (UAE)'),
          h('ol', { class: 'muted', style: 'margin:0;padding-left:20px' },
            h('li', {}, 'Sign in to the Telr merchant portal (telr.com) and note your Store ID.'),
            h('li', {}, 'Go to Integrations > Remote API Authentication Key and create a key (the Remote key, not the Hosted payment page key).'),
            h('li', {}, 'Paste both below and save. Keep "Test mode" ticked until you have tried a test card, then untick it to go live.')),
          h('label', { for: 'ptid' }, 'Telr Store ID', tid),
          h('label', { for: 'ptkey' }, 'Authentication key', tkey),
          h('label', { for: 'pttest', style: 'flex-direction:row;align-items:center;gap:8px' }, ttest, 'Test mode (no real money is taken)'),
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', type: 'button', onclick: function () {
              call('PUT', '/api/admin/payments', { telrStore: tid.value, telrAuth: tkey.value, telrTest: ttest.checked, siteUrl: site.value, codEnabled: cod.checked, cardEnabled: card.checked, gateway: 'telr' })
                .then(function (n) { paint(n); flash('Telr settings saved.'); }, fail);
            } }, 'Save Telr'),
            h('button', { class: 'btn', type: 'button', onclick: function () {
              call('POST', '/api/admin/payments/test-telr').then(function (r) { flash('Telr details accepted (' + (r.test ? 'test' : 'live') + ' mode).'); }, fail);
            } }, 'Test connection'),
            st.telrConfigured && !st.envTelr ? h('button', { class: 'btn del', type: 'button', onclick: function () {
              if (confirm('Remove the saved Telr details?')) call('PUT', '/api/admin/payments', { clearTelr: true, codEnabled: true }).then(function (n) { paint(n); flash('Telr details removed.'); }, fail);
            } }, 'Remove Telr') : null)),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Stripe connection'),
          h('ol', { class: 'muted', style: 'margin:0;padding-left:20px' },
            h('li', {}, 'Create or sign in to your account at stripe.com and finish activating it for the UAE.'),
            h('li', {}, 'In Stripe go to Developers > API keys and copy the Secret key. Use the test key (sk_test_) first.'),
            h('li', {}, 'Paste it below, save, then press "Test connection".'),
            h('li', {}, 'Optional but recommended: in Developers > Webhooks add the address shown below for the event checkout.session.completed and paste its signing secret.')),
          h('label', { for: 'pkey' }, 'Stripe secret key', key),
          h('label', { for: 'pwh' }, 'Webhook signing secret', wh),
          h('label', { for: 'psite' }, 'Your website address (used for return links and the webhook)', site),
          h('div', { class: 'muted' }, 'Webhook address: ' + st.webhookUrl),
          st.envKey || st.envWebhook || st.envSite ? h('div', { class: 'muted' }, 'Fields that are greyed out are set by the server environment and cannot be changed here.') : null,
          live && !/^https:/.test(st.siteUrl) ? h('div', { class: 'msg err' }, 'You are using a live key, but the website address is not https. Live card payments need a secure https address.') : null,
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', type: 'button', onclick: function () {
              call('PUT', '/api/admin/payments', { stripeSecret: key.value, stripeWebhook: wh.value, siteUrl: site.value, codEnabled: cod.checked, cardEnabled: card.checked, gateway: gw.value })
                .then(function (n) { paint(n); flash('Payment settings saved.'); }, fail);
            } }, 'Save payment settings'),
            h('button', { class: 'btn', type: 'button', onclick: function () {
              call('POST', '/api/admin/payments/test').then(function (r) { flash('Connected to Stripe (' + (r.live ? 'live' : 'test') + ' mode).'); }, fail);
            } }, 'Test connection'),
            st.stripeConfigured && !st.envKey ? h('button', { class: 'btn del', type: 'button', onclick: function () {
              if (confirm('Remove the saved Stripe keys? Card payments will stop.')) call('PUT', '/api/admin/payments', { clearStripe: true, codEnabled: true }).then(function (n) { paint(n); flash('Stripe keys removed.'); }, fail);
            } }, 'Remove Stripe keys') : null)),
        h('p', { class: 'muted' }, 'Keys are stored on the server and are never shown again after saving. Currency for card payments: ' + String(st.currencyCode).toUpperCase() + ' (change it in Layout & content).'));
    }
    return root;
  }

  /* ---- overview ---- */
  function alertsCard() {
    if (!('Notification' in window)) return null;
    var perm = Notification.permission;
    return h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Order alerts'),
      h('p', { class: 'muted', style: 'margin:0' }, perm === 'granted' ? 'On. While this admin page is open (even in the background) you get a pop-up and the tab title shows a count when a new order arrives.' : perm === 'denied' ? 'Blocked in this browser. Allow notifications for this site in the browser settings to turn them on.' : 'Get a pop-up when a new order arrives while this admin page is open.'),
      perm === 'default' ? h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: function () { Notification.requestPermission().then(function () { render(); }); } }, 'Turn on alerts')) : null);
  }
  function setupCard() {
    if (data.role !== 'owner' || localStorage.getItem('setupHide') === '1') return null;
    var s = data.settings, vis = data.products.filter(function (p) { return p.visible !== false; });
    var steps = [
      ['Add your logo', !!s.logo, 'layout'],
      ['Add products with a price and photo', vis.length > 0 && vis.every(function (p) { return Number(p.price) > 0 && p.image; }), 'products'],
      ['Set delivery fees for your emirates', (s.shippingZones || []).some(function (z) { return z.fee !== '' && z.fee != null; }) || Number(s.shippingFlat) > 0, 'settings'],
      ['Add your WhatsApp number', !!s.whatsapp, 'settings'],
      ['Set the email for order alerts', !!s.notifyEmail, 'layout'],
      ['Read and edit your policy pages', Object.keys(data.pages || {}).length > 0, 'pages'],
      ['Connect card payments (optional)', !!setupCard.cardOn, 'payments']
    ];
    var left = steps.filter(function (x) { return !x[1]; }).length;
    if (!left) return null;
    return h('div', { class: 'card setup' }, h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', { style: 'margin:0' }, 'Get your shop ready (' + (steps.length - left) + ' of ' + steps.length + ' done)'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { localStorage.setItem('setupHide', '1'); render(); } }, 'Hide')),
      h('div', { class: 'meter' }, h('i', { style: 'width:' + Math.round((steps.length - left) / steps.length * 100) + '%' })),
      steps.map(function (x) {
        return h('div', { class: 'row step' + (x[1] ? ' done' : '') }, h('span', { class: 'tick', 'aria-hidden': 'true' }, x[1] ? '\u2713' : '\u25cb'), h('span', { style: 'flex:1' }, x[0]),
          x[1] ? null : h('button', { class: 'btn sm', type: 'button', onclick: function () { go(x[2]); } }, 'Go'));
      }));
  }
  function overviewView() {
    var cur = data.settings.currency, now = Date.now(), day = 86400000;
    var counted = data.orders.filter(function (o) { return o.status !== 'cancelled' && !(o.payment === 'card' && o.status === 'pending'); });
    function sum(ms) { var t = 0, n = 0; counted.forEach(function (o) { if (now - Date.parse(o.created) < ms) { t += o.totalCents; n++; } }); return { t: t, n: n }; }
    var d1 = sum(day), d7 = sum(7 * day), d30 = sum(30 * day);
    var limit = Number(data.settings.lowStock) || 0;
    var low = data.products.filter(function (p) { return p.stock <= limit; });
    var openN = data.orders.filter(function (o) { return o.status === 'pending' || o.status === 'paid'; }).length;
    var newEnq = (data.enquiries || []).filter(function (e) { return !e.done; }).length;
    var newRev = (data.reviews || []).filter(function (r) { return !r.approved; }).length;
    function tile(label, value, sub) { return h('div', { class: 'card', style: 'flex:1;min-width:150px' }, h('div', { class: 'muted' }, label), h('div', { style: 'font-size:1.5rem;font-weight:600' }, value), sub ? h('div', { class: 'muted' }, sub) : null); }
    function m(c) { return cur + (c / 100).toFixed(2); }
    var chartBox = h('div', { class: 'card' }), topBox = h('div', { class: 'card' });
    function paintCharts() {
      var n = ui.range, start = new Date(); start.setHours(0, 0, 0, 0); start = start.getTime() - (n - 1) * day;
      var buckets = []; for (var i = 0; i < n; i++) buckets.push({ t: 0, n: 0, d: new Date(start + i * day) });
      var qty = {}, rev = {};
      counted.forEach(function (o) {
        var ts = Date.parse(o.created); if (ts < start) return;
        var b = buckets[Math.min(n - 1, Math.floor((ts - start) / day))]; b.t += o.totalCents; b.n++;
        o.items.forEach(function (it) { qty[it.name] = (qty[it.name] || 0) + it.qty; rev[it.name] = (rev[it.name] || 0) + it.qty * it.cents; });
      });
      var max = Math.max.apply(null, buckets.map(function (b) { return b.t; }).concat([1])), total = buckets.reduce(function (a, b) { return a + b.t; }, 0), orders = buckets.reduce(function (a, b) { return a + b.n; }, 0);
      chartBox.replaceChildren(
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', { style: 'margin:0' }, 'Sales'), h('span', { class: 'chips' }, [7, 14, 30].map(function (r) { return h('button', { type: 'button', class: 'chip' + (ui.range === r ? ' on' : ''), onclick: function () { ui.range = r; paintCharts(); } }, r + ' days'); }))),
        h('div', { class: 'muted' }, m(total) + ' from ' + orders + ' order' + (orders === 1 ? '' : 's') + ' in the last ' + n + ' days'),
        h('div', { class: 'chart', role: 'img', 'aria-label': 'Sales per day for the last ' + n + ' days' }, buckets.map(function (b, i) {
          var lab = (n <= 14 || i % 5 === 0) ? b.d.getDate() + '/' + (b.d.getMonth() + 1) : '';
          return h('div', { class: 'col', title: b.d.toDateString() + ': ' + m(b.t) + ' (' + b.n + ' orders)' }, h('div', { class: 'bar' + (b.t ? '' : ' zero'), style: 'height:' + Math.max(3, Math.round(b.t / max * 100)) + '%' }), h('span', { class: 'xl' }, lab));
        })));
      var names = Object.keys(rev).sort(function (x, y) { return rev[y] - rev[x]; }).slice(0, 6), top = Math.max.apply(null, names.map(function (k) { return rev[k]; }).concat([1]));
      fill(topBox, h('h3', { style: 'margin:0' }, 'Best sellers (last ' + n + ' days)'), names.length ? names.map(function (k) {
        return h('div', { class: 'hb' }, h('div', { class: 'hl' }, h('span', {}, k), h('span', { class: 'muted' }, qty[k] + ' sold \u00b7 ' + m(rev[k]))), h('div', { class: 'ht' }, h('i', { style: 'width:' + Math.round(rev[k] / top * 100) + '%' })));
      }) : h('div', { class: 'muted' }, 'No sales in this period.'));
    }
    paintCharts();
    var sc = setupCard();
    if (data.role === 'owner' && sc && setupCard.cardOn === undefined) { setupCard.cardOn = false; call('GET', '/api/admin/payments').then(function (st) { setupCard.cardOn = !!st.gateway && st.cardEnabled; if (tab === 'overview' && !dirty) render(); }, function () {}); }
    return h('div', {}, h('h2', {}, 'Overview'), sc,
      h('div', { class: 'row', style: 'align-items:stretch' }, tile('Today', m(d1.t), d1.n + ' orders'), tile('Last 7 days', m(d7.t), d7.n + ' orders'), tile('Last 30 days', m(d30.t), d30.n + ' orders')),
      h('div', { class: 'row', style: 'align-items:stretch' }, tile('Open orders', String(openN), 'to pack or ship'), tile('New enquiries', String(newEnq), 'in Inbox'), tile('Reviews to approve', String(newRev), 'in Inbox')),
      chartBox, topBox,
      h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Low stock'), low.length ? low.map(function (p) { return h('div', {}, p.name + ': ' + p.stock + ' left'); }) : h('div', { class: 'muted' }, limit ? 'Nothing is running low.' : 'Alerts are off. Set a level in Settings.')),
      alertsCard(),
      h('p', { class: 'muted' }, 'Sales exclude cancelled orders and card orders that are still unpaid.'));
  }

  /* ---- discounts ---- */
  function discountsView() {
    var list = JSON.parse(JSON.stringify(data.coupons || []));
    var root = h('div', {});
    function paint() {
      dirty = true;
      fill(root, h('h2', {}, 'Discount codes'),
        h('p', { class: 'muted' }, 'Customers type a code in their bag. Percent codes take that % off the items; fixed codes take that amount off. Leave "Max uses" at 0 for unlimited.'),
        list.length ? null : h('p', { class: 'muted' }, 'No codes yet.'),
        list.map(function (c, i) {
          var type = h('select', { 'aria-label': 'Type', onchange: function () { c.type = type.value; } }, h('option', { value: 'percent' }, 'Percent %'), h('option', { value: 'fixed' }, 'Fixed amount'));
          type.value = c.type;
          return h('div', { class: 'card' }, h('div', { class: 'row' },
            h('label', {}, 'Code', h('input', { value: c.code, style: 'text-transform:uppercase', oninput: function (e) { c.code = e.target.value; } })),
            h('label', {}, 'Type', type),
            h('label', {}, 'Value', h('input', { value: c.value, oninput: function (e) { c.value = e.target.value; } })),
            h('label', {}, 'Min. order', h('input', { value: c.minCents ? (c.minCents / 100).toFixed(2) : (c.min || ''), oninput: function (e) { c.min = e.target.value; c.minCents = 0; } })),
            h('label', {}, 'Max uses', h('input', { value: c.maxUses || 0, oninput: function (e) { c.maxUses = e.target.value; } })),
            h('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, h('input', { type: 'checkbox', checked: c.active !== false, onchange: function (e) { c.active = e.target.checked; } }), 'Active'),
            h('span', { class: 'muted' }, 'Used ' + (c.uses || 0) + '\u00d7'),
            h('button', { class: 'btn del sm', type: 'button', onclick: function () { list.splice(i, 1); paint(); } }, 'Remove')));
        }),
        h('div', { class: 'row savebar' }, h('button', { class: 'btn', type: 'button', onclick: function () { list.push({ code: '', type: 'percent', value: 10, active: true, uses: 0 }); paint(); } }, 'Add code'),
          h('button', { class: 'btn pri', type: 'button', onclick: function () {
            list.forEach(function (c) { if (c.min === undefined) c.min = c.minCents ? (c.minCents / 100) : ''; });
            call('PUT', '/api/admin/coupons', { coupons: list }).then(load).then(function () { flash('Discount codes saved.'); }, fail);
          } }, 'Save codes')));
    }
    paint();
    return root;
  }

  /* ---- inbox: enquiries and reviews ---- */
  function inboxView() {
    var enq = (data.enquiries || []).slice().reverse(), rev = (data.reviews || []).slice().reverse();
    var pname = function (id) { var p = data.products.filter(function (x) { return x.id === id; })[0]; return p ? p.name : 'a removed product'; };
    return h('div', {}, h('h2', {}, 'Enquiries'),
      enq.length ? null : h('p', { class: 'muted' }, 'No enquiries yet. They come from the Contact page and "Need a bulk order?" links.'),
      enq.map(function (e) {
        return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, e.name), e.quote ? h('span', { class: 'pill paid' }, 'Quote') : null, e.channel === 'whatsapp' ? h('span', { class: 'pill shipped' }, 'WhatsApp order') : null, h('span', { class: 'muted' }, new Date(e.created).toLocaleString()), e.product ? h('span', { class: 'muted' }, 'About: ' + e.product) : null, e.qty ? h('b', {}, 'Qty ' + e.qty) : null, e.date ? h('span', { class: 'muted' }, 'Event ' + e.date) : null, h('span', { style: 'flex:1' }),
          h('button', { class: 'btn sm', type: 'button', onclick: function () { call('PUT', '/api/admin/enquiries/' + e.id, { done: !e.done }).then(load, fail); } }, e.done ? 'Mark as new' : 'Mark as done'),
          h('button', { class: 'btn del sm', type: 'button', onclick: function () { if (confirm('Delete this enquiry?')) call('DELETE', '/api/admin/enquiries/' + e.id).then(load, fail); } }, 'Delete')),
          h('div', { style: e.done ? 'opacity:.6' : '' }, e.message),
          h('div', { class: 'muted' }, [e.email, e.phone].filter(Boolean).join(' \u00b7 ')),
          h('div', { class: 'row contact' },
            waNum(e.phone).length >= 8 ? h('a', { class: 'btn sm wa', href: 'https://wa.me/' + waNum(e.phone) + '?text=' + encodeURIComponent('Hello ' + e.name + ', thank you for your ' + (e.quote ? 'quote request' : 'enquiry') + (e.product ? ' about ' + e.product : '') + '.'), target: '_blank', rel: 'noopener' }, 'Reply on WhatsApp') : null,
            e.email ? h('a', { class: 'btn sm', href: 'mailto:' + e.email + '?subject=' + encodeURIComponent('Your ' + (e.quote ? 'quote request' : 'enquiry')) }, 'Reply by email') : null));
      }),
      h('h2', { style: 'margin-top:28px' }, 'Reviews'),
      rev.length ? null : h('p', { class: 'muted' }, 'No reviews yet. New ones wait here until you approve them.'),
      rev.map(function (r) {
        return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, r.name), h('span', {}, '\u2605'.repeat(r.rating)), h('span', { class: 'muted' }, 'on ' + pname(r.productId)), h('span', { style: 'flex:1' }),
          h('span', { class: 'muted' }, r.approved ? 'Shown on site' : 'Waiting for approval'),
          h('button', { class: 'btn sm' + (r.approved ? '' : ' pri'), type: 'button', onclick: function () { call('PUT', '/api/admin/reviews/' + r.id, { approved: !r.approved }).then(load, fail); } }, r.approved ? 'Hide' : 'Approve'),
          h('button', { class: 'btn del sm', type: 'button', onclick: function () { if (confirm('Delete this review?')) call('DELETE', '/api/admin/reviews/' + r.id).then(load, fail); } }, 'Delete')),
          h('div', {}, r.text));
      }));
  }

  /* ---- store settings ---- */
  function settingsView() {
    var s = JSON.parse(JSON.stringify(data.settings));
    s.ar = s.ar || {};
    var root = h('div', {});
    function tf(obj, key, label, tag, hint) {
      var el = h(tag || 'input', { id: 'st_' + key, value: obj[key] == null ? '' : obj[key], oninput: function () { obj[key] = el.value; } });
      return h('label', { for: 'st_' + key }, label, el, hint ? h('span', { class: 'muted' }, hint) : null);
    }
    function ck(obj, key, label) { return h('label', { style: 'flex-direction:row;align-items:center;gap:8px' }, h('input', { type: 'checkbox', checked: !!obj[key], onchange: function (e) { obj[key] = e.target.checked; } }), label); }
    function paint() {
      dirty = true;
      root.replaceChildren(h('h2', {}, 'Store settings'),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Business and VAT'),
          h('div', { class: 'grid2' }, tf(s, 'vatRate', 'VAT rate % (0 = not VAT registered; UAE is 5)'), tf(s, 'vatNumber', 'Tax registration number (TRN)'), tf(s, 'tradeLicense', 'Trade licence number (shown in footer and invoices)')),
          ck(s, 'vatIncluded', 'Prices already include VAT (untick to add VAT on top at checkout)')),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Delivery by emirate'),
          h('p', { class: 'muted' }, 'Leave a fee empty to use the standard shipping fee from Layout & content. "Free over" is per emirate; empty uses the standard value. If you remove all rows, customers type their own region.'),
          s.shippingZones.map(function (z, i) {
            return h('div', { class: 'row' },
              h('input', { value: z.name, 'aria-label': 'Emirate', style: 'flex:2;min-width:120px', oninput: function (e) { z.name = e.target.value; } }),
              h('input', { value: z.fee, placeholder: 'Fee', 'aria-label': 'Fee', style: 'flex:1;min-width:70px', oninput: function (e) { z.fee = e.target.value; } }),
              h('input', { value: z.freeOver, placeholder: 'Free over', 'aria-label': 'Free over', style: 'flex:1;min-width:70px', oninput: function (e) { z.freeOver = e.target.value; } }),
              h('button', { class: 'btn sm', type: 'button', onclick: function () { s.shippingZones.splice(i, 1); paint(); } }, 'Remove'));
          }),
          h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: function () { s.shippingZones.push({ name: '', fee: '', freeOver: '' }); paint(); } }, 'Add emirate or area')),
          ck(s, 'pickupEnabled', 'Offer "pick up from store" at checkout (no shipping fee)'), tf(s, 'pickupNote', 'Pickup message shown to customers', 'textarea')),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Contact and marketing'),
          h('div', { class: 'grid2' }, tf(s, 'whatsapp', 'WhatsApp number with country code, digits only (e.g. 971501234567)'), tf(s, 'lowStock', 'Email me when stock is at or below (0 = off)'),
            tf(s, 'ga4', 'Google Analytics ID (G-XXXXXXX, optional)'), tf(s, 'metaPixel', 'Meta (Facebook) Pixel ID (optional)')),
          h('p', { class: 'muted' }, 'Analytics only load after a visitor accepts a cookie notice.')),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Arabic text (optional)'),
          h('p', { class: 'muted' }, 'Shown when a visitor switches to Arabic. Empty fields fall back to the English text. Fixed words like "Add to bag" are translated automatically; please have a native speaker check them.'),
          tf(s.ar, 'seoTitle', 'Home page title in Google'), tf(s.ar, 'announcement', 'Announcement bar'), tf(s.ar, 'heroLabel', 'Hero small label'), tf(s.ar, 'heroTitle', 'Hero headline'), tf(s.ar, 'heroText', 'Hero text', 'textarea'),
          tf(s.ar, 'storyLabel', 'Story small label'), tf(s.ar, 'storyTitle', 'Story headline'), tf(s.ar, 'storyText', 'Story text', 'textarea'), tf(s.ar, 'address', 'Address', 'textarea'), tf(s.ar, 'hours', 'Opening hours', 'textarea')),
        h('div', { class: 'savebar' }, h('button', { class: 'btn pri', type: 'button', onclick: function () { call('PUT', '/api/admin/settings', s).then(load).then(function () { flash('Settings saved.'); }, fail); } }, 'Save settings')));
    }
    paint();
    return root;
  }

  /* ---- policy pages ---- */
  var PAGE_KEYS = [['privacy', 'Privacy policy'], ['terms', 'Terms & conditions'], ['returns', 'Returns & refunds'], ['delivery', 'Delivery information']];
  function pagesView() {
    var pg = JSON.parse(JSON.stringify(data.pagesResolved || {}));
    return h('div', {}, h('h2', {}, 'Policy pages'),
      h('div', { class: 'msg err' }, 'These are starter templates, not legal advice. Read and edit them so they match how your shop really works, ideally with a legal adviser, before you launch.'),
      h('p', { class: 'muted' }, 'Format: a line starting with "# " is a heading, lines starting with "- " make a list, a blank line starts a new paragraph.'),
      PAGE_KEYS.map(function (k) {
        var p = pg[k[0]];
        var title = h('input', { id: 'pt_' + k[0], value: p.title, oninput: function () { p.title = title.value; } });
        var body = h('textarea', { id: 'pb_' + k[0], rows: '12', value: p.body, oninput: function () { p.body = body.value; } });
        return h('div', { class: 'card' }, h('label', { for: 'pt_' + k[0] }, 'Page title', title), h('label', { for: 'pb_' + k[0] }, 'Text', body), h('a', { class: 'muted', href: '/page/' + k[0], target: '_blank', rel: 'noopener' }, 'View page'));
      }),
      h('div', { class: 'savebar' }, h('button', { class: 'btn pri', type: 'button', onclick: function () { call('PUT', '/api/admin/pages', pg).then(load).then(function () { flash('Pages saved.'); }, fail); } }, 'Save pages')));
  }

  /* ---- two-step login and install ---- */
  function installCard() {
    var standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
    return h('div', { class: 'card', style: 'max-width:520px' }, h('h2', { style: 'margin:0' }, 'Install on your phone'),
      h('p', { class: 'muted', style: 'margin:0' }, standalone ? 'You are using the installed app.' : 'Add the admin to your home screen so it opens full screen like an app.'),
      !standalone && installEvt ? h('div', {}, h('button', { class: 'btn', type: 'button', onclick: function () { installEvt.prompt(); installEvt = null; render(); } }, 'Install the admin app')) : null,
      !standalone && !installEvt ? h('p', { class: 'muted', style: 'margin:0' }, 'iPhone: tap Share, then "Add to Home Screen". Android (Chrome): open the menu and tap "Install app" or "Add to Home screen".') : null);
  }
  function twoFaCard() {
    var box = h('div', { class: 'card', style: 'max-width:520px' });
    function paint(setup) {
      box.replaceChildren(h('h2', { style: 'margin:0' }, 'Two-step login'));
      if (data.twoFactor) {
        var pw = h('input', { type: 'password', id: 'f_pw', autocomplete: 'current-password' }), cd = h('input', { type: 'text', id: 'f_cd', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '8' });
        box.appendChild(h('div', { class: 'msg ok' }, 'On. Signing in as the owner needs a code from your authenticator app.'));
        box.appendChild(h('p', { class: 'muted', style: 'margin:0' }, 'To turn it off, enter your password and a current code. If you lose your phone, delete the "totp" entry from data/auth.json on the server.'));
        box.appendChild(h('label', { for: 'f_pw' }, 'Password', pw)); box.appendChild(h('label', { for: 'f_cd' }, 'Current code', cd));
        box.appendChild(h('div', {}, h('button', { class: 'btn del', type: 'button', onclick: function () {
          call('POST', '/api/admin/2fa/disable', { password: pw.value, code: cd.value }).then(function () { data.twoFactor = false; paint(); toast('Two-step login turned off.'); }, fail);
        } }, 'Turn off')));
      } else if (setup) {
        var c2 = h('input', { type: 'text', id: 'f_c2', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '8' });
        box.appendChild(h('ol', { class: 'muted', style: 'margin:0;padding-left:20px' },
          h('li', {}, 'Open an authenticator app (Google Authenticator, Authy, 1Password, Microsoft Authenticator).'),
          h('li', {}, 'Add an account by entering this setup key (or tap the link on the phone that has the app):'),
          h('li', {}, 'Type the 6-digit code it shows below.')));
        box.appendChild(h('div', { class: 'keybox', 'aria-label': 'Setup key' }, setup.secret.replace(/(.{4})/g, '$1 ').trim()));
        box.appendChild(h('a', { class: 'muted', href: setup.uri }, 'Open in authenticator app'));
        box.appendChild(h('label', { for: 'f_c2' }, 'Code from the app', c2));
        box.appendChild(h('div', { class: 'row' }, h('button', { class: 'btn pri', type: 'button', onclick: function () {
          call('POST', '/api/admin/2fa/enable', { code: c2.value }).then(function () { data.twoFactor = true; paint(); toast('Two-step login is on.'); }, fail);
        } }, 'Confirm and turn on'), h('button', { class: 'btn', type: 'button', onclick: function () { paint(); } }, 'Cancel')));
      } else {
        box.appendChild(h('p', { class: 'muted', style: 'margin:0' }, 'Adds a second check when you sign in, so a stolen password alone is not enough. Recommended once real orders start coming in.'));
        box.appendChild(h('div', {}, h('button', { class: 'btn', type: 'button', onclick: function () { call('POST', '/api/admin/2fa/setup').then(paint, fail); } }, 'Set up two-step login')));
      }
    }
    paint();
    return box;
  }

  /* ---- order alerts ---- */
  function notifyBrowser(text) {
    if ('Notification' in window && Notification.permission === 'granted') { try { new Notification(data.settings.name || 'Shop admin', { body: text, icon: '/apple-touch-icon.png' }); } catch (e) {} }
  }
  function startPulse() {
    if (pulseT) return;
    function tick() {
      if (!data) return;
      call('GET', '/api/admin/pulse').then(function (p) {
        var changed = false;
        if (pulse && p.orders > pulse.orders) { var t = 'New order ' + p.last + '!'; toast(t); notifyBrowser(t); changed = true; }
        if (pulse && (p.enquiries > pulse.enquiries || p.reviews > pulse.reviews)) { toast('New message in Inbox'); notifyBrowser('New message in Inbox'); changed = true; }
        pulse = p;
        var n = p.open + p.enquiries + p.reviews; document.title = (n ? '(' + n + ') ' : '') + baseTitle;
        if (changed && !dirty && /^(overview|orders|inbox)$/.test(tab)) load();
      }, function () {});
    }
    tick(); pulseT = setInterval(tick, 45000);
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }).catch(function () {});

  /* ---- account ---- */
  function accountView() {
    var cur = h('input', { type: 'password', id: 'cp', autocomplete: 'current-password' });
    var nxt = h('input', { type: 'password', id: 'np', autocomplete: 'new-password' });
    var out = h('div', {}, h('form', { class: 'card', style: 'max-width:420px', onsubmit: function (e) {
      e.preventDefault();
      call('POST', '/api/admin/password', { current: cur.value, next: nxt.value }).then(function () { flash('Password changed.'); }, fail);
    } }, h('h2', { style: 'margin:0' }, 'Change password' + (data.role === 'staff' ? ' (' + data.user + ')' : '')),
      h('label', { for: 'cp' }, 'Current password', cur),
      h('label', { for: 'np' }, 'New password (10+ characters)', nxt),
      h('button', { class: 'btn pri', type: 'submit' }, 'Update password')));
    out.appendChild(installCard());
    if (data.role !== 'owner') return out;
    out.appendChild(twoFaCard());
    var sn = h('input', { id: 'sn', autocomplete: 'off', placeholder: 'e.g. priya' }), sp = h('input', { id: 'sp', type: 'password', autocomplete: 'new-password' });
    out.appendChild(h('div', { class: 'card', style: 'max-width:520px' }, h('h2', { style: 'margin:0' }, 'Team'),
      h('p', { class: 'muted' }, 'Staff can manage products, orders, enquiries and reviews. They cannot see payments, settings, discount codes or backups.'),
      (data.staff || []).map(function (n) {
        return h('div', { class: 'row' }, h('b', { style: 'flex:1' }, n), h('button', { class: 'btn del sm', type: 'button', onclick: function () { if (confirm('Remove ' + n + '?')) call('DELETE', '/api/admin/staff/' + n).then(load).then(function () { flash('Removed.'); }, fail); } }, 'Remove'));
      }),
      h('label', { for: 'sn' }, 'New staff username', sn), h('label', { for: 'sp' }, 'Their password (10+ characters)', sp),
      h('button', { class: 'btn', type: 'button', onclick: function () { call('POST', '/api/admin/staff', { name: sn.value, password: sp.value }).then(load).then(function () { flash('Staff account added. They sign in with their username at /admin.'); }, fail); } }, 'Add staff member')));
    out.appendChild(h('div', { class: 'card', style: 'max-width:520px' }, h('h2', { style: 'margin:0' }, 'Backup'),
      h('p', { class: 'muted' }, 'Downloads your products, orders, settings, discounts and enquiries as one file. Uploaded photos are not inside it: copy the "uploads" folder too. Keep backups somewhere safe, they contain customer details.'),
      h('button', { class: 'btn', type: 'button', onclick: function () {
        fetch('/api/admin/backup', { credentials: 'same-origin', headers: { 'X-Requested-With': 'admin' } }).then(function (r) { if (!r.ok) throw new Error('Backup failed'); return r.blob(); }).then(function (b) {
          var l = h('a', { href: URL.createObjectURL(b), download: 'shop-backup-' + new Date().toISOString().slice(0, 10) + '.json' }); document.body.appendChild(l); l.click(); l.remove();
        }).catch(fail);
      } }, 'Download backup')));
    return out;
  }

  function render() {
    app.replaceChildren();
    if (!data) { app.appendChild(loginView()); msg = null; return; }
    var views = { overview: overviewView, products: productsView, categories: categoriesView, orders: ordersView, discounts: discountsView, inbox: inboxView, payments: paymentsView, settings: settingsView, pages: pagesView, layout: layoutView, account: accountView };
    var openOrders = data.orders.filter(function (o) { return o.status === 'pending' || o.status === 'paid'; }).length;
    var inboxN = (data.enquiries || []).filter(function (e) { return !e.done; }).length + (data.reviews || []).filter(function (r) { return !r.approved; }).length;
    var names = { overview: 'Overview', products: 'Products', categories: 'Categories', orders: 'Orders (' + openOrders + ' open)', discounts: 'Discounts', inbox: 'Inbox' + (inboxN ? ' (' + inboxN + ')' : ''), payments: 'Payments', settings: 'Settings', pages: 'Pages', layout: 'Layout & content', account: 'Account' };
    if (data.role === 'staff') ['categories', 'discounts', 'payments', 'settings', 'pages', 'layout'].forEach(function (k) { delete names[k]; });
    if (!names[tab]) tab = 'overview';
    app.appendChild(h('div', { class: 'bar' }, h('h1', {}, 'Shop admin'), h('a', { href: '/', target: '_blank', rel: 'noopener' }, 'View site'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { call('POST', '/api/logout').then(function () { data = null; pulse = null; document.title = baseTitle; render(); }); } }, 'Sign out')));
    app.appendChild(h('nav', { class: 'tabs', 'aria-label': 'Admin sections' }, Object.keys(names).map(function (k) {
      return h('button', { type: 'button', class: k === tab ? 'on' : '', onclick: function () { go(k); } }, names[k]);
    })));
    var m = msg; msg = null;
    var on = app.querySelector('.tabs .on'); if (on && on.scrollIntoView) { var tb = app.querySelector('.tabs'); tb.scrollLeft = Math.max(0, on.offsetLeft - 16); }
    app.appendChild(h('main', {}, m ? h('div', { class: 'msg ' + (m.bad ? 'err' : 'ok'), role: 'status' }, m.text) : null, views[tab]()));
    dirty = false;
  }

  fetch('/api/session', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) { if (s.admin) load(); else render(); });
})();
