# Electronics E-Commerce Website

A complete, dynamic Electronics E-Commerce platform built with **HTML5**, **CSS3**, **Vanilla JavaScript (ES6+)**, **Firebase** (Auth, Firestore, Storage, Cloud Functions, Hosting), and **Razorpay**.

## Project Structure

- `index.html`, `products.html`, `cart.html`, `checkout.html`, etc. — Customer Panel
- `admin/` — Secure Admin Panel
- `css/` — Modular stylesheets
- `js/` & `js/admin/` — Modular ES6+ JavaScript
- `functions/` — Firebase Cloud Functions (Razorpay verification, automated emails)
- `api/checkout.mjs` and `server/order-service.mjs` — Vercel server-side checkout for demo and Cash on Delivery orders when Firebase Functions are unavailable
- `super-admin/`, `api/super-admin/`, and `server/super-admin-*.mjs` — isolated Super Admin catalog management; see [SUPER_ADMIN_SETUP.md](SUPER_ADMIN_SETUP.md)
- `assets/` — Images, banners, product media, and icons
- `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `firebase.json` — Firebase configuration

## Vercel demo checkout

For local checkout testing, keep the Firebase Admin service account for `electronics-ecommerce-c05da` in the ignored `serviceAccountKey.json` file, run `npm install` and `npm run dev`, then open `http://127.0.0.1:5175/index.html`. The local site uses the same live Firebase project, so a completed demo order changes live orders and stock. The development server serves only public storefront files and never serves the credential file.

To send clearly marked test emails for demo orders, set `SEND_DEMO_EMAILS=true` in the ignored `email-worker/.env` and run the email worker with `npm run start:local` from `email-worker/`. The worker must remain running; this local setting does not configure a Vercel worker.

The checkout page sends demo and Cash on Delivery orders to the same-origin `/api/checkout` endpoint. It verifies the customer's Firebase ID token, reads prices and stock from Firestore, and creates the order and stock deductions in one transaction. The saved checkout attempt prevents duplicate orders on retry. This route does not accept real payments.

Set `FIREBASE_SERVICE_ACCOUNT_JSON` as a **private Production environment variable** in the correct Vercel project. Its value is the full Firebase service account JSON. Do not put the file or JSON in Git, browser code, or a public Vercel variable. Redeploy after adding it. The Firebase-hosted `web.app` site still requires the existing Firebase callable functions; it cannot serve Vercel's `/api/checkout` route.

Run `node --test server/order-service.test.mjs` to check stock, retry, and address safeguards. Test a signed-in demo order on the deployed Vercel site and confirm the order, cart, and updated stock in Firestore before treating checkout as live.
