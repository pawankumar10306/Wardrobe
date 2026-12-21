# Personal Wardrobe PWA

A lean, mobile-first Personal Wardrobe Progressive Web App built with **React + Vite + TypeScript + Tailwind CSS v3**, **Vercel Serverless Functions (`/api/*`)**, **Gemini 2.5 Flash (`@google/genai`)**, and **Supabase (Mumbai region)** locked down behind a single-user `APP_ACCESS_KEY`.

No wear-count tracking, no worn-today logs, no historical calendar.

## Features
1. **Wardrobe Ingestion**:
   - **Camera Cutout**: `@imgly/background-removal` → `800px` WebP at quality `0.75` (target `40–100 KB`), auto-tagged with Gemini 2.5 Flash (including dominant `hex_color`).
   - **Shopping URL + Screenshot Fallback**: Lean import (Myntra/Ajio/Zudio/Amazon: image, color, fit/rise/inseam, name, price, category). When a link is blocked or empty, upload a product-page screenshot (`1024px`, quality `0.75`) to auto-tag with Gemini 2.5 Flash while keeping `source_url`.
   - **Android Share-Sheet (`share_target`)**: Share links directly from shopping apps into `/share` to pre-fill and import immediately.
2. **Offline Outbox Queue (Dexie.js)**:
   - Saves go to Supabase first; if offline or a request fails, items queue in IndexedDB (`pending_uploads`) with a `"Pending Sync"` badge and sync automatically on load or reconnect (deleting the local record and image Blob immediately after upload).
   - Lightweight metadata-only cache (`wardrobe_items_cache`, no image Blobs) keeps **Pair** and **Buy** working offline in `<50 KB`.
3. **Outfit Pairing Engine**: Pure TypeScript color & occasion pairing using **only `owned` items**, `hex_color` swatch dots, and rolling undertone boosts (+5% tentative for 1–4 samples, +15% locked once `sample_count >= 5` and leader margin > 2.0).
4. **Daily Check-In**: Ephemeral mirror selfie (`1024px`, quality `0.75`, **no background removal**, discarded immediately) analyzed by Gemini 2.5 Flash for skin undertone vote, white-balance lighting calibration, and dominant `hex_color`. Shots with `lighting_quality: "poor"` are ignored.
5. **Duplicate Guard, Suitability Scorer & Next-Buy Planner**:
   - Warns before saving duplicate owned items (`sub_category` + `color`) with **Save Anyway** / **Cancel**.
   - Hard-flags `baggy`, `oversized`, `pleated`, `low_rise`, `longline`; boosts `slim_tapered`, `straight`, `slim`, `mid_rise`, `crop`, `ankle_length`.
   - Adds `"Hem to ~26.5\" (keep original hem)"` badge for `30"–32"` inseams or unspecified regular-length `jeans`/`chinos`/`formal_trousers`.
   - Ranks the 8 core capsule wardrobe gaps against your `₹1,700` monthly budget.

---

## 1. Supabase Setup (Mumbai Region)

1. Create a new Supabase project in the **South Asia (Mumbai — `ap-south-1`)** region.
2. Open **SQL Editor** and run the contents of [`supabase/schema.sql`](./supabase/schema.sql).
   - This creates `user_profile` (seeded with row `'default'`), `wardrobe_items` (including `hex_color`), and `check_in_logs`.
   - RLS is enabled on all 3 tables with **zero public policies** and anon/authenticated roles revoked.
3. Open **Storage → New bucket**:
   - Name: **`wardrobe-items`**
   - Public bucket: **OFF (Private)** — no public read/write.
   - All uploads and reads go through `/api/wardrobe.ts` using `SUPABASE_SERVICE_ROLE_KEY`, returning **1-hour signed URLs**.
4. Copy from **Project Settings → API**:
   - Project URL (`SUPABASE_URL`)
   - `service_role` secret key (`SUPABASE_SERVICE_ROLE_KEY` — **never** expose to frontend!)

---

## 2. Local Development

```bash
npm install
cp .env.example .env.local
# Fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY, APP_ACCESS_KEY
```

To run both the Vite frontend and `/api/*` Vercel serverless functions locally:

```bash
npx vercel dev
```

Frontend-only type-check, unit tests, and build:

```bash
npm run typecheck
npm test
npm run build
```

---

## 3. Vercel Deployment

1. Push this repo to GitHub and import it in Vercel.
2. Add these **Environment Variables** in Vercel (**Settings → Environment Variables**):
   - `SUPABASE_URL` — your Supabase project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — your Supabase `service_role` key (server-side only)
   - `GEMINI_API_KEY` — your Google AI Studio Gemini API key (server-side only)
   - `APP_ACCESS_KEY` — a long random passphrase (e.g. `openssl rand -base64 32`)
   - *(Optional)* `VITE_SUPABASE_URL` — only needed if referencing it elsewhere
3. Deploy. Vercel reads `vercel.json` to route `/api/*` to serverless functions and everything else to `/index.html`.
4. Open the deployed URL on your phone, enter `APP_ACCESS_KEY`, and choose **Add to Home Screen** to install as a PWA.

---

## Security Notes
- Every route under `api/` calls `verifyAppKey(req, res)` using `crypto.timingSafeEqual` against `x-app-key`.
- The Supabase `wardrobe-items` bucket stays **private** so external callers cannot read images or exhaust egress quota.
- Check-in selfies are never written to Storage or the database — only the JSON metadata is logged.
