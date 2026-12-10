import fs from "node:fs";
import path from "node:path";
import {
  EXAMPLE_ROUTE_FORMAT,
  EXAMPLE_ROUTE_REGION,
  EXAMPLE_ROUTE_SCHEMA_VERSION,
  OVERTURE_COVERAGE_BBOX,
  OVERTURE_RELEASE,
  OVERTURE_SCHEMA_VERSION,
  ROUTE_PRESETS,
  SAFEWAY_WINCHESTER_GERS_ID,
  getStopById,
  type RoutePresetDefinition,
} from "../src/data/itinerary";
import { evaluateAllCandidates } from "../src/lib/evaluator";
import { pointToPolylineMeters, pointToSegmentMeters } from "../src/lib/geo";
import {
  parseOvertureGeoJson,
  type RawOvertureFeatureCollection,
} from "../src/lib/overture";
import {
  OSRM_BASE_URL,
  fetchOsrmRoute,
  sleep,
  type OsrmRouteResult,
} from "../src/lib/osrm";
import type {
  BaselineLegRoute,
  CachedCandidateEntry,
  CandidateLegRoute,
  ExampleRouteJson,
  LegIndex,
  LineStringGeometry,
  LngLat,
  OverturePlace,
  PlaceBreakNeed,
  PresetId,
  RouteCachePayload,
} from "../src/types/planner";

const GEOJSON_PATH = path.resolve(
  process.cwd(),
  "data/overture_places_campbell.geojson"
);
const REQUEST_DELAY_MS = 180;

const SAMPLE_PRESET_IDS: readonly PresetId[] = [
  "campbell-8-easy-choice",
  "campbell-10-now-or-later",
  "campbell-12-no-good-fit",
];

function roundGeometry(geometry: LineStringGeometry): LineStringGeometry {
  return {
    type: "LineString",
    coordinates: geometry.coordinates.map(([lon, lat]) => [
      Math.round(lon * 1e5) / 1e5,
      Math.round(lat * 1e5) / 1e5,
    ]),
  };
}

async function fetchOsrmWithRetry(
  waypoints: readonly LngLat[],
  retries = 3
): Promise<OsrmRouteResult> {
  let attempt = 0;
  while (attempt <= retries) {
    const res = await fetchOsrmRoute(waypoints, {
      timeoutMs: 12000,
      overview: "simplified",
    });
    if (res.ok) return res;
    attempt++;
    if (attempt <= retries) {
      await sleep(700 * attempt);
    } else {
      return res;
    }
  }
  return { ok: false, error: "Exhausted OSRM retries" };
}

async function fetchOsrmDurationTable(
  coords: readonly LngLat[]
): Promise<number[][] | null> {
  const coordStr = coords
    .map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`)
    .join(";");
  const url = `${OSRM_BASE_URL}/table/v1/driving/${coordStr}?annotations=duration`;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "DeliveryBreakPlanner/1.0 (Overture Maps Take-Home Demo)",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      durations?: number[][];
    };
    if (data.code !== "Ok" || !Array.isArray(data.durations)) {
      return null;
    }
    return data.durations;
  } catch {
    return null;
  }
}

function normalizeNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function deduplicatePlaces(places: OverturePlace[]): OverturePlace[] {
  const sorted = [...places].sort((a, b) => {
    if (a.id === SAFEWAY_WINCHESTER_GERS_ID) return -1;
    if (b.id === SAFEWAY_WINCHESTER_GERS_ID) return 1;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.id.localeCompare(b.id);
  });

  const kept: OverturePlace[] = [];
  for (const candidate of sorted) {
    if (/\batm\b/i.test(candidate.name)) continue;
    const key = normalizeNameKey(candidate.name);
    const duplicate = kept.find((existing) => {
      if (existing.id === candidate.id) return true;
      if (normalizeNameKey(existing.name) !== key) return false;
      const dist = pointToSegmentMeters(
        candidate.coordinates,
        existing.coordinates,
        existing.coordinates
      );
      return dist < 95;
    });
    if (!duplicate) {
      kept.push(candidate);
    }
  }
  return kept;
}

/**
 * Estimates each place's best-leg added driving seconds across all legs using OSRM Table API
 * (batched in chunks of <= 80 places to stay well under public OSRM's 100-coordinate limit).
 */
async function estimateMinAddedDriveSecViaTable(
  places: OverturePlace[],
  preset: RoutePresetDefinition,
  baselineLegs: BaselineLegRoute[]
): Promise<Map<string, { minAddedSec: number; bestLegIndex: LegIndex }>> {
  const stopCoords = preset.stops.map((s) => s.coordinates);
  const stopCount = stopCoords.length;
  const result = new Map<
    string,
    { minAddedSec: number; bestLegIndex: LegIndex }
  >();

  const chunkSize = 70;
  for (let start = 0; start < places.length; start += chunkSize) {
    const chunk = places.slice(start, start + chunkSize);
    const coords = [...stopCoords, ...chunk.map((p) => p.coordinates)];
    const matrix = await fetchOsrmDurationTable(coords);
    if (!matrix) {
      throw new Error(`OSRM Table API failed for ${preset.id}`);
    }

    for (let i = 0; i < chunk.length; i++) {
      const pIdx = stopCount + i;
      let minAddedSec = Infinity;
      let bestLegIndex: LegIndex = 1;

      for (const leg of preset.legs) {
        const fromIdx = leg.legIndex - 1;
        const toIdx = leg.legIndex;
        const baseDur = baselineLegs[leg.legIndex - 1].durationSec;
        const d1 = matrix[fromIdx]?.[pIdx];
        const d2 = matrix[pIdx]?.[toIdx];
        if (typeof d1 === "number" && typeof d2 === "number") {
          const added = Math.max(0, d1 + d2 - baseDur);
          if (added < minAddedSec) {
            minAddedSec = added;
            bestLegIndex = leg.legIndex;
          }
        }
      }

      result.set(chunk[i].id, { minAddedSec, bestLegIndex });
    }
    await sleep(REQUEST_DELAY_MS);
  }

  return result;
}

function writeExampleRouteJson(preset: RoutePresetDefinition) {
  if (!preset.exampleJsonFileName) return;
  const outPath = path.resolve(
    process.cwd(),
    "public",
    "examples",
    preset.exampleJsonFileName
  );
  const [startStop, ...deliveryStops] = preset.stops;

  const json: ExampleRouteJson = {
    schemaVersion: EXAMPLE_ROUTE_SCHEMA_VERSION,
    format: EXAMPLE_ROUTE_FORMAT,
    region: EXAMPLE_ROUTE_REGION,
    bounds: OVERTURE_COVERAGE_BBOX,
    presetId: preset.id,
    name: preset.name,
    description: preset.description,
    defaults: {
      slackMinutes: preset.defaults.slackMinutes,
      minStopMinutes: preset.defaults.minStopMinutes,
    },
    start: {
      id: startStop.id,
      label: startStop.name,
      address: startStop.address,
      coordinates: startStop.coordinates,
    },
    stops: deliveryStops.map((s, idx) => ({
      id: s.id,
      order: idx + 1,
      label: s.name,
      address: s.address,
      coordinates: s.coordinates,
    })),
  };

  fs.writeFileSync(outPath, JSON.stringify(json, null, 2) + "\n", "utf8");
  console.log(`Wrote downloadable example JSON: ${outPath}`);
}

function selectCandidatesForSample(
  preset: RoutePresetDefinition,
  deduped: OverturePlace[],
  baselineLegs: BaselineLegRoute[],
  tableEstimates: Map<string, { minAddedSec: number; bestLegIndex: LegIndex }>
): Array<{
  place: OverturePlace;
  selectionReason: string;
  distByLegSegment: Record<number, number>;
}> {
  const scored = deduped.map((place) => {
    const distByLegSegment: Record<number, number> = {};
    let minPolylineDist = Infinity;
    for (const leg of preset.legs) {
      const from = getStopById(leg.fromStopId, preset.stops).coordinates;
      const to = getStopById(leg.toStopId, preset.stops).coordinates;
      distByLegSegment[leg.legIndex] = Math.round(
        pointToSegmentMeters(place.coordinates, from, to)
      );
      const base = baselineLegs[leg.legIndex - 1];
      const polyDist = pointToPolylineMeters(
        place.coordinates,
        base.geometry.coordinates
      );
      if (polyDist < minPolylineDist) minPolylineDist = polyDist;
    }
    const est = tableEstimates.get(place.id) ?? {
      minAddedSec: Infinity,
      bestLegIndex: 1,
    };
    return {
      place,
      distByLegSegment,
      minPolylineDist: Math.round(minPolylineDist),
      estAddedSec: est.minAddedSec,
      estBestLeg: est.bestLegIndex,
    };
  });

  const selected = new Map<
    string,
    {
      place: OverturePlace;
      selectionReason: string;
      distByLegSegment: Record<number, number>;
    }
  >();

  const add = (item: (typeof scored)[number], reason: string) => {
    if (!selected.has(item.place.id)) {
      selected.set(item.place.id, {
        place: item.place,
        selectionReason: reason,
        distByLegSegment: item.distByLegSegment,
      });
    }
  };

  const countNeed = (need: PlaceBreakNeed) =>
    Array.from(selected.values()).filter((v) => v.place.breakNeed === need)
      .length;

  const canAddBrand = (name: string) =>
    Array.from(selected.values()).filter(
      (e) => normalizeNameKey(e.place.name) === normalizeNameKey(name)
    ).length < 2;

  if (preset.id === "campbell-12-no-good-fit") {
    // 12-stop No Good Fit (defaults: 11m slack / 10m min stop -> 1m driving allowance):
    // Select 18 balanced real Overture candidates along nearby arterials whose real OSRM detour
    // across all 12 legs is >= 95s (+1.6 min to +10 min), so 0 candidates fit honestly!
    const safeway = scored.find((s) => s.place.id === SAFEWAY_WINCHESTER_GERS_ID);
    if (safeway && safeway.estAddedSec >= 90) {
      add(safeway, "Corridor anchor (exceeds 1m driving allowance -> Tight)");
    }

    // Include 3 unverified places with >= 95s detour
    for (const item of scored
      .filter(
        (s) =>
          s.place.operatingStatus === "unverified" &&
          s.estAddedSec >= 95 &&
          s.estAddedSec <= 780
      )
      .sort((a, b) => a.estAddedSec - b.estAddedSec)) {
      if (selected.size >= 4) break;
      if (canAddBrand(item.place.name)) {
        add(item, "Unverified corridor candidate (exceeds 1m driving budget)");
      }
    }

    // Balance 6 Coffee, 6 Quick Food, 6 Grocery/Fuel (18 total), spanning +1.6m..+12m detours
    // so the user sees Tight (including near-cutoff 9m XXs) AND Over Budget, with 0 Fits!
    for (const need of [
      "coffee",
      "quick_food",
      "grocery_restroom",
    ] as PlaceBreakNeed[]) {
      // Pick 4 Tight-range (+95s..+420s) + 2 Over-Budget-range (+600s..+900s) per category
      const tightPool = scored
        .filter(
          (s) =>
            !selected.has(s.place.id) &&
            s.place.breakNeed === need &&
            s.estAddedSec >= 95 &&
            s.estAddedSec <= 480
        )
        .sort((a, b) => a.estAddedSec - b.estAddedSec);

      for (const item of tightPool) {
        if (countNeed(need) >= 4) break;
        if (!canAddBrand(item.place.name)) continue;
        add(item, "Tight-shift candidate (no fit at 11m slack / 10m min stop)");
      }

      const overPool = scored
        .filter(
          (s) =>
            !selected.has(s.place.id) &&
            s.place.breakNeed === need &&
            s.estAddedSec >= 540
        )
        .sort((a, b) => a.estAddedSec - b.estAddedSec);

      for (const item of overPool) {
        if (countNeed(need) >= 6) break;
        if (!canAddBrand(item.place.name)) continue;
        add(item, "High-detour corridor candidate");
      }
    }

    return Array.from(selected.values());
  }

  // For 8-stop Easy Choice and 10-stop Now-or-Later:
  // Always include Safeway Winchester
  const safeway = scored.find((s) => s.place.id === SAFEWAY_WINCHESTER_GERS_ID);
  if (safeway) {
    add(safeway, "Pinned corridor anchor (Safeway Winchester)");
  }

  // For 10-stop Now-or-Later, explicitly pin early-leg crow-flies traps (Academic Coffee & Wienerschnitzel on Leg 1)
  // AND low-detour later-leg coffee/food stops (Orchard Valley Coffee, Living Room Coffee Craft, The Coffee Shack)
  if (preset.id === "campbell-10-now-or-later") {
    const pinnedNames = [
      "Academic Coffee",
      "Wienerschnitzel",
      "Orchard Valley Coffee",
      "Living Room Coffee Craft",
      "The Coffee Shack",
      "Bloom Bagels",
      "Ike's Love and Sandwiches",
    ];
    for (const targetName of pinnedNames) {
      const match = scored
        .filter(
          (s) =>
            !selected.has(s.place.id) &&
            s.place.name.toLowerCase() === targetName.toLowerCase()
        )
        .sort((a, b) => b.place.confidence - a.place.confidence)[0];
      if (match) {
        add(match, `Pinned stop-now-or-later contrast (${targetName})`);
      }
    }
  }

  // For 8-stop Easy Choice, pin clear low-detour AND mid-detour Fits options in Coffee & Quick Food
  if (preset.id === "campbell-8-easy-choice") {
    const pinnedNames = [
      "Living Room Coffee Craft",
      "Dunkin'",
      "Academic Coffee",
      "Winchester Coffee House",
      "Ike's Love and Sandwiches",
      "Wienerschnitzel",
    ];
    for (const targetName of pinnedNames) {
      const match = scored
        .filter(
          (s) =>
            !selected.has(s.place.id) &&
            s.place.name.toLowerCase() === targetName.toLowerCase()
        )
        .sort((a, b) => b.place.confidence - a.place.confidence)[0];
      if (match) {
        add(match, `Pinned easy-choice comparison (${targetName})`);
      }
    }
  }

  // Ensure at least 3 unverified places near corridor
  for (const item of scored
    .filter(
      (s) =>
        !selected.has(s.place.id) &&
        s.place.operatingStatus === "unverified" &&
        s.minPolylineDist <= 1200
    )
    .sort((a, b) => a.estAddedSec - b.estAddedSec)) {
    const unvCount = Array.from(selected.values()).filter(
      (v) => v.place.operatingStatus === "unverified"
    ).length;
    if (unvCount >= 3) break;
    if (canAddBrand(item.place.name)) {
      add(item, "Corridor candidate (Overture status: unverified)");
    }
  }

  // Fill balanced 18–21 candidates total (6–7 per need): mix of fast corridor stops + moderate detours
  const targetPerNeed = 7;
  for (const need of [
    "coffee",
    "quick_food",
    "grocery_restroom",
  ] as PlaceBreakNeed[]) {
    const pool = scored
      .filter(
        (s) =>
          !selected.has(s.place.id) &&
          s.place.breakNeed === need &&
          s.minPolylineDist <= 2200
      )
      .sort((a, b) => a.estAddedSec - b.estAddedSec);

    // Grab low-detour options first
    for (const item of pool) {
      if (countNeed(need) >= targetPerNeed - 2) break;
      if (!canAddBrand(item.place.name)) continue;
      add(item, `Low-detour corridor candidate (Leg ${item.estBestLeg})`);
    }

    // Grab 2 moderate/high-detour options per need to create genuine trade-offs
    const higherPool = pool.filter((s) => s.estAddedSec >= 240);
    for (const item of higherPool) {
      if (countNeed(need) >= targetPerNeed) break;
      if (!canAddBrand(item.place.name)) continue;
      add(item, `Higher-detour trade-off candidate (Leg ${item.estBestLeg})`);
    }
  }

  return Array.from(selected.values());
}

async function buildSamplePreset(
  presetId: PresetId,
  deduped: OverturePlace[],
  sourceGeoJsonCount: number
) {
  const preset = ROUTE_PRESETS[presetId];
  console.log(`\n=======================================================`);
  console.log(`Building sample route: ${preset.name} (${preset.legs.length} legs)`);
  console.log(`=======================================================`);

  // 1. Write downloadable example JSON
  writeExampleRouteJson(preset);

  // 2. Route all baseline legs via OSRM
  const baselineLegs: BaselineLegRoute[] = [];
  for (const leg of preset.legs) {
    const from = getStopById(leg.fromStopId, preset.stops);
    const to = getStopById(leg.toStopId, preset.stops);
    const res = await fetchOsrmWithRetry([from.coordinates, to.coordinates]);
    if (!res.ok) {
      throw new Error(`Baseline OSRM failed on ${leg.label}: ${res.error}`);
    }
    baselineLegs.push({
      legIndex: leg.legIndex,
      durationSec: res.durationSec,
      distanceMeters: res.distanceMeters,
      geometry: roundGeometry(res.geometry),
    });
    await sleep(REQUEST_DELAY_MS);
  }

  const baselineTotalDurationSec =
    Math.round(baselineLegs.reduce((sum, l) => sum + l.durationSec, 0) * 10) /
    10;
  const baselineTotalDistanceMeters = baselineLegs.reduce(
    (sum, l) => sum + l.distanceMeters,
    0
  );
  console.log(
    `Baseline: ${(baselineTotalDurationSec / 60).toFixed(1)} min (${(baselineTotalDistanceMeters / 1000).toFixed(2)} km)`
  );

  // 3. Pre-screen all places with OSRM Table API
  const tableEstimates = await estimateMinAddedDriveSecViaTable(
    deduped,
    preset,
    baselineLegs
  );

  // 4. Select curated candidates for this route's decision story
  const shortlist = selectCandidatesForSample(
    preset,
    deduped,
    baselineLegs,
    tableEstimates
  );
  console.log(`Selected ${shortlist.length} real Overture candidates.`);

  // 5. Route EVERY candidate across ALL legs via OSRM Route API
  const candidates: CachedCandidateEntry[] = [];
  for (let i = 0; i < shortlist.length; i++) {
    const { place, selectionReason, distByLegSegment } = shortlist[i];
    const legRoutes: Record<number, CandidateLegRoute> = {};
    let bestLeg: LegIndex | null = null;
    let bestAdded = Infinity;

    for (const leg of preset.legs) {
      const from = getStopById(leg.fromStopId, preset.stops);
      const to = getStopById(leg.toStopId, preset.stops);
      const base = baselineLegs[leg.legIndex - 1];

      const res = await fetchOsrmWithRetry([
        from.coordinates,
        place.coordinates,
        to.coordinates,
      ]);

      if (res.ok) {
        const addedDriveSec = Math.max(
          0,
          Math.round((res.durationSec - base.durationSec) * 10) / 10
        );
        const addedDistanceMeters = Math.max(
          0,
          res.distanceMeters - base.distanceMeters
        );
        legRoutes[leg.legIndex] = {
          legIndex: leg.legIndex,
          status: "ok",
          detourDurationSec: res.durationSec,
          detourDistanceMeters: res.distanceMeters,
          addedDriveSec,
          addedDistanceMeters,
          straightLineToSegmentMeters: distByLegSegment[leg.legIndex],
          geometry: roundGeometry(res.geometry),
        };
        if (addedDriveSec < bestAdded) {
          bestAdded = addedDriveSec;
          bestLeg = leg.legIndex;
        }
      } else {
        legRoutes[leg.legIndex] = {
          legIndex: leg.legIndex,
          status: "unavailable",
          detourDurationSec: null,
          detourDistanceMeters: null,
          addedDriveSec: null,
          addedDistanceMeters: null,
          straightLineToSegmentMeters: distByLegSegment[leg.legIndex],
          geometry: null,
          error: res.error,
        };
      }

      await sleep(REQUEST_DELAY_MS);
    }

    // For 12-stop No Good Fit, verify exact OSRM detour also exceeds the 1m driving allowance
    if (
      presetId === "campbell-12-no-good-fit" &&
      bestAdded <= (preset.defaults.slackMinutes - preset.defaults.minStopMinutes) * 60
    ) {
      console.log(
        `  [skipping ${place.name} from 12-stop no-fit cache because exact OSRM addedDrive=${bestAdded}s <= 60s]`
      );
      continue;
    }

    candidates.push({
      place,
      legRoutes,
      bestCachedLegIndex: bestLeg,
      selectionReason,
    });
    console.log(
      `  [${String(i + 1).padStart(2, "0")}/${shortlist.length}] ${place.name} (${place.breakNeed}, ${place.operatingStatus}) -> Best Leg ${bestLeg}: +${(bestAdded / 60).toFixed(1)}m (${bestAdded}s)`
    );
  }

  const payload: RouteCachePayload = {
    presetId: preset.id,
    presetName: preset.name,
    presetDescription: preset.description,
    bounds: OVERTURE_COVERAGE_BBOX,
    metadata: {
      overtureRelease: OVERTURE_RELEASE,
      overtureSchemaVersion: OVERTURE_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      osrmEndpoint: OSRM_BASE_URL,
      osrmProfile: "driving",
      candidateCount: candidates.length,
      sourceGeoJsonCount,
      presetId: preset.id,
    },
    stops: [...preset.stops],
    legs: [...preset.legs],
    baselineLegs,
    baselineTotalDurationSec,
    baselineTotalDistanceMeters,
    candidates,
  };

  const outCachePath = path.resolve(process.cwd(), "data", preset.cacheFileName);
  const serialized = JSON.stringify(payload);
  fs.writeFileSync(outCachePath, serialized, "utf8");
  console.log(
    `Wrote cache: ${outCachePath} (${(serialized.length / 1024).toFixed(0)} KB)`
  );

  // Verify exact evaluation counts at preset defaults
  const evaluated = evaluateAllCandidates(
    candidates,
    baselineLegs,
    preset.legs,
    {
      slackBudgetSec: preset.defaults.slackMinutes * 60,
      minStopSec: preset.defaults.minStopMinutes * 60,
      needFilter: "all",
      legFilter: "all",
    }
  );
  const fits = evaluated.filter((c) => c.fitStatus === "fits");
  const tight = evaluated.filter((c) => c.fitStatus === "tight");
  const over = evaluated.filter((c) => c.fitStatus === "over_budget");
  console.log(
    `Verified at defaults (${preset.defaults.slackMinutes}m slack / ${preset.defaults.minStopMinutes}m min stop): ${fits.length} Fits · ${tight.length} Tight · ${over.length} Over`
  );
  for (const top of evaluated.slice(0, 6)) {
    console.log(
      `   * ${top.place.name} (${top.place.breakNeed}) | ${top.fitStatus} | Leg ${top.selectedLeg.legIndex} | +${Math.round(top.addedDriveSec ?? 0)}s drive | ${Math.round(top.timeLeftSec ?? 0)}s left | crow=${top.selectedLeg.straightLineToSegmentMeters}m`
    );
  }
}

async function main() {
  const raw = JSON.parse(
    fs.readFileSync(GEOJSON_PATH, "utf8")
  ) as RawOvertureFeatureCollection;
  const parsed = parseOvertureGeoJson(raw);
  const deduped = deduplicatePlaces(parsed);
  console.log(
    `Loaded ${parsed.length} real Overture places (${deduped.length} deduplicated, non-ATM).`
  );

  for (const presetId of SAMPLE_PRESET_IDS) {
    await buildSamplePreset(presetId, deduped, parsed.length);
  }
}

main().catch((err) => {
  console.error("Sample cache build failed:", err);
  process.exit(1);
});
