# Delivery Break Planner (Routebreak)

Routebreak helps a delivery driver on a fixed-order route see where a break fits before their planned finish—without reordering deliveries.

- **Public app:** [https://routebreak.vercel.app/](https://routebreak.vercel.app/) *(desktop recommended, `1280×720+`; no installation or API keys required)*
- **Start here:** Click **Try the guided demo** in the header beside the app title.

---

## Guided demo walkthrough

The guided demo runs on the cached **10-stop route** (`12 min` **Extra time budget**, `10 min` **Minimum break**) with no break pre-added, spotlighting each real control in order:

1. **Add a break (`1 of 3`):** On **Safeway (`1305 S Winchester Blvd`, Leg 9)**, click **Preview**, then **Add Break**. Safeway adds `+2 min` driving and leaves **`9 min 37 sec`** (`9m 37s`)—marked **Tight** because it is short of the `10 min` minimum.
2. **Skip Stop 6 (`2 of 3`):** Select **Stop 6** (`Campbell Community Center`) on the map (or its row in **Fixed Itinerary**), click **Skip Stop 6**, and confirm with **Apply Skip**.
   - **What changes:** Bridging Stop 5 → Stop 7 trims `3 min` of driving (`39 min → 36 min`), so the **same Safeway break** flips from **Tight** (`9m 37s`) to **Fits budget** (**`13 min`** available)—without moving the break or reordering the remaining deliveries.
3. **Undo, then Replace & Revert (`2 of 3` → `3 of 3`):**
   - Click **Undo** to restore Stop 6 and watch Safeway return to **Tight** (`9m 37s`).
   - Select **Stop 5** (`Rosemary Elementary School`), click **Replace Stop 5**, keep **Campbell Park** selected, and click **Apply Replacement**. Moving Stop 5 adds **`+5 min`** of driving (`39 min → 44 min`), squeezing Safeway from **`9 min 37 sec`** down to **`4 min`** (**Tight**).
   - Click **Revert** to restore Stop 5 and reach **Walkthrough complete**.

Use **Replay Demo** anytime to restart at step 1, or **Back to Planner** to exit and restore your previous route, break, and settings.

---

## Using the planner

- **Presets & budget:** Switch between **4-stop route** and **10-stop route** in the header, adjust **Extra time budget** and **Minimum break**, and filter Overture candidates by category, leg, or name.
- **Quick reference:** Click **Help** in the header anytime to open the optional **Planner controls** modal (visual reference for Breaks, Deliveries, and **Fit Route**).
- **Rationale:** See **[Design decisions](docs/DESIGN_DECISIONS.md)** for why Replace and Skip keep stop order fixed, how the finish target drives break slack, and what refreshed OSRM routing does and does not model.

### Limits and caveats

- **Desktop recommended:** Built for split-screen desktop/laptop viewports (`1280×720+`).
- **No live traffic:** Drive times are OSRM road estimates. Presets and bundled JSON imports use offline cached routes (`0` routing calls); **Skip** and **Replace** query live OSRM only for affected legs and roll back atomically on failure without substituting straight-line distance. Basemap tiles still require internet.
- **Overall finish target only:** **Fits budget** checks overall schedule slack against the planned finish; per-stop appointment windows are not modeled.
- **Unconfirmed venue details:** Restroom access, live daily hours, parking difficulty, and queue length are unverified in Overture Places.
- **Single active edit:** Only one dispatch edit is active at a time (a new **Skip** or **Replace** supersedes the prior one).

---

## Sample routes (offline JSON import)

To try additional Campbell / West San Jose scenarios offline (`0` OSRM calls), download any bundled JSON below, open **Route files → Import Route JSON** in the header, and select the file. You can also download the default 10-stop loop directly from **Route files → Download 10-Stop JSON**.

| Sample route | Repo / ZIP file | Stops | Extra time budget / Minimum break | What to look for |
| --- | --- | :---: | :---: | --- |
| **Easy choice** | [`campbell-8-stop-easy-choice.json`](public/examples/campbell-8-stop-easy-choice.json) | 8 | `15 min` / `8 min` | `21 Fits budget` under **All**. Filter **Coffee** to compare on-corridor stops (**Starbucks** Leg 8 or **Living Room Coffee Craft** Leg 5 at `14–15 min` left) against **Capital One Café** (Leg 1, `10 min` left). |
| **Stop now or later** | [`campbell-10-stop-now-or-later.json`](public/examples/campbell-10-stop-now-or-later.json) | 10 | `12 min` / `8 min` | Filter **Quick Food** and compare **Lori's Diner** (Leg 1, under `400 m` crow-flies yet `+5 min` driving, `7m 5s` **Tight**) against waiting for **Manresa Bread** (Leg 7, `12 min` **Fits budget**). |
| **No good fit** | [`campbell-12-stop-no-good-fit.json`](public/examples/campbell-12-stop-no-good-fit.json) | 12 | `11 min` / `10 min` | Keep **All** selected: `0 Fits budget` across all 17 candidates (closest is **Happi House Restaurants** on Leg 9 at `9m 25s`), and the app states **No break fits your current time budget**. |
| **10-Stop Public Landmark Loop** | [`campbell-10-delivery-route.json`](public/examples/campbell-10-delivery-route.json) | 10 | `15 min` / `8 min` | Reproduces the built-in **10-stop route** from the offline cache with zero OSRM calls (also available via **Route files → Download 10-Stop JSON**). |

From the hosted app, each file is also served at `/examples/<filename>` on `https://routebreak.vercel.app`. **Import Route JSON** supports only these bundled Campbell / West San Jose example routes.

---

## Run locally & developer guide

Tested with **Node.js `v22.23.4`** (`npm 10.9.9`). **No API keys or environment variables are required.**

```bash
npm ci
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000). For architecture, tests, production builds, Overture DuckDB extraction, OSRM cache regeneration, and deployment notes, see the **[Developer Guide](docs/DEVELOPMENT.md)**.

### Data attribution

- **Places:** [Overture Maps Foundation](https://overturemaps.org/) Places (`release 2026-11-18.0`, v2.0.0 schema, Campbell / West San Jose extract in [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson)) — multi-licensed under [`CDLA-Permissive-2.0`](licenses/CDLA-PERMISSIVE-2.0.txt) (Overture, Meta, Microsoft, BrightQuery, DAC, Uberall), [`Apache-2.0`](licenses/APACHE-2.0.txt) with [`Foursquare NOTICE`](licenses/FOURSQUARE-NOTICE.txt) (Foursquare, © Foursquare Labs, Inc.), and `CC0-1.0` (AllThePlaces).
- **Routing & Basemap:** [OSRM](https://project-osrm.org/) on [OpenStreetMap](https://www.openstreetmap.org/copyright) (`ODbL-1.0`) road data; [OpenFreeMap](https://openfreemap.org/) Liberty tiles (with CARTO Positron fallback) rendered in [MapLibre GL JS](https://maplibre.org/).
- **Full notices & license texts:** [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
