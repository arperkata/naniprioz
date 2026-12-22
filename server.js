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
const HOST = process.env.HOST || ''; // set HOST=127.0.0.1 behind a reverse proxy so only the proxy can reach the app
const TRUST_CF = process.env.TRUST_CLOUDFLARE === '1'; // read the visitor IP from Cloudflare when it is in front
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_UPLOAD = 5 * 1024 * 1024;

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

/* ---------- storage ---------- */
const SECTION_IDS = ['hero', 'collections', 'bands', 'shop', 'why', 'how', 'story', 'instagram', 'visit'];
// where a newly added home section goes for shops that already exist: just before this one
const SECTION_BEFORE = { bands: 'shop', why: 'story', how: 'story', instagram: 'visit' };
const EMIRATES = ['Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah'];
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
    vatRate: '0', vatIncluded: true, vatNumber: '', tradeLicense: '', // set vatRate to 5 if you are VAT registered
    whatsapp: '', ga4: '', metaPixel: '', lowStock: '3',
    pickupEnabled: false, pickupNote: 'Collect from our store. We will message you when your order is ready.',
    shippingZones: EMIRATES.map((name) => ({ name, fee: '', freeOver: '' })), // blank fee = use the flat shipping fee
    ar: {}, // optional Arabic versions of the main texts
    priceBands: '20,50', // cut-offs for the "Shop by price" cards, in shop currency; blank = hide
    how: [
      { title: 'Browse and choose', text: 'Pick your favourite return gifts and decor and add them to your bag.', titleAr: 'تصفح واختر', textAr: 'اختر هدايا التوزيع والديكور المفضلة لديك وأضفها إلى الحقيبة.' },
      { title: 'Place your order', text: 'Check out online, or send your bag to us on WhatsApp to confirm details and bulk prices.', titleAr: 'أرسل طلبك', textAr: 'أكمل الطلب عبر الموقع، أو أرسل حقيبتك إلينا عبر واتساب لتأكيد التفاصيل وأسعار الجملة.' },
      { title: 'We deliver', text: 'We confirm your order and deliver across the UAE.', titleAr: 'نوصّل لك', textAr: 'نؤكد طلبك ونوصله إلى جميع أنحاء الإمارات.' },
    ],
    why: [
      { title: 'Curated range', text: 'Return gifts, favours and home decor for weddings, baby showers, house warmings and pooja.', titleAr: 'تشكيلة مختارة', textAr: 'هدايا توزيع وديكور للمنزل للأعراس والمواليد وحفلات الانتقال والبوجا.' },
      { title: 'Bulk-friendly prices', text: 'Buy more, pay less. Ask for a quote on large orders.', titleAr: 'أسعار مناسبة للكميات', textAr: 'كلما اشتريت أكثر دفعت أقل. اطلب عرض سعر للطلبات الكبيرة.' },
      { title: 'Custom combos', text: 'Mix and match gifts to suit your event and budget.', titleAr: 'تشكيلات حسب الطلب', textAr: 'اختر مجموعة هدايا تناسب مناسبتك وميزانيتك.' },
      { title: 'Packed for gifting', text: 'Orders are packed ready to hand to your guests.', titleAr: 'مغلفة للإهداء', textAr: 'تُجهّز الطلبات جاهزة لتقديمها لضيوفك.' },
      { title: 'UAE licensed store', text: 'A registered business you can trust.', titleAr: 'متجر مرخّص في الإمارات', textAr: 'نشاط تجاري مسجّل يمكنك الوثوق به.' },
      { title: 'Easy to reach', text: 'Message us on WhatsApp or Instagram with any question.', titleAr: 'سهل التواصل', textAr: 'راسلنا على واتساب أو إنستغرام لأي سؤال.' },
    ],
  },
  pages: {},
  coupons: [], enquiries: [], reviews: [],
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
store.settings = { ...structuredClone(DEFAULT_STORE.settings), ...store.settings };
for (const k of ['pages']) store[k] = store[k] || {};
for (const k of ['coupons', 'enquiries', 'reviews', 'trash']) store[k] = Array.isArray(store[k]) ? store[k] : [];
{ const have = new Set(store.settings.sections.map((x) => x.id)); // new home sections appear for existing shops too
  for (const id of SECTION_IDS) if (!have.has(id)) { const at = SECTION_BEFORE[id] ? store.settings.sections.findIndex((x) => x.id === SECTION_BEFORE[id]) : -1; store.settings.sections.splice(at < 0 ? store.settings.sections.length : at, 0, { id, visible: true }); } }
for (const p of store.products) { if (typeof p.stock !== 'number') p.stock = 10; p.images = Array.isArray(p.images) ? p.images : []; }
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
auth.users = Array.isArray(auth.users) ? auth.users : []; // staff accounts: [{name, salt, hash}]
function makeToken(user, role) {
  const p = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_MS, u: user || 'owner', r: role || 'owner' })).toString('base64url');
  return p + '.' + sign(p);
}
function tokenData(t) {
  if (!t || typeof t !== 'string') return null;
  const [p, sig] = t.split('.');
  if (!p || !sig) return null;
  const good = sign(p);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() ? d : null; } catch { return null; }
}
const validToken = (t) => !!tokenData(t);
const staffByName = (n) => auth.users.find((u) => u.name === String(n || '').trim().toLowerCase());
const checkStaffPw = (u, pw) => { const a = Buffer.from(hashPw(String(pw), u.salt), 'hex'); return crypto.timingSafeEqual(a, Buffer.from(u.hash, 'hex')); };
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const sessionOf = (req) => tokenData(cookies(req).sid);
const isAdmin = (req) => !!sessionOf(req);
const isOwner = (req) => { const d = sessionOf(req); return !!d && (d.r || 'owner') === 'owner'; };
const staffStillExists = (d) => d.r !== 'staff' || !!staffByName(d.u);

/* ---- optional two-step login (TOTP, works with Google Authenticator, Authy, 1Password) ---- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(buf) { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; }
function b32dec(str) { let bits = ''; for (const c of String(str).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function totpAt(secret, step) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(c).digest();
  const o = h[19] & 15;
  return String(((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1000000).padStart(6, '0');
}
function totpOk(secret, code) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return false;
  const now = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(totpAt(secret, now + d)), Buffer.from(c)));
}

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

function csp() {
  const s = store.settings;
  let img = "'self' data:", script = "'self'", conn = "'self'";
  if (s.ga4) { script += ' https://www.googletagmanager.com'; img += ' https://*.google-analytics.com https://*.googletagmanager.com'; conn += ' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com'; }
  if (s.metaPixel) { script += ' https://connect.facebook.net'; img += ' https://www.facebook.com'; conn += ' https://www.facebook.com https://connect.facebook.net'; }
  return `default-src 'self'; img-src ${img}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src ${script}; connect-src ${conn}; frame-ancestors 'none'; form-action 'self'`;
}
function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': csp(),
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
// bulk price ladder: tiers [{min, price}] -> cheaper unit price once the quantity reaches `min`
const tiersOf = (p) => (Array.isArray(p.tiers) ? p.tiers : []).map((t) => ({ min: Math.floor(Number(t.min)), cents: cents(t.price) })).filter((t) => t.min >= 2 && t.cents > 0).sort((a, b) => a.min - b.min);
const unitCents = (p, qty) => { let c = cents(p.price); for (const t of tiersOf(p)) if (qty >= t.min && t.cents < c) c = t.cents; return c; };
function findCoupon(code, subtotal) {
  const c = store.coupons.find((x) => x.active && x.code === String(code || '').trim().toUpperCase());
  if (!c) return null;
  if (c.maxUses && c.uses >= c.maxUses) return null;
  if (c.minCents && subtotal < c.minCents) return null;
  return c;
}
// One place that works out every money figure, used by the bag page preview and by real orders.
function quote(subtotal, opt = {}) {
  const s = store.settings;
  const c = opt.code ? findCoupon(opt.code, subtotal) : null;
  const discount = c ? Math.min(subtotal, c.type === 'percent' ? Math.round(subtotal * c.value / 100) : Math.round(c.value * 100)) : 0;
  const after = subtotal - discount;
  const pickup = opt.method === 'pickup' && s.pickupEnabled;
  let ship = 0;
  if (!pickup) {
    const z = s.shippingZones.find((x) => x.name === opt.region);
    const fee = z && z.fee !== '' ? cents(z.fee) : cents(s.shippingFlat);
    const free = z && z.freeOver !== '' ? cents(z.freeOver) : cents(s.freeOver);
    ship = free && after >= free ? 0 : fee;
  }
  const rate = Number(s.vatRate) || 0;
  const incl = s.vatIncluded !== false;
  let vat = 0, total = after + ship;
  if (rate > 0) { if (incl) vat = Math.round(total * rate / (100 + rate)); else { vat = Math.round(total * rate / 100); total += vat; } }
  return { subtotal, discount, shipping: ship, vat, total, code: c ? c.code : '', couponBad: !!opt.code && !c, vatRate: rate, vatIncluded: incl, pickup };
}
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
/* ---------- language (English / Arabic) ---------- */
let LANG = 'en';
const AR = {
  'Shop': 'تسوق', 'Categories': 'الفئات', 'Our story': 'قصتنا', 'Contact': 'اتصل بنا', 'Shop now': 'تسوق الآن', 'Order on Instagram': 'اطلب عبر انستغرام', 'Skip to content': 'انتقل إلى المحتوى',
  'UAE licensed store': 'متجر مرخّص في الإمارات', 'Trusted, registered business': 'نشاط تجاري مسجّل وموثوق', 'Delivery across the UAE': 'توصيل داخل الإمارات', 'Message us to arrange it': 'راسلنا لترتيب التوصيل',
  'Made for celebrations': 'مصمم للاحتفالات', 'Weddings, baby showers, pooja': 'الأعراس والمواليد والبوجا', 'Custom orders': 'طلبات خاصة', 'Ask us about bulk gifting': 'اسألنا عن الهدايا بالجملة',
  'Browse': 'تصفح', 'Shop by category': 'تسوق حسب الفئة', 'The collection': 'المجموعة', 'New arrivals': 'وصل حديثاً', 'All': 'الكل', 'Search products': 'ابحث عن المنتجات', 'Sort by': 'ترتيب حسب', 'Featured': 'مميزة',
  'Price: low to high': 'السعر: من الأقل إلى الأعلى', 'Price: high to low': 'السعر: من الأعلى إلى الأقل', 'Name A to Z': 'الاسم أ-ي', 'No products match. Try a different search or category.': 'لا توجد منتجات مطابقة. جرّب بحثاً أو فئة أخرى.',
  'New pieces arriving soon.': 'منتجات جديدة قريباً.', 'Sold out': 'نفدت الكمية', 'Add to bag': 'أضف إلى الحقيبة', 'Added': 'تمت الإضافة', 'Get in touch': 'تواصل معنا', 'Visit us': 'زورونا', 'Ready to order?': 'جاهز للطلب؟',
  'Tell us about your event and we will help you choose the perfect gifts and decor.': 'أخبرنا عن مناسبتك وسنساعدك في اختيار الهدايا والديكور المثالية.', 'Browse the shop': 'تصفح المتجر', 'Follow us': 'تابعنا',
  'Help': 'المساعدة', 'Privacy policy': 'سياسة الخصوصية', 'Terms & conditions': 'الشروط والأحكام', 'Returns & refunds': 'الإرجاع والاسترداد', 'Delivery information': 'معلومات التوصيل', 'Track your order': 'تتبع طلبك', 'Wishlist': 'المفضلة', 'Contact us': 'اتصل بنا',
  'Back to shop': 'العودة إلى المتجر', 'Reviews': 'التقييمات', 'No reviews yet. Be the first to share one.': 'لا توجد تقييمات بعد. كن أول من يكتب تقييماً.', 'Write a review': 'اكتب تقييماً', 'Your name': 'اسمك', 'Rating': 'التقييم', 'Your review': 'تقييمك', 'Send review': 'إرسال التقييم',
  'Thank you! Your review will appear once we have checked it.': 'شكراً لك! سيظهر تقييمك بعد مراجعته.', 'Order on WhatsApp': 'اطلب عبر واتساب', 'Need a bulk order? Ask us': 'تحتاج طلباً بالجملة؟ اسألنا', 'Buy more, pay less': 'اشترِ أكثر، ادفع أقل', 'Back': 'رجوع', 'Home': 'الرئيسية', 'Shop by price': 'تسوّق حسب السعر', 'Price picks': 'اختيارات حسب السعر', 'Under {p}': 'أقل من {p}', 'Above {p}': 'أكثر من {p}', 'How it works': 'كيف يعمل', 'Simple steps': 'خطوات بسيطة', 'Why choose us': 'لماذا نحن', 'Our promise': 'وعدنا', 'Trending': 'الأكثر رواجاً', 'from {p} in bulk': 'من {p} للكميات', 'Clear': 'مسح', 'Price': 'السعر', 'Order on WhatsApp instead': 'اطلب عبر واتساب بدلاً من ذلك', 'We confirm price, stock and delivery on WhatsApp. No online payment.': 'نؤكد السعر والتوفر والتوصيل عبر واتساب. بدون دفع إلكتروني.', 'Enter your name and phone first.': 'أدخل اسمك ورقم هاتفك أولاً.', 'Request a quote': 'اطلب عرض سعر', 'each': 'للقطعة', 'save': 'وفّر', 'Quantity needed': 'الكمية المطلوبة', 'Event date (optional)': 'تاريخ المناسبة (اختياري)', 'We will reply with a price and a delivery date.': 'سنرد عليك بالسعر وموعد التسليم.', 'Ordering a lot? Request a quote': 'طلب كبير؟ اطلب عرض سعر', 'Add {n} more to pay {p} each': 'أضف {n} قطعة لتدفع {p} للقطعة', 'You may also like': 'قد يعجبك أيضاً', 'Save to wishlist': 'أضف إلى المفضلة',
  'Your bag': 'حقيبة التسوق', 'Loading…': 'جارٍ التحميل…', 'Your bag is empty.': 'حقيبتك فارغة.', 'Remove': 'إزالة', 'Subtotal': 'المجموع الفرعي', 'Shipping': 'الشحن', 'Free': 'مجاناً', 'Total': 'الإجمالي', 'Discount': 'الخصم', 'VAT': 'ضريبة القيمة المضافة', 'included': 'مشمولة',
  'Delivery details': 'تفاصيل التوصيل', 'Full name': 'الاسم الكامل', 'Email': 'البريد الإلكتروني', 'Phone': 'الهاتف', 'Address': 'العنوان', 'Apartment, suite (optional)': 'الشقة أو الجناح (اختياري)', 'City': 'المدينة', 'Emirate': 'الإمارة', 'Choose your emirate': 'اختر الإمارة', 'Country': 'الدولة',
  'Postcode (optional)': 'الرمز البريدي (اختياري)', 'Delivery': 'توصيل', 'Pick up from store': 'استلام من المتجر', 'Payment': 'الدفع', 'Pay on delivery': 'الدفع عند الاستلام', 'Credit or debit card': 'بطاقة ائتمان أو خصم', 'Place order': 'إتمام الطلب', 'Placing order…': 'جارٍ إتمام الطلب…',
  'Discount code': 'رمز الخصم', 'Apply': 'تطبيق', 'Code not valid for this order.': 'الرمز غير صالح لهذا الطلب.', 'Continue shopping': 'متابعة التسوق', 'Order': 'الطلب', 'Payment received. Thank you!': 'تم استلام الدفع. شكراً لك!', 'This order was cancelled.': 'تم إلغاء هذا الطلب.', 'Your order is on its way.': 'طلبك في الطريق إليك.',
  'Order received. You will pay on delivery.': 'تم استلام الطلب. ستدفع عند الاستلام.', 'Waiting for payment confirmation. Refresh in a moment.': 'بانتظار تأكيد الدفع. حدّث الصفحة بعد قليل.', 'View invoice': 'عرض الفاتورة', 'Tracking': 'التتبع', 'Pickup': 'استلام',
  'Order number': 'رقم الطلب', 'Find my order': 'ابحث عن طلبي', 'Send message': 'إرسال الرسالة', 'Message': 'الرسالة', 'Thank you! We will reply soon.': 'شكراً لك! سنرد قريباً.', 'Saved items': 'العناصر المحفوظة', 'Nothing saved yet.': 'لا يوجد شيء محفوظ بعد.',
  'We use cookies to understand how the site is used. Accept?': 'نستخدم ملفات تعريف الارتباط لفهم استخدام الموقع. هل توافق؟', 'Accept': 'موافق', 'Decline': 'رفض', 'Only {n} left': 'متبقي {n} فقط', 'Chat on WhatsApp': 'تحدث عبر واتساب', 'Only {n} available': 'المتوفر {n} فقط', 'Less': 'أقل', 'More': 'أكثر', 'In your bag': 'في حقيبتك', 'Drag to rotate': 'اسحب للتدوير', 'Previous view': 'العرض السابق', 'Next view': 'العرض التالي', 'Only': 'فقط',
};
const t = (k) => (LANG === 'ar' && AR[k]) || k;
const tx = (k) => (LANG === 'ar' && store.settings.ar && store.settings.ar[k]) || store.settings[k];
const pn = (p) => (LANG === 'ar' && p.nameAr) || p.name;
const pd = (p) => (LANG === 'ar' && p.descAr) || p.description;
const absUrl = (u) => (/^https?:/.test(u) ? u : SITE_URL + u);
const stars = (n) => '\u2605'.repeat(n) + '\u2606'.repeat(5 - n);

/* ---------- policy pages (editable in Admin > Pages) ---------- */
const PAGE_DEFAULTS = {
  privacy: { title: 'Privacy policy', body: `# What we collect
When you order or contact us we collect your name, email, phone number and delivery address. We use them only to process and deliver your order, answer your questions and send order updates.

# Payments
Card payments are handled by our payment provider on their secure page. We never see or store your card number.

# Sharing
We share your details only with the courier who delivers your order and the payment provider. We do not sell your information.

# Cookies
This site stores your shopping bag in your browser. If analytics are switched on, we ask before using analytics cookies.

# Your choices
Write to us to see, correct or delete the details we hold about you.` },
  terms: { title: 'Terms & conditions', body: `# Orders
By placing an order you confirm that the details you give are correct. We may cancel an order if an item is unavailable or a price was shown wrongly, and we will refund any payment made.

# Prices
Prices are shown in the store currency. If we are VAT registered, VAT is shown on your order and invoice.

# Payment
You can pay by card online or pay on delivery where this is offered.

# Custom and bulk orders
Custom or bulk orders are confirmed in writing and may need advance payment.

# Contact
Questions about these terms: use the Contact page.` },
  returns: { title: 'Returns & refunds', body: `# Returns
If something arrives damaged or is not what you ordered, contact us within 48 hours of delivery with your order number and a photo. We will replace it or refund you.

# Not returnable
Personalised and custom-made items, perishable items and items used after delivery cannot be returned unless faulty.

# Refunds
Approved refunds go back to the original payment method. Card refunds can take several working days to appear.

# How to return
Contact us first so we can arrange collection or tell you where to send the item.` },
  delivery: { title: 'Delivery information', body: `# Where we deliver
We deliver across the UAE. The delivery fee depends on your emirate and is shown at checkout before you pay.

# How long it takes
Most orders are delivered within 2 to 5 working days. Custom and bulk orders take longer and we will confirm the date with you.

# Pickup
If pickup is offered at checkout you can collect from our store. We message you when your order is ready.

# Tracking
When your order is shipped we email you the courier and tracking number if there is one.` },
};
function md(src) { // tiny formatter: "# heading", "- list", blank line = new paragraph
  return String(src).split(/\n{2,}/).map((blk) => {
    const lines = blk.split('\n');
    if (lines.every((l) => /^- /.test(l))) return '<ul>' + lines.map((l) => `<li>${esc(l.slice(2))}</li>`).join('') + '</ul>';
    return lines.map((l) => (/^# /.test(l) ? `<h2>${esc(l.slice(2))}</h2>` : `<p>${esc(l)}</p>`)).join('');
  }).join('\n');
}
const pageOf = (k) => ({ ...PAGE_DEFAULTS[k], ...(store.pages[k] || {}) });
const reviewsFor = (id) => store.reviews.filter((r) => r.productId === id && r.approved);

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
    <div class="label">${esc(tx('heroLabel'))}</div>
    <h1>${goldLast(tx('heroTitle'))}</h1>
    <p class="hero-text">${esc(tx('heroText'))}</p>
    <div class="btns"><a class="btn gold" href="#shop">${t('Shop now')}</a>${ig ? `<a class="btn ghost" href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">${t('Order on Instagram')}</a>` : '<a class="btn ghost" href="#story">Our story</a>'}</div>
  </div>
  <div class="hero-img">${pic(s.heroImage, 'Hero photo')}</div>
</div></section>
${marquee(items)}
<section class="trust" aria-label="Why shop with us"><div class="wrap trust-in">
  <div><b>${t('UAE licensed store')}</b><span>${t('Trusted, registered business')}</span></div>
  <div><b>${t('Delivery across the UAE')}</b><span>${t('Message us to arrange it')}</span></div>
  <div><b>${t('Made for celebrations')}</b><span>${t('Weddings, baby showers, pooja')}</span></div>
  <div><b>${t('Custom orders')}</b><span>${t('Ask us about bulk gifting')}</span></div>
</div></section>`;
  }
  if (id === 'collections') {
    const counts = {};
    for (const p of items) counts[p.categoryId] = (counts[p.categoryId] || 0) + 1;
    const cats = store.categories.filter((c) => counts[c.id]);
    if (!cats.length) return '';
    return `<section id="collections" class="band"><div class="wrap"><div class="sec-head"><div class="label">${t('Browse')}</div><h2>${t('Shop by category')}</h2></div><div class="cards">${cats
      .map((c, i) => {
        const withImg = items.find((p) => p.categoryId === c.id && p.image);
        const bg = withImg ? ` has-img" style="background-image:linear-gradient(180deg,rgba(15,27,51,.08) 25%,rgba(15,27,51,.82)),url(${esc(withImg.image)})` : '';
        return `<a class="card t${i % 5}${bg}" href="#shop" data-filter="${esc(c.id)}"><span class="card-n">0${i + 1}</span><span class="serif">${esc(c.name)}</span><span class="small">${counts[c.id]} ${counts[c.id] === 1 ? 'item' : 'items'} &rarr;</span></a>`;
      })
      .join('')}</div></div></section>`;
  }
  if (id === 'bands') {
    const cuts = String(s.priceBands || '').split(',').map((v) => cents(v)).filter((c) => c > 0);
    if (!cuts.length) return '';
    const money = (c) => s.currency + String(Number((c / 100).toFixed(2)));
    const bands = [];
    cuts.forEach((c, i) => bands.push({ min: i ? cuts[i - 1] : 0, max: c, label: i ? `${money(cuts[i - 1])} &ndash; ${money(c)}` : t('Under {p}').replace('{p}', money(c)) }));
    bands.push({ min: cuts[cuts.length - 1], max: 0, label: t('Above {p}').replace('{p}', money(cuts[cuts.length - 1])) });
    for (const b of bands) b.n = items.filter((p) => { const c = cents(p.price); return c > 0 && c >= b.min && (!b.max || c < b.max); }).length;
    const live = bands.filter((b) => b.n);
    if (live.length < 2) return '';
    return `<section id="bands" class="band"><div class="wrap"><div class="sec-head"><div class="label">${t('Price picks')}</div><h2>${t('Shop by price')}</h2></div><div class="bands">${live.map((b) => `<a class="bandcard" href="#shop" data-band="${b.min}:${b.max || ''}" data-label="${esc(b.label.replace(/&ndash;/g, '-'))}"><span class="serif">${b.label}</span><span class="small">${b.n} ${b.n === 1 ? 'item' : 'items'} &rarr;</span></a>`).join('')}</div></div></section>`;
  }
  if (id === 'why' || id === 'how') {
    const list = (Array.isArray(s[id]) ? s[id] : []).map((x) => ({ title: (LANG === 'ar' && x.titleAr) || x.title, text: (LANG === 'ar' && x.textAr) || x.text })).filter((x) => x.title || x.text);
    if (!list.length) return '';
    if (id === 'how') return `<section id="how" class="band"><div class="wrap"><div class="sec-head"><div class="label">${t('Simple steps')}</div><h2>${t('How it works')}</h2></div><ol class="steps">${list.map((x, i) => `<li><span class="step-n">${i + 1}</span><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p></li>`).join('')}</ol></div></section>`;
    return `<section id="why" class="wrap pad"><div class="sec-head"><div class="label">${t('Our promise')}</div><h2>${t('Why choose us')}</h2></div><div class="whys">${list.map((x) => `<div class="why"><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p></div>`).join('')}</div></section>`;
  }
  if (id === 'shop') {
    const live = new Set(items.map((p) => p.categoryId));
    const cats = store.categories.filter((c) => live.has(c.id));
    const subsRows = cats
      .filter((c) => c.subs.some((x) => items.some((p) => p.subId === x.id)))
      .map((c) => `<div class="subs" data-for="${esc(c.id)}" hidden><button class="chip on" data-sub="" aria-pressed="true">All ${esc(c.name)}</button>${c.subs
        .filter((x) => items.some((p) => p.subId === x.id))
        .map((x) => `<button class="chip" data-sub="${esc(x.id)}" aria-pressed="false">${esc(x.name)}</button>`).join('')}</div>`).join('');
    return `<section id="shop" class="wrap pad"><div class="sec-head"><div class="label">${t('The collection')}</div><h2>${t('New arrivals')}</h2></div>
<div class="toolbar"><div class="tabs" role="group" aria-label="Categories">
<button class="tab on" data-filter="All" aria-pressed="true">${t('All')}</button>${items.some((p) => p.trending) ? `<button class="tab" data-filter="__trend" aria-pressed="false">${t('Trending')}</button>` : ''}${cats.map((c) => `<button class="tab" data-filter="${esc(c.id)}" aria-pressed="false">${esc(c.name)}</button>`).join('')}</div>
<div class="tools"><label class="srch"><span class="sr">${t('Search products')}</span><input id="q" type="search" placeholder="${t('Search products')}" autocomplete="off"></label>
<label class="sort"><span class="sr">Sort by</span><select id="sort"><option value="">${t('Featured')}</option><option value="low">${t('Price: low to high')}</option><option value="high">${t('Price: high to low')}</option><option value="name">${t('Name A to Z')}</option></select></label></div></div>
<div id="bandnote" class="bandnote" hidden><span></span> <button type="button" class="chip" data-band-clear>${t('Clear')}</button></div>
${subsRows}<div class="grid" id="grid">${items
      .map((p, i) => {
        const n = catNames(p);
        const price = cents(p.price);
        const badge = p.stock <= 0 ? `<span class="badge out">${t('Sold out')}</span>` : p.stock <= 5 ? `<span class="badge">${esc(t('Only {n} left').replace('{n}', p.stock))}</span>` : p.trending ? `<span class="badge trend">${t('Trending')}</span>` : '';
        const bulk = tiersOf(p).filter((x) => x.cents < price).sort((a, b) => a.cents - b.cents)[0];
        return `<article class="prod" data-stock="${p.stock}" data-cat="${esc(p.categoryId)}" data-sub="${esc(p.subId)}" data-id="${esc(p.id)}" data-name="${esc((p.name + ' ' + (p.nameAr || '')).toLowerCase())}" data-price="${price}" data-trend="${p.trending ? 1 : 0}" data-order="${i}"><a class="tile" href="/product/${esc(p.id)}" aria-label="${esc(pn(p))}">${pic(p.image, n.sub || n.cat || 'Photo')}${badge}</a><button class="wish" type="button" data-wish="${esc(p.id)}" aria-label="${t('Save to wishlist')}" aria-pressed="false">&#9825;</button>
<div class="pmeta"><div class="pcat">${esc(n.sub || n.cat)}</div><h3><a href="/product/${esc(p.id)}">${esc(pn(p))}</a></h3><div class="price">${price ? esc(s.currency) + fmt(price) : ''}</div>${bulk && price ? `<div class="from">${esc(t('from {p} in bulk').replace('{p}', s.currency + fmt(bulk.cents)))}</div>` : ''}</div>
${buyButton(p)}</article>`;
      })
      .join('') || `<p>${t('New pieces arriving soon.')}</p>`}</div><p id="none" class="muted" hidden>No products match. Try a different search or category.</p></section>`;
  }
  if (id === 'story') {
    return `<section id="story" class="story"><div class="wrap split"><div class="story-img">${pic(s.storyImage, 'Shop photo')}</div>
<div class="story-copy"><div class="label">${esc(tx('storyLabel'))}</div><h2>${esc(tx('storyTitle'))}</h2><p>${nl2br(tx('storyText'))}</p></div></div></section>`;
  }
  if (id === 'instagram') {
    const ig = igHandle(s);
    const pics = items.filter((p) => p.image).slice(0, 6);
    if (!ig || pics.length < 3) return '';
    return `<section id="instagram" class="band igband"><div class="wrap"><div class="sec-head"><div class="label">${t('Follow us')}</div><h2>@${esc(ig)}</h2></div><div class="igrid">${pics.map((p) => `<a href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener" aria-label="${esc(pn(p))} on Instagram"><img src="${esc(p.image)}" alt="${esc(pn(p))}" loading="lazy"></a>`).join('')}</div></div></section>`;
  }
  if (id === 'visit') {
    const ig = igHandle(s);
    return `<section id="visit" class="wrap pad split"><div class="visit-info"><div class="label">${t('Get in touch')}</div><h2>${t('Visit us')}</h2><p class="muted">${nl2br(tx('address'))}</p><p class="muted">${nl2br(tx('hours'))}</p>${
      s.email ? `<p><a class="ul" href="mailto:${esc(s.email)}">${esc(s.email)}</a></p>` : ''}</div>
<div class="cta"><h3>${t('Ready to order?')}</h3><p>${t('Tell us about your event and we will help you choose the perfect gifts and decor.')}</p>${
      ig ? `<a class="btn dark" href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">Message @${esc(ig)} on Instagram</a>` : `<a class="btn dark" href="#shop">${t('Browse the shop')}</a>`}</div></section>`;
  }
  return '';
}
const waLink = (text) => `https://wa.me/${store.settings.whatsapp}${text ? '?text=' + encodeURIComponent(text) : ''}`;
const ICON_WA = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-11.9 7L4 20l1.5-4A8 8 0 1 1 20 11.5z"/><path d="M9 8.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z"/></svg>';
function layout(body, title, opts = {}) {
  const s = store.settings;
  const ig = igHandle(s);
  const ar = LANG === 'ar';
  const cats = store.categories.filter((c) => store.products.some((p) => p.visible && p.categoryId === c.id));
  const desc = opts.desc || tx('heroText');
  const img = opts.image ? absUrl(opts.image) : s.logo ? absUrl(s.logo) : '';
  const ttl = title ? title + ' | ' + s.name : ((ar && s.ar && s.ar.seoTitle) || s.seoTitle || 'Premium return gifts & home decor in the UAE') + ' | ' + s.name;
  const canon = opts.path != null ? SITE_URL + opts.path : '';
  const analytics = !!(s.ga4 || s.metaPixel);
  const fonts = 'family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Jost:wght@300;400;500;600' + (ar ? '&family=Cairo:wght@400;600;700' : '');
  const pages = ['privacy', 'terms', 'returns', 'delivery'];
  return `<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(ttl)}</title>
<meta name="description" content="${esc(String(desc).slice(0, 300))}"><meta name="theme-color" content="#0F1B33"><link rel="icon" type="image/png" href="/favicon.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
${canon ? `<link rel="canonical" href="${esc(canon)}">` : ''}${opts.noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}
<meta property="og:site_name" content="${esc(s.name)}"><meta property="og:title" content="${esc(ttl)}"><meta property="og:description" content="${esc(String(desc).slice(0, 300))}"><meta property="og:type" content="${opts.ogType || 'website'}">${canon ? `<meta property="og:url" content="${esc(canon)}">` : ''}${img ? `<meta property="og:image" content="${esc(img)}"><meta name="twitter:card" content="summary_large_image">` : ''}
${opts.ld ? `<script type="application/ld+json">${JSON.stringify(opts.ld).replace(/</g, '\\u003c')}</script>` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?${fonts}&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/site.css"></head><body style="--accent:${esc(s.accent)}"${opts.clearCart ? ' data-clear-cart="1"' : ''}${analytics ? ' data-analytics="1"' : ''}${ar ? ' data-lang="ar"' : ''}>
<a class="skip" href="#main">${t('Skip to content')}</a>
${tx('announcement') ? `<div class="announce">${esc(tx('announcement'))}</div>` : ''}
<header class="top"><div class="wrap top-in">
<a class="logo${s.logo ? ' has-logo' : ''}" href="/" aria-label="${esc(s.name)}">${s.logo ? `<img class="logo-img" src="${esc(s.logo)}" alt="">` : ''}<span class="wm">${esc(s.name)}</span></a>
<nav id="nav" class="nav" aria-label="Main"><a href="/#shop">${t('Shop')}</a><a href="/#collections">${t('Categories')}</a><a href="/#story">${t('Our story')}</a><a href="/contact">${t('Contact')}</a></nav>
<div class="top-act"><button class="lang" id="langbtn" type="button" data-lang="${ar ? 'en' : 'ar'}">${ar ? 'English' : '\u0639\u0631\u0628\u064a'}</button><a class="wl" href="/wishlist" aria-label="${t('Wishlist')}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg><span class="bag-n" id="wln" hidden>0</span></a><a class="bag" href="/cart" aria-label="${t('Your bag')}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg><span class="bag-n" id="bagn">0</span></a>
<button class="burger" id="burger" aria-label="Menu" aria-expanded="false" aria-controls="nav"><span></span><span></span><span></span></button></div>
</div></header>
${title ? `<div class="pagebar noprint"><div class="wrap"><a class="pb-btn pb-back" href="/" data-back aria-label="${t('Back')}" title="${t('Back')}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a><a class="pb-btn pb-home" href="/" aria-label="${t('Home')}" title="${t('Home')}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/></svg></a></div></div>` : ''}
<main id="main">${body}</main>
<footer class="foot"><div class="wrap foot-in">
<div class="foot-brand">${s.logo ? `<img class="foot-logo" src="${esc(s.logo)}" alt="">` : ''}<div class="foot-name">${esc(s.name)}</div><p>${esc(tx('heroText'))}</p>${s.tradeLicense ? `<p class="small">${esc(s.tradeLicense)}</p>` : ''}${s.vatNumber ? `<p class="small">TRN: ${esc(s.vatNumber)}</p>` : ''}</div>
<div><h4>${t('Shop')}</h4>${cats.map((c) => `<a href="/#shop" data-filter="${esc(c.id)}">${esc(c.name)}</a>`).join('') || `<a href="/#shop">${t('Shop')}</a>`}</div>
<div><h4>${t('Help')}</h4>${pages.map((k) => `<a href="/page/${k}">${esc(t(PAGE_DEFAULTS[k].title))}</a>`).join('')}<a href="/track">${t('Track your order')}</a><a href="/contact">${t('Contact us')}</a></div>
<div><h4>${t('Contact')}</h4>${ig ? `<a href="https://instagram.com/${esc(ig)}" target="_blank" rel="noopener">Instagram @${esc(ig)}</a>` : ''}${s.whatsapp ? `<a href="${waLink('')}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${s.email ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : ''}<span>${nl2br(tx('address'))}</span></div>
</div><div class="wrap foot-bot"><span>&copy; ${new Date().getFullYear()} ${esc(s.name)}</span><a href="/admin">Admin</a></div></footer>
${s.whatsapp ? `<a class="wa" href="${waLink(opts.waText || 'Hello ' + s.name + ', I have a question.')}" target="_blank" rel="noopener" aria-label="${t('Chat on WhatsApp')}">${ICON_WA}</a>` : ''}
${analytics ? `<div class="consent" id="consent" role="dialog" aria-label="Cookies" hidden><span>${t('We use cookies to understand how the site is used. Accept?')}</span><button type="button" class="btn sm gold" data-consent="yes">${t('Accept')}</button><button type="button" class="btn sm ghost" data-consent="no">${t('Decline')}</button></div>` : ''}
${ar ? '<script src="/i18n.js"></script>' : ''}<script src="/site.js"></script><script src="/bloom.js" defer></script>${opts.script ? `<script src="${opts.script}"></script>` : ''}</body></html>`;
}
function renderHome() {
  const s = store.settings;
  return layout(s.sections.filter((x) => x.visible).map((x) => renderSection(x.id, s)).join('\n'), '', {
    path: '/', ld: { '@context': 'https://schema.org', '@type': 'Store', name: s.name, url: SITE_URL, image: s.logo ? absUrl(s.logo) : undefined, description: s.heroText, address: s.address, email: s.email || undefined, sameAs: igHandle(s) ? ['https://instagram.com/' + igHandle(s)] : undefined },
  });
}
const buyButton = (p) => (p.stock > 0 && cents(p.price) ? `<button class="btn add">${t('Add to bag')}</button>` : `<button class="btn add" disabled>${t('Sold out')}</button>`);
const priceStr = (c) => store.settings.currency + fmt(c);
function ladderHtml(p) {
  const tr = tiersOf(p), base = cents(p.price);
  if (!tr.length || !base) return '';
  const cur = esc(store.settings.currency);
  const rows = [{ min: 1, cents: base }].concat(tr.filter((x) => x.cents < base)).map((x, i, a) => `<tr><td>${x.min}${i < a.length - 1 ? '&ndash;' + (a[i + 1].min - 1) : '+'}</td><td>${cur}${fmt(x.cents)} ${esc(t('each'))}${x.cents < base ? ` <span class="save">${esc(t('save'))} ${Math.round((1 - x.cents / base) * 100)}%</span>` : ''}</td></tr>`).join('');
  return `<div class="ladder"><b>${esc(t('Buy more, pay less'))}</b><table>${rows}</table></div>`;
}
function renderProduct(p) {
  const s = store.settings;
  const n = catNames(p);
  const imgs = [p.image, ...(p.images || [])].filter(Boolean);
  const revs = reviewsFor(p.id);
  const avg = revs.length ? revs.reduce((a, r) => a + r.rating, 0) / revs.length : 0;
  const rel = store.products.filter((x) => x.visible && x.id !== p.id && x.categoryId === p.categoryId && p.categoryId).slice(0, 4);
  const price = cents(p.price);
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.description || undefined, image: imgs.map(absUrl), offers: price ? { '@type': 'Offer', priceCurrency: String(s.currencyCode).toUpperCase(), price: fmt(price), availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: SITE_URL + '/product/' + p.id } : undefined, aggregateRating: revs.length ? { '@type': 'AggregateRating', ratingValue: avg.toFixed(1), reviewCount: revs.length } : undefined };
  const gallery = `<div class="pdp-img">${imgs.length ? `<img id="pmain" src="${esc(imgs[0])}" alt="${esc(p.name)}">` : pic('', n.sub || n.cat || 'Photo')}${imgs.length > 1 ? `<div class="thumbs">${imgs.map((u, i) => `<button type="button" class="thumb${i ? '' : ' on'}" data-src="${esc(u)}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt=""></button>`).join('')}</div>` : ''}</div>`;
  const body = `<section class="wrap pad pdp">${gallery}
<div class="pinfo" data-id="${esc(p.id)}" data-stock="${p.stock}"><div class="label">${esc([n.cat, n.sub].filter(Boolean).join(' / '))}</div><h1>${esc(pn(p))}</h1>
${revs.length ? `<p class="rating"><span aria-hidden="true">${stars(Math.round(avg))}</span> ${avg.toFixed(1)} (${revs.length})</p>` : ''}
<p class="price big">${price ? esc(priceStr(price)) : ''}</p>${pd(p) ? `<p class="muted">${nl2br(pd(p))}</p>` : ''}
${ladderHtml(p)}${p.stock > 0 && p.stock <= 5 ? `<p class="stock">${esc(t('Only {n} left').replace('{n}', p.stock))}</p>` : ''}<div class="pbtns">${buyButton(p)}<button class="btn ghost wish-b" type="button" data-wish="${esc(p.id)}" aria-pressed="false">&#9825; ${t('Save to wishlist')}</button><a class="btn ghost wish-b" href="/contact?quote=1&product=${encodeURIComponent(p.name)}">${t('Request a quote')}</a></div>
<p class="alt-order">${s.whatsapp ? `<a class="ul" href="${waLink(`Hi, I'd like to order: ${p.name} ${SITE_URL}/product/${p.id}`)}" target="_blank" rel="noopener">${t('Order on WhatsApp')}</a> ` : ''}${t('Need a bulk order? Ask us')}</p>
<p><a class="ul" href="/#shop">&larr; ${t('Back to shop')}</a></p></div></section>
<section class="wrap pad revs"><h2 class="h2">${t('Reviews')}</h2>${revs.length ? revs.map((r) => `<div class="rev"><b>${esc(r.name)}</b> <span aria-label="${r.rating} of 5">${stars(r.rating)}</span><p>${esc(r.text)}</p></div>`).join('') : `<p class="muted">${t('No reviews yet. Be the first to share one.')}</p>`}
<form class="revform" id="revform" data-product="${esc(p.id)}"><h3>${t('Write a review')}</h3><div class="two"><label class="fld">${t('Your name')}<input name="name" maxlength="60" required></label><label class="fld">${t('Rating')}<select name="rating"><option value="5">5 &#9733;</option><option value="4">4 &#9733;</option><option value="3">3 &#9733;</option><option value="2">2 &#9733;</option><option value="1">1 &#9733;</option></select></label></div><label class="fld">${t('Your review')}<textarea name="text" maxlength="800" rows="3" required></textarea></label><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="btn dark" type="submit">${t('Send review')}</button><p class="note" role="status"></p></form></section>
${rel.length ? `<section class="wrap pad"><h2 class="h2">${t('You may also like')}</h2><div class="grid rel">${rel.map((x) => `<article class="prod"><a class="tile" href="/product/${esc(x.id)}" aria-label="${esc(pn(x))}">${pic(x.image, catNames(x).sub || catNames(x).cat || 'Photo')}</a><div class="pmeta"><h3><a href="/product/${esc(x.id)}">${esc(pn(x))}</a></h3><div class="price">${cents(x.price) ? esc(priceStr(cents(x.price))) : ''}</div></div></article>`).join('')}</div></section>` : ''}`;
  return layout(body, pn(p), { path: '/product/' + p.id, desc: p.description || `${p.name} from ${s.name}`, image: imgs[0], ogType: 'product', ld, waText: `Hi, I have a question about ${p.name}` });
}
function renderCartPage() {
  return layout(`<section class="wrap pad"><h1 class="h2">${t('Your bag')}</h1><div id="cartapp" aria-live="polite">${t('Loading…')}</div></section>`, t('Your bag'), { script: '/cart.js', noindex: true });
}
function orderTotals(o, s) {
  const c = s.currency;
  return `<tr><td>${t('Subtotal')}</td><td class="r">${esc(c)}${fmt(o.subtotalCents)}</td></tr>${o.discountCents ? `<tr><td>${t('Discount')} (${esc(o.coupon)})</td><td class="r">-${esc(c)}${fmt(o.discountCents)}</td></tr>` : ''}<tr><td>${t('Shipping')}</td><td class="r">${o.method === 'pickup' ? t('Pickup') : esc(c) + fmt(o.shippingCents)}</td></tr>${o.vatCents ? `<tr><td>${t('VAT')} ${o.vatRate}%${o.vatIncluded ? ' (' + t('included') + ')' : ''}</td><td class="r">${esc(c)}${fmt(o.vatCents)}</td></tr>` : ''}<tr class="tot"><td>${t('Total')}</td><td class="r">${esc(c)}${fmt(o.totalCents)}</td></tr>`;
}
function renderOrder(o) {
  const s = store.settings;
  const lines = o.items.map((i) => `<tr><td>${esc(i.name)} &times; ${i.qty}</td><td class="r">${esc(s.currency)}${fmt(i.cents * i.qty)}</td></tr>`).join('');
  const msg = o.status === 'paid' ? 'Payment received. Thank you!' : o.status === 'cancelled' ? 'This order was cancelled.' : o.status === 'shipped' ? 'Your order is on its way.' : o.payment === 'cod' ? 'Order received. You will pay on delivery.' : 'Waiting for payment confirmation. Refresh in a moment.';
  const tr = o.tracking && o.tracking.number ? `<p class="muted"><b>${t('Tracking')}:</b> ${esc(o.tracking.courier || '')} ${o.tracking.url ? `<a class="ul" href="${esc(o.tracking.url)}" target="_blank" rel="noopener">${esc(o.tracking.number)}</a>` : esc(o.tracking.number)}</p>` : '';
  return layout(`<section class="wrap pad"><h1 class="h2">${t('Order')} ${esc(o.number)}</h1><p class="lead">${esc(t(msg))}</p>
<table class="sum"><tbody>${lines}${orderTotals(o, s)}</tbody></table>${tr}
<p class="muted">${o.method === 'pickup' ? esc(t('Pickup') + ': ' + (s.pickupNote || '')) : 'Shipping to: ' + esc(o.customer.name) + ', ' + esc(o.customer.address1) + ', ' + esc(o.customer.city) + ' ' + esc(o.customer.region || '') + ', ' + esc(o.customer.country)}<br>Email: ${esc(o.customer.email)}</p>
<p><a class="btn dark" href="/">${t('Continue shopping')}</a> <a class="btn ghost" href="/order/${esc(o.id)}/invoice?t=${esc(o.token)}">${t('View invoice')}</a></p></section>`, t('Order') + ' ' + o.number, { clearCart: o.status !== 'cancelled', noindex: true });
}
function renderInvoice(o, slip) {
  const s = store.settings;
  const taxInv = Number(s.vatRate) > 0 && s.vatNumber;
  const rows = slip
    ? o.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${i.qty}</td></tr>`).join('')
    : o.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${i.qty}</td><td class="r">${esc(s.currency)}${fmt(i.cents)}</td><td class="r">${esc(s.currency)}${fmt(i.cents * i.qty)}</td></tr>`).join('');
  const c = o.customer;
  const body = `<section class="wrap pad invoice"><div class="inv-head"><div><h1 class="h2">${slip ? 'Packing slip' : taxInv ? 'Tax invoice' : 'Invoice'}</h1><p><b>${esc(s.name)}</b><br>${nl2br(s.address)}${s.email ? '<br>' + esc(s.email) : ''}${s.vatNumber ? '<br>TRN: ' + esc(s.vatNumber) : ''}${s.tradeLicense ? '<br>' + esc(s.tradeLicense) : ''}</p></div>
<div class="r"><p><b>${esc(o.number)}</b><br>${new Date(o.created).toLocaleDateString('en-GB')}<br>${o.payment === 'card' ? 'Card' : 'Pay on delivery'} &middot; ${esc(o.status)}</p></div></div>
<p><b>${slip ? 'Ship to' : 'Bill to'}</b><br>${esc(c.name)}<br>${o.method === 'pickup' ? 'Store pickup' : [c.address1, c.address2, c.city, c.region, c.postcode, c.country].filter(Boolean).map(esc).join(', ')}<br>${esc(c.email)}${c.phone ? '<br>' + esc(c.phone) : ''}</p>
<table class="sum inv"><thead><tr><th>Item</th><th class="r">Qty</th>${slip ? '' : '<th class="r">Price</th><th class="r">Amount</th>'}</tr></thead><tbody>${rows}</tbody></table>
${slip ? (o.tracking && o.tracking.number ? `<p>Courier: ${esc(o.tracking.courier || '')} ${esc(o.tracking.number)}</p>` : '') : `<table class="sum"><tbody>${orderTotals(o, s)}</tbody></table>`}
<p class="noprint"><button class="btn dark" type="button" data-print>Print</button> <a class="btn ghost" href="/admin" data-back>Back</a></p></section>`;
  return layout(body, (slip ? 'Packing slip ' : 'Invoice ') + o.number, { noindex: true });
}
function renderPage(key) {
  const pg = pageOf(key);
  return layout(`<section class="wrap pad prose"><h1 class="h2">${esc(t(pg.title))}</h1>${md(pg.body)}</section>`, t(pg.title), { path: '/page/' + key, desc: String(pg.body).replace(/[#\n]+/g, ' ').slice(0, 200) });
}
function renderContact(product, quote) {
  const s = store.settings;
  return layout(`<section class="wrap pad split"><div class="visit-info"><div class="label">${t('Get in touch')}</div><h1 class="h2">${t('Contact us')}</h1><p class="muted">${nl2br(tx('address'))}</p><p class="muted">${nl2br(tx('hours'))}</p>${s.email ? `<p><a class="ul" href="mailto:${esc(s.email)}">${esc(s.email)}</a></p>` : ''}${s.whatsapp ? `<p><a class="ul" href="${waLink('')}" target="_blank" rel="noopener">WhatsApp</a></p>` : ''}</div>
<form class="enq card-box" id="enqform"><h2>${t(quote ? 'Request a quote' : 'Custom orders')}</h2><p class="muted">${t(quote ? 'We will reply with a price and a delivery date.' : 'Ask us about bulk gifting')}</p><div class="two"><label class="fld">${t('Your name')}<input name="name" maxlength="100" required></label><label class="fld">${t('Email')}<input name="email" type="email" maxlength="120"></label></div>
<label class="fld">${t('Phone')}<input name="phone" type="tel" maxlength="30"></label><input type="hidden" name="product" value="${esc(product || '')}"><input type="hidden" name="quote" value="${quote ? '1' : ''}">${product ? `<p class="muted">&#10003; ${esc(product)}</p>` : ''}${quote ? `<div class="two"><label class="fld">${t('Quantity needed')}<input name="qty" inputmode="numeric" maxlength="8" required></label><label class="fld">${t('Event date (optional)')}<input name="date" type="date"></label></div>` : ''}<label class="fld">${t('Message')}<textarea name="message" rows="4" maxlength="1500" required></textarea></label><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="btn dark" type="submit">${t('Send message')}</button><p class="note" role="status"></p></form></section>`, t(quote ? 'Request a quote' : 'Contact us'), { path: '/contact' });
}
function renderTrack() {
  return layout(`<section class="wrap pad prose"><h1 class="h2">${t('Track your order')}</h1><form class="enq" id="trackform"><label class="fld">${t('Order number')}<input name="number" placeholder="A1001" required></label><label class="fld">${t('Email')}<input name="email" type="email" required></label><button class="btn dark" type="submit">${t('Find my order')}</button><p class="note" role="alert"></p></form></section>`, t('Track your order'), { path: '/track' });
}
function renderWishlist() {
  return layout(`<section class="wrap pad"><h1 class="h2">${t('Saved items')}</h1><div id="wishapp"><p class="muted">${t('Loading…')}</p></div></section>`, t('Wishlist'), { script: '/wishlist.js', noindex: true });
}
function sitemapXml() {
  const urls = ['/', '/contact', '/track', ...Object.keys(PAGE_DEFAULTS).map((k) => '/page/' + k), ...store.products.filter((p) => p.visible).map((p) => '/product/' + p.id)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${esc(SITE_URL + u)}</loc></url>`).join('\n')}\n</urlset>\n`;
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
function lowStockCheck() { // one email when a product first drops to the alert level
  const limit = Number(store.settings.lowStock);
  if (!limit || !EMAIL_RE.test(store.settings.notifyEmail || '')) return;
  const low = [];
  for (const p of store.products) {
    if (p.stock <= limit) { if (!p.lowAlerted) { p.lowAlerted = true; low.push(p); } } else if (p.lowAlerted) delete p.lowAlerted;
  }
  if (!low.length) return;
  saveStore();
  sendMail({ to: store.settings.notifyEmail, subject: 'Low stock: ' + low.map((p) => p.name).join(', ').slice(0, 80), text: low.map((p) => `${p.name}: ${p.stock} left`).join('\n') + `\n\nUpdate stock: ${SITE_URL}/admin\n` });
}
function shippedMail(order) {
  const st = store.settings;
  if (!st.emailCustomer || !EMAIL_RE.test(order.customer.email)) return;
  const t = order.tracking && order.tracking.number ? `\nCourier: ${order.tracking.courier || '-'}\nTracking number: ${order.tracking.number}${order.tracking.url ? '\nTrack it: ' + order.tracking.url : ''}\n` : '';
  sendMail({ to: order.customer.email, subject: `Your order ${order.number} is on its way`, text: `Hi ${order.customer.name},\n\nGood news, your order ${order.number} has been shipped.\n${t}\nView your order: ${SITE_URL}/order/${order.id}?t=${order.token}\n\n${st.name}\n` });
}
function notifyOrder(order) {
  const st = store.settings;
  const money = (c) => st.currency + fmt(c);
  const lines = order.items.map((i) => `  ${i.qty} x ${i.name}  (${money(i.cents)} each)`).join('\n');
  const c = order.customer;
  const addr = [c.address1, c.address2, c.city, c.region, c.postcode, c.country].filter(Boolean).join(', ');
  const totals = `Subtotal: ${money(order.subtotalCents)}${order.discountCents ? `\nDiscount (${order.coupon}): -${money(order.discountCents)}` : ''}\nShipping: ${order.method === 'pickup' ? 'Pickup' : money(order.shippingCents)}${order.vatCents ? `\nVAT ${order.vatRate}%${order.vatIncluded ? ' (included)' : ''}: ${money(order.vatCents)}` : ''}\nTotal:    ${money(order.totalCents)}`;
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
  if (status === 'cancelled') { restock(order); const c = order.coupon && store.coupons.find((x) => x.code === order.coupon); if (c && c.uses > 0) c.uses--; }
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
    items.push({ id: p.id, name: p.name, cents: unitCents(p, qty), qty });
  }
  if (!items.length) throw Object.assign(new Error('Your bag is empty.'), { code: 400 });
  const c = body.customer || {};
  const customer = {
    name: str(c.name, 100).trim(), email: str(c.email, 120).trim(), phone: str(c.phone, 30).trim(),
    address1: str(c.address1, 150).trim(), address2: str(c.address2, 150).trim(), city: str(c.city, 80).trim(),
    region: str(c.region, 80).trim(), postcode: str(c.postcode, 20).trim(), country: str(c.country, COUNTRY_MAX).trim(),
  };
  const pickup = body.method === 'pickup' && store.settings.pickupEnabled;
  if (pickup) { customer.address1 = customer.address1 || 'Store pickup'; customer.city = customer.city || '-'; customer.country = customer.country || '-'; }
  if (!customer.name || !customer.address1 || !customer.city || !customer.country) throw Object.assign(new Error('Please complete your delivery details.'), { code: 400 });
  if (customer.phone.replace(/\D/g, '').length < 7) throw Object.assign(new Error('Please enter a phone number we can reach you on.'), { code: 400 });
  if (!pickup && store.settings.shippingZones.length && !store.settings.shippingZones.some((z) => z.name === customer.region)) throw Object.assign(new Error('Please choose your emirate.'), { code: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email)) throw Object.assign(new Error('Enter a valid email address.'), { code: 400 });
  const subtotal = items.reduce((t, i) => t + i.cents * i.qty, 0);
  const q = quote(subtotal, { code: body.coupon, region: customer.region, method: pickup ? 'pickup' : 'delivery' });
  if (body.coupon && q.couponBad) throw Object.assign(new Error('That discount code is not valid for this order.'), { code: 400 });
  return { items, customer, method: pickup ? 'pickup' : 'delivery', subtotalCents: subtotal, discountCents: q.discount, coupon: q.code, shippingCents: q.shipping, vatCents: q.vat, vatRate: q.vatRate, vatIncluded: q.vatIncluded, totalCents: q.total };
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
  for (const o of store.orders) {
    if (o.status !== 'pending' || o.payment !== 'card') continue;
    const age = Date.now() - Date.parse(o.created);
    if (age > 60 * 60 * 1000) { setStatus(o, 'cancelled'); changed = true; }
    else if (age > 25 * 60 * 1000 && !o.reminded && store.settings.emailCustomer && EMAIL_RE.test(o.customer.email)) {
      o.reminded = true; changed = true;
      sendMail({ to: o.customer.email, subject: `Your ${store.settings.name} order is waiting`, text: `Hi ${o.customer.name},\n\nYou started order ${o.number} but have not completed payment. We are holding your items for a little while longer.\n\nFinish here: ${SITE_URL}/cart\n\n${store.settings.name}\n` });
    }
  }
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
  const text = { name: 80, currency: 4, announcement: 200, heroLabel: 80, heroTitle: 160, heroText: 400, storyLabel: 80, storyTitle: 160, storyText: 2000, address: 300, hours: 400, email: 120, currencyCode: 3, instagram: 40, seoTitle: 70 };
  for (const [k, max] of Object.entries(text)) if (k in inp) s[k] = str(inp[k], max);
  for (const k of ['shippingFlat', 'freeOver']) if (k in inp) s[k] = inp[k] === '' ? '' : fmt(cents(inp[k]));
  if ('currencyCode' in inp) s.currencyCode = str(inp.currencyCode, 3).toLowerCase().replace(/[^a-z]/g, '') || 'usd';
  if ('notifyEmail' in inp) s.notifyEmail = EMAIL_RE.test(String(inp.notifyEmail).trim()) ? String(inp.notifyEmail).trim().slice(0, 120) : '';
  if ('emailCustomer' in inp) s.emailCustomer = inp.emailCustomer === true;
  if ('accent' in inp && /^#[0-9a-fA-F]{6}$/.test(inp.accent)) s.accent = inp.accent;
  if ('heroLayout' in inp && ['image-right', 'image-left', 'centered'].includes(inp.heroLayout)) s.heroLayout = inp.heroLayout;
  if ('vatRate' in inp) { const v = Number(inp.vatRate); s.vatRate = Number.isFinite(v) && v >= 0 && v <= 30 ? String(v) : '0'; }
  if ('vatIncluded' in inp) s.vatIncluded = inp.vatIncluded !== false;
  for (const [k, n] of [['vatNumber', 40], ['tradeLicense', 60], ['pickupNote', 200]]) if (k in inp) s[k] = str(inp[k], n);
  if ('whatsapp' in inp) s.whatsapp = String(inp.whatsapp || '').replace(/\D/g, '').slice(0, 15);
  if ('ga4' in inp) s.ga4 = /^G-[A-Z0-9]{4,14}$/.test(String(inp.ga4).trim()) ? String(inp.ga4).trim() : '';
  if ('metaPixel' in inp) s.metaPixel = /^\d{5,20}$/.test(String(inp.metaPixel).trim()) ? String(inp.metaPixel).trim() : '';
  if ('lowStock' in inp) s.lowStock = String(Math.max(0, Math.min(1000, Math.floor(Number(inp.lowStock)) || 0)));
  if ('pickupEnabled' in inp) s.pickupEnabled = inp.pickupEnabled === true;
  if (Array.isArray(inp.shippingZones)) s.shippingZones = inp.shippingZones.slice(0, 30).map((z) => ({ name: str(z && z.name, 40).trim(), fee: z && z.fee !== '' && z.fee != null ? fmt(cents(z.fee)) : '', freeOver: z && z.freeOver !== '' && z.freeOver != null ? fmt(cents(z.freeOver)) : '' })).filter((z) => z.name);
  if (inp.ar && typeof inp.ar === 'object') { s.ar = {}; for (const k of ['announcement', 'heroLabel', 'heroTitle', 'heroText', 'storyLabel', 'storyTitle', 'storyText', 'address', 'hours', 'seoTitle']) if (typeof inp.ar[k] === 'string' && inp.ar[k].trim()) s.ar[k] = str(inp.ar[k], k === 'storyText' ? 2000 : 400); }
  if ('priceBands' in inp) s.priceBands = String(inp.priceBands || '').split(/[\s,;]+/).map((v) => cents(v)).filter((c) => c > 0).filter((c, i, a) => a.indexOf(c) === i).sort((a, b) => a - b).slice(0, 4).map((c) => String(c / 100)).join(',');
  for (const [k, n] of [['how', 3], ['why', 6]]) if (Array.isArray(inp[k])) s[k] = inp[k].slice(0, n).map((x) => ({ title: str(x && x.title, 60).trim(), text: str(x && x.text, 220).trim(), titleAr: str(x && x.titleAr, 60).trim(), textAr: str(x && x.textAr, 220).trim() })).filter((x) => x.title || x.text);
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
    nameAr: str(inp.nameAr, 120).trim(), descAr: str(inp.descAr, 500),
    image: cleanImg(inp.image),
    images: (Array.isArray(inp.images) ? inp.images : []).map(cleanImg).filter(Boolean).slice(0, 5),
    tiers: (Array.isArray(inp.tiers) ? inp.tiers : []).map((t) => ({ min: Math.floor(Number(t && t.min)), price: cents(t && t.price) ? fmt(cents(t.price)) : '' })).filter((t) => t.min >= 2 && t.min <= 100000 && t.price).filter((t, i, a) => a.findIndex((u) => u.min === t.min) === i).sort((a, b) => a.min - b.min).slice(0, 5),
    trending: inp.trending === true,
    lowAlerted: base.lowAlerted,
    visible: inp.visible !== false,
  };
}

async function api(req, res, url) {
  const peer = req.socket.remoteAddress || '?';
  // Behind Caddy every request comes from 127.0.0.1, so use the forwarded address for login and checkout limits.
  const ip = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(peer)
    ? String((TRUST_CF && req.headers['cf-connecting-ip']) || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || peer).slice(0, 64)
    : peer;
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/subscribe' && m === 'POST') { // basic form target; stores nothing yet
    await readBody(req, 4096);
    return send(res, 303, '', { Location: '/#visit' });
  }
  if (p === '/api/login' && m === 'POST') {
    if (tooManyFails(ip)) return json(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const b = await readJson(req);
    const uname = String(b.username || '').trim().toLowerCase();
    const staff = uname && uname !== 'owner' ? staffByName(uname) : null;
    const good = typeof b.password === 'string' && (uname && uname !== 'owner' ? !!staff && checkStaffPw(staff, b.password) : checkPassword(b.password));
    if (good && !staff && auth.totp && auth.totp.on) {
      if (!b.code) return json(res, 401, { need2fa: true, error: 'Enter the 6-digit code from your authenticator app.' });
      if (!totpOk(auth.totp.secret, b.code)) { noteFail(ip); return json(res, 401, { need2fa: true, error: 'That code is not right. Try the newest one.' }); }
    }
    if (good) {
      fails.delete(ip);
      return json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${staff ? makeToken(staff.name, 'staff') : makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${SECURE_COOKIE ? '; Secure' : ''}` });
    }
    noteFail(ip);
    return json(res, 401, { error: 'Wrong password.' });
  }
  if (p === '/api/products' && m === 'GET') {
    const st = store.settings;
    return json(res, 200, {
      whatsapp: st.whatsapp || '', shop: st.name, currency: st.currency, shippingFlat: cents(st.shippingFlat), freeOver: cents(st.freeOver), card: cardReady(),
      zones: st.shippingZones.map((z) => z.name), pickup: !!st.pickupEnabled, pickupNote: st.pickupNote, vatRate: Number(st.vatRate) || 0, vatIncluded: st.vatIncluded !== false, hasCoupons: store.coupons.some((c) => c.active), gateway: cardReady() ? GATEWAY : '', cod: COD_ON,
      products: store.products.filter((x) => x.visible).map((x) => ({ id: x.id, name: x.name, cents: cents(x.price), stock: x.stock, image: x.image, nameAr: x.nameAr || '', tiers: tiersOf(x) })),
    });
  }
  if (p === '/api/quote' && m === 'POST') {
    const b = await readJson(req);
    let sub = 0;
    for (const it of Array.isArray(b.items) ? b.items.slice(0, 50) : []) { const pr = store.products.find((x) => x.id === it.id && x.visible); const q = Math.floor(Number(it.qty)); if (pr && q >= 1) sub += unitCents(pr, Math.min(q, 100000)) * Math.min(q, 100000); }
    return json(res, 200, quote(sub, { code: b.coupon, region: b.region, method: b.method }));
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
    if (order.coupon) { const c = store.coupons.find((x) => x.code === order.coupon); if (c) c.uses = (c.uses || 0) + 1; }
    saveStore();
    lowStockCheck();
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
  if (p === '/api/enquiry' && m === 'POST') {
    if (checkoutLimited(ip)) return json(res, 429, { error: 'Too many requests. Please wait a minute.' });
    const b = await readJson(req);
    if (b.website) return json(res, 200, { ok: true }); // honeypot: bots fill this in
    const e = { id: crypto.randomBytes(6).toString('hex'), created: new Date().toISOString(), name: str(b.name, 100).trim(), email: str(b.email, 120).trim(), phone: str(b.phone, 30).trim(), message: str(b.message, 1500).trim(), product: str(b.product, 120).trim(), qty: str(b.qty, 8).replace(/\D/g, ''), date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : '', quote: !!(b.quote || b.qty), channel: b.channel === 'whatsapp' ? 'whatsapp' : '', done: false };
    if (!e.name || !e.message) return json(res, 400, { error: 'Please enter your name and message.' });
    if (!EMAIL_RE.test(e.email) && e.phone.replace(/\D/g, '').length < 7) return json(res, 400, { error: 'Please give an email or phone number so we can reply.' });
    store.enquiries.push(e);
    if (store.enquiries.length > 500) store.enquiries.shift();
    saveStore();
    if (EMAIL_RE.test(store.settings.notifyEmail || '')) sendMail({ to: store.settings.notifyEmail, subject: (e.channel === 'whatsapp' ? 'WhatsApp order from ' : e.quote ? 'Quote request from ' : 'New enquiry from ') + e.name, text: `${e.message}\n\nName: ${e.name}\nEmail: ${e.email}\nPhone: ${e.phone}${e.product ? '\nAbout: ' + e.product : ''}${e.qty ? '\nQuantity: ' + e.qty : ''}${e.date ? '\nEvent date: ' + e.date : ''}\n\nSee it: ${SITE_URL}/admin\n` });
    return json(res, 200, { ok: true });
  }
  if (p === '/api/review' && m === 'POST') {
    if (checkoutLimited(ip)) return json(res, 429, { error: 'Too many requests. Please wait a minute.' });
    const b = await readJson(req);
    if (b.website) return json(res, 200, { ok: true });
    const pr = store.products.find((x) => x.id === b.productId && x.visible);
    const rating = Math.floor(Number(b.rating));
    const r = { id: crypto.randomBytes(6).toString('hex'), productId: pr && pr.id, created: new Date().toISOString(), name: str(b.name, 60).trim(), rating, text: str(b.text, 800).trim(), approved: false };
    if (!pr || !r.name || !(rating >= 1 && rating <= 5) || !r.text) return json(res, 400, { error: 'Please add your name, a star rating and a few words.' });
    store.reviews.push(r);
    if (store.reviews.length > 1000) store.reviews.shift();
    saveStore();
    return json(res, 200, { ok: true });
  }
  if (p === '/api/track' && m === 'POST') {
    if (checkoutLimited(ip)) return json(res, 429, { error: 'Too many requests. Please wait a minute.' });
    const b = await readJson(req);
    const num = String(b.number || '').trim().toUpperCase().replace(/^#/, '');
    const o = store.orders.find((x) => x.number === num && x.customer.email.toLowerCase() === String(b.email || '').trim().toLowerCase());
    return o ? json(res, 200, { redirect: `/order/${o.id}?t=${o.token}` }) : json(res, 404, { error: 'We could not find an order with that number and email.' });
  }
  if (p === '/api/session') return json(res, 200, { admin: isAdmin(req) });

  // everything below needs admin; writes also need the custom header (CSRF guard)
  const sess = sessionOf(req);
  if (!sess || !staffStillExists(sess)) return json(res, 401, { error: 'Not signed in.' });
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'admin') return json(res, 403, { error: 'Bad request.' });
  const owner = (sess.r || 'owner') === 'owner';
  if (!owner && /^\/api\/admin\/(payments|settings|categories|coupons|pages|staff|backup|test-email|2fa)/.test(p)) return json(res, 403, { error: 'Only the shop owner can do that.' });

  if (p === '/api/logout' && m === 'POST') return json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
  if (p === '/api/admin/data' && m === 'GET') return json(res, 200, { ...store, emailReady: emailReady(), pagesResolved: Object.fromEntries(Object.keys(PAGE_DEFAULTS).map((k) => [k, pageOf(k)])), role: owner ? 'owner' : 'staff', user: sess.u || 'owner', twoFactor: !!(auth.totp && auth.totp.on), staff: owner ? auth.users.map((u) => u.name) : [] });
  if (p === '/api/admin/backup' && m === 'GET') {
    const body = JSON.stringify({ exportedAt: new Date().toISOString(), store }, null, 2);
    return send(res, 200, body, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="shop-backup-${new Date().toISOString().slice(0, 10)}.json"`, 'Cache-Control': 'no-store' });
  }
  if (p === '/api/admin/staff' && m === 'POST') {
    const b = await readJson(req);
    const name = String(b.name || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(name) || name === 'owner') return json(res, 400, { error: 'Username: 3-30 letters, numbers, dot, dash or underscore.' });
    if (staffByName(name)) return json(res, 400, { error: 'That username already exists.' });
    if (typeof b.password !== 'string' || b.password.length < 10) return json(res, 400, { error: 'Password must be at least 10 characters.' });
    const salt = crypto.randomBytes(16).toString('hex');
    auth.users.push({ name, salt, hash: hashPw(b.password, salt) });
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { staff: auth.users.map((u) => u.name) });
  }
  const sm = p.match(/^\/api\/admin\/staff\/([a-z0-9._-]+)$/);
  if (sm && m === 'DELETE') {
    auth.users = auth.users.filter((u) => u.name !== sm[1]);
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { staff: auth.users.map((u) => u.name) });
  }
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
  if (p === '/api/admin/coupons' && m === 'PUT') {
    const list = (await readJson(req)).coupons;
    const out = [];
    for (const c of Array.isArray(list) ? list.slice(0, 100) : []) {
      const code = String(c.code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
      if (!code || out.some((x) => x.code === code)) continue;
      const type = c.type === 'fixed' ? 'fixed' : 'percent';
      const value = Math.max(0, Math.min(type === 'percent' ? 100 : 1000000, Number(c.value) || 0));
      if (!value) continue;
      const old = store.coupons.find((x) => x.code === code);
      out.push({ code, type, value, minCents: cents(c.min), maxUses: Math.max(0, Math.floor(Number(c.maxUses)) || 0), active: c.active !== false, uses: old ? old.uses : 0 });
    }
    store.coupons = out;
    saveStore();
    return json(res, 200, { coupons: store.coupons });
  }
  const eq = p.match(/^\/api\/admin\/enquiries\/([a-f0-9]+)$/);
  if (eq) {
    const i = store.enquiries.findIndex((x) => x.id === eq[1]);
    if (i < 0) return json(res, 404, { error: 'Not found.' });
    if (m === 'PUT') { store.enquiries[i].done = (await readJson(req)).done === true; saveStore(); return json(res, 200, store.enquiries[i]); }
    if (m === 'DELETE') { store.enquiries.splice(i, 1); saveStore(); return json(res, 200, { ok: true }); }
  }
  const rv = p.match(/^\/api\/admin\/reviews\/([a-f0-9]+)$/);
  if (rv) {
    const i = store.reviews.findIndex((x) => x.id === rv[1]);
    if (i < 0) return json(res, 404, { error: 'Not found.' });
    if (m === 'PUT') { store.reviews[i].approved = (await readJson(req)).approved === true; saveStore(); return json(res, 200, store.reviews[i]); }
    if (m === 'DELETE') { store.reviews.splice(i, 1); saveStore(); return json(res, 200, { ok: true }); }
  }
  if (p === '/api/admin/pages' && m === 'PUT') {
    const b = await readJson(req);
    for (const k of Object.keys(PAGE_DEFAULTS)) if (b[k] && typeof b[k] === 'object') store.pages[k] = { title: str(b[k].title, 80).trim() || PAGE_DEFAULTS[k].title, body: str(b[k].body, 20000) };
    saveStore();
    return json(res, 200, { pages: store.pages });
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
    prod.visible = false; // new products stay hidden until you set a price and tick "Show on site"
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
    if (m === 'DELETE') { store.trash.unshift({ ...store.products[i], deletedAt: new Date().toISOString() }); store.trash = store.trash.slice(0, 30); store.products.splice(i, 1); saveStore(); return json(res, 200, { ok: true }); }
  }
  if (p === '/api/admin/pulse' && m === 'GET') {
    const last = store.orders[store.orders.length - 1];
    return json(res, 200, { orders: store.orders.length, open: store.orders.filter((o) => o.status === 'pending' || o.status === 'paid').length, enquiries: store.enquiries.filter((e) => !e.done).length, reviews: store.reviews.filter((r) => !r.approved).length, last: last ? last.number : '' });
  }
  if (p === '/api/admin/reorder' && m === 'POST') { // {ids:[...]} new product order
    const b = await readJson(req);
    const ids = Array.isArray(b.ids) ? b.ids : [];
    const by = new Map(store.products.map((x) => [x.id, x]));
    const next = [];
    for (const id of ids) if (by.has(id)) { next.push(by.get(id)); by.delete(id); }
    store.products = next.concat([...by.values()]);
    saveStore();
    return json(res, 200, { ok: true });
  }
  if (p === '/api/admin/bulk' && m === 'POST') { // {ids, action: show|hide|delete|percent|category, value}
    const b = await readJson(req);
    const ids = new Set(Array.isArray(b.ids) ? b.ids : []);
    const hit = store.products.filter((x) => ids.has(x.id));
    if (!hit.length) return json(res, 400, { error: 'Pick at least one product.' });
    if (b.action === 'show' || b.action === 'hide') hit.forEach((x) => { x.visible = b.action === 'show'; });
    else if (b.action === 'percent') {
      const pct = Number(b.value);
      if (!isFinite(pct) || pct < -90 || pct > 500) return json(res, 400, { error: 'Percent must be between -90 and 500.' });
      hit.forEach((x) => { const c = cents(x.price); if (c) x.price = fmt(Math.max(1, Math.round(c * (1 + pct / 100)))); });
    } else if (b.action === 'category') {
      const cat = catById(b.value);
      hit.forEach((x) => { x.categoryId = cat ? cat.id : ''; x.subId = ''; });
    } else if (b.action === 'delete') {
      store.trash.unshift(...hit.map((x) => ({ ...x, deletedAt: new Date().toISOString() })));
      store.trash = store.trash.slice(0, 30);
      store.products = store.products.filter((x) => !ids.has(x.id));
    } else return json(res, 400, { error: 'Unknown action.' });
    saveStore();
    return json(res, 200, { products: store.products, trash: store.trash });
  }
  if (p === '/api/admin/restore' && m === 'POST') {
    const b = await readJson(req);
    const i = store.trash.findIndex((x) => x.id === b.id);
    if (i < 0) return json(res, 404, { error: 'Not found in recently deleted.' });
    const [prod] = store.trash.splice(i, 1);
    delete prod.deletedAt;
    store.products.push(prod);
    saveStore();
    return json(res, 200, { ok: true });
  }
  if (p === '/api/admin/2fa/setup' && m === 'POST') {
    auth.totp = { secret: b32enc(crypto.randomBytes(20)), on: false };
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { secret: auth.totp.secret, uri: 'otpauth://totp/' + encodeURIComponent(store.settings.name || 'Shop') + ':admin?secret=' + auth.totp.secret + '&issuer=' + encodeURIComponent(store.settings.name || 'Shop') });
  }
  if (p === '/api/admin/2fa/enable' && m === 'POST') {
    const b = await readJson(req);
    if (!auth.totp || !totpOk(auth.totp.secret, b.code)) return json(res, 400, { error: 'That code is not right. Check the app and try again.' });
    auth.totp.on = true;
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/admin/2fa/disable' && m === 'POST') {
    const b = await readJson(req);
    if (!checkPassword(b.password || '') || !auth.totp || !totpOk(auth.totp.secret, b.code)) return json(res, 400, { error: 'Password or code is wrong.' });
    delete auth.totp;
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { ok: true });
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
    const was = o.status;
    if (b.tracking && typeof b.tracking === 'object') {
      const u = str(b.tracking.url, 300).trim();
      o.tracking = { courier: str(b.tracking.courier, 60).trim(), number: str(b.tracking.number, 80).trim(), url: /^https?:\/\//.test(u) ? u : '' };
    }
    if (b.status !== was && !setStatus(o, b.status)) return json(res, 400, { error: 'Cancelled orders cannot be changed.' });
    saveStore();
    if (b.status === 'shipped' && was !== 'shipped') shippedMail(o);
    return json(res, 200, o);
  }
  if (p === '/api/admin/password' && m === 'POST') {
    const b = await readJson(req);
    const me = owner ? null : staffByName(sess.u);
    if (!(owner ? checkPassword(b.current || '') : me && checkStaffPw(me, b.current || ''))) return json(res, 400, { error: 'Current password is wrong.' });
    if (typeof b.next !== 'string' || b.next.length < 10) return json(res, 400, { error: 'New password must be at least 10 characters.' });
    if (me) { me.salt = crypto.randomBytes(16).toString('hex'); me.hash = hashPw(b.next, me.salt); writeJson(AUTH_FILE, auth); return json(res, 200, { ok: true }); }
    auth.salt = crypto.randomBytes(16).toString('hex');
    auth.hash = hashPw(b.next, auth.salt);
    auth.secret = crypto.randomBytes(32).toString('hex'); // signs out every session
    writeJson(AUTH_FILE, auth);
    return json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${SECURE_COOKIE ? '; Secure' : ''}` });
  }
  return json(res, 404, { error: 'Not found.' });
}

/* ---------- static + routing ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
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
      const html = (fn, cache = 'no-cache') => { LANG = cookies(req).lang === 'ar' ? 'ar' : 'en'; return send(res, 200, fn(), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache, Vary: 'Cookie' }); };
      const notFound = () => send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
      if (p === '/') return html(renderHome);
      if (p === '/cart') return html(renderCartPage, 'no-store');
      if (p === '/contact') return html(() => renderContact(str(url.searchParams.get('product'), 120), url.searchParams.get('quote') === '1'));
      if (p === '/track') return html(renderTrack);
      if (p === '/wishlist') return html(renderWishlist, 'no-store');
      if (p === '/robots.txt') return send(res, 200, `User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /order/\nDisallow: /cart\nSitemap: ${SITE_URL}/sitemap.xml\n`, { 'Content-Type': 'text/plain' });
      if (p === '/sitemap.xml') return send(res, 200, sitemapXml(), { 'Content-Type': 'application/xml' });
      if (p === '/i18n.js') return send(res, 200, `window.AR=${JSON.stringify(AR)};window.T=function(k){return window.AR[k]||k};`, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      if (p === '/analytics.js') {
        const g = store.settings.ga4, px = store.settings.metaPixel;
        const js = (g ? `(function(){var s=document.createElement('script');s.async=1;s.src='https://www.googletagmanager.com/gtag/js?id=${g}';document.head.appendChild(s);window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments)};gtag('js',new Date());gtag('config','${g}');})();` : '') +
          (px ? `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${px}');fbq('track','PageView');` : '');
        return send(res, 200, js, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      }
      let rm;
      if ((rm = p.match(/^\/page\/(privacy|terms|returns|delivery)$/))) return html(() => renderPage(rm[1]));
      if ((rm = p.match(/^\/product\/([a-f0-9p]+)$/))) {
        const prod = store.products.find((x) => x.id === rm[1] && x.visible);
        return prod ? html(() => renderProduct(prod)) : notFound();
      }
      if ((rm = p.match(/^\/order\/([a-f0-9]+)(\/invoice)?$/))) {
        const o = store.orders.find((x) => x.id === rm[1]);
        const tk = url.searchParams.get('t') || '';
        const slip = rm[2] && url.searchParams.get('slip') === '1';
        const ok = o && ((slip || tk === '') ? isAdmin(req) : tk.length === o.token.length && crypto.timingSafeEqual(Buffer.from(tk), Buffer.from(o.token)));
        if (!ok) return notFound();
        if (!rm[2]) { await syncCardOrder(o); return html(() => renderOrder(o), 'no-store'); }
        return html(() => renderInvoice(o, slip), 'no-store');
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
  .listen(PORT, HOST || undefined, () => console.log(`Boutique running:  http://localhost:${PORT}   admin: http://localhost:${PORT}/admin`));
