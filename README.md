# Delivery Break Planner

“I have a fixed delivery route. Can I fit a 10-minute break before my planned finish?”

**Live demo:** [https://routebreak.vercel.app/](https://routebreak.vercel.app/) *(desktop recommended; no installation or source ZIP required).*

---

## Try the 30-second demo

**What to watch for:** Dispatch cancels Stop 6, and the shorter drive gives the same Safeway break more time—flipping it from **Tight** to **Fits budget** without reordering deliveries or moving the break.

1. In the header beside the title, click **Try the 30-second demo**. The app loads **10-Stop Route (Campbell / West SJ)** from cache with **Overall Slack** at **12 min**, **Min Stop** at **10 min**, and **Safeway (`1305 S Winchester Blvd`, Leg 9)** already added as **Tight** (`9 min 37 sec available (10 min minimum)` / `9m 37s left`).
2. In **Fixed Itinerary**, click the highlighted **Skip** button.
3. Confirm **Stop 6: Campbell Community Center** is selected and click **Apply Skip (Live)**. The same **Safeway (`1305 S Winchester Blvd`, Leg 9)** break now shows **Fits budget** with about **13 min** available, and the demo bar updates to **Demo complete** with **Back to planner** and **Replay demo**.
4. Click **Undo** in the finish-target summary bar to reverse only the skip (restoring **Tight** at `9m 37s` while staying in the demo), **Replay demo** to restart from cache, or **Back to planner** to restore your previous route and settings.

If the full route isn’t visible, click **Fit Route** to bring it back into view.

---

## Try next

### Manual walkthrough (set up the same scenario yourself)

1. In the header, select **10-Stop Route (Campbell / West SJ)**. Set **Overall Slack** to **12 min** (`12m`) and **Min Stop** to **10 min**.
2. In **Search place…**, type `Safeway` and select **Safeway (`1305 S Winchester Blvd`, Leg 9)**. Click **Preview**, then **Add Break**—it shows **Tight** (`9 min 37 sec available (10 min minimum)`).
3. In **Fixed Itinerary**, click **Skip**, choose **Stop 6: Campbell Community Center**, and click **Apply Skip (Live)**. The same break flips to **Fits budget** (~13 min left); click **Undo** to restore **Tight**.

### Replace a delivery stop (live 2-leg recalculation)

With a break added, click **Replace** in **Fixed Itinerary** (or on an interior stop row when **Expanded**). Pick an interior stop and an uncached public landmark (*Campbell Park*, *San Jose City College*, or *John D. Morgan Park*) to preview its **Proposed replacement** pin on the map with zero routing calls, then click **Apply Replacement (Live)** to recalculate only the two adjacent legs against your original finish target. Click **Revert** anytime to restore the cached route offline.

### Sample routes (offline JSON import)

Download any bundled JSON below, click **Import Route JSON** in the header, and select the file to load the route and Overture candidates from the offline cache with zero OSRM calls (loading a new route resets active search, category, and leg filters to **All**).

- **From this repo or source ZIP:** open the files under `public/examples/`.
- **From the live app:** open `/examples/<filename>` on the live demo origin and save the JSON (or use **Download 10-Stop JSON** in the header for [`public/examples/campbell-10-delivery-route.json`](public/examples/campbell-10-delivery-route.json)).

| Sample route | Repo / ZIP file | Stops | Slack / Min Stop | What to click & what to look for |
| --- | --- | :---: | :---: | --- |
| **Easy choice** | [`public/examples/campbell-8-stop-easy-choice.json`](public/examples/campbell-8-stop-easy-choice.json) | 8 | `15 min` / `8 min` | With **All** selected, `21 Fits budget` appear. Filter **Coffee** and compare **Starbucks** (Leg 8) or **Living Room Coffee Craft** (Leg 5) against **Capital One Café** (Leg 1): on-corridor stops leave `14–15 min` vs `10 min` on Leg 1. |
| **Stop now or later** | [`public/examples/campbell-10-stop-now-or-later.json`](public/examples/campbell-10-stop-now-or-later.json) | 10 | `12 min` / `8 min` | Filter **Quick Food** and compare **Lori's Diner** (Leg 1) against **Manresa Bread** (Leg 7); also compare **Coffee** (**Academic Coffee** Leg 1 vs **Orchard Valley Coffee** Leg 7). **Lori's Diner** sits `<400 m` crow-flies from Leg 1 yet adds `+5 min` driving (`7m 5s` · **Tight**), while waiting for **Manresa Bread** on Leg 7 leaves `12 min` (**Fits budget**). |
| **No good fit** | [`public/examples/campbell-12-stop-no-good-fit.json`](public/examples/campbell-12-stop-no-good-fit.json) | 12 | `11 min` / `10 min` | Keep **All** selected. **0 Fits budget** across all 17 candidates (closest is **Happi House Restaurants** on Leg 9 at `9m 25s`, below the `10 min` minimum), and the app honestly shows **No break fits your current time budget**. |

---

## Limits and caveats

- **Desktop is recommended:** Built for laptop/desktop split-screen workflows (`1280×720+`).
- **Drive times are estimates without live traffic:** Built-in presets and bundled JSON imports use cached OSRM road times (`0` live routing calls); **Skip** and **Replace** query live OSRM only for the affected legs and roll back atomically on failure without substituting straight-line distance. Basemap tiles still require internet.
- **Overall finish target only:** **Fits budget** checks overall schedule slack against the planned finish—individual delivery appointment windows are not modeled.
- **Unconfirmed venue details:** Restroom access is unconfirmed in Overture Places, as are live daily opening hours, parking difficulty, and queue length.
- **Scope:** Only one live dispatch edit is active at a time (a new **Skip** or **Replace** supersedes the previous one). **Import Route JSON** supports only the bundled Campbell / West San Jose example routes.

### Data attribution

- **Places:** [Overture Maps Foundation](https://overturemaps.org/) Places (`release 2026-11-18.0`, v2.0.0 schema, Campbell / West San Jose extract in [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson)) — multi-licensed under [`CDLA-Permissive-2.0`](licenses/CDLA-PERMISSIVE-2.0.txt) (Overture, Meta, Microsoft, BrightQuery, DAC, Uberall), [`Apache-2.0`](licenses/APACHE-2.0.txt) (Foursquare, © Foursquare Labs, Inc.), and `CC0-1.0` (AllThePlaces).
- **Routing & Basemap:** [OSRM](https://project-osrm.org/) on [OpenStreetMap](https://www.openstreetmap.org/copyright) (`ODbL-1.0`) road data; [OpenFreeMap](https://openfreemap.org/) Liberty tiles (with CARTO Positron fallback) rendered in [MapLibre GL JS](https://maplibre.org/).
- **Full notices & license texts:** See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

## Run locally

Tested with **Node.js `v22.23.4`** (`npm 10.9.9`). **No API keys or environment variables are required.**

1. Unzip the source archive (or clone the repo) and open the project folder.
2. Install dependencies and start the dev server:

```bash
npm ci
npm run dev
```

3. Visit [http://localhost:3000](http://localhost:3000).

For architecture, unit tests, production builds, Overture DuckDB extraction, OSRM cache regeneration, and Vercel deployment instructions, see the **[Developer Guide](docs/DEVELOPMENT.md)**.
