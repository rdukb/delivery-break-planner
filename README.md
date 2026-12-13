# Delivery Break Planner (Routebreak)

**Choose a route and find a break that fits before you finish.** Routebreak keeps your deliveries in order and shows how much time a break would leave before your planned finish.

## Start at the route picker

Choose **Guided Demo** for a three-step walkthrough, or select a route to start planning. All four choices use cached driving estimates for Campbell / West San Jose.

| Tile | Estimated drive | Extra time budget | Minimum break | What to try |
| --- | ---: | ---: | ---: | --- |
| **Guided Demo** | 39 min | 12 min | 10 min | Follow the Safeway walkthrough on the public landmark loop. |
| **10-stop route** | 40 min | 12 min | 8 min | Add Shell on Leg 9, skip Stop 9, then **Undo**. |
| **8-stop route** | 25 min | 15 min | 8 min | Add Safeway on Leg 6, skip Stop 2, then **Undo**. |
| **12-stop route** | 32 min | 11 min | 10 min | Set **Filter by delivery leg** to **Leg 5**. Search for **Holder's Country Inn** (1424 Saratoga Ave), choose **Add Break**, skip **Stop 3**, then **Undo**. Break time goes from 8 min 44 sec to 9 min 4 sec and back to 8 min 44 sec, always below the minimum. |

Use **Back to routes** to return to the picker. Choosing a tile starts a fresh plan with the settings above. With a keyboard, use **Tab** to move between tiles and **Enter** or **Space** to open one.

[Public app](https://routebreak.vercel.app/) · [Run locally](#run-locally--developer-guide) · Desktop recommended for the planner (1280 × 720 or larger).

---

If you see **Map unavailable**, select stops in **Fixed Itinerary**. The tour and cached planner still work without WebGL. **Find a break** shows the same places, and you can preview or add a break without the map.

## Guided demo walkthrough

Choose **Guided Demo** on the picker. Follow the highlighted controls with a click or press **Enter** as focus moves to each step. The tour starts with no break added. It uses cached road routes for both delivery changes. Safeway stays on Leg 9 throughout.

1. **Add a break.** Find **Safeway** at 1305 S Winchester Blvd on Leg 9. Select **Preview**, then **Add Break**. The detour adds about 2 minutes of driving, leaving **9 min 37 sec** for the break. That is **Tight**, 23 seconds below the 10-minute minimum.
2. **Skip and undo.** Select **Stop 6** (Campbell Community Center) in **Fixed Itinerary** or on the map. Choose **Skip Stop 6**, then **Apply Skip**. Driving directly from Stop 5 to Stop 7 saves about 3 minutes. The same Safeway break now **Fits budget** with **12 min 36 sec** available. Select **Undo** to restore Stop 6 and return to **Tight** (9 min 37 sec).
3. **Replace and revert.** Select **Stop 5** (Rosemary Elementary School) in **Fixed Itinerary** or on the map, choose **Replace Stop 5**, keep **Campbell Park** selected and choose **Apply Replacement**. The extra driving leaves **4 min 12 sec** for Safeway, **Too short** by 5 min 48 sec. Select **Revert** to restore Stop 5 and the original 9 min 37 sec, then look for **Walkthrough complete**.

Choose **Back to routes** to return to the **Guided Demo** tile or **Replay Demo** to restart. Both actions are available throughout the tour.

---

## Using the planner

- Adjust **Extra time budget** to set the time available for both the detour and the break. Set **Minimum break** to the shortest useful stop. **Tight** means up to 1 minute short. **Too short** means a larger gap. A skip can free up driving time without changing the budget you set.
- Filter by category or leg, or search by place name. Choose **Preview** to see the detour and remaining break time without changing your plan.
- Choose **Compare legs** on the preview card to compare drive and break times for the same place. Select a leg to preview it. Close the dialog or press **Esc** to return to **Compare legs** with your preview, filters, results scroll position and any added break intact.
- **Add Break** puts the previewed break on your itinerary. **Replace break** swaps out the named break even if filters hide it.
- **Dismiss** clears only the preview and refits the map when available. **Remove** takes the added break off your itinerary and keeps any delivery edits.
- When the map is available, use **Fit Route** to bring the delivery stops back into view. Open **Help** for a guide to the controls or **Data & routing** for sources and driving estimates. After a delivery change, this control reads **Cached OSRM**.
- See [Design decisions](docs/DESIGN_DECISIONS.md) for how the finish target and delivery changes affect your available time.

### Available delivery changes

These edits have cached road routes. An added or previewed break on a changed leg also needs a cached detour through that place.

| Planner route | Stops you can skip | Stop you can replace with Campbell Park |
| --- | --- | --- |
| 10-stop | 6 or 9 | 5 |
| 8-stop | 2 | 4 |
| 12-stop | 1, 3 or 10 | 7 |

If any route is missing, the planner explains why **Apply** is disabled. Choose **Cancel** or change the selection. Your route, break and settings stay unchanged.

### Limits and caveats

- **Cached road estimates.** Routebreak uses precomputed OSRM road geometry and driving times. Planning and delivery changes make no outbound routing requests. Drive times exclude live traffic. The basemap still needs an internet connection.
- **Overall finish target only:** **Fits budget** checks overall schedule slack against the planned finish; per-stop appointment windows are not modeled.
- **Unconfirmed venue details:** Restroom access, live daily hours, parking difficulty, and queue length are unverified in Overture Places.
- **Single active edit:** Only one dispatch edit is active at a time (a new **Skip** or **Replace** supersedes the prior one).

---

## Optional sample files

These JSON files are provided for reference. The picker loads each route directly.

- [10-stop route – Stop now or later](public/examples/campbell-10-stop-now-or-later.json)
- [8-stop route – Easy choice](public/examples/campbell-8-stop-easy-choice.json)
- [12-stop route – No good fit](public/examples/campbell-12-stop-no-good-fit.json)
- [Public landmark loop](public/examples/campbell-10-delivery-route.json) uses the same stops as the Guided Demo. The tour sets its own 12-minute budget and 10-minute minimum.

---

## Run locally & developer guide

Tested with **Node.js `v22.23.4`** (`npm 10.9.9`). **No API keys or environment variables are required.**

```bash
npm ci
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000). For architecture, tests, production builds, Overture DuckDB extraction, OSRM cache regeneration, and deployment notes, see the **[Developer Guide](docs/DEVELOPMENT.md)**.

Rajesh built Routebreak with [AI assistance](docs/DESIGN_DECISIONS.md#ai-assistance).

### Data attribution

- **Places:** [Overture Maps Foundation](https://overturemaps.org/) Places (`release 2026-11-18.0`, v2.0.0 schema, Campbell / West San Jose extract in [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson)) — multi-licensed under [`CDLA-Permissive-2.0`](licenses/CDLA-PERMISSIVE-2.0.txt) (Overture, Meta, Microsoft, BrightQuery, DAC, Uberall), [`Apache-2.0`](licenses/APACHE-2.0.txt) with [`Foursquare NOTICE`](licenses/FOURSQUARE-NOTICE.txt) (Foursquare, © Foursquare Labs, Inc.), and `CC0-1.0` (AllThePlaces).
- **Routing & basemap.** [OSRM](https://project-osrm.org/) driving estimates use road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (`ODbL-1.0`). [MapLibre GL JS](https://maplibre.org/) renders [OpenFreeMap](https://openfreemap.org/) Liberty tiles with a CARTO Positron fallback. [Report a map issue](https://www.openstreetmap.org/fixthemap).
- **Full notices & license texts:** [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
