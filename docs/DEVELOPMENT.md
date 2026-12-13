# Developer Guide

This guide covers the codebase architecture, verification commands, data extraction, precomputed route cache scripts, and Vercel deployment for **Delivery Break Planner**.

For a reviewer walkthrough and product limits, see [README.md](../README.md).

---

## Architecture Overview

Built with **Next.js 15 (App Router, TypeScript)**, **Tailwind CSS v4**, **MapLibre GL JS**, and **Vitest**.

| Path | Responsibility |
| --- | --- |
| [`src/app/page.tsx`](../src/app/page.tsx) | Loads baseline routes from `data/` for the client workspace. |
| [`src/app/api/route/route.ts`](../src/app/api/route/route.ts) | Uses cached driving routes for delivery changes and candidate detour checks. |
| [`src/app/api/evaluate/route.ts`](../src/app/api/evaluate/route.ts) | Evaluates candidates using bundled route data. |
| [`src/components/RoutePicker.tsx`](../src/components/RoutePicker.tsx) | Entry point for the Guided Demo and three planner routes. |
| [`src/components/BreakPlannerWorkspace.tsx`](../src/components/BreakPlannerWorkspace.tsx) | Starts a fresh plan for each selection or replay and manages break previews, added breaks and delivery changes. |
| [`src/components/HeaderBar.tsx`](../src/components/HeaderBar.tsx) | **Back to routes**, **Extra time budget**, **Minimum break**, active break, routing information and **Help**. |
| [`src/components/ItineraryStrip.tsx`](../src/components/ItineraryStrip.tsx) | Compact/Expanded fixed-order itinerary, one-line finish-target slack summary bar, and **Replace** / **Skip** triggers. |
| [`src/components/ReplaceDeliveryPanel.tsx`](../src/components/ReplaceDeliveryPanel.tsx) | Replacement selection, map preview and availability checks before applying changes. |
| [`src/components/RouteMap.tsx`](../src/components/RouteMap.tsx) | Stop actions, skip confirmation and tour controls. MapLibre GL JS loads OpenFreeMap Liberty tiles with a CARTO Positron fallback. |
| [`src/lib/evaluator.ts`](../src/lib/evaluator.ts) & [`src/lib/timeFormatting.ts`](../src/lib/timeFormatting.ts) | Cross-leg break insertion math, delivery-order-invariant timeline builder, and boundary-safe exact `min/sec` formatting. |
| [`src/lib/routeImport.ts`](../src/lib/routeImport.ts) | Strict offline JSON validation (`schemaVersion`, `format`, `region`, Campbell / West SJ bounds, and canonical stop-order fingerprint matching). |
| [`src/lib/cachedRouting.ts`](../src/lib/cachedRouting.ts) | Shared lookup for the planner and API. Matches the exact ordered waypoints of each road leg or detour against the bundled routes. |
| [`src/lib/replaceDelivery.ts`](../src/lib/replaceDelivery.ts) & [`src/lib/skipDelivery.ts`](../src/lib/skipDelivery.ts) | Check all required road legs and break detours before applying a change, then recalculate the time available against the original finish target. |
| [`src/data/itinerary.ts`](../src/data/itinerary.ts) & [`src/lib/routeCache.ts`](../src/lib/routeCache.ts) | Preset stops, Overture coverage bounds and loaders for the five baseline caches in `data/`. |

### Core Design Invariants

- **Fixed delivery order:** Previewing, adding, removing, replacing, or skipping a stop never reorders remaining delivery stops; skipped stops retain original numbering on remaining stops.
- **No straight-line drive fallback:** Straight-line distance is only used during offline cache generation to shortlist corridor candidates. The planner checks all required road legs and break detours before enabling **Apply**. Missing routes leave the itinerary, break and settings unchanged. No public routing service is contacted.
- **Exact second-level fit boundary:** Classification (`Fits budget`, `Tight`, `Over Budget`) runs on exact seconds (`time_left_sec` vs `min_stop_sec`), and formatting switches to exact minutes and seconds near cutoffs so displayed badges never contradict warnings.

---

## Tests, Checks, and Production Build

Tested on **Node.js `v22.23.4`** (`npm 10.9.9`).

```bash
# Install exact lockfile dependencies
npm ci

# Run all Vitest tests
npm test

# Watch mode during development
npm run test:watch

# TypeScript typecheck and ESLint
npm run typecheck
npm run lint

# Optimized production build and local production server
npm run build
npm start
```

### Local routing smoke test

Open the local app at [localhost:3000](http://localhost:3000). In the browser’s Network panel, confirm that these flows call neither `/api/route` nor an external routing service. The planner calculates edits locally. The basemap can still fetch online tiles. The `cachedRouting.test.ts` suite separately checks that the API handlers make zero upstream requests.

1. Choose **Guided Demo**. Follow the [walkthrough](../README.md#guided-demo-walkthrough) through **Revert**. The same Safeway break should go from **Tight** to **Fits budget** after Skip, return to **Tight** on Undo, lose more time after Replace and recover its original 9 min 37 sec on Revert. Choose **Replay Demo**, then **Back to routes**.
2. Open each planner tile below at its default time settings. Filter by the indicated leg, search for the place and choose **Add Break**. Select the stop on the map or in **Fixed Itinerary**, choose **Skip Stop**, then **Apply Skip**. Check the break and new leg, choose **Undo** and verify that the original route and break return. Use **Back to routes** between examples.

   | Tile | Add Break | Skip | Check before Undo |
   | --- | --- | --- | --- |
   | **10-stop route** | Shell on Leg 9 | Stop 9 | The break stays at Shell on the new leg from Stop 8 to Stop 10. |
   | **8-stop route** | Safeway on Leg 6 | Stop 2 | The route goes from Stop 1 to Stop 3. Safeway stays on the unchanged Leg 6. |
   | **12-stop route** | In **Filter by delivery leg**, choose **Leg 5**. Search for **Holder's Country Inn** (1424 Saratoga Ave) and choose **Add Break**. | Stop 3 | The break stays on Leg 5. Time increases from 8 min 44 sec to 9 min 4 sec, still below the 10-minute minimum. |

3. On the **12-stop route** after Undo, keep the break at Holder’s and choose **Skip Stop 2**. Confirm the planner explains the missing route, disables **Apply Skip** and offers **Cancel**. Cancel and confirm the itinerary, break and time settings are unchanged.
4. Reopen the **12-stop route** from the picker, add **BP** on Leg 1 and choose **Skip Stop 1**. The direct leg exists, but the detour through BP is missing. Confirm **Apply Skip** stays disabled and **Cancel** leaves BP on the original leg.
5. On the **8-stop route** with no break, select Stop 4 and choose **Replace Stop 4**. Select **San Jose City College**. Confirm **Apply Replacement** is disabled. Switch to **Campbell Park** and confirm it becomes available. Choose **Cancel** and verify that the plan stays unchanged.

### Test Suites (`src/lib/*.test.ts`)

- [`cachedRouting.test.ts`](../src/lib/cachedRouting.test.ts) — Exact cached routes, unavailable edits and protection against external routing calls.
- [`evaluator.test.ts`](../src/lib/evaluator.test.ts) — Fixed-order invariance, cross-leg selection, and `Fits` / `Tight` / `Over Budget` / `Route Unavailable` classification.
- [`overture.test.ts`](../src/lib/overture.test.ts) — Real Overture GeoJSON parsing, category mapping, and metadata integrity.
- [`routeImport.test.ts`](../src/lib/routeImport.test.ts) — Offline validation of the 10-stop sample JSON and strict rejection of malformed, out-of-region, or modified routes.
- [`sampleRoutes.test.ts`](../src/lib/sampleRoutes.test.ts) — Picker and header controls, schema, bounds, real GERS IDs and decision invariants for the 8-, 10-, and 12-stop sample routes.
- [`replaceDelivery.test.ts`](../src/lib/replaceDelivery.test.ts) — Two adjacent legs, finish-target adjustment, active-break recheck and failure handling.
- [`skipDelivery.test.ts`](../src/lib/skipDelivery.test.ts) — One bridged leg, saved time, active-break re-anchoring, failure handling and Undo.
- [`timeFormatting.test.ts`](../src/lib/timeFormatting.test.ts) — Exact `min/sec` boundary formatting preventing contradictory rounding near `minStop` and `0s`.
- [`workspaceUi.test.ts`](../src/lib/workspaceUi.test.ts) — Guided Demo progression, finish-target summary, map previews and delivery controls.

---

## Overture Data Extraction

The committed places file [`data/overture_places_campbell.geojson`](../data/overture_places_campbell.geojson) (233 real places inside `lon: -121.985..-121.925`, `lat: 37.285..37.335`) was generated from Overture Maps Places release `2026-11-18.0` (v2.0.0 schema).

You do **not** need DuckDB to run or deploy the app. To reproduce the GeoJSON extract locally from Overture S3:

```bash
duckdb < scripts/extract_overture.sql
```

Inspect [`scripts/extract_overture.sql`](../scripts/extract_overture.sql) for the exact S3 path, bounding box, confidence filter, and column projections.

---

## Regenerating Precomputed OSRM Caches

The planner loads the committed road routes in `data/`. The sample JSON links below are optional references for stop order and settings. The picker loads the routes directly.

| Route | Example JSON | Committed Cache |
| --- | --- | --- |
| 4-Stop Benchmark | *(internal benchmark)* | [`data/route_cache_campbell.json`](../data/route_cache_campbell.json) |
| Guided Demo landmark loop | [`public/examples/campbell-10-delivery-route.json`](../public/examples/campbell-10-delivery-route.json) | [`data/route_cache_campbell_10.json`](../data/route_cache_campbell_10.json) |
| 8-Stop Easy Choice | [`public/examples/campbell-8-stop-easy-choice.json`](../public/examples/campbell-8-stop-easy-choice.json) | [`data/route_cache_campbell_8_easy.json`](../data/route_cache_campbell_8_easy.json) |
| 10-Stop Now or Later | [`public/examples/campbell-10-stop-now-or-later.json`](../public/examples/campbell-10-stop-now-or-later.json) | [`data/route_cache_campbell_10_tradeoff.json`](../data/route_cache_campbell_10_tradeoff.json) |
| 12-Stop No Good Fit | [`public/examples/campbell-12-stop-no-good-fit.json`](../public/examples/campbell-12-stop-no-good-fit.json) | [`data/route_cache_campbell_12_nofit.json`](../data/route_cache_campbell_12_nofit.json) |

[`data/route_cache_campbell_edits.json`](../data/route_cache_campbell_edits.json) supplements the five baseline caches with six directed routes.

- **Guided Demo** uses Rosemary Elementary School → Campbell Library for Skip and both legs of George C. Payne Elementary School → Campbell Park → Campbell Community Center for Replace. The original Safeway detour on Leg 9 still applies.
- **10-stop route** uses Del Mar High School → Monroe Middle School and a separate detour between those stops via Shell.
- **8-stop route** uses Lynhaven Elementary School → George C. Payne Elementary School.
- **12-stop route** reuses the 88-second Boynton High School → Starbird Park leg from the 10-stop planner cache when skipping Stop 3. The two original legs take 65.2 and 42.9 seconds. The added drive to Holder’s on Leg 5 stays at 136.3 seconds.

Edits can reuse a baseline leg or break detour from any of the five route caches when every waypoint coordinate matches in order. Stop numbers alone are insufficient. See [available delivery changes](../README.md#available-delivery-changes) for the planner routes. Both routing and evaluation APIs reject `mode=live`.

The existing cache preparation scripts make many external requests and overwrite their output files. They are separate from the app, tests and production build. Use them only with a routing source approved for the volume and request rate. Do not run them against the public demo server as a smoke test.

- [`scripts/build_route_cache.ts`](../scripts/build_route_cache.ts) prepares the benchmark and Guided Demo baseline caches.
- [`scripts/build_sample_caches.ts`](../scripts/build_sample_caches.ts) prepares the three planner route caches and sample JSON files.

---

## Deploying to Vercel

Deploy directly from this repository with **zero environment variables or paid API keys**:

1. Import the repository into Vercel (auto-detects the default Next.js framework preset), or run `npx vercel` from the project root.
2. No build overrides are required (`next build` bundles the committed `data/*.json` caches and `public/examples/*.json` files).
3. To smoke-test an authorized deployment, open the route picker in a signed-out browser and repeat the local checks above.
