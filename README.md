# Delivery Break Planner

When you have a fixed-order delivery route and a tight break window, **Delivery Break Planner** helps you answer one practical question:

> **Across all remaining legs, which break stop fits my schedule slack, which leg is cheapest to insert it on, and how much actual stop time do I have left—without reordering a single delivery?**

It separates **added driving time** from **stop time left** (parking, walking inside, and taking the break), keeps delivery order locked, and rechecks your break against the **original finish target** if dispatch replaces or skips a stop mid-shift.

---

## Try it

1. **Pick a break on a fixed route:** Open the app (starts on the **4-Stop Benchmark**, or switch to the **10-Stop Route**). Adjust **Overall Slack** and **Min Stop**, filter by **Coffee**, **Quick Food**, or **Grocery / Fuel (Restroom?)**, click **Preview** to inspect the detour on the map, and click **Add Break**.
2. **Import a sample route offline:** Download any route JSON from the **Sample routes** table below, click **Import Route JSON** in the header, and select the file. The stops, baseline legs, and Overture break options load straight from the offline cache with **0 OSRM calls**.
3. **Test live dispatch changes (Replace & Skip):**
   - **Replace Delivery:** With a break added, click **Replace** in the itinerary header (or on an expanded stop row), pick an uncached public landmark (e.g., *John D. Morgan Park* or *Campbell Park*) to preview its pin on the map, and click **Apply Replacement (Live)** to recalculate only the two adjacent road legs against your original finish target.
   - **Skip Delivery:** Click **Skip** on an interior stop (e.g., *Stop 6* on the 10-stop route) to bridge **Prev → Next** with **1 live OSRM call** and watch the saved driving time recheck your break immediately. Click **Undo** / **Revert** anytime to restore the cached baseline offline.

---

## Sample routes

All three downloadable routes use fictional deliveries at real public landmarks inside the Campbell / West San Jose Overture coverage area and load completely offline through **Import Route JSON**:

| Sample route (Download) | Stops | Slack / Min stop | What to click | What to look for |
| --- | :---: | :---: | --- | --- |
| [**Easy choice**](public/examples/campbell-8-stop-easy-choice.json) | 8 | `15m` / `8m` | Import → filter **Coffee** → compare **Starbucks** (Leg 8) or **Living Room Coffee Craft** (Leg 5) against **Capital One Café** (Leg 1) | Multiple breaks fit (`21 Fits budget`), but on-corridor options add `+<1`–`+1 min` driving (`14–15 min` left at the stop) vs `+5 min` driving (`10 min` left) on Leg 1—4 to 5 extra minutes on-site. |
| [**Stop now or later**](public/examples/campbell-10-stop-now-or-later.json) | 10 | `12m` / `8m` | Import → filter **Quick Food** → compare **Lori's Diner** (Leg 1) against **Manresa Bread** (Leg 7); also check **Coffee** (**Academic Coffee** Leg 1 vs **Orchard Valley Coffee** Leg 7) | **Lori's Diner** looks close (`<400 m` crow-flies from Leg 1) yet adds `+5 min` driving, leaving only `7m 5s` (**Tight**). Waiting until Leg 7 for **Manresa Bread** adds `+<1 min` driving and leaves the full `12 min` (**Fits budget**). |
| [**No good fit**](public/examples/campbell-12-stop-no-good-fit.json) | 12 | `11m` / `10m` | Import → keep **All** filters and review the top notice and top candidates (**Happi House Restaurants**, **Psycho Donuts**, **Starbucks**) | **0 Fits budget** across all 17 displayed candidates (closest leaves `9m 25s`, shown as `9 min 25 sec available (10 min minimum)`). The app flags **No break fits your current time budget** honestly instead of pushing a least-bad option. |

*(The header's **Download 10-Stop JSON** button also downloads the built-in 10-stop preset at [`public/examples/campbell-10-delivery-route.json`](public/examples/campbell-10-delivery-route.json).)*

---

## Good to know

- **Skip and Replace supersede one another:** Only one live dispatch edit is active at a time. Applying a new **Skip** or **Replace** while another edit is active computes cleanly from the cached baseline and supersedes the previous edit; cancelling or hitting a routing error leaves your current plan untouched.
- **Imports support the bundled examples:** **Import Route JSON** validates the `delivery-break-planner-example-route` v1.0 schema, Campbell / West San Jose bounds, and exact stop fingerprint against the bundled offline caches. Arbitrary custom routes and route re-optimization are intentionally out of scope.
- **OSRM times are estimates without live traffic:** Both cached routes and live **Replace / Skip** calls use public OSRM road driving estimates (no live traffic, incidents, or signal wait times). If live OSRM fails or times out, your previous plan stays intact—straight-line distance is never substituted for driving time.
- **Unverified venue details & budget scope:** Overture Places provides real names, categories, coordinates, confidence scores, and sources, **not** live opening hours, parking difficulty, queues, or confirmed restroom access. `Fits budget` checks overall schedule slack only, not per-stop appointment windows.

---

## Setup (Run locally)

> **No API keys or DuckDB setup required.** The verified Overture extract and all precomputed OSRM route caches are already committed in `data/`.

```bash
git clone <your-repo-url> delivery-break-planner
cd delivery-break-planner
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Deploy to Vercel

Deploy straight from this repository with **zero environment variables**:
1. Import the repo in Vercel (default Next.js preset) or run `npx vercel`.
2. Map tiles load via keyless OpenFreeMap Liberty (with automatic Carto Positron fallback), and all bundled routes serve instantaneously from `data/`.

---

## Data attribution & developer reference

- **Places:** Real extract of **Overture Maps Places** (`release 2026-11-18.0`, v2.0.0 schema, 233 places in Campbell / West San Jose, `lon -121.985..-121.925`, `lat 37.285..37.335`) generated via [`scripts/extract_overture.sql`](scripts/extract_overture.sql) into [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson).
- **Routing & Basemap:** Driving routes via [OSRM](https://project-osrm.org/) on [OpenStreetMap](https://www.openstreetmap.org/copyright) road data; vector basemap via [OpenFreeMap](https://openfreemap.org/) (with Carto Positron fallback) rendered in [MapLibre GL JS](https://maplibre.org/).

| Task | Command |
| --- | --- |
| Run unit tests (`vitest`) | `npm test` |
| TypeScript & ESLint checks | `npm run typecheck && npm run lint` |
| Production build | `npm run build` |
| Regenerate Overture GeoJSON via DuckDB | `duckdb < scripts/extract_overture.sql` |
| Rebuild preset OSRM caches (`4-stop` & `10-stop`) | `npm run build:cache` |
| Rebuild the 3 sample scenario JSONs & caches | `npx tsx scripts/build_sample_caches.ts` |
