(function () {
  var app = document.getElementById('app');
  var data = null, tab = 'products', msg = null;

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

  function call(method, url, body, raw) {
    var headers = { 'X-Requested-With': 'admin' };
    var opts = { method: method, headers: headers, credentials: 'same-origin' };
    if (raw) { headers['Content-Type'] = raw.type; opts.body = raw; }
    else if (body) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) {
      return r.json().then(function (j) {
        if (r.status === 401 && url !== '/api/login') { data = null; render(); }
        if (!r.ok) throw new Error(j.error || 'Request failed');
        return j;
      });
    });
  }
  function flash(text, bad) { msg = { text: text, bad: bad }; render(); }
  function fail(e) { flash(e.message, true); }

  function load() {
    return call('GET', '/api/admin/data').then(function (d) { data = d; render(); }, function () { render(); });
  }

  /* ---- login ---- */
  function loginView() {
    var pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password' });
    var box = h('form', { class: 'login', onsubmit: function (e) {
      e.preventDefault();
      call('POST', '/api/login', { password: pw.value }).then(load, fail);
    } },
      h('h2', {}, 'Shop admin'),
      msg ? h('div', { class: 'msg err', role: 'alert' }, msg.text) : null,
      h('label', { for: 'pw' }, 'Password', pw),
      h('button', { class: 'btn pri', type: 'submit' }, 'Sign in'));
    return box;
  }

  /* ---- image field ---- */
  function imageField(label, current, onChange) {
    var img = current ? h('img', { src: current, alt: '' }) : h('div', { class: 'muted' }, 'No image');
    var input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', 'aria-label': label + ' file', onchange: function () {
      var f = input.files[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) return flash('Image must be under 5 MB.', true);
      call('POST', '/api/admin/upload', null, f).then(function (r) { onChange(r.url); }, fail);
    } });
    var wrap = h('div', { class: 'pimg' }, img, h('div', {}, h('div', { class: 'muted' }, label), input,
      current ? h('button', { class: 'btn sm', type: 'button', onclick: function () { onChange(''); } }, 'Remove image') : null));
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
    var f = { name: p.name, price: p.price, stock: p.stock, categoryId: p.categoryId, subId: p.subId, description: p.description, image: p.image, visible: p.visible };
    var id = 'p' + idx;
    function field(key, label, tag) {
      var el = h(tag || 'input', { id: id + key, value: f[key], oninput: function () { f[key] = el.value; } });
      return h('label', { for: id + key }, label, el);
    }
    var vis = h('input', { type: 'checkbox', id: id + 'v', checked: f.visible, onchange: function () { f.visible = vis.checked; } });
    var imgBox = h('div', {});
    function paintImg() {
      imgBox.replaceChildren(imageField('Product photo', f.image, function (u) { f.image = u; paintImg(); }));
    }
    paintImg();
    return h('div', { class: 'card' },
      h('div', { class: 'grid2' }, field('name', 'Name'), field('price', 'Price (numbers only)'), field('stock', 'Stock (units)'), catPicker(f, id)),
      field('description', 'Description', 'textarea'),
      imgBox,
      h('div', { class: 'row' },
        h('label', { for: id + 'v', style: 'flex-direction:row;align-items:center;gap:8px' }, vis, 'Show on site'),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { move(p.id, -1); }, 'aria-label': 'Move up' }, 'Up'),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { move(p.id, 1); }, 'aria-label': 'Move down' }, 'Down'),
        h('button', { class: 'btn pri sm', type: 'button', onclick: function () {
          call('PUT', '/api/admin/products/' + p.id, f).then(function () { return load(); }).then(function () { flash('Saved ' + (f.name || 'product') + '.'); }, fail);
        } }, 'Save'),
        h('button', { class: 'btn del sm', type: 'button', onclick: function () {
          if (confirm('Delete "' + p.name + '"?')) call('DELETE', '/api/admin/products/' + p.id).then(load).then(function () { flash('Deleted.'); }, fail);
        } }, 'Delete')));
  }
  function move(id, dir) { call('POST', '/api/admin/move', { id: id, dir: dir }).then(load, fail); }
  function productsView() {
    return h('div', {},
      h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:12px' }, h('h2', { style: 'margin:0' }, 'Products'),
        h('button', { class: 'btn pri', type: 'button', onclick: function () {
          call('POST', '/api/admin/products', { name: 'New product' }).then(load).then(function () { flash('Product added. Fill in the details and save.'); }, fail);
        } }, 'Add product')),
      data.products.map(productCard));
  }

  /* ---- layout & content ---- */
  var TEXT = [
    ['name', 'Shop name'], ['currency', 'Currency symbol (shown to customers)'], ['currencyCode', 'Currency code for card payments, e.g. usd, eur, inr'], ['shippingFlat', 'Shipping fee'], ['freeOver', 'Free shipping over (blank = never)'], ['announcement', 'Announcement bar (blank to hide)'],
    ['heroLabel', 'Hero small label'], ['heroTitle', 'Hero headline'], ['heroText', 'Hero text', 'textarea'],
    ['storyLabel', 'Story small label'], ['storyTitle', 'Story headline'], ['storyText', 'Story text', 'textarea'],
    ['instagram', 'Instagram username (no @)'], ['address', 'Address', 'textarea'], ['hours', 'Opening hours', 'textarea'], ['email', 'Contact email']
  ];
  function layoutView() {
    var s = JSON.parse(JSON.stringify(data.settings));
    var root = h('div', {});
    function paint() {
      root.replaceChildren(
        h('h2', {}, 'Layout & content'),
        h('div', { class: 'card' }, h('h3', { style: 'margin:0' }, 'Section order'),
          h('div', { class: 'muted' }, 'Reorder or hide the sections of the home page.'),
          s.sections.map(function (sec, i) {
            return h('div', { class: 'sec' }, h('b', {}, sec.id),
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
        h('div', { class: 'card' }, TEXT.map(function (t) {
          var el = h(t[2] || 'input', { id: 't_' + t[0], value: s[t[0]], oninput: function () { s[t[0]] = el.value; } });
          return h('label', { for: 't_' + t[0] }, t[1], el);
        })),
        h('button', { class: 'btn pri', type: 'button', onclick: function () {
          call('PUT', '/api/admin/settings', s).then(load).then(function () { flash('Site updated. View it at /'); }, fail);
        } }, 'Save changes'));
    }
    function swap(i, j) { if (j < 0 || j >= s.sections.length) return; var t = s.sections[i]; s.sections[i] = s.sections[j]; s.sections[j] = t; paint(); }
    paint();
    return root;
  }

  /* ---- categories ---- */
  function categoriesView() {
    var cats = JSON.parse(JSON.stringify(data.categories));
    var root = h('div', {});
    function paint() {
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
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: function () { cats.push({ name: '', subs: [] }); paint(); } }, 'Add category'),
          h('button', { class: 'btn pri', type: 'button', onclick: function () {
            call('PUT', '/api/admin/categories', { categories: cats }).then(load).then(function () { flash('Categories saved. They are live on the shop.'); }, fail);
          } }, 'Save categories')));
    }
    paint();
    return root;
  }

  /* ---- orders ---- */
  function ordersView() {
    var cur = data.settings.currency;
    var list = data.orders.slice().reverse();
    return h('div', {}, h('h2', {}, 'Orders'),
      list.length ? null : h('p', { class: 'muted' }, 'No orders yet.'),
      list.map(function (o) {
        var c = o.customer;
        var sel = h('select', { 'aria-label': 'Status of order ' + o.number, disabled: o.status === 'cancelled' ? 'disabled' : null },
          ['pending', 'paid', 'shipped', 'cancelled'].map(function (st) { return h('option', { value: st }, st); }));
        sel.value = o.status;
        return h('div', { class: 'card' },
          h('div', { class: 'row' }, h('b', {}, o.number), h('span', { class: 'muted' }, new Date(o.created).toLocaleString()),
            h('span', { class: 'muted' }, o.payment === 'card' ? 'Card' : 'Pay on delivery'), h('span', { style: 'flex:1' }),
            h('b', {}, cur + (o.totalCents / 100).toFixed(2)), sel,
            h('button', { class: 'btn pri sm', type: 'button', onclick: function () {
              if (sel.value === 'cancelled' && !confirm('Cancel order ' + o.number + '? Stock will be returned.')) return;
              call('PUT', '/api/admin/orders/' + o.id, { status: sel.value }).then(load).then(function () { flash('Order ' + o.number + ' updated.'); }, fail);
            } }, 'Update')),
          h('div', {}, o.items.map(function (i) { return h('div', {}, i.qty + ' \u00d7 ' + i.name + '  (' + cur + (i.cents / 100).toFixed(2) + ')'); })),
          h('div', { class: 'muted' }, c.name + ' \u00b7 ' + c.email + (c.phone ? ' \u00b7 ' + c.phone : '')),
          h('div', { class: 'muted' }, [c.address1, c.address2, c.city, c.region, c.postcode, c.country].filter(Boolean).join(', ')));
      }));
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

  /* ---- account ---- */
  function accountView() {
    var cur = h('input', { type: 'password', id: 'cp', autocomplete: 'current-password' });
    var nxt = h('input', { type: 'password', id: 'np', autocomplete: 'new-password' });
    return h('form', { class: 'card', style: 'max-width:420px', onsubmit: function (e) {
      e.preventDefault();
      call('POST', '/api/admin/password', { current: cur.value, next: nxt.value }).then(function () { flash('Password changed.'); }, fail);
    } }, h('h2', { style: 'margin:0' }, 'Change password'),
      h('label', { for: 'cp' }, 'Current password', cur),
      h('label', { for: 'np' }, 'New password (10+ characters)', nxt),
      h('button', { class: 'btn pri', type: 'submit' }, 'Update password'));
  }

  function render() {
    app.replaceChildren();
    if (!data) { app.appendChild(loginView()); msg = null; return; }
    var views = { products: productsView, categories: categoriesView, orders: ordersView, payments: paymentsView, layout: layoutView, account: accountView };
    var names = { products: 'Products', categories: 'Categories', payments: 'Payments', orders: 'Orders (' + data.orders.filter(function (o) { return o.status === 'pending' || o.status === 'paid'; }).length + ' open)', layout: 'Layout & content', account: 'Account' };
    app.appendChild(h('div', { class: 'bar' }, h('h1', {}, 'Shop admin'), h('a', { href: '/', target: '_blank', rel: 'noopener' }, 'View site'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { call('POST', '/api/logout').then(function () { data = null; render(); }); } }, 'Sign out')));
    app.appendChild(h('div', { class: 'tabs' }, Object.keys(names).map(function (k) {
      return h('button', { type: 'button', class: k === tab ? 'on' : '', onclick: function () { tab = k; msg = null; render(); } }, names[k]);
    })));
    var m = msg; msg = null;
    app.appendChild(h('main', {}, m ? h('div', { class: 'msg ' + (m.bad ? 'err' : 'ok'), role: 'status' }, m.text) : null, views[tab]()));
  }

  fetch('/api/session', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) { if (s.admin) load(); else render(); });
})();
