# Third-Party Data & License Notices

This repository bundles a small geographic extract of **Overture Maps Places** data and precomputed **OSRM** road routes for Campbell and West San Jose, CA. Upstream attribution and license notices for the bundled data and runtime map/routing services are listed below.

---

## 1. Overture Maps Foundation — Places Theme (`release 2026-11-18.0`)

- **Bundled files:**
  - [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson) (233 place records)
  - Candidate subsets embedded in [`data/route_cache_campbell.json`](data/route_cache_campbell.json), [`data/route_cache_campbell_10.json`](data/route_cache_campbell_10.json), [`data/route_cache_campbell_8_easy.json`](data/route_cache_campbell_8_easy.json), [`data/route_cache_campbell_10_tradeoff.json`](data/route_cache_campbell_10_tradeoff.json), and [`data/route_cache_campbell_12_nofit.json`](data/route_cache_campbell_12_nofit.json)
- **Modifications from upstream release:** Filtered via [`scripts/extract_overture.sql`](scripts/extract_overture.sql) from Overture Maps Places v2.0.0 (`release 2026-11-18.0`) to bounding box `lon: -121.985..-121.925`, `lat: 37.285..37.335`, non-closed operating status, `confidence >= 0.70`, and break-relevant categories (`coffee_shop`, `cafe`, `coffee_roastery`, `bakery`, `bagel_shop`, `donut_shop`, `fast_food_restaurant`, `sandwich_shop`, `delicatessen`, `diner`, `supermarket`, `grocery_store`, `convenience_store`, `gas_station`), retaining original Overture GERS IDs and `sources` provenance records.
- **Upstream documentation:** https://docs.overturemaps.org/attribution/

Per-provider licenses reflected in the `sources_json` provenance records of [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson):

### A. Community Data License Agreement – Permissive, Version 2.0 (`CDLA-Permissive-2.0`)
- **Upstream contributors in this extract:** `Overture` (233), `Overture-signals` (199), `meta` (139), `Microsoft` (24), `BrightQuery` (23 places), `DAC` (18), `Uberall` (5 places)
- **License text:** [`licenses/CDLA-PERMISSIVE-2.0.txt`](licenses/CDLA-PERMISSIVE-2.0.txt) (also at https://cdla.dev/permissive-2-0/)
- **Notice:** Data provided © Overture Maps Foundation and respective upstream contributors under the CDLA-Permissive-2.0 license.

### B. Foursquare Open Source Places (`Apache-2.0`)
- **Upstream contributor in this extract:** `Foursquare` (14 places)
- **Full upstream NOTICE:** [`licenses/FOURSQUARE-NOTICE.txt`](licenses/FOURSQUARE-NOTICE.txt) (also at https://opensource.foursquare.com/places-notice-txt/)
- **Copyright / Attribution Notice:** © 2026 Foursquare Labs, Inc. All rights reserved (also cited as Copyright 2024 Foursquare Labs, Inc. in Overture’s attribution table). Included via Overture Maps Places (`2026-11-18.0`) under the Apache License, Version 2.0.
- **Modification Notice:** Foursquare data was transformed to the Overture schema by Overture Maps Foundation and then spatially filtered and column-projected on `2026-12-09` via [`scripts/extract_overture.sql`](scripts/extract_overture.sql) into [`data/overture_places_campbell.geojson`](data/overture_places_campbell.geojson) and derived route-cache files as documented above.
- **License text:** [`licenses/APACHE-2.0.txt`](licenses/APACHE-2.0.txt) (also at https://www.apache.org/licenses/LICENSE-2.0)

### C. AllThePlaces (`CC0-1.0`)
- **Upstream contributor in this extract:** `AllThePlaces` (12 places)
- **License:** Creative Commons Zero v1.0 Universal (`CC0-1.0`, https://creativecommons.org/publicdomain/zero/1.0/)

---

## 2. Routing, Basemap & Delivery Landmark Coordinates

- **OpenStreetMap (`ODbL-1.0`):** Road network geometries and driving times (precomputed in `data/route_cache_*.json`, including cached **Skip** and **Replace** legs) and public landmark coordinates are derived from OpenStreetMap data, © OpenStreetMap contributors, available under the Open Database License (https://www.openstreetmap.org/copyright).
- **OSRM:** Road driving estimates are computed via the Open Source Routing Machine (https://project-osrm.org/).
- **OpenFreeMap / OpenMapTiles:** Default vector basemap tiles are loaded from OpenFreeMap Liberty (`OpenFreeMap © OpenMapTiles Data from OpenStreetMap`, https://openfreemap.org/).
- **CARTO Positron (fallback):** Fallback raster tiles carry attribution `© OpenStreetMap contributors © CARTO`.
- **MapLibre GL JS:** Interactive map rendering via MapLibre GL JS (BSD-3-Clause, https://maplibre.org/).
