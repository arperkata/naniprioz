(function () {
  var root = document.getElementById('cartapp');
  var info = null;

  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach(function (n) { el.appendChild(typeof n === 'string' ? document.createTextNode(n) : n); });
    }
    return el;
  }
  var money = function (c) { return info.currency + (c / 100).toFixed(2); };
  // bulk price ladder: cheaper unit price once the quantity reaches a tier
  function unit(p, qty) { var c = p.cents; (p.tiers || []).forEach(function (t) { if (qty >= t.min && t.cents < c) c = t.cents; }); return c; }
  function nextTier(p, qty) { var n = null; (p.tiers || []).forEach(function (t) { if (t.min > qty && t.cents < unit(p, qty) && (!n || t.min < n.min)) n = t; }); return n; }

  function lines() {
    var cart = window.Cart.read(), out = [];
    info.products.forEach(function (p) {
      var q = Math.floor(Number(cart[p.id]));
      if (q > 0 && p.cents > 0) out.push({ p: p, qty: Math.min(q, Math.max(p.stock, 0)) });
    });
    return out.filter(function (l) { return l.qty > 0; });
  }
  function setQty(id, q) {
    var c = window.Cart.read();
    if (q <= 0) delete c[id]; else c[id] = q;
    window.Cart.write(c);
    paint();
  }

  var customer = { country: 'United Arab Emirates' }, payment = 'cod', error = '', method = 'delivery', coupon = '', couponMsg = '', q = null, qKey = '';
  window.T = window.T || function (k) { return k; };
  var ar = document.body.dataset.lang === 'ar';

  function field(key, label, opts) {
    opts = opts || {};
    var id = 'f_' + key;
    var input = h('input', { id: id, type: opts.type || 'text', value: customer[key] || '', autocomplete: opts.ac, required: opts.req ? 'required' : null,
      oninput: function () { customer[key] = input.value; } });
    return h('label', { class: 'fld', for: id }, label, input);
  }

  function zoneField() {
    var sel = h('select', { id: 'f_region', required: 'required', onchange: function () { customer.region = sel.value; requote(); } },
      h('option', { value: '' }, T('Choose your emirate')), info.zones.map(function (z) { return h('option', { value: z }, z); }));
    sel.value = customer.region || '';
    return h('label', { class: 'fld', for: 'f_region' }, T('Emirate'), sel);
  }
  function requote() {
    var ls = lines();
    var key = JSON.stringify([ls.map(function (l) { return [l.p.id, l.qty]; }), customer.region || '', method, coupon]);
    if (key === qKey) return;
    qKey = key;
    fetch('/api/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: ls.map(function (l) { return { id: l.p.id, qty: l.qty }; }), region: customer.region || '', method: method, coupon: coupon }) })
      .then(function (r) { return r.json(); }).then(function (j) { if (key !== qKey) return; q = j; couponMsg = coupon ? (j.couponBad ? T('Code not valid for this order.') : '\u2713 ' + j.code) : ''; var a = document.activeElement, id = a && a.id; paintTotals(); }).catch(function () {});
  }
  var totalsBox = null;
  function paintTotals() {
    if (!totalsBox) return;
    var ls = lines(), sub = ls.reduce(function (t, l) { return t + unit(l.p, l.qty) * l.qty; }, 0);
    var r = q || { subtotal: sub, discount: 0, shipping: info.freeOver && sub >= info.freeOver ? 0 : info.shippingFlat, vat: 0, total: 0, vatRate: 0 };
    var total = q ? r.total : sub + r.shipping;
    var rows = [h('tr', {}, h('td', {}, T('Subtotal')), h('td', { class: 'r' }, money(r.subtotal)))];
    if (r.discount) rows.push(h('tr', {}, h('td', {}, T('Discount') + ' (' + r.code + ')'), h('td', { class: 'r' }, '-' + money(r.discount))));
    rows.push(h('tr', {}, h('td', {}, T('Shipping')), h('td', { class: 'r' }, method === 'pickup' ? T('Pickup') : (r.shipping ? money(r.shipping) : T('Free')))));
    if (r.vat) rows.push(h('tr', {}, h('td', {}, T('VAT') + ' ' + r.vatRate + '%' + (r.vatIncluded ? ' (' + T('included') + ')' : '')), h('td', { class: 'r' }, money(r.vat))));
    rows.push(h('tr', { class: 'tot' }, h('td', {}, T('Total')), h('td', { class: 'r' }, money(total))));
    totalsBox.replaceChildren.apply(totalsBox, rows);
    var cm = document.getElementById('cmsg'); if (cm) { cm.textContent = couponMsg; cm.className = 'note ' + (q && q.couponBad ? 'bad' : 'ok'); }
  }

  function paint() {
    var ls = lines();
    root.replaceChildren();
    if (!ls.length) {
      root.appendChild(h('div', {}, h('p', { class: 'lead' }, T('Your bag is empty.')), h('a', { class: 'btn dark', href: '/#shop' }, 'Browse the shop')));
      return;
    }
    qKey = '';

    var items = ls.map(function (l) {
      return h('div', { class: 'cl' },
        l.p.image ? h('img', { src: l.p.image, alt: '' }) : h('div', { class: 'cl-ph' }),
        h('div', { class: 'cl-main' }, h('strong', {}, (ar && l.p.nameAr) || l.p.name), h('div', { class: 'muted' }, money(unit(l.p, l.qty)) + (unit(l.p, l.qty) < l.p.cents ? ' (' + T('save') + ' ' + Math.round((1 - unit(l.p, l.qty) / l.p.cents) * 100) + '%)' : '')),
          (function () { var nt = nextTier(l.p, l.qty); return nt ? h('div', { class: 'cl-nudge' }, T('Add {n} more to pay {p} each').replace('{n}', nt.min - l.qty).replace('{p}', money(nt.cents))) : null; })()),
        h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': '-  ' + l.p.name, onclick: function () { setQty(l.p.id, l.qty - 1); } }, '−'),
          h('span', { 'aria-live': 'polite' }, String(l.qty)),
          h('button', { type: 'button', 'aria-label': '+  ' + l.p.name, disabled: l.qty >= l.p.stock ? 'disabled' : null, onclick: function () { setQty(l.p.id, l.qty + 1); } }, '+')),
        h('div', { class: 'cl-sum' }, money(unit(l.p, l.qty) * l.qty)),
        h('button', { type: 'button', class: 'link', onclick: function () { setQty(l.p.id, 0); } }, T('Remove')));
    });

    var payOpts = [];
    if (info.cod) payOpts.push(h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'pay', value: 'cod', checked: payment === 'cod' ? 'checked' : null, onchange: function () { payment = 'cod'; } }), T('Pay on delivery')));
    if (info.card) payOpts.unshift(h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'pay', value: 'card', checked: payment === 'card' ? 'checked' : null, onchange: function () { payment = 'card'; } }), T('Credit or debit card'), info.gateway ? h('img', { class: 'paylogo', src: '/img/pay/' + info.gateway + '.svg', alt: info.gateway, height: '24', onerror: function () { this.remove(); } }) : null));

    var noPay = !info.card && !info.cod;
    function bagText() {
      var tot = 0;
      var lines = ls.map(function (l) { var u = unit(l.p, l.qty); tot += u * l.qty; return l.qty + ' x ' + l.p.name + ' (' + money(u) + ' each) = ' + money(u * l.qty); });
      return { text: lines.join('\n') + '\nSubtotal: ' + money(tot), total: tot };
    }
    function waUrl(text) { return 'https://wa.me/' + info.whatsapp + '?text=' + encodeURIComponent(text); }
    var btn = h('button', { class: 'btn dark wide', type: 'submit' }, T('Place order'));
    var err = h('div', { class: 'err', role: 'alert' }, error);
    var form = h('form', { class: 'checkout', onsubmit: function (e) {
      e.preventDefault();
      error = ''; err.textContent = '';
      btn.disabled = true; btn.textContent = T('Placing order…');
      var body = { items: ls.map(function (l) { return { id: l.p.id, qty: l.qty }; }), customer: customer, payment: payment, method: method, coupon: coupon };
      fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); })
        .then(function (j) { window.location.href = j.redirect; })
        .catch(function (e2) { error = e2.message; err.textContent = error; btn.disabled = false; btn.textContent = T('Place order'); });
    } },
      info.pickup ? h('div', { class: 'pays' },
        h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'meth', checked: method === 'delivery' ? 'checked' : null, onchange: function () { method = 'delivery'; paint(); } }), T('Delivery')),
        h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'meth', checked: method === 'pickup' ? 'checked' : null, onchange: function () { method = 'pickup'; paint(); } }), T('Pick up from store')),
        method === 'pickup' && info.pickupNote ? h('p', { class: 'muted' }, info.pickupNote) : null) : null,
      h('h2', {}, T('Delivery details')),
      h('div', { class: 'two' }, field('name', T('Full name'), { req: 1, ac: 'name' }), field('email', T('Email'), { req: 1, type: 'email', ac: 'email' })),
      field('phone', T('Phone'), { type: 'tel', ac: 'tel', req: 1 }),
      method === 'pickup' ? null : [
        field('address1', T('Address'), { req: 1, ac: 'address-line1' }), field('address2', T('Apartment, suite (optional)'), { ac: 'address-line2' }),
        h('div', { class: 'two' }, field('city', T('City'), { req: 1, ac: 'address-level2' }), info.zones.length ? zoneField() : field('region', 'State / region', { ac: 'address-level1' })),
        h('div', { class: 'two' }, field('postcode', T('Postcode (optional)'), { ac: 'postal-code' }), field('country', T('Country'), { req: 1, ac: 'country-name' }))],
      h('h2', {}, 'Payment'), h('div', { class: 'pays' }, payOpts), err, btn,
      info.whatsapp ? h('div', { class: 'wa-alt' },
        h('button', { type: 'button', class: 'btn ghost wide wa-order', onclick: function () {
          err.textContent = '';
          if (!customer.name || String(customer.phone || '').replace(/\D/g, '').length < 7) { err.textContent = T('Enter your name and phone first.'); return; }
          var b = bagText(), msg = 'Hello ' + (info.shop || '') + ', I would like to order:\n' + b.text + '\n\nName: ' + customer.name + '\nPhone: ' + customer.phone + (customer.email ? '\nEmail: ' + customer.email : '') + (method === 'pickup' ? '\nStore pickup' : (customer.region ? '\nEmirate: ' + customer.region : '')) + (coupon ? '\nDiscount code: ' + coupon : '');
          fetch('/api/enquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: customer.name, email: customer.email || '', phone: customer.phone, message: msg, product: 'WhatsApp order', channel: 'whatsapp' }) })
            .catch(function () {}).then(function () { window.location.href = waUrl(msg); });
        } }, T('Order on WhatsApp instead')),
        h('p', { class: 'muted' }, T('We confirm price, stock and delivery on WhatsApp. No online payment.'))) : null);

    totalsBox = h('tbody', {});
    var cpnIn = h('input', { id: 'cpn', value: coupon, autocomplete: 'off', maxlength: '24' });
    root.appendChild(h('div', { class: 'cartgrid' },
      h('div', {}, items,
        info.hasCoupons ? h('div', { class: 'coupon' }, h('label', { class: 'fld', for: 'cpn' }, T('Discount code'), h('div', { class: 'row' }, cpnIn, h('button', { type: 'button', class: 'btn sm dark', onclick: function () { coupon = cpnIn.value.trim().toUpperCase(); requote(); } }, T('Apply')))), h('span', { id: 'cmsg', class: 'note', role: 'status' }, couponMsg)) : null,
        h('table', { class: 'sum' }, totalsBox),
        h('p', { class: 'bulk-link' }, h('a', { class: 'ul', href: '/contact?quote=1&product=' + encodeURIComponent(ls.map(function (l) { return l.qty + ' x ' + l.p.name; }).join(', ').slice(0, 120)) }, T('Ordering a lot? Request a quote')))),
      noPay ? h('div', {}, h('p', { class: 'lead' }, info.whatsapp ? 'Online ordering is paused right now. Send your bag to us on WhatsApp instead.' : 'Online ordering is paused right now. Please message us on Instagram to place your order.'), info.whatsapp ? h('a', { class: 'btn dark wide', href: waUrl('Hello ' + (info.shop || '') + ', I would like to order:\n' + bagText().text), target: '_blank', rel: 'noopener' }, T('Order on WhatsApp')) : null) : form));
    paintTotals(); requote();
  }

  fetch('/api/products').then(function (r) { return r.json(); }).then(function (j) { info = j; payment = j.card ? 'card' : 'cod'; paint(); }).catch(function (err) { console.error(err); root.textContent = 'Could not load your bag. Please refresh.'; });
})();
