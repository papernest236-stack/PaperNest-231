# PaperNest — Vercel-ready rebuild

This rebuild keeps the original PaperNest storefront pages, styling, cart, minimum order rule, UPI checkout, manual payment verification, and admin screens. The backend has been restructured for Vercel serverless functions rather than a long-running Express server.

## Included features

- Original PaperNest storefront design and responsive CSS
- Product catalogue loaded from PostgreSQL
- Shopping cart and checkout
- Minimum order subtotal: ₹7,999; delivery charge: ₹0
- UPI ID and QR payment instructions
- Customer UTR and payment screenshot submission
- Admin login, order list, manual verify/reject actions
- Admin UPI settings and add-product form
- Starter stationery products seeded on first database initialization
- Vercel Blob storage for uploaded payment screenshots and QR images
- `/api/health` endpoint for deployment checks

Payment is deliberately **not** auto-verified. Admin must confirm the money arrived in the actual bank/UPI account before marking an order verified.

## Architecture

- Static storefront files: `public/` (served by Vercel)
- Serverless API: `api/[...path].js`
- Express application and API routes: `server.js`
- Database: hosted PostgreSQL (Neon or Supabase are suitable)
- Uploads: Vercel Blob (serverless filesystems are temporary and are not used)
- Admin authentication: signed, HTTP-only cookie; no in-memory session store

## Vercel setup

1. Create a PostgreSQL database with Neon or Supabase. Copy its connection string.
2. In Vercel, create a Blob store from Storage and copy its read/write token.
3. Push the contents of this folder to the **root** of a GitHub repository. `package.json`, `vercel.json`, `server.js`, `api/`, and `public/` must be at repository root (not inside another nested folder).
4. Import that repository in Vercel.
5. In Project Settings → Build & Development Settings use:
   - Framework Preset: **Other**
   - Root Directory: `./`
   - Build Command: leave empty / disabled (there is no compile step)
   - Output Directory: leave empty / default (do not set it to `public`)
   - Install Command: `npm install`
6. In Project Settings → Environment Variables add:
   - `DATABASE_URL` — PostgreSQL connection string
   - `PGSSL` — `true` if your provider requires TLS (commonly `true` for hosted databases)
   - `SESSION_SECRET` — random secret, minimum 32 characters
   - `ADMIN_USERNAME` — your chosen admin username
   - `ADMIN_PASSWORD` — a strong unique password (plain text secret is supported; bcrypt hashes are also supported)
   - `BLOB_READ_WRITE_TOKEN` — Vercel Blob read/write token
   Add variables to Production (and Preview if you will test Preview deployments).
7. Redeploy after adding environment variables.
8. Test `https://YOUR-DOMAIN/api/health`. It should return JSON with `"ok":true` and `"database":"connected"`.
9. Open `/` for the store and `/admin.html` for admin login.

## Local development

Requires Node.js 20+ and a reachable PostgreSQL database. Create a local `.env` using `.env.example`, then run:

```bash
npm install
npm start
```

Open `http://localhost:3000`. Local uploads also use Vercel Blob, so configure `BLOB_READ_WRITE_TOKEN` to test screenshot/QR uploads.

## Important deployment notes

- Do not set `outputDirectory` in `vercel.json`. Vercel serves the `public/` assets and deploys the API function separately.
- Do not use the previous `server.js` start command as Vercel's deployment entry point. Vercel invokes `api/[...path].js`; the local `npm start` command is only for local development.
- Do not commit `.env` or secrets to GitHub.
- The first API request creates the required tables and seeds products if the catalogue is empty. `/api/health` can take slightly longer on the first request.
- Payment screenshot and QR uploads require Vercel Blob. Product image URLs may be supplied as normal HTTPS URLs in the admin form.
- A live database, valid environment variables, Blob token, and correct GitHub root layout are external setup requirements; source code alone cannot create those account resources.
- Before accepting real orders, test the complete flow with a low-risk test order and confirm payment manually. Add your privacy, terms, refund, and shipping policies before launch.

## Troubleshooting

- `DATABASE_URL is missing`: add it in Vercel Environment Variables and redeploy.
- PostgreSQL connection/SSL error: verify the connection string and set `PGSSL=true` if the provider requires TLS.
- `BLOB_READ_WRITE_TOKEN is missing`: create a Blob store, add the token, and redeploy; image uploads will otherwise be rejected with a clear API error.
- `/api/health` returns 404: confirm `api/[...path].js` is at the repository root and the Vercel Root Directory is `./`.
- Store files return 404: confirm `public/index.html`, `public/store.js`, and `public/styles.css` were committed at repository root under `public/`.
