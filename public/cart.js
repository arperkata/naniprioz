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

  var customer = {}, payment = 'cod', error = '';

  function field(key, label, opts) {
    opts = opts || {};
    var id = 'f_' + key;
    var input = h('input', { id: id, type: opts.type || 'text', value: customer[key] || '', autocomplete: opts.ac, required: opts.req ? 'required' : null,
      oninput: function () { customer[key] = input.value; } });
    return h('label', { class: 'fld', for: id }, label, input);
  }

  function paint() {
    var ls = lines();
    root.replaceChildren();
    if (!ls.length) {
      root.appendChild(h('div', {}, h('p', { class: 'lead' }, 'Your bag is empty.'), h('a', { class: 'btn dark', href: '/#shop' }, 'Browse the shop')));
      return;
    }
    var sub = ls.reduce(function (t, l) { return t + l.p.cents * l.qty; }, 0);
    var ship = info.freeOver && sub >= info.freeOver ? 0 : info.shippingFlat;
    var total = sub + ship;

    var items = ls.map(function (l) {
      return h('div', { class: 'cl' },
        l.p.image ? h('img', { src: l.p.image, alt: '' }) : h('div', { class: 'cl-ph' }),
        h('div', { class: 'cl-main' }, h('strong', {}, l.p.name), h('div', { class: 'muted' }, money(l.p.cents))),
        h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': 'Decrease quantity of ' + l.p.name, onclick: function () { setQty(l.p.id, l.qty - 1); } }, '−'),
          h('span', { 'aria-live': 'polite' }, String(l.qty)),
          h('button', { type: 'button', 'aria-label': 'Increase quantity of ' + l.p.name, disabled: l.qty >= l.p.stock ? 'disabled' : null, onclick: function () { setQty(l.p.id, l.qty + 1); } }, '+')),
        h('div', { class: 'cl-sum' }, money(l.p.cents * l.qty)),
        h('button', { type: 'button', class: 'link', onclick: function () { setQty(l.p.id, 0); } }, 'Remove'));
    });

    var payOpts = [];
    if (info.cod) payOpts.push(h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'pay', value: 'cod', checked: payment === 'cod' ? 'checked' : null, onchange: function () { payment = 'cod'; } }), 'Pay on delivery'));
    if (info.card) payOpts.unshift(h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'pay', value: 'card', checked: payment === 'card' ? 'checked' : null, onchange: function () { payment = 'card'; } }), 'Credit or debit card', info.gateway ? h('img', { class: 'paylogo', src: '/img/pay/' + info.gateway + '.svg', alt: info.gateway, height: '24', onerror: function () { this.remove(); } }) : null));

    var noPay = !info.card && !info.cod;
    var btn = h('button', { class: 'btn dark wide', type: 'submit' }, 'Place order');
    var err = h('div', { class: 'err', role: 'alert' }, error);
    var form = h('form', { class: 'checkout', onsubmit: function (e) {
      e.preventDefault();
      error = ''; err.textContent = '';
      btn.disabled = true; btn.textContent = 'Placing order…';
      var body = { items: ls.map(function (l) { return { id: l.p.id, qty: l.qty }; }), customer: customer, payment: payment };
      fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); })
        .then(function (j) { window.location.href = j.redirect; })
        .catch(function (e2) { error = e2.message; err.textContent = error; btn.disabled = false; btn.textContent = 'Place order'; });
    } },
      h('h2', {}, 'Delivery details'),
      h('div', { class: 'two' }, field('name', 'Full name', { req: 1, ac: 'name' }), field('email', 'Email', { req: 1, type: 'email', ac: 'email' })),
      field('phone', 'Phone (optional)', { type: 'tel', ac: 'tel' }),
      field('address1', 'Address', { req: 1, ac: 'address-line1' }), field('address2', 'Apartment, suite (optional)', { ac: 'address-line2' }),
      h('div', { class: 'two' }, field('city', 'City', { req: 1, ac: 'address-level2' }), field('region', 'State / region', { ac: 'address-level1' })),
      h('div', { class: 'two' }, field('postcode', 'Postcode', { req: 1, ac: 'postal-code' }), field('country', 'Country', { req: 1, ac: 'country-name' })),
      h('h2', {}, 'Payment'), h('div', { class: 'pays' }, payOpts), err, btn);

    root.appendChild(h('div', { class: 'cartgrid' },
      h('div', {}, items,
        h('table', { class: 'sum' }, h('tbody', {},
          h('tr', {}, h('td', {}, 'Subtotal'), h('td', { class: 'r' }, money(sub))),
          h('tr', {}, h('td', {}, 'Shipping'), h('td', { class: 'r' }, ship ? money(ship) : 'Free')),
          h('tr', { class: 'tot' }, h('td', {}, 'Total'), h('td', { class: 'r' }, money(total)))))),
      noPay ? h('p', { class: 'lead' }, 'Online ordering is paused right now. Please message us on Instagram to place your order.') : form));
  }

  fetch('/api/products').then(function (r) { return r.json(); }).then(function (j) { info = j; payment = j.card ? 'card' : 'cod'; paint(); }).catch(function (err) { console.error(err); root.textContent = 'Could not load your bag. Please refresh.'; });
})();
