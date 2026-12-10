# Developer Guide

This guide covers the codebase architecture, verification commands, data extraction, precomputed route cache scripts, and Vercel deployment for **Delivery Break Planner**.

For a reviewer walkthrough and product limits, see [README.md](../README.md).

---

## Architecture Overview

Built with **Next.js 15 (App Router, TypeScript)**, **Tailwind CSS v4**, **MapLibre GL JS**, and **Vitest**.

| Path | Responsibility |
| --- | --- |
| [`src/app/page.tsx`](../src/app/page.tsx) | Server entry point loading all bundled offline route caches from `data/` and passing them to the client workspace. |
| [`src/app/api/route/route.ts`](../src/app/api/route/route.ts) | Server proxy to public OSRM used by live **Replace Delivery**, live **Skip Delivery**, and optional on-demand single-leg checks after a dispatch edit. |
| [`src/app/api/evaluate/route.ts`](../src/app/api/evaluate/route.ts) | Evaluation API endpoint supporting cached preset loading and route evaluation. |
| [`src/components/BreakPlannerWorkspace.tsx`](../src/components/BreakPlannerWorkspace.tsx) | Main viewport-locked split workspace orchestrating presets, offline JSON imports, break preview/add/remove state, and unified live dispatch edits. |
| [`src/components/HeaderBar.tsx`](../src/components/HeaderBar.tsx) | Route preset switcher, **Import Route JSON** / **Download 10-Stop JSON**, **Overall Slack** & **Min Stop** controls, active break pill, and routing provenance indicator. |
| [`src/components/ItineraryStrip.tsx`](../src/components/ItineraryStrip.tsx) | Compact/Expanded fixed-order itinerary, one-line finish-target slack summary bar, and **Replace** / **Skip** triggers. |
| [`src/components/ReplaceDeliveryPanel.tsx`](../src/components/ReplaceDeliveryPanel.tsx) & [`src/components/SkipDeliveryPanel.tsx`](../src/components/SkipDeliveryPanel.tsx) | Live dispatch-edit drawers with pre-apply map preview (`0` OSRM calls) and inline atomic failure alerts (`Retry` / `Cancel`). |
| [`src/components/RouteMap.tsx`](../src/components/RouteMap.tsx) | MapLibre GL JS canvas using keyless OpenFreeMap Liberty vector tiles with automatic Carto Positron raster fallback. |
| [`src/lib/evaluator.ts`](../src/lib/evaluator.ts) & [`src/lib/timeFormatting.ts`](../src/lib/timeFormatting.ts) | Cross-leg break insertion math, delivery-order-invariant timeline builder, and boundary-safe exact `min/sec` formatting. |
| [`src/lib/routeImport.ts`](../src/lib/routeImport.ts) | Strict offline JSON validation (`schemaVersion`, `format`, `region`, Campbell / West SJ bounds, and canonical stop-order fingerprint matching). |
| [`src/lib/replaceDelivery.ts`](../src/lib/replaceDelivery.ts) & [`src/lib/skipDelivery.ts`](../src/lib/skipDelivery.ts) | Adjacent-leg live OSRM orchestration, finish-target slack recalculation, active-break recheck, and atomic rollback helpers. |
| [`src/data/itinerary.ts`](../src/data/itinerary.ts) & [`src/lib/routeCache.ts`](../src/lib/routeCache.ts) | Preset stop definitions, Overture coverage bounds, and cache loaders for all 5 bundled caches in `data/`. |

### Core Design Invariants

- **Fixed delivery order:** Previewing, adding, removing, replacing, or skipping a stop never reorders remaining delivery stops; skipped stops retain original numbering on remaining stops.
- **No straight-line drive fallback:** Straight-line distance is only used during offline cache generation to shortlist corridor candidates. Runtime routing failures return explicit errors and roll back dispatch edits atomically.
- **Exact second-level fit boundary:** Classification (`Fits budget`, `Tight`, `Over Budget`) runs on exact seconds (`time_left_sec` vs `min_stop_sec`), and formatting switches to exact minutes and seconds near cutoffs so displayed badges never contradict warnings.

---

## Tests, Checks, and Production Build

Tested on **Node.js `v22.23.4`** (`npm 10.9.9`).

```bash
# Install exact lockfile dependencies
npm ci

# Run all Vitest unit tests (8 suites)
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

### Test Suites (`src/lib/*.test.ts`)

- [`evaluator.test.ts`](../src/lib/evaluator.test.ts) — Fixed-order invariance, cross-leg selection, and `Fits` / `Tight` / `Over Budget` / `Route Unavailable` classification.
- [`overture.test.ts`](../src/lib/overture.test.ts) — Real Overture GeoJSON parsing, category mapping, and metadata integrity.
- [`routeImport.test.ts`](../src/lib/routeImport.test.ts) — Offline 10-stop JSON import (`0` `fetch` calls) and strict rejection of malformed, out-of-region, or modified routes.
- [`sampleRoutes.test.ts`](../src/lib/sampleRoutes.test.ts) — Schema, bounds, `0`-fetch offline import, real GERS IDs, and decision invariants for the 8-, 10-, and 12-stop sample routes.
- [`replaceDelivery.test.ts`](../src/lib/replaceDelivery.test.ts) — 2-leg live call count, fixed finish-target slack squeeze, active-break recheck, and atomic rollback.
- [`skipDelivery.test.ts`](../src/lib/skipDelivery.test.ts) — 1-leg bridged live call count, saved-time slack expansion, active-break re-anchoring, atomic rollback, and zero-network Undo.
- [`timeFormatting.test.ts`](../src/lib/timeFormatting.test.ts) — Exact `min/sec` boundary formatting preventing contradictory rounding near `minStop` and `0s`.
- [`workspaceUi.test.ts`](../src/lib/workspaceUi.test.ts) — Compact default on multi-stop routes, collapsed finish-target summary, pre-apply map preview state, and persistent Replace/Skip visibility.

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

All preset and sample route caches are committed under `data/` and bundled in `public/examples/`:

| Route | Example JSON | Committed Cache |
| --- | --- | --- |
| 4-Stop Benchmark | *(built-in preset)* | [`data/route_cache_campbell.json`](../data/route_cache_campbell.json) |
| 10-Stop Route | [`public/examples/campbell-10-delivery-route.json`](../public/examples/campbell-10-delivery-route.json) | [`data/route_cache_campbell_10.json`](../data/route_cache_campbell_10.json) |
| 8-Stop Easy Choice | [`public/examples/campbell-8-stop-easy-choice.json`](../public/examples/campbell-8-stop-easy-choice.json) | [`data/route_cache_campbell_8_easy.json`](../data/route_cache_campbell_8_easy.json) |
| 10-Stop Now or Later | [`public/examples/campbell-10-stop-now-or-later.json`](../public/examples/campbell-10-stop-now-or-later.json) | [`data/route_cache_campbell_10_tradeoff.json`](../data/route_cache_campbell_10_tradeoff.json) |
| 12-Stop No Good Fit | [`public/examples/campbell-12-stop-no-good-fit.json`](../public/examples/campbell-12-stop-no-good-fit.json) | [`data/route_cache_campbell_12_nofit.json`](../data/route_cache_campbell_12_nofit.json) |

To regenerate caches politely against public OSRM (`router.project-osrm.org`):

```bash
# Rebuild 4-stop and 10-stop preset caches
npm run build:cache
# Or target only the 10-stop preset:
npx tsx scripts/build_route_cache.ts --preset=10

# Rebuild the 3 downloadable scenario JSONs and matching caches
npx tsx scripts/build_sample_caches.ts
```

Note: The three Replace Delivery landmarks (*Campbell Park*, *San Jose City College*, *John D. Morgan Park* in [`src/lib/replaceDelivery.ts`](../src/lib/replaceDelivery.ts)) are intentionally excluded from all route caches so live **Replace Delivery** always performs genuine live OSRM routing.

---

## Deploying to Vercel

Deploy directly from this repository with **zero environment variables or paid API keys**:

1. Import the repository into Vercel (auto-detects the default Next.js framework preset), or run `npx vercel` from the project root.
2. No build overrides are required (`next build` bundles the committed `data/*.json` caches and `public/examples/*.json` files).
3. After deploying to production, verify the live URL in a **signed-out / incognito browser** (checking basemap loading, the 10-stop Safeway + Skip Stop 6 flow, and downloading/importing a sample JSON from `/examples/...`), then replace the live demo placeholder in [README.md](../README.md).
