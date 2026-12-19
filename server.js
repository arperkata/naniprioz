'use strict';
// Boutique site + admin. Zero dependencies: needs Node 18+.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const tls = require('tls');

const ROOT = __dirname;
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOADS = process.env.UPLOADS_DIR || path.join(ROOT, 'uploads');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const SECURE_COOKIE = process.env.COOKIE_SECURE === '1'; // set when served over https
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_UPLOAD = 5 * 1024 * 1024;

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

/* ---------- storage ---------- */
const SECTION_IDS = ['hero', 'collections', 'shop', 'story', 'visit'];
const DEFAULT_STORE = {
  settings: {
    name: 'naniprioz',
    currency: '$',
    currencyCode: 'usd', // ISO code, used for card payments
    shippingFlat: '5.00',
    freeOver: '100', // free shipping at/above this subtotal; blank = never free
    announcement: 'Complimentary shipping on orders over $100',
    accent: '#B8892D',
    heroLayout: 'image-right',
    heroLabel: 'Winter blooms',
    heroTitle: 'Dressed for the quiet moments.',
    heroText: 'Small-batch clothing, considered accessories and gifts worth keeping.',
    heroImage: '',
    logo: '',
    storyLabel: 'Our story',
    storyTitle: 'A shop built on taste, not trends.',
    storyText: '[Tell customers who you are and why you opened the boutique.]',
    storyImage: '',
    address: '[STREET ADDRESS, CITY]',
    hours: 'Mon to Fri: [HOURS]\nSaturday: [HOURS]\nSunday: [HOURS]',
    email: '',
    instagram: 'naniprioz',
    notifyEmail: '', // where new-order alerts go
    emailCustomer: true, // also send the customer a confirmation
    sections: SECTION_IDS.map((id) => ({ id, visible: true })),
  },
  products: [
    { id: 'p1', name: 'Wool wrap coat', price: '180.00', categoryId: 'c1', subId: 's1', description: '', image: '', stock: 10, visible: true },
    { id: 'p2', name: 'Silk slip dress', price: '140.00', categoryId: 'c1', subId: 's2', description: '', image: '', stock: 10, visible: true },
    { id: 'p3', name: 'Leather tote', price: '120.00', categoryId: 'c2', subId: 's3', description: '', image: '', stock: 10, visible: true },
    { id: 'p4', name: 'Hand-poured candle', price: '28.00', categoryId: 'c3', subId: 's4', description: '', image: '', stock: 10, visible: true },
  ],
  categories: [
    { id: 'c1', name: 'Clothing', subs: [{ id: 's1', name: 'Coats' }, { id: 's2', name: 'Dresses' }] },
    { id: 'c2', name: 'Accessories', subs: [{ id: 's3', name: 'Bags' }] },
    { id: 'c3', name: 'Gifts', subs: [{ id: 's4', name: 'Candles' }] },
  ],
  orders: [],
};
const STORE_FILE = path.join(DATA, 'store.json');
const AUTH_FILE = path.join(DATA, 'auth.json');

function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
let store;
try { store = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); }
catch { store = structuredClone(DEFAULT_STORE); writeJson(STORE_FILE, store); }
// migrate older store files
store.orders = store.orders || [];
if (!store.categories) { // older store: build the tree from the free-text categories
  store.categories = [];
  for (const p of store.products) {
    if (p.category) {
      let c = store.categories.find((x) => x.name === p.category);
      if (!c) { c = { id: 'c' + crypto.randomBytes(4).toString('hex'), name: p.category, subs: [] }; store.categories.push(c); }
      p.categoryId = c.id;
    }
    delete p.category;
  }
}
for (const p of store.products) { p.categoryId = p.categoryId || ''; p.subId = p.subId || ''; }
store.settings = { ...DEFAULT_STORE.settings, ...store.settings };
for (const p of store.products) if (typeof p.stock !== 'number') p.stock = 10;
const saveStore = () => writeJson(STORE_FILE, store);

/* ---------- auth ---------- */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
let auth;
try { auth = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')); }
catch {
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const salt = crypto.randomBytes(16).toString('hex');
  auth = { salt, hash: hashPw(pw, salt), secret: crypto.randomBytes(32).toString('hex') };
  writeJson(AUTH_FILE, auth);
  console.log('\n  First run: admin password is  ' + pw + '\n  (change it in Admin > Account. Shown only once.)\n');
}
function checkPassword(pw) {
  const a = Buffer.from(hashPw(String(pw), auth.salt), 'hex');
  return crypto.timingSafeEqual(a, Buffer.from(auth.hash, 'hex'));
}
const sign = (s) => crypto.createHmac('sha256', auth.secret).update(s).digest('base64url');
function makeToken() {
  const p = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_MS })).toString('base64url');
  return p + '.' + sign(p);
}
function validToken(t) {
  if (!t || typeof t !== 'string') return false;
  const [p, sig] = t.split('.');
  if (!p || !sig) return false;
  const good = sign(p);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
  try { return JSON.parse(Buffer.from(p, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const isAdmin = (req) => validToken(cookies(req).sid);

const fails = new Map(); // ip -> {n, until}
function tooManyFails(ip) {
  const f = fails.get(ip);
  return f && f.n >= 5 && f.until > Date.now();
}
function noteFail(ip) {
  const f = fails.get(ip);
  if (!f || f.until < Date.now()) fails.set(ip, { n: 1, until: Date.now() + 15 * 60 * 1000 });
  else f.n++;
}

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IMG_RE = /^\/uploads\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/;
const cleanImg = (v) => (typeof v === 'string' && IMG_RE.test(v) ? v : '');
const str = (v, max) => String(v ?? '').slice(0, max);

function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'; form-action 'self'",
    ...headers,
  });
  res.end(body);
}
const json = (res, code, obj, h) => send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h });

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  try { return JSON.parse((await readBody(req, 256 * 1024)).toString() || '{}'); }
  catch (e) { throw Object.assign(new Error('bad json'), { code: e.code || 400 }); }
}

function sniffImage(buf) {
  if (buf.length > 12 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  if (buf.length > 6 && /^GIF8[79]a$/.test(buf.slice(0, 6).toString())) return 'gif';
  return null;
}

/* ---------- money ---------- */
const cents = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };
const fmt = (c) => (c / 100).toFixed(2);
function shippingFor(subtotal) {
  const s = store.settings;
  const free = cents(s.freeOver);
  return free && subtotal >= free ? 0 : cents(s.shippingFlat);
}

/* ---------- categories ---------- */
const catById = (id) => store.categories.find((c) => c.id === id);
function catNames(p) { // {cat, sub} names for a product, '' if missing
  const c = catById(p.categoryId);
  const sub = c && c.subs.find((x) => x.id === p.subId);
  return { cat: c ? c.name : '', sub: sub ? sub.name : '' };
}
function applyCategories(list) {
  const out = [];
  const used = new Set();
  const newId = (pre) => { let id; do id = pre + crypto.randomBytes(4).toString('hex'); while (used.has(id)); used.add(id); return id; };
  for (const c of Array.isArray(list) ? list.slice(0, 50) : []) {
    const name = str(c && c.name, 60).trim();
    if (!name) continue;
    let id = typeof c.id === 'string' && /^[a-z0-9]{1,20}$/.test(c.id) && !used.has(c.id) ? c.id : '';
    if (id) used.add(id); else id = newId('c');
    const subs = [];
    for (const x of Array.isArray(c.subs) ? c.subs.slice(0, 50) : []) {
      const sn = str(x && x.name, 60).trim();
      if (!sn) continue;
      let sid = typeof x.id === 'string' && /^[a-z0-9]{1,20}$/.test(x.id) && !used.has(x.id) ? x.id : '';
      if (sid) used.add(sid); else sid = newId('s');
      subs.push({ id: sid, name: sn });
    }
    out.push({ id, name, subs });
  }
  store.categories = out;
  // products pointing at removed categories fall back to "uncategorized" instead of breaking
  for (const p of store.products) {
    const c = catById(p.categoryId);
    if (!c) { p.categoryId = ''; p.subId = ''; }
    else if (p.subId && !c.subs.some((x) => x.id === p.subId)) p.subId = '';
  }
}

/* ---------- public page ---------- */
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');
function pic(src, label) {
  return src ? `<img src="${esc(src)}" alt="${esc(label)}">` : `<span class="ph">${esc(label)}</span>`;
}
function goldLast(t) { // highlight the last word of a headline
  const m = String(t).trim().match(/^(.*\s)(\S+)$/);
  return m ? esc(m[1]) + '<span class="gl">' + esc(m[2]) + '</span>' : esc(t);
}
function igHandle(s) { return String(s.instagram || '').replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, ''); }
function marquee(items) {
  const live = new Set(items.map((p) => p.categoryId));
  const words = [];
  for (const c of store.categories) if (live.has(c.id)) { words.push(c.name); for (const x of c.subs) if (items.some((p) => p.subId === x.id)) words.push(x.name); }
  if (!words.length) return '';
  const row = words.map((w) => `<span>${esc(w)}</span>`).join('');
  return `<div class="marq" aria-hidden="true"><div class="marq-t">${row}${row}${row}${row}</div></div>`;
}
function renderSection(id, s) {
  const items = store.products.filter((p) => p.visible);
  if (id === 'hero') {
    const ig = igHandle(s);
    return `<section id="top" class="hero ${esc(s.heroLayout)}"><div class="wrap hero-in">
  <div class="hero-copy">
    ${s.logo ? `<img class="hero-logo" src="${esc(s.logo)}" alt="${esc(s.name)} logo">` : ''}
    <div class="label">${esc(s.heroLabel)}</div>
    <h1>${goldLast(s.heroTitle)}</h1>
    <p class="hero-text">${esc(s.heroText)}</p>
    <div class="btns"><a class="btn gold" href="#shop">Shop now</a>${ig ? `<a class="btn ghost" href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">Order on Instagram</a>` : '<a class="btn ghost" href="#story">Our story</a>'}</div>
  </div>
  <div class="hero-img">${pic(s.heroImage, 'Hero photo')}</div>
</div></section>
${marquee(items)}
<section class="trust" aria-label="Why shop with us"><div class="wrap trust-in">
  <div><b>UAE licensed store</b><span>Trusted, registered business</span></div>
  <div><b>Delivery across the UAE</b><span>Message us to arrange it</span></div>
  <div><b>Made for celebrations</b><span>Weddings, baby showers, pooja</span></div>
  <div><b>Custom orders</b><span>Ask us about bulk gifting</span></div>
</div></section>`;
  }
  if (id === 'collections') {
    const counts = {};
    for (const p of items) counts[p.categoryId] = (counts[p.categoryId] || 0) + 1;
    const cats = store.categories.filter((c) => counts[c.id]);
    if (!cats.length) return '';
    return `<section id="collections" class="band"><div class="wrap"><div class="sec-head"><div class="label">Browse</div><h2>Shop by category</h2></div><div class="cards">${cats
      .map((c, i) => {
        const withImg = items.find((p) => p.categoryId === c.id && p.image);
        const bg = withImg ? ` has-img" style="background-image:linear-gradient(180deg,rgba(15,27,51,.08) 25%,rgba(15,27,51,.82)),url(${esc(withImg.image)})` : '';
        return `<a class="card t${i % 5}${bg}" href="#shop" data-filter="${esc(c.id)}"><span class="card-n">0${i + 1}</span><span class="serif">${esc(c.name)}</span><span class="small">${counts[c.id]} item${counts[c.id] === 1 ? '' : 's'} &rarr;</span></a>`;
      })
      .join('')}</div></div></section>`;
  }
  if (id === 'shop') {
    const live = new Set(items.map((p) => p.categoryId));
    const cats = store.categories.filter((c) => live.has(c.id));
    const subsRows = cats
      .filter((c) => c.subs.some((x) => items.some((p) => p.subId === x.id)))
      .map((c) => `<div class="subs" data-for="${esc(c.id)}" hidden><button class="chip on" data-sub="" aria-pressed="true">All ${esc(c.name)}</button>${c.subs
        .filter((x) => items.some((p) => p.subId === x.id))
        .map((x) => `<button class="chip" data-sub="${esc(x.id)}" aria-pressed="false">${esc(x.name)}</button>`).join('')}</div>`).join('');
    return `<section id="shop" class="wrap pad"><div class="sec-head"><div class="label">The collection</div><h2>New arrivals</h2></div>
<div class="toolbar"><div class="tabs" role="group" aria-label="Categories">
<button class="tab on" data-filter="All" aria-pressed="true">All</button>${cats.map((c) => `<button class="tab" data-filter="${esc(c.id)}" aria-pressed="false">${esc(c.name)}</button>`).join('')}</div>
<div class="tools"><label class="srch"><span class="sr">Search products</span><input id="q" type="search" placeholder="Search products" autocomplete="off"></label>
<label class="sort"><span class="sr">Sort by</span><select id="sort"><option value="">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="name">Name A to Z</option></select></label></div></div>
${subsRows}<div class="grid" id="grid">${items
      .map((p, i) => {
        const n = catNames(p);
        const price = cents(p.price);
        const badge = p.stock <= 0 ? '<span class="badge out">Sold out</span>' : p.stock <= 5 ? `<span class="badge">Only ${p.stock} left</span>` : '';
        return `<article class="prod" data-cat="${esc(p.categoryId)}" data-sub="${esc(p.subId)}" data-id="${esc(p.id)}" data-name="${esc(p.name.toLowerCase())}" data-price="${price}" data-order="${i}"><a class="tile" href="/product/${esc(p.id)}" aria-label="${esc(p.name)}">${pic(p.image, n.sub || n.cat || 'Photo')}${badge}</a>
<div class="pmeta"><div class="pcat">${esc(n.sub || n.cat)}</div><h3><a href="/product/${esc(p.id)}">${esc(p.name)}</a></h3><div class="price">${price ? esc(s.currency) + fmt(price) : ''}</div></div>
${buyButton(p)}</article>`;
      })
      .join('') || '<p>New pieces arriving soon.</p>'}</div><p id="none" class="muted" hidden>No products match. Try a different search or category.</p></section>`;
  }
  if (id === 'story') {
    return `<section id="story" class="story"><div class="wrap split"><div class="story-img">${pic(s.storyImage, 'Shop photo')}</div>
<div class="story-copy"><div class="label">${esc(s.storyLabel)}</div><h2>${esc(s.storyTitle)}</h2><p>${nl2br(s.storyText)}</p></div></div></section>`;
  }
  if (id === 'visit') {
    const ig = igHandle(s);
    return `<section id="visit" class="wrap pad split"><div class="visit-info"><div class="label">Get in touch</div><h2>Visit us</h2><p class="muted">${nl2br(s.address)}</p><p class="muted">${nl2br(s.hours)}</p>${
      s.email ? `<p><a class="ul" href="mailto:${esc(s.email)}">${esc(s.email)}</a></p>` : ''}</div>
<div class="cta"><h3>Ready to order?</h3><p>Tell us about your event and we will help you choose the perfect gifts and decor.</p>${
      ig ? `<a class="btn dark" href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">Message @${esc(ig)} on Instagram</a>` : '<a class="btn dark" href="#shop">Browse the shop</a>'}</div></section>`;
  }
  return '';
}
function layout(body, title, opts = {}) {
  const s = store.settings;
  const ig = igHandle(s);
  const cats = store.categories.filter((c) => store.products.some((p) => p.visible && p.categoryId === c.id));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title ? title + ' | ' + s.name : s.name)}</title>
<meta name="description" content="${esc(s.heroText)}"><meta name="theme-color" content="#0F1B33"><link rel="icon" type="image/png" href="/favicon.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Jost:wght@300;400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/site.css"></head><body style="--accent:${esc(s.accent)}"${opts.clearCart ? ' data-clear-cart="1"' : ''}>
<a class="skip" href="#main">Skip to content</a>
${s.announcement ? `<div class="announce">${esc(s.announcement)}</div>` : ''}
<header class="top"><div class="wrap top-in">
<a class="logo${s.logo ? ' has-logo' : ''}" href="/" aria-label="${esc(s.name)} home">${s.logo ? `<img class="logo-img" src="${esc(s.logo)}" alt="">` : ''}<span class="wm">${esc(s.name)}</span></a>
<nav id="nav" class="nav" aria-label="Main"><a href="/#shop">Shop</a><a href="/#collections">Categories</a><a href="/#story">Our story</a><a href="/#visit">Contact</a></nav>
<div class="top-act"><a class="bag" href="/cart" aria-label="Shopping bag"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg><span class="bag-n" id="bagn">0</span></a>
<button class="burger" id="burger" aria-label="Menu" aria-expanded="false" aria-controls="nav"><span></span><span></span><span></span></button></div>
</div></header>
<main id="main">${body}</main>
<footer class="foot"><div class="wrap foot-in">
<div class="foot-brand">${s.logo ? `<img class="foot-logo" src="${esc(s.logo)}" alt="">` : ''}<div class="foot-name">${esc(s.name)}</div><p>${esc(s.heroText)}</p></div>
<div><h4>Shop</h4>${cats.map((c) => `<a href="/#shop" data-filter="${esc(c.id)}">${esc(c.name)}</a>`).join('') || '<a href="/#shop">All products</a>'}</div>
<div><h4>Contact</h4>${ig ? `<a href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">Instagram @${esc(ig)}</a>` : ''}${s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : ''}<span>${nl2br(s.address)}</span></div>
</div><div class="wrap foot-bot"><span>&copy; ${new Date().getFullYear()} ${esc(s.name)}</span><a href="/admin">Admin</a></div></footer>
<script src="/site.js"></script>${opts.script ? `<script src="${opts.script}"></script>` : ''}</body></html>`;
}
function renderHome() {
  const s = store.settings;
  return layout(s.sections.filter((x) => x.visible).map((x) => renderSection(x.id, s)).join('\n'));
}
const buyButton = (p) => (p.stock > 0 && cents(p.price) ? '<button class="btn add">Add to bag</button>' : '<button class="btn add" disabled>Sold out</button>');
function renderProduct(p) {
  const s = store.settings;
  const n = catNames(p);
  return layout(`<section class="wrap pad pdp"><div class="pdp-img">${pic(p.image, n.sub || n.cat || 'Photo')}</div>
<div class="pinfo" data-id="${esc(p.id)}"><div class="label">${esc([n.cat, n.sub].filter(Boolean).join(' / '))}</div><h1>${esc(p.name)}</h1>
<p class="price big">${cents(p.price) ? esc(s.currency) + fmt(cents(p.price)) : ''}</p>${p.description ? `<p class="muted">${nl2br(p.description)}</p>` : ''}
${p.stock > 0 && p.stock <= 5 ? `<p class="stock">Only ${p.stock} left</p>` : ''}${buyButton(p)}<p><a class="ul" href="/#shop">&larr; Back to shop</a></p></div></section>`, p.name);
}
function renderCartPage() {
  return layout('<section class="wrap pad"><h1 class="h2">Your bag</h1><div id="cartapp" aria-live="polite">Loading&hellip;</div></section>', 'Bag', { script: '/cart.js' });
}
function renderOrder(o) {
  const s = store.settings;
  const lines = o.items.map((i) => `<tr><td>${esc(i.name)} &times; ${i.qty}</td><td class="r">${esc(s.currency)}${fmt(i.cents * i.qty)}</td></tr>`).join('');
  const msg = o.status === 'paid' ? 'Payment received. Thank you!' : o.status === 'cancelled' ? 'This order was cancelled.' : o.status === 'shipped' ? 'Your order is on its way.' : o.payment === 'cod' ? 'Order received. You will pay on delivery.' : 'Waiting for payment confirmation. Refresh in a moment.';
  return layout(`<section class="wrap pad"><h1 class="h2">Order ${esc(o.number)}</h1><p class="lead">${esc(msg)}</p>
<table class="sum"><tbody>${lines}<tr><td>Shipping</td><td class="r">${esc(s.currency)}${fmt(o.shippingCents)}</td></tr><tr class="tot"><td>Total</td><td class="r">${esc(s.currency)}${fmt(o.totalCents)}</td></tr></tbody></table>
<p class="muted">Shipping to: ${esc(o.customer.name)}, ${esc(o.customer.address1)}, ${esc(o.customer.city)} ${esc(o.customer.postcode)}, ${esc(o.customer.country)}<br>Email: ${esc(o.customer.email)}</p>
<p><a class="btn dark" href="/">Continue shopping</a></p></section>`, 'Order ' + o.number, { clearCart: o.status !== 'cancelled' });
}

/* ---------- email (minimal SMTP client, no dependencies) ---------- */
const SMTP = {
  host: process.env.SMTP_HOST || '', port: Number(process.env.SMTP_PORT) || (process.env.SMTP_SECURE === '1' ? 465 : 587),
  secure: process.env.SMTP_SECURE === '1', user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '',
  from: (process.env.SMTP_FROM || process.env.SMTP_USER || '').replace(/[\r\n]/g, ''),
};
const EMAIL_RE = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
const bareAddr = (a) => { const m = String(a).match(/<([^>]+)>/); return (m ? m[1] : String(a)).trim(); };
const emailReady = () => !!(SMTP.host && EMAIL_RE.test(bareAddr(SMTP.from)));
const mimeWord = (t) => (/^[\x20-\x7e]*$/.test(t) ? t : '=?UTF-8?B?' + Buffer.from(t).toString('base64') + '?=');

function smtpSend({ to, subject, text }) {
  return new Promise((resolve, reject) => {
    const rcpt = bareAddr(to), sender = bareAddr(SMTP.from);
    if (!EMAIL_RE.test(rcpt) || !EMAIL_RE.test(sender)) return reject(new Error('bad address'));
    const clean = (v) => String(v).replace(/[\r\n]+/g, ' ');
    const body = Buffer.from(text, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
    const msg = [
      `From: ${clean(SMTP.from)}`, `To: <${rcpt}>`, `Subject: ${mimeWord(clean(subject))}`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomBytes(12).toString('hex')}@${sender.split('@')[1]}>`, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body,
    ].join('\r\n');

    let sock = SMTP.secure ? tls.connect(SMTP.port, SMTP.host, { servername: SMTP.host }) : net.connect(SMTP.port, SMTP.host);
    let buf = '', waiting = null, done = false;
    const finish = (err) => { if (done) return; done = true; clearTimeout(timer); try { sock.destroy(); } catch {} err ? reject(err) : resolve(); };
    const timer = setTimeout(() => finish(new Error('SMTP timeout')), 20000);
    const attach = () => {
      sock.on('data', (d) => {
        buf += d.toString('utf8');
        let m;
        while ((m = buf.match(/^(?:\d{3}-[^\n]*\n)*\d{3} [^\n]*\n/))) { // one full (possibly multi-line) reply
          const reply = m[0]; buf = buf.slice(reply.length);
          if (waiting) { const w = waiting; waiting = null; w(reply); }
        }
      });
      sock.on('error', finish);
      sock.on('close', () => finish(new Error('SMTP connection closed')));
    };
    const read = () => new Promise((r) => { waiting = r; });
    const cmd = async (line, ok) => {
      if (line !== null) sock.write(line + '\r\n');
      const reply = await read();
      if (!ok.includes(reply[0])) throw new Error('SMTP ' + reply.trim().slice(0, 120));
      return reply;
    };
    attach();
    (async () => {
      await cmd(null, '2');
      let ehlo = await cmd('EHLO shop.local', '2');
      if (!SMTP.secure && /STARTTLS/i.test(ehlo)) {
        await cmd('STARTTLS', '2');
        sock.removeAllListeners('data'); sock.removeAllListeners('close'); sock.removeAllListeners('error');
        sock = tls.connect({ socket: sock, servername: SMTP.host });
        buf = ''; attach();
        ehlo = await cmd('EHLO shop.local', '2');
      }
      if (SMTP.user) await cmd('AUTH PLAIN ' + Buffer.from(`\0${SMTP.user}\0${SMTP.pass}`).toString('base64'), '2');
      await cmd(`MAIL FROM:<${sender}>`, '2');
      await cmd(`RCPT TO:<${rcpt}>`, '2');
      await cmd('DATA', '3');
      await cmd(msg + '\r\n.', '2');
      sock.write('QUIT\r\n');
      finish();
    })().catch(finish);
  });
}
function sendMail(mail) { // never throws; logs failures so an email problem can't break an order
  if (!emailReady()) return Promise.resolve(false);
  return smtpSend(mail).then(() => true, (e) => { console.error('Email failed:', e.message); return false; });
}
function notifyOrder(order) {
  const st = store.settings;
  const money = (c) => st.currency + fmt(c);
  const lines = order.items.map((i) => `  ${i.qty} x ${i.name}  (${money(i.cents)} each)`).join('\n');
  const c = order.customer;
  const addr = [c.address1, c.address2, c.city, c.region, c.postcode, c.country].filter(Boolean).join(', ');
  const totals = `Subtotal: ${money(order.subtotalCents)}\nShipping: ${money(order.shippingCents)}\nTotal:    ${money(order.totalCents)}`;
  const how = order.payment === 'card' ? 'Card (paid)' : 'Pay on delivery';
  if (EMAIL_RE.test(st.notifyEmail || '')) {
    sendMail({ to: st.notifyEmail, subject: `New order ${order.number} (${money(order.totalCents)})`,
      text: `New order ${order.number} on ${st.name}\n\n${lines}\n\n${totals}\nPayment: ${how}\n\nCustomer: ${c.name}\nEmail: ${c.email}${c.phone ? '\nPhone: ' + c.phone : ''}\nShip to: ${addr}\n\nManage it: ${SITE_URL}/admin\n` });
  }
  if (st.emailCustomer && EMAIL_RE.test(c.email)) {
    sendMail({ to: c.email, subject: `Your order ${order.number} with ${st.name}`,
      text: `Hi ${c.name},\n\nThank you for your order ${order.number}.\n\n${lines}\n\n${totals}\nPayment: ${how}\n\nShipping to: ${addr}\n\nView your order: ${SITE_URL}/order/${order.id}?t=${order.token}\n\n${st.name}\n` });
  }
}

/* ---------- orders & payments ---------- */
// Payment settings: saved from Admin > Payments (data/payments.json). Environment variables, if set, win.
const PAY_FILE = path.join(DATA, 'payments.json');
let payCfg = {};
try { payCfg = JSON.parse(fs.readFileSync(PAY_FILE, 'utf8')); } catch {}
let STRIPE_KEY = '', STRIPE_WH = '', SITE_URL = '', COD_ON = true, CARD_ON = true, TELR_ID = '', TELR_KEY = '', TELR_TEST = true, RZP_ID = '', RZP_SECRET = '', PP_ID = '', PP_SECRET = '', PP_VER = '1', PP_TEST = true, GATEWAY = 'stripe';
function loadPay() {
  STRIPE_KEY = process.env.STRIPE_SECRET_KEY || payCfg.stripeSecret || '';
  STRIPE_WH = process.env.STRIPE_WEBHOOK_SECRET || payCfg.stripeWebhook || '';
  SITE_URL = (process.env.SITE_URL || payCfg.siteUrl || 'http://localhost:' + PORT).replace(/\/$/, '');
  COD_ON = payCfg.codEnabled !== false;
  CARD_ON = payCfg.cardEnabled !== false;
  TELR_ID = process.env.TELR_STORE_ID || payCfg.telrStore || '';
  TELR_KEY = process.env.TELR_AUTH_KEY || payCfg.telrAuth || '';
  TELR_TEST = payCfg.telrTest !== false;
  RZP_ID = process.env.RAZORPAY_KEY_ID || payCfg.rzpId || '';
  RZP_SECRET = process.env.RAZORPAY_KEY_SECRET || payCfg.rzpSecret || '';
  PP_ID = process.env.PHONEPE_CLIENT_ID || payCfg.ppId || '';
  PP_SECRET = process.env.PHONEPE_CLIENT_SECRET || payCfg.ppSecret || '';
  PP_VER = payCfg.ppVersion || '1';
  PP_TEST = payCfg.ppTest !== false;
  const has = { phonepe: !!(PP_ID && PP_SECRET), stripe: !!STRIPE_KEY, telr: !!(TELR_ID && TELR_KEY), razorpay: !!(RZP_ID && RZP_SECRET) };
  GATEWAY = has[payCfg.gateway] ? payCfg.gateway : ['stripe', 'telr', 'razorpay', 'phonepe'].find((g) => has[g]) || '';
}
loadPay();
const cardReady = () => !!GATEWAY && CARD_ON;
const COUNTRY_MAX = 60;

function restock(order) {
  for (const i of order.items) { const p = store.products.find((x) => x.id === i.id); if (p) p.stock += i.qty; }
}
function setStatus(order, status) {
  if (order.status === 'cancelled') return false; // cancelled orders stay cancelled
  if (status === 'cancelled') restock(order);
  order.status = status;
  order.updated = new Date().toISOString();
  return true;
}
function buildOrder(body) {
  const items = [];
  const seen = new Set();
  for (const it of Array.isArray(body.items) ? body.items.slice(0, 50) : []) {
    const p = store.products.find((x) => x.id === it.id && x.visible);
    const qty = Math.floor(Number(it.qty));
    if (!p || !(qty >= 1) || seen.has(p.id)) continue;
    if (!cents(p.price)) throw Object.assign(new Error(p.name + ' is not available.'), { code: 400 });
    if (qty > p.stock) throw Object.assign(new Error(p.stock > 0 ? 'Only ' + p.stock + ' of ' + p.name + ' left.' : p.name + ' is sold out.'), { code: 409 });
    seen.add(p.id);
    items.push({ id: p.id, name: p.name, cents: cents(p.price), qty });
  }
  if (!items.length) throw Object.assign(new Error('Your bag is empty.'), { code: 400 });
  const c = body.customer || {};
  const customer = {
    name: str(c.name, 100).trim(), email: str(c.email, 120).trim(), phone: str(c.phone, 30).trim(),
    address1: str(c.address1, 150).trim(), address2: str(c.address2, 150).trim(), city: str(c.city, 80).trim(),
    region: str(c.region, 80).trim(), postcode: str(c.postcode, 20).trim(), country: str(c.country, COUNTRY_MAX).trim(),
  };
  if (!customer.name || !customer.address1 || !customer.city || !customer.postcode || !customer.country) throw Object.assign(new Error('Please complete your delivery details.'), { code: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email)) throw Object.assign(new Error('Enter a valid email address.'), { code: 400 });
  const subtotal = items.reduce((t, i) => t + i.cents * i.qty, 0);
  const shippingCents = shippingFor(subtotal);
  return { items, customer, subtotalCents: subtotal, shippingCents, totalCents: subtotal + shippingCents };
}
async function stripeSession(order) {
  const s = store.settings;
  const f = new URLSearchParams();
  f.set('mode', 'payment');
  f.set('client_reference_id', order.id);
  f.set('customer_email', order.customer.email);
  f.set('success_url', `${SITE_URL}/order/${order.id}?t=${order.token}`);
  f.set('cancel_url', `${SITE_URL}/cart`);
  const lines = order.items.map((i) => ({ name: i.name, cents: i.cents, qty: i.qty }));
  if (order.shippingCents) lines.push({ name: 'Shipping', cents: order.shippingCents, qty: 1 });
  lines.forEach((l, n) => {
    f.set(`line_items[${n}][quantity]`, String(l.qty));
    f.set(`line_items[${n}][price_data][currency]`, s.currencyCode);
    f.set(`line_items[${n}][price_data][unit_amount]`, String(l.cents));
    f.set(`line_items[${n}][price_data][product_data][name]`, l.name);
  });
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + STRIPE_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body: f });
  const j = await r.json();
  if (!r.ok) { console.error('Stripe error:', j.error && j.error.message); throw Object.assign(new Error('Card payment is unavailable right now.'), { code: 502 }); }
  return j;
}
async function telrCall(body) {
  const r = await fetch('https://secure.telr.com/gateway/order.json', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ store: TELR_ID, authkey: TELR_KEY, ...body }) });
  return r.json();
}
async function telrSession(order) {
  const s = store.settings, c = order.customer;
  const parts = c.name.split(/\s+/);
  const ret = `${SITE_URL}/order/${order.id}?t=${order.token}`;
  const j = await telrCall({
    method: 'create', framed: 0,
    order: { cartid: order.id, test: TELR_TEST ? '1' : '0', amount: fmt(order.totalCents), currency: String(s.currencyCode || 'aed').toUpperCase(), description: `${s.name} order ${order.number}` },
    return: { authorised: ret, declined: `${SITE_URL}/cart`, cancelled: `${SITE_URL}/cart` },
    customer: { email: c.email, phone: c.phone, name: { forenames: parts[0], surname: parts.slice(1).join(' ') || parts[0] }, address: { line1: c.address1, city: c.city, country: /^[A-Za-z]{2}$/.test(c.country) ? c.country.toUpperCase() : 'AE' } },
  });
  if (!j.order || !j.order.url || !j.order.ref) { console.error('Telr error:', JSON.stringify(j.error || j).slice(0, 300)); throw Object.assign(new Error('Card payment is unavailable right now.'), { code: 502 }); }
  return j.order;
}
async function syncTelrOrder(o) {
  try {
    const j = await telrCall({ method: 'check', order: { ref: o.telrRef } });
    const t = j.order;
    if (t && t.cartid === o.id && o.status === 'pending' && (t.status && (t.status.code === 3 || t.status.code === 2))) { setStatus(o, 'paid'); saveStore(); notifyOrder(o); }
  } catch (e) { console.error('Telr check failed:', e.message); }
}
const ppBase = () => PP_TEST ? 'https://api-preprod.phonepe.com/apis/pg-sandbox' : 'https://api.phonepe.com/apis/pg';
const ppIdentity = () => PP_TEST ? 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token' : 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token';
let ppTok = { v: '', exp: 0 };
async function ppToken() {
  if (ppTok.v && Date.now() < ppTok.exp - 60000) return ppTok.v;
  const r = await fetch(ppIdentity(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: PP_ID, client_version: PP_VER, client_secret: PP_SECRET, grant_type: 'client_credentials' }) });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('PhonePe sign-in failed: ' + String(j.message || j.code || r.status).slice(0, 100));
  ppTok = { v: j.access_token, exp: (Number(j.expires_at) || 0) * 1000 || Date.now() + 10 * 60000 };
  return ppTok.v;
}
async function ppSession(order) {
  let tok;
  try { tok = await ppToken(); } catch (e) { console.error(e.message); throw Object.assign(new Error('Card payment is unavailable right now.'), { code: 502 }); }
  const r = await fetch(ppBase() + '/checkout/v2/pay', { method: 'POST', headers: { Authorization: 'O-Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({
    merchantOrderId: order.id, amount: order.totalCents, expireAfter: 3600,
    paymentFlow: { type: 'PG_CHECKOUT', message: `${store.settings.name} order ${order.number}`, merchantUrls: { redirectUrl: `${SITE_URL}/order/${order.id}?t=${order.token}` } },
  }) });
  const j = await r.json();
  if (!r.ok || !j.redirectUrl) { console.error('PhonePe error:', JSON.stringify(j).slice(0, 300)); throw Object.assign(new Error('Card payment is unavailable right now.'), { code: 502 }); }
  return j;
}
async function syncPpOrder(o) {
  try {
    const tok = await ppToken();
    const r = await fetch(ppBase() + '/checkout/v2/order/' + o.id + '/status', { headers: { Authorization: 'O-Bearer ' + tok } });
    const j = await r.json();
    if (r.ok && j.state === 'COMPLETED' && o.status === 'pending') { setStatus(o, 'paid'); saveStore(); notifyOrder(o); }
  } catch (e) { console.error('PhonePe check failed:', e.message); }
}
const rzpAuth = () => 'Basic ' + Buffer.from(RZP_ID + ':' + RZP_SECRET).toString('base64');
async function rzpSession(order) {
  const s = store.settings, c = order.customer;
  const r = await fetch('https://api.razorpay.com/v1/payment_links', { method: 'POST', headers: { Authorization: rzpAuth(), 'Content-Type': 'application/json' }, body: JSON.stringify({
    amount: order.totalCents, currency: String(s.currencyCode || 'inr').toUpperCase(), reference_id: order.id,
    description: `${s.name} order ${order.number}`, customer: { name: c.name, email: c.email, ...(c.phone ? { contact: c.phone } : {}) },
    callback_url: `${SITE_URL}/order/${order.id}?t=${order.token}`, callback_method: 'get', expire_by: Math.floor(Date.now() / 1000) + 3600 + 120,
  }) });
  const j = await r.json();
  if (!r.ok || !j.short_url || !j.id) { console.error('Razorpay error:', JSON.stringify(j.error || j).slice(0, 300)); throw Object.assign(new Error('Card payment is unavailable right now.'), { code: 502 }); }
  return j;
}
async function syncRzpOrder(o) {
  try {
    const r = await fetch('https://api.razorpay.com/v1/payment_links/' + o.rzpLink, { headers: { Authorization: rzpAuth() } });
    const j = await r.json();
    if (r.ok && j.status === 'paid' && j.reference_id === o.id && o.status === 'pending') { setStatus(o, 'paid'); saveStore(); notifyOrder(o); }
  } catch (e) { console.error('Razorpay check failed:', e.message); }
}
async function syncCardOrder(o) {
  if (o.payment === 'card' && o.status === 'pending' && o.gateway === 'phonepe' && PP_ID && PP_SECRET) return syncPpOrder(o);
  if (o.payment === 'card' && o.status === 'pending' && /^plink_[A-Za-z0-9]+$/.test(o.rzpLink || '') && RZP_ID && RZP_SECRET) return syncRzpOrder(o);
  if (o.payment === 'card' && o.status === 'pending' && /^[A-Za-z0-9]{8,60}$/.test(o.telrRef || '') && TELR_ID && TELR_KEY) return syncTelrOrder(o); // ask Stripe directly, so payment is confirmed even without a webhook
  if (!(o.payment === 'card' && o.status === 'pending' && /^cs_[A-Za-z0-9_]+$/.test(o.stripeSession || '') && STRIPE_KEY)) return;
  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + o.stripeSession, { headers: { Authorization: 'Bearer ' + STRIPE_KEY } });
    const j = await r.json();
    if (r.ok && j.payment_status === 'paid' && o.status === 'pending') { setStatus(o, 'paid'); saveStore(); notifyOrder(o); }
  } catch (e) { console.error('Stripe check failed:', e.message); }
}
function verifyStripe(raw, header) {
  if (!STRIPE_WH || !header) return false;
  const parts = Object.fromEntries(header.split(',').map((x) => x.split('=')));
  if (!parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const good = crypto.createHmac('sha256', STRIPE_WH).update(parts.t + '.').update(raw).digest('hex');
  return good.length === parts.v1.length && crypto.timingSafeEqual(Buffer.from(good), Buffer.from(parts.v1));
}
const checkoutHits = new Map();
function checkoutLimited(ip) {
  const now = Date.now();
  const hits = (checkoutHits.get(ip) || []).filter((t) => now - t < 60000);
  hits.push(now);
  checkoutHits.set(ip, hits);
  return hits.length > 10;
}
// release stock held by card orders that were never paid
setInterval(() => {
  let changed = false;
  for (const o of store.orders) if (o.status === 'pending' && o.payment === 'card' && Date.now() - Date.parse(o.created) > 60 * 60 * 1000) { setStatus(o, 'cancelled'); changed = true; }
  if (changed) saveStore();
}, 10 * 60 * 1000).unref();

function payStatus() {
  const hint = STRIPE_KEY ? STRIPE_KEY.slice(0, 8) + '...' + STRIPE_KEY.slice(-4) : '';
  return {
    ppConfigured: !!(PP_ID && PP_SECRET), ppId: PP_ID, ppTest: PP_TEST, ppVersion: PP_VER, envPp: !!(process.env.PHONEPE_CLIENT_ID || process.env.PHONEPE_CLIENT_SECRET),
    rzpConfigured: !!(RZP_ID && RZP_SECRET), rzpId: RZP_ID, envRzp: !!(process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_SECRET),
    gateway: GATEWAY, telrConfigured: !!(TELR_ID && TELR_KEY), telrStore: TELR_ID, telrTest: TELR_TEST, envTelr: !!(process.env.TELR_STORE_ID || process.env.TELR_AUTH_KEY),
    stripeConfigured: !!STRIPE_KEY, keyHint: hint, keyMode: STRIPE_KEY ? (STRIPE_KEY.includes('_live_') ? 'live' : 'test') : '',
    webhookConfigured: !!STRIPE_WH, siteUrl: SITE_URL, webhookUrl: SITE_URL + '/api/stripe/webhook',
    codEnabled: COD_ON, cardEnabled: CARD_ON, currencyCode: store.settings.currencyCode,
    envKey: !!process.env.STRIPE_SECRET_KEY, envWebhook: !!process.env.STRIPE_WEBHOOK_SECRET, envSite: !!process.env.SITE_URL,
  };
}

/* ---------- admin API ---------- */
function applySettings(inp) {
  const s = store.settings;
  const text = { name: 80, currency: 4, announcement: 200, heroLabel: 80, heroTitle: 160, heroText: 400, storyLabel: 80, storyTitle: 160, storyText: 2000, address: 300, hours: 400, email: 120, currencyCode: 3, instagram: 40 };
  for (const [k, max] of Object.entries(text)) if (k in inp) s[k] = str(inp[k], max);
  for (const k of ['shippingFlat', 'freeOver']) if (k in inp) s[k] = inp[k] === '' ? '' : fmt(cents(inp[k]));
  if ('currencyCode' in inp) s.currencyCode = str(inp.currencyCode, 3).toLowerCase().replace(/[^a-z]/g, '') || 'usd';
  if ('notifyEmail' in inp) s.notifyEmail = EMAIL_RE.test(String(inp.notifyEmail).trim()) ? String(inp.notifyEmail).trim().slice(0, 120) : '';
  if ('emailCustomer' in inp) s.emailCustomer = inp.emailCustomer === true;
  if ('accent' in inp && /^#[0-9a-fA-F]{6}$/.test(inp.accent)) s.accent = inp.accent;
  if ('heroLayout' in inp && ['image-right', 'image-left', 'centered'].includes(inp.heroLayout)) s.heroLayout = inp.heroLayout;
  if ('logo' in inp) s.logo = cleanImg(inp.logo);
  if ('heroImage' in inp) s.heroImage = cleanImg(inp.heroImage);
  if ('storyImage' in inp) s.storyImage = cleanImg(inp.storyImage);
  if (Array.isArray(inp.sections)) {
    const seen = new Set();
    const list = [];
    for (const x of inp.sections) if (x && SECTION_IDS.includes(x.id) && !seen.has(x.id)) { seen.add(x.id); list.push({ id: x.id, visible: x.visible !== false }); }
    for (const id of SECTION_IDS) if (!seen.has(id)) list.push({ id, visible: true });
    s.sections = list;
  }
}
function cleanProduct(inp, base) {
  return {
    id: base.id,
    name: str(inp.name, 120).trim() || 'Untitled',
    price: cents(inp.price) ? fmt(cents(inp.price)) : '',
    stock: Math.max(0, Math.min(100000, Math.floor(Number(inp.stock)) || 0)),
    categoryId: catById(inp.categoryId) ? inp.categoryId : '',
    subId: (catById(inp.categoryId) || { subs: [] }).subs.some((x) => x.id === inp.subId) ? inp.subId : '',
    description: str(inp.description, 500),
    image: cleanImg(inp.image),
    visible: inp.visible !== false,
  };
}

async function api(req, res, url) {
  const ip = req.socket.remoteAddress || '?';
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/subscribe' && m === 'POST') { // basic form target; stores nothing yet
    await readBody(req, 4096);
    return send(res, 303, '', { Location: '/#visit' });
  }
  if (p === '/api/login' && m === 'POST') {
    if (tooManyFails(ip)) return json(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const b = await readJson(req);
    if (typeof b.password === 'string' && checkPassword(b.password)) {
      fails.delete(ip);
      return json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${SECURE_COOKIE ? '; Secure' : ''}` });
    }
    noteFail(ip);
    return json(res, 401, { error: 'Wrong password.' });
  }
  if (p === '/api/products' && m === 'GET') {
    const st = store.settings;
    return json(res, 200, {
      currency: st.currency, shippingFlat: cents(st.shippingFlat), freeOver: cents(st.freeOver), card: cardReady(), gateway: cardReady() ? GATEWAY : '', cod: COD_ON,
      products: store.products.filter((x) => x.visible).map((x) => ({ id: x.id, name: x.name, cents: cents(x.price), stock: x.stock, image: x.image })),
    });
  }
  if (p === '/api/checkout' && m === 'POST') {
    if (checkoutLimited(ip)) return json(res, 429, { error: 'Too many requests. Please wait a minute.' });
    const b = await readJson(req);
    const card = b.payment === 'card';
    if (card && !cardReady()) return json(res, 400, { error: 'Card payment is not enabled.' });
    if (!card && !COD_ON) return json(res, 400, { error: 'Please choose a payment method.' });
    const built = buildOrder(b);
    for (const i of built.items) store.products.find((x) => x.id === i.id).stock -= i.qty; // hold stock
    const order = {
      id: crypto.randomBytes(8).toString('hex'), token: crypto.randomBytes(16).toString('hex'),
      number: 'A' + (1001 + store.orders.length), status: 'pending', payment: card ? 'card' : 'cod',
      created: new Date().toISOString(), ...built,
    };
    store.orders.push(order);
    saveStore();
    if (!card) { notifyOrder(order); return json(res, 200, { redirect: `/order/${order.id}?t=${order.token}` }); }
    try {
      if (GATEWAY === 'phonepe') {
        const p = await ppSession(order);
        order.gateway = 'phonepe';
        saveStore();
        return json(res, 200, { redirect: p.redirectUrl });
      }
      if (GATEWAY === 'razorpay') {
        const l = await rzpSession(order);
        order.rzpLink = l.id; order.gateway = 'razorpay';
        saveStore();
        return json(res, 200, { redirect: l.short_url });
      }
      if (GATEWAY === 'telr') {
        const t = await telrSession(order);
        order.telrRef = t.ref; order.gateway = 'telr';
        saveStore();
        return json(res, 200, { redirect: t.url });
      }
      const session = await stripeSession(order);
      order.stripeSession = session.id;
      saveStore();
      return json(res, 200, { redirect: session.url });
    } catch (e) { setStatus(order, 'cancelled'); saveStore(); throw e; }
  }
  if (p === '/api/stripe/webhook' && m === 'POST') {
    const raw = await readBody(req, 512 * 1024);
    if (!verifyStripe(raw, req.headers['stripe-signature'])) return json(res, 400, { error: 'bad signature' });
    let ev; try { ev = JSON.parse(raw.toString()); } catch { return json(res, 400, { error: 'bad json' }); }
    if (ev.type === 'checkout.session.completed') {
      const o = store.orders.find((x) => x.id === ev.data.object.client_reference_id);
      if (o && o.status === 'pending' && ev.data.object.payment_status === 'paid') { setStatus(o, 'paid'); saveStore(); notifyOrder(o); }
    }
    return json(res, 200, { received: true });
  }
  if (p === '/api/session') return json(res, 200, { admin: isAdmin(req) });

  // everything below needs admin; writes also need the custom header (CSRF guard)
  if (!isAdmin(req)) return json(res, 401, { error: 'Not signed in.' });
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'admin') return json(res, 403, { error: 'Bad request.' });

  if (p === '/api/logout' && m === 'POST') return json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
  if (p === '/api/admin/data' && m === 'GET') return json(res, 200, { ...store, emailReady: emailReady() });
  if (p === '/api/admin/test-email' && m === 'POST') {
    const to = store.settings.notifyEmail;
    if (!emailReady()) return json(res, 400, { error: 'Email server is not configured yet (see README: SMTP settings).' });
    if (!EMAIL_RE.test(to || '')) return json(res, 400, { error: 'Save a "Send new-order alerts to" address first.' });
    const ok = await sendMail({ to, subject: 'Test email from ' + store.settings.name, text: 'If you can read this, new-order emails will reach you.\n' });
    return ok ? json(res, 200, { ok: true }) : json(res, 502, { error: 'Sending failed. Check the server log for the reason.' });
  }
  if (p === '/api/admin/payments' && m === 'GET') return json(res, 200, payStatus());
  if (p === '/api/admin/payments' && m === 'PUT') {
    const b = await readJson(req);
    const next = { ...payCfg };
    if (b.clearStripe === true) { delete next.stripeSecret; delete next.stripeWebhook; }
    if (typeof b.stripeSecret === 'string' && b.stripeSecret.trim()) {
      const k = b.stripeSecret.trim();
      if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(k)) return json(res, 400, { error: 'That does not look like a Stripe secret key (it starts with sk_test_ or sk_live_).' });
      next.stripeSecret = k;
    }
    if (typeof b.stripeWebhook === 'string' && b.stripeWebhook.trim()) {
      const w = b.stripeWebhook.trim();
      if (!/^whsec_[A-Za-z0-9]{10,}$/.test(w)) return json(res, 400, { error: 'The webhook secret should start with whsec_.' });
      next.stripeWebhook = w;
    }
    if (typeof b.siteUrl === 'string') {
      const u = b.siteUrl.trim().replace(/\/+$/, '');
      if (u && !/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(u)) return json(res, 400, { error: 'Website address should look like https://www.yourshop.com' });
      if (u) next.siteUrl = u; else delete next.siteUrl;
    }
    if (b.clearPp === true) { delete next.ppId; delete next.ppSecret; }
    if (typeof b.ppId === 'string' && b.ppId.trim()) {
      if (!/^[A-Za-z0-9_-]{6,80}$/.test(b.ppId.trim())) return json(res, 400, { error: 'That does not look like a PhonePe Client ID.' });
      next.ppId = b.ppId.trim();
    }
    if (typeof b.ppSecret === 'string' && b.ppSecret.trim()) {
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(b.ppSecret.trim())) return json(res, 400, { error: 'That does not look like a PhonePe Client Secret.' });
      next.ppSecret = b.ppSecret.trim();
    }
    if (typeof b.ppVersion === 'string' && /^\d{1,3}$/.test(b.ppVersion.trim())) next.ppVersion = b.ppVersion.trim();
    if ('ppTest' in b) next.ppTest = b.ppTest !== false;
    if (b.clearRzp === true) { delete next.rzpId; delete next.rzpSecret; }
    if (typeof b.rzpId === 'string' && b.rzpId.trim()) {
      if (!/^rzp_(test|live)_[A-Za-z0-9]{8,}$/.test(b.rzpId.trim())) return json(res, 400, { error: 'Razorpay Key ID starts with rzp_test_ or rzp_live_.' });
      next.rzpId = b.rzpId.trim();
    }
    if (typeof b.rzpSecret === 'string' && b.rzpSecret.trim()) {
      if (!/^[A-Za-z0-9]{10,60}$/.test(b.rzpSecret.trim())) return json(res, 400, { error: 'That does not look like a Razorpay Key Secret.' });
      next.rzpSecret = b.rzpSecret.trim();
    }
    if (b.clearTelr === true) { delete next.telrStore; delete next.telrAuth; }
    if (typeof b.telrStore === 'string' && b.telrStore.trim()) {
      if (!/^\d{3,10}$/.test(b.telrStore.trim())) return json(res, 400, { error: 'Telr Store ID is a number, e.g. 12345.' });
      next.telrStore = b.telrStore.trim();
    }
    if (typeof b.telrAuth === 'string' && b.telrAuth.trim()) {
      if (!/^[A-Za-z0-9#^_@.~-]{8,80}$/.test(b.telrAuth.trim())) return json(res, 400, { error: 'That does not look like a Telr authentication key.' });
      next.telrAuth = b.telrAuth.trim();
    }
    if ('telrTest' in b) next.telrTest = b.telrTest !== false;
    if (['stripe', 'telr', 'razorpay', 'phonepe'].includes(b.gateway)) next.gateway = b.gateway;
    if ('codEnabled' in b) next.codEnabled = b.codEnabled === true;
    if ('cardEnabled' in b) next.cardEnabled = b.cardEnabled === true;
    if (next.codEnabled === false && (next.cardEnabled === false || !process.env.STRIPE_SECRET_KEY && !next.stripeSecret && !(next.telrStore && next.telrAuth) && !(next.rzpId && next.rzpSecret) && !(next.ppId && next.ppSecret) && !process.env.PHONEPE_CLIENT_SECRET && !process.env.RAZORPAY_KEY_SECRET && !process.env.TELR_AUTH_KEY)) return json(res, 400, { error: 'Keep at least one payment method on, or customers cannot order.' });
    payCfg = next;
    writeJson(PAY_FILE, payCfg);
    loadPay();
    return json(res, 200, payStatus());
  }
  if (p === '/api/admin/payments/test-pp' && m === 'POST') {
    if (!(PP_ID && PP_SECRET)) return json(res, 400, { error: 'Add your PhonePe Client ID and Client Secret first.' });
    try { ppTok = { v: '', exp: 0 }; await ppToken(); return json(res, 200, { ok: true, test: PP_TEST }); }
    catch (e) { return json(res, 400, { error: e.message.startsWith('PhonePe') ? e.message : 'Could not reach PhonePe. Check the internet connection.' }); }
  }
  if (p === '/api/admin/payments/test-rzp' && m === 'POST') {
    if (!(RZP_ID && RZP_SECRET)) return json(res, 400, { error: 'Add your Razorpay Key ID and Key Secret first.' });
    try {
      const r = await fetch('https://api.razorpay.com/v1/payment_links?count=1', { headers: { Authorization: rzpAuth() } });
      if (r.status === 401) return json(res, 400, { error: 'Razorpay rejected the Key ID / Key Secret.' });
      if (!r.ok) return json(res, 400, { error: 'Razorpay answered with an error (' + r.status + '). Check that Payment Links is enabled on your account.' });
      return json(res, 200, { ok: true, live: RZP_ID.startsWith('rzp_live_') });
    } catch { return json(res, 502, { error: 'Could not reach Razorpay. Check the internet connection.' }); }
  }
  if (p === '/api/admin/payments/test-telr' && m === 'POST') {
    if (!(TELR_ID && TELR_KEY)) return json(res, 400, { error: 'Add your Telr Store ID and authentication key first.' });
    try {
      const j = await telrCall({ method: 'check', order: { ref: '000000000000' } }); // dummy ref: bad credentials are reported differently from an unknown order
      const msg = JSON.stringify(j.error || {}).toLowerCase();
      if (j.error && /auth|store|key|invalid credential/.test(msg) && !/ref|order/.test(msg)) return json(res, 400, { error: 'Telr rejected the details: ' + String(j.error.message || j.error.note || 'check Store ID and key').slice(0, 140) });
      return json(res, 200, { ok: true, test: TELR_TEST });
    } catch { return json(res, 502, { error: 'Could not reach Telr. Check the internet connection.' }); }
  }
  if (p === '/api/admin/payments/test' && m === 'POST') {
    if (!STRIPE_KEY) return json(res, 400, { error: 'Add your Stripe secret key first.' });
    try {
      const r = await fetch('https://api.stripe.com/v1/balance', { headers: { Authorization: 'Bearer ' + STRIPE_KEY } });
      const j = await r.json();
      if (!r.ok) return json(res, 400, { error: 'Stripe rejected the key: ' + String((j.error && j.error.message) || r.status).slice(0, 140) });
      return json(res, 200, { ok: true, live: j.livemode === true });
    } catch { return json(res, 502, { error: 'Could not reach Stripe. Check the internet connection.' }); }
  }
  if (p === '/api/admin/settings' && m === 'PUT') {
    applySettings(await readJson(req));
    saveStore();
    return json(res, 200, store.settings);
  }
  if (p === '/api/admin/categories' && m === 'PUT') {
    applyCategories((await readJson(req)).categories);
    saveStore();
    return json(res, 200, { categories: store.categories, products: store.products });
  }
  if (p === '/api/admin/products' && m === 'POST') {
    const prod = cleanProduct(await readJson(req), { id: crypto.randomBytes(6).toString('hex') });
    store.products.push(prod);
    saveStore();
    return json(res, 200, prod);
  }
  const pm = p.match(/^\/api\/admin\/products\/([a-f0-9p]+)$/);
  if (pm) {
    const i = store.products.findIndex((x) => x.id === pm[1]);
    if (i < 0) return json(res, 404, { error: 'Not found.' });
    if (m === 'PUT') {
      store.products[i] = cleanProduct(await readJson(req), store.products[i]);
      saveStore();
      return json(res, 200, store.products[i]);
    }
    if (m === 'DELETE') { store.products.splice(i, 1); saveStore(); return json(res, 200, { ok: true }); }
  }
  if (p === '/api/admin/move' && m === 'POST') { // reorder products: {id, dir:-1|1}
    const b = await readJson(req);
    const i = store.products.findIndex((x) => x.id === b.id);
    const j = i + (b.dir === -1 ? -1 : 1);
    if (i >= 0 && j >= 0 && j < store.products.length) {
      [store.products[i], store.products[j]] = [store.products[j], store.products[i]];
      saveStore();
    }
    return json(res, 200, store.products);
  }
  if (p === '/api/admin/upload' && m === 'POST') {
    const buf = await readBody(req, MAX_UPLOAD);
    const ext = sniffImage(buf);
    if (!ext) return json(res, 415, { error: 'Only PNG, JPG, WEBP or GIF images.' });
    const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(UPLOADS, name), buf);
    return json(res, 200, { url: '/uploads/' + name });
  }
  const om = p.match(/^\/api\/admin\/orders\/([a-f0-9]+)$/);
  if (om && m === 'PUT') {
    const o = store.orders.find((x) => x.id === om[1]);
    const b = await readJson(req);
    if (!o) return json(res, 404, { error: 'Not found.' });
    if (!['pending', 'paid', 'shipped', 'cancelled'].includes(b.status)) return json(res, 400, { error: 'Bad status.' });
    if (!setStatus(o, b.status)) return json(res, 400, { error: 'Cancelled orders cannot be changed.' });
    saveStore();
    return json(res, 200, o);
  }
  if (p === '/api/admin/password' && m === 'POST') {
    const b = await readJson(req);
    if (!checkPassword(b.current || '')) return json(res, 400, { error: 'Current password is wrong.' });
    if (typeof b.next !== 'string' || b.next.length < 10) return json(res, 400, { error: 'New password must be at least 10 characters.' });
    auth.salt = crypto.randomBytes(16).toString('hex');
    auth.hash = hashPw(b.next, auth.salt);
    auth.secret = crypto.randomBytes(32).toString('hex'); // signs out every session
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${SECURE_COOKIE ? '; Secure' : ''}` });
  }
  return json(res, 404, { error: 'Not found.' });
}

/* ---------- static + routing ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveFile(res, dir, rel, cache) {
  const file = path.join(dir, rel);
  if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  send(res, 200, fs.readFileSync(file), { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
}

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const p = decodeURIComponent(url.pathname);
      if (p.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      if (p === '/') return send(res, 200, renderHome(), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      if (p === '/cart') return send(res, 200, renderCartPage(), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      let rm;
      if ((rm = p.match(/^\/product\/([a-f0-9p]+)$/))) {
        const prod = store.products.find((x) => x.id === rm[1] && x.visible);
        return prod ? send(res, 200, renderProduct(prod), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }) : send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
      }
      if ((rm = p.match(/^\/order\/([a-f0-9]+)$/))) {
        const o = store.orders.find((x) => x.id === rm[1]);
        const t = url.searchParams.get('t') || '';
        const ok = o && t.length === o.token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(o.token));
        if (ok) await syncCardOrder(o);
        return ok ? send(res, 200, renderOrder(o), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }) : send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
      }
      if (p === '/admin') return serveFile(res, PUBLIC, 'admin.html', 'no-store');
      if (p.startsWith('/uploads/')) return serveFile(res, UPLOADS, p.slice(9), 'public, max-age=31536000, immutable');
      return serveFile(res, PUBLIC, p.slice(1), 'no-cache');
    } catch (e) {
      if (!res.headersSent) {
        const known = [400, 409, 413, 502].includes(e.code);
        json(res, known ? e.code : 500, { error: !known ? 'Server error.' : e.code === 413 ? 'Too large.' : e.message === 'bad json' ? 'Bad request.' : e.message });
      }
      if (!e.code) console.error(e);
    }
  })
  .listen(PORT, () => console.log(`Boutique running:  http://localhost:${PORT}   admin: http://localhost:${PORT}/admin`));
