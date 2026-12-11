# Delivery Break Planner

Open [the live app](https://routebreak.vercel.app/) and click **Try the 30-second demo** in the header *(no installation or source ZIP is required)*.

**Delivery Break Planner** helps a delivery driver fit a single break stop into a fixed-order route without reordering deliveries, separating added driving time from actual stop time left. It also shows immediately whether that break still fits against the original finish target after dispatch skips or replaces a delivery stop mid-shift.

**The scenario:** you're a driver with a list of deliveries that must be done in order, in an area you don't know, and your schedule has a few spare minutes. You want one break (coffee, quick food, or a grocery or fuel stop that probably has a restroom) without making any later delivery late. The app lists nearby places and, for each one, shows how much extra driving it adds and how many minutes you'd actually get there.

### Terms used in the app

| Term | Meaning |
| --- | --- |
| **Stop** / **Leg** | A delivery stop, and the drive between two stops. **Leg 9** is the drive from Stop 8 to Stop 9; **Leg 1** starts at **S** (Start). |
| **Overall Slack** | Spare minutes in your schedule before you'd miss the finish target. After a Skip or Replace it is labelled **Original Slack**, because it stays anchored to the original finish target. |
| **Min Stop** | The least time you need at the break place for it to be worth stopping. |
| **Added drive** / **Stop time left** | Extra driving a detour costs, and the slack left over for the stop itself (slack minus added drive). |
| **Fits budget** | Stop time left is at least **Min Stop**. |
| **Tight** | Some time is left, but less than **Min Stop**. This covers anything from a few seconds short to almost the whole minimum, so read the minutes shown. |
| **Over Budget** | The detour alone uses up all of your slack. |
| **Skip** / **Replace** | Dispatch cancels a delivery, or swaps it for a new address. Only the affected road legs are re-routed live. |

---

## Try this first

Click **Try the 30-second demo**, then skip **Stop 6 (Campbell Community Center)** via **Skip** → **Apply Skip (Live)** to watch the same Safeway break go from **Tight** (`9 min 37 sec`) to **Fits budget** (~13 min), and click **Undo** to restore **Tight**.

**Manual walkthrough (fallback):**

1. In the header, select **10-Stop Route (Campbell / West SJ)**. Set **Overall Slack** to **12 min** (`12m`) and **Min Stop** to **10 min**.
2. In `Search place…`, search for `Safeway`. Three places match, and two are named just **Safeway**: scroll to the **third** result, **Safeway** at `1305 S Winchester Blvd` on **Leg 9** (not `950 W Hamilton Ave` on Leg 4). Click **Preview**, then **Add Break**. The break shows **Tight**: `9 min 37 sec available (10 min minimum)` (`9m 37s` left).
3. In **Fixed Itinerary**, click **Skip**, select **Stop 6: Campbell Community Center**, and click **Apply Skip (Live)**. The same Safeway break now shows **Fits budget**, with about **13 min** available. Click **Undo** in the finish-target summary bar to restore the original route offline.

If the full route isn’t visible, click Fit Route to bring it back into view.

---

## Try next

### Replace Delivery (live 2-leg recalculation)

With a break added, click **Replace** in **Fixed Itinerary** (or on an interior stop row when **Expanded**). Pick an interior stop and an uncached public landmark (*Campbell Park*, *San Jose City College*, or *John D. Morgan Park*) to preview its **Proposed replacement** pin on the map with zero routing calls, then click **Apply Replacement (Live)** to recalculate only the two adjacent road legs against your original finish target. Click **Revert** anytime to restore the cached route offline.

### Sample routes (offline JSON import)

Download any bundled example JSON below, click **Import Route JSON** in the header, and select the file to load the route and Overture break candidates from the offline cache with zero OSRM calls. Importing a route clears any search, category, or leg filter you set earlier.

- **From the live app:** save one of these files, then import it:
  - [campbell-8-stop-easy-choice.json](https://routebreak.vercel.app/examples/campbell-8-stop-easy-choice.json)
  - [campbell-10-stop-now-or-later.json](https://routebreak.vercel.app/examples/campbell-10-stop-now-or-later.json)
  - [campbell-12-stop-no-good-fit.json](https://routebreak.vercel.app/examples/campbell-12-stop-no-good-fit.json)
- **From this repo or the source ZIP:** open the file directly from `public/examples/`. (The header's **Download 10-Stop JSON** button downloads [`public/examples/campbell-10-delivery-route.json`](public/examples/campbell-10-delivery-route.json), the same route as the **10-Stop Route** preset.)

| Sample route | Repo / ZIP file | Stops | Slack / Min Stop | What to click & what to look for |
| --- | --- | :---: | :---: | --- |
| **Easy choice** | [`public/examples/campbell-8-stop-easy-choice.json`](public/examples/campbell-8-stop-easy-choice.json) | 8 | `15 min` / `8 min` | Filter **Coffee** and compare **Starbucks** (Leg 8) or **Living Room Coffee Craft** (Leg 5) against **Capital One Café** (Leg 1). Multiple breaks fit (`21 Fits budget` with **All** selected), but on-corridor options add `+<1`–`+1 min` driving (`14–15 min` left) vs `+5 min` driving (`10 min` left) on Leg 1. |
| **Stop now or later** | [`public/examples/campbell-10-stop-now-or-later.json`](public/examples/campbell-10-stop-now-or-later.json) | 10 | `12 min` / `8 min` | Filter **Quick Food** and compare **Lori's Diner** (Leg 1) against **Manresa Bread** (Leg 7); also compare **Coffee** (**Academic Coffee** Leg 1 vs **Orchard Valley Coffee** Leg 7). **Lori's Diner** sits `<400 m` crow-flies from Leg 1 yet adds `+5 min` driving (`7m 5s` · **Tight**), while waiting for **Manresa Bread** on Leg 7 adds `+<1 min` driving (`12 min` · **Fits budget**). |
| **No good fit** | [`public/examples/campbell-12-stop-no-good-fit.json`](public/examples/campbell-12-stop-no-good-fit.json) | 12 | `11 min` / `10 min` | Keep **All** filters. **0 Fits budget** across all 17 displayed candidates (closest is **Happi House Restaurants** on Leg 9 at `9m 25s`, below the `10 min` minimum). The app shows **No break fits your current time budget** instead of pushing a least-bad stop. |

---

## How it works and limits

- **Places & offline routing:** Break candidates come from a real **Overture Maps Places** extract (`2026-11-18.0`, 233 places in Campbell / West San Jose). Built-in presets and bundled JSON imports load precomputed **OSRM** road routes from `data/` with zero live routing calls.
- **Targeted live recalculation:** **Skip** queries OSRM only for the single bridged leg (`Prev → Next`), and **Replace** queries only the two adjacent legs (`Prev → Replacement` and `Replacement → Next`), plus the modified break leg if an active break sits on a changed leg. Routing failures roll back atomically and never substitute straight-line distance for driving time.
- **Single active dispatch edit:** Only one dispatch edit is active at a time—applying a new **Skip** or **Replace** recalculates from the cached baseline and supersedes the previous edit.
- **Scope & offline behavior:** **Import Route JSON** supports only the bundled Campbell / West San Jose example routes (no arbitrary imports or route re-optimization). Cached examples make no live routing requests, **but the map basemap requires internet** to load tiles.
- **Unverified data & estimates:** OSRM durations are road estimates without live traffic. Overture Places does not verify live daily hours, parking difficulty, queue length, or restroom access. **Fits budget** checks overall schedule slack only, not per-stop delivery appointment windows.

### Data attribution

- **Places:** [Overture Maps Foundation](https://overturemaps.org/) Places (`release 2026-11-18.0`, v2.0.0 schema), extracted via [`scripts/extract_overture.sql`](scripts/extract_overture.sql) into [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson).
- **Routing & Basemap:** [OSRM](https://project-osrm.org/) using [OpenStreetMap](https://www.openstreetmap.org/copyright) road data; [OpenFreeMap](https://openfreemap.org/) Liberty vector tiles (with Carto Positron raster fallback) rendered with [MapLibre GL JS](https://maplibre.org/).

---

## Run locally and developer guide

Use **Node.js 22** (tested with `v22.23.4` and `npm 10.9.9`). **No API keys or environment variables are required.**

1. Get the code, either by cloning the repository or by unzipping the source archive, and open the project folder:

```bash
git clone https://github.com/rdukb/delivery-break-planner.git
cd delivery-break-planner
```

2. Install dependencies and start the dev server:

```bash
npm ci
npm run dev
```

3. Visit [http://localhost:3000](http://localhost:3000).

For architecture, tests, production builds, Overture DuckDB extraction, OSRM cache regeneration, and Vercel deployment instructions, see the **[Developer guide](docs/DEVELOPMENT.md)**.
