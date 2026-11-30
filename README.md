# Multi-brand store + admin

```
index.html        customer store
admin.html        private admin app (all brands)
config.js         per-storefront settings (database + which brand)
schema.sql        database tables (run once)
css/store.css, css/admin.css
js/store.js, js/admin.js, js/theme-init.js
assets/           fallback images (only used if configured in config.js)
```
Everything about a brand (name, Urdu title, slogan, logo, banner, highlights, about, address, phone,
WhatsApp, footer) lives in the database and is edited in the admin app. Empty optional fields are simply not shown.

## 1. Database (Supabase, free)
1. supabase.com → New project.
2. SQL Editor → New query → paste ALL of `schema.sql` → Run. It is safe on a new project and on one that already has an older version (it only adds what is missing and never overwrites your data).
3. Authentication → Users → Add user (your email + password). Then turn OFF new sign-ups (Sign In / Providers).
4. Project Settings → API → copy Project URL + anon public key.

## 2. config.js
Paste URL and key. `BRAND_SLUG` = the brand this site shows (preview any brand with `index.html?brand=slug`).

## 3. Deploy (free)
Upload the WHOLE folder (keep the css/, js/, assets/ folders) to Netlify Drop (app.netlify.com/drop),
Cloudflare Pages or GitHub Pages. Store = main address, admin = /admin.html.
Note: open the site through the deployed address (or a local server), not by double-clicking files,
so that fonts and database requests behave like production.

## 4. Daily use (admin)
Pick a brand (top right) → Brand tab or Categories & Products tab (add a category, then "+ Add product" inside it).
Resize photos to ~100–200 KB first.

## 5. Another brand
1. Admin → Brand → "+ New brand" (name, slug e.g. `brand2`, logo, banner, texts) → Save → add categories/products.
2. Copy the same folder, change only `BRAND_SLUG` in config.js (and remove/replace the Malabis ASSETS lines), deploy as a new site.
3. One database and one admin app manage every brand; each brand has its own address, cart and WhatsApp number.

## Free-plan notes
Supabase pauses a free project after ~1 week of inactivity (one-click resume). Free subdomains only; a custom domain is optional.

## Colors, photos and stock (admin → product)
- **+ Add color**: pick the color (color box and code box stay in sync), optionally name it, set its **stock**, what happens at stock 0, and add its **photos** (★ = main photo, ‹ › reorder, × remove). Every color needs at least one photo.
- **Common photos** (optional when colors exist) are shown with every color, e.g. a size chart. A product with no colors needs at least one photo.
- With colors, the product's stock is the total of its colors. Stock is never shown to customers: 5 or fewer → "Limited stock available"; 0 → "Available on request" (or "Currently unavailable" if "When stock is 0" says so). With colors this option is set **per color**; without colors it is set on the product.
- Product and category photos are scaled down to 1600 px (JPEG) automatically before upload.
- After updating from an older version, run the whole `schema.sql` once: it creates the colors table and converts old color lists into colors that keep the product's photos and stock.
