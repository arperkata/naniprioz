# naniprioz online store

No dependencies. Needs Node 18+.

    npm start

- Shop: http://localhost:3000
- Admin: http://localhost:3000/admin

On the first run the terminal prints a one-time admin password (or set `ADMIN_PASSWORD` before the first run). Change it in Admin > Account.

## Shopping flow
Browse and filter, product pages, bag with quantities, checkout (delivery details), order confirmation page.
Prices, shipping and stock are always recalculated on the server, never trusted from the browser.

## Admin
- Categories: add, rename and remove categories and subcategories. They show up on the shop automatically (tabs, sub-filters, collection cards). Removing one never breaks products; they become uncategorized.
- Products: add, edit, delete, hide, reorder, price, stock, photos, category and subcategory.
- Orders: see customer and items, mark paid / shipped / cancelled (cancelling returns stock).
- Layout & content: section order and visibility, hero layout, accent color, images, text, shipping fee, free-shipping threshold.
- Account: change password.

## Payments
- Default: **pay on delivery** (works with no setup).
- **Easiest: Admin > Payments tab.** Tick/untick Pay on delivery and Card, paste your Stripe secret key (start with a `sk_test_` key), optional webhook secret and your website address, then Save and press "Test connection". Keys are stored in `data/payments.json` (never shown again, only a masked hint). Card payment is confirmed when the customer returns to the order page even without a webhook; the webhook is a recommended backup. Live keys need an https website address. Set the currency code in Admin > Layout & content (for UAE: `aed`).
- **Telr (UAE)**: in Admin > Payments enter your Telr Store ID and Remote API authentication key (Telr portal > Integrations). Keep Test mode ticked until a test card works. Customers are sent to Telr's hosted page and the order is confirmed when they return. If both Stripe and Telr are set, pick one under "Card gateway to use". Env vars: `TELR_STORE_ID`, `TELR_AUTH_KEY`. Not tested with real Telr credentials.
- **Razorpay**: in Admin > Payments enter the Key ID (`rzp_test_...`) and Key Secret. Customers pay through a Razorpay payment link and the order is confirmed when they return. Razorpay settles in INR, so taking AED needs international payments enabled on your Razorpay account. Env vars: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`. Not tested with real Razorpay keys.
- **PhonePe**: in Admin > Payments enter the Client ID, Client Secret and Client Version from the PhonePe Business dashboard. Keep Test mode ticked to use the sandbox. PhonePe works in INR for Indian businesses. Env vars: `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`. Not tested with real PhonePe credentials (written from its documented Standard Checkout API).
- **Checkout logos**: the bag page shows the active gateway's badge from `public/img/pay/<gateway>.svg`. The files there are plain text badges, not official logos; replace them with the official logo files (same names) from each provider's brand kit.
- **Or via environment variables** (these override the Payments tab):

      STRIPE_SECRET_KEY=sk_live_...
      STRIPE_WEBHOOK_SECRET=whsec_...
      SITE_URL=https://your-domain.com

  In Stripe, add a webhook to `https://your-domain.com/api/stripe/webhook` for the `checkout.session.completed` event. Orders turn "paid" when it arrives. Unpaid card orders are cancelled after 1 hour and their stock is released. Set the currency code in Admin > Layout & content (e.g. `usd`, `eur`, `inr`). Test with Stripe test keys first; card payments were not tested against Stripe here.

## Store features (Admin tabs)
- **Overview**: sales today / 7 / 30 days, open orders, best sellers, low stock.
- **Orders**: status, courier + tracking number (customer is emailed when you mark shipped), printable **Invoice** and **Packing slip**, CSV export.
- **Discounts**: percent or fixed codes with minimum order and max uses.
- **Inbox**: enquiries from the Contact page and "Need a bulk order?" links; customer reviews wait for your approval.
- **Settings**: VAT rate and TRN (invoices become "Tax invoice"), trade licence, delivery fee per emirate, store pickup, WhatsApp number, low-stock alert level, Google Analytics / Meta Pixel IDs (only loaded after the visitor accepts cookies), optional Arabic texts.
- **Pages**: privacy, terms, returns and delivery pages. They are starter templates, not legal advice: edit them before launch.
- **Account**: staff logins (staff can manage products, orders, inbox only) and a backup download. The backup file holds data but not photos: also copy the `uploads` folder.
- Storefront: Arabic/English switch (right-to-left), wishlist (saved in the visitor's browser), order tracking page, product photo gallery, related products, reviews, sitemap.xml and robots.txt, WhatsApp button.
- Set the VAT rate to 0 if you are not VAT registered. The Instagram strip on the home page shows your product photos linking to your profile; it is not a live feed.

## Admin on phones and tablets
- Works at any width: swipe the tab bar, tap a product card to open it, Save bars stay at the bottom, and messages float so a failed save never wipes what you typed. The admin warns before you leave a tab with unsaved changes.
- **Products:** search, filter (low stock, sold out, hidden, no photo, category), quick price and stock edit on each card, "Select several" for bulk show/hide/price %/category/delete, drag the handle to reorder, and a "Recently deleted" list (last 30) to restore from.
- **Photos:** "Take photo" opens the camera on phones; big photos are shrunk to 1600px before upload.
- **Orders:** filter by Open/Shipped/Cancelled/All, search, WhatsApp/Call/Email buttons (a number starting with 0 is treated as UAE, +971), Mark shipped, Share details, packing slip.
- **Overview:** sales chart (7/14/30 days), best sellers, and a "Get your shop ready" checklist.
- **Alerts:** turn on in Overview. While the admin page is open you get a browser notification and a count in the tab title (checked every 45 seconds). It is not a push service, so it does not wake a closed page.
- **Install:** Account > Install on your phone (PWA, opens full screen).
- **Two-step login (owner):** Account > Two-step login. Works with Google Authenticator, Authy, 1Password. If you lose the phone, delete the `totp` entry in `data/auth.json` and restart.

## Order emails
When an order is placed (or a card payment completes), the shop emails you, and optionally the customer.
1. Set your mail provider's SMTP details before starting the server (Gmail, Outlook, Zoho, SendGrid, etc.):

       SMTP_HOST=smtp.example.com
       SMTP_PORT=587            # 465 with SMTP_SECURE=1
       SMTP_USER=you@example.com
       SMTP_PASS=your-app-password
       SMTP_FROM="Your Shop <you@example.com>"

   Port 587 uses STARTTLS automatically. For Gmail use an App Password.
2. In Admin > Layout & content > Order emails, enter the address for alerts and click "Save and send test email".

If email is not configured or fails, orders still go through; the reason is printed in the server log.

## Security notes
- Passwords are scrypt-hashed; sessions are signed HttpOnly SameSite=Strict cookies (8 h); 5 failed logins per IP locks login for 15 min.
- Uploads are checked by file signature (PNG/JPG/WEBP/GIF, 5 MB max) and stored under random names.
- Order pages need the secret link token; customer data is only visible to the admin.
- Over HTTPS set `COOKIE_SECURE=1` and put it behind Caddy or nginx.
- Back up `data/` and `uploads/`. Keep `data/auth.json` private; do not commit it.

Not included yet: customer accounts, tax calculation, discount codes, a database for large catalogs.

Env vars: `PORT`, `ADMIN_PASSWORD`, `COOKIE_SECURE`, `DATA_DIR`, `UPLOADS_DIR`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL`.

- **Gold bloom** (`public/bloom.js`, last section of `public/site.css`): the logo beside the hero picture sways gently left and right like a 3D gold coin (it never turns away from the viewer) and leans toward the mouse, with a glow and stars and coins blooming around it. A softer version of the same stars, coins and glows floats over every page. Both switch off for visitors who prefer reduced motion. This is the only 3D effect on the site.





## Going live
See [deploy/DEPLOY.md](deploy/DEPLOY.md): Ubuntu VPS (Hetzner, Hostinger VPS, DigitalOcean) with Caddy, automatic HTTPS, daily backups and one-command updates.


## Home page extras
Admin > Layout & content: edit the price cut-offs for **Shop by price**, and the **How it works** and **Why choose us** text (with optional Arabic). Mark products **Trending** in the product card. In the bag, customers can also choose **Order on WhatsApp instead** (needs your WhatsApp number in Settings); it saves an enquiry tagged WhatsApp order in the Inbox and opens WhatsApp with the bag.

