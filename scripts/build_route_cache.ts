import fs from "node:fs";
import path from "node:path";
import {
  OVERTURE_COVERAGE_BBOX,
  OVERTURE_RELEASE,
  OVERTURE_SCHEMA_VERSION,
  ROUTE_PRESETS,
  SAFEWAY_WINCHESTER_GERS_ID,
  getStopById,
  type RoutePresetDefinition,
} from "../src/data/itinerary";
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

const REQUEST_DELAY_MS = 210;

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
    const res = await fetchOsrmRoute(waypoints, { timeoutMs: 12000 });
    if (res.ok) return res;
    attempt++;
    if (attempt <= retries) {
      const backoff = 700 * attempt;
      console.warn(
        `  OSRM retry ${attempt}/${retries} (${res.error}), waiting ${backoff}ms...`
      );
      await sleep(backoff);
    } else {
      return res;
    }
  }
  return { ok: false, error: "Exhausted OSRM retries" };
}

/**
 * Fetches OSRM Table driving duration matrix (in seconds) for all route stops + candidates
 * in a single polite request. Used to rank legs efficiently before fetching exact route geometries.
 */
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

interface ScoredPlace {
  place: OverturePlace;
  minPolylineDistMeters: number;
  nearestLegIndex: LegIndex;
  distByLegSegment: Record<number, number>;
  isHighwayOrBacktrackTrap: boolean;
}

function selectShortlist(
  places: OverturePlace[],
  preset: RoutePresetDefinition,
  baselineLegs: BaselineLegRoute[]
): Array<{
  place: OverturePlace;
  selectionReason: string;
  distByLegSegment: Record<number, number>;
}> {
  const isTenStop = preset.id === "campbell-10-deliveries";

  const scored: ScoredPlace[] = places.map((place) => {
    let minPolylineDistMeters = Infinity;
    let nearestLegIndex: LegIndex = 1;
    const distByLegSegment: Record<number, number> = {};

    for (const leg of preset.legs) {
      const from = getStopById(leg.fromStopId, preset.stops).coordinates;
      const to = getStopById(leg.toStopId, preset.stops).coordinates;
      distByLegSegment[leg.legIndex] = Math.round(
        pointToSegmentMeters(place.coordinates, from, to)
      );

      const base = baselineLegs.find((b) => b.legIndex === leg.legIndex);
      const polyDist = base
        ? pointToPolylineMeters(place.coordinates, base.geometry.coordinates)
        : distByLegSegment[leg.legIndex];

      if (polyDist < minPolylineDistMeters) {
        minPolylineDistMeters = polyDist;
        nearestLegIndex = leg.legIndex;
      }
    }

    const [lon, lat] = place.coordinates;
    const acrossNorth280 = lat > 37.324 && minPolylineDistMeters <= 3200;
    const acrossEast17 = lon > -121.9355 && minPolylineDistMeters <= 3400;
    const farWestSanTomas = lon < -121.976 && minPolylineDistMeters <= 3000;
    const southCampbellBacktrack = lat < 37.288 && minPolylineDistMeters <= 3400;

    return {
      place,
      minPolylineDistMeters: Math.round(minPolylineDistMeters),
      nearestLegIndex,
      distByLegSegment,
      isHighwayOrBacktrackTrap:
        acrossNorth280 ||
        acrossEast17 ||
        farWestSanTomas ||
        southCampbellBacktrack,
    };
  });

  // Exclude ATM-only records misclassified as cafes
  const cleanScored = scored.filter((s) => !/\batm\b/i.test(s.place.name));

  const selected = new Map<
    string,
    {
      place: OverturePlace;
      selectionReason: string;
      distByLegSegment: Record<number, number>;
    }
  >();

  const addEntry = (item: ScoredPlace, reason: string) => {
    if (!selected.has(item.place.id)) {
      selected.set(item.place.id, {
        place: item.place,
        selectionReason: reason,
        distByLegSegment: item.distByLegSegment,
      });
    }
  };

  // 1. Always pin Safeway at 1305 S Winchester Blvd.
  const safeway = cleanScored.find(
    (s) => s.place.id === SAFEWAY_WINCHESTER_GERS_ID
  );
  if (!safeway) {
    throw new Error(
      `Required Safeway (${SAFEWAY_WINCHESTER_GERS_ID}) not found in GeoJSON.`
    );
  }
  addEntry(safeway, "Pinned corridor anchor (Safeway Winchester)");

  // 2. Pick unverified corridor places to surface Overture uncertainty honestly.
  const targetUnverified = isTenStop ? 6 : 4;
  const unverifiedCandidates = cleanScored
    .filter(
      (s) =>
        s.place.operatingStatus === "unverified" &&
        s.minPolylineDistMeters <= 1300
    )
    .sort((a, b) => {
      if (a.minPolylineDistMeters !== b.minPolylineDistMeters) {
        return a.minPolylineDistMeters - b.minPolylineDistMeters;
      }
      return b.place.confidence - a.place.confidence;
    });

  const unverifiedNeedsAdded = new Set<PlaceBreakNeed>();
  for (const item of unverifiedCandidates) {
    if (selected.size >= 1 + targetUnverified) break;
    if (
      !unverifiedNeedsAdded.has(item.place.breakNeed) ||
      selected.size < 1 + targetUnverified
    ) {
      addEntry(item, "Corridor candidate (Overture status: unverified)");
      unverifiedNeedsAdded.add(item.place.breakNeed);
    }
  }

  // 3. Pick highway-barrier / backtracking trap places (mix of categories).
  const targetTraps = isTenStop ? 8 : 8;
  const trapCandidates = cleanScored
    .filter((s) => s.isHighwayOrBacktrackTrap && !selected.has(s.place.id))
    .sort((a, b) => {
      if (b.minPolylineDistMeters !== a.minPolylineDistMeters) {
        return b.minPolylineDistMeters - a.minPolylineDistMeters;
      }
      return b.place.confidence - a.place.confidence;
    });

  let trapsAdded = 0;
  const trapNeedCounts: Record<PlaceBreakNeed, number> = {
    coffee: 0,
    quick_food: 0,
    grocery_restroom: 0,
  };
  for (const item of trapCandidates) {
    if (trapsAdded >= targetTraps) break;
    if (trapNeedCounts[item.place.breakNeed] >= 3) continue;
    const tooCloseToExistingTrap = Array.from(selected.values()).some(
      (existing) =>
        existing.selectionReason.includes("trap") &&
        pointToSegmentMeters(
          item.place.coordinates,
          existing.place.coordinates,
          existing.place.coordinates
        ) < 350
    );
    if (tooCloseToExistingTrap) continue;
    addEntry(item, "Highway-barrier / backtracking trap candidate");
    trapNeedCounts[item.place.breakNeed]++;
    trapsAdded++;
  }

  // 4. Fill balanced corridor candidates across all 3 break needs and all legs.
  const targetPerNeed: Record<PlaceBreakNeed, number> = isTenStop
    ? { coffee: 14, quick_food: 14, grocery_restroom: 14 } // 42 candidates total
    : { coffee: 11, quick_food: 11, grocery_restroom: 10 }; // 32 candidates total

  const countNeed = (need: PlaceBreakNeed) =>
    Array.from(selected.values()).filter((v) => v.place.breakNeed === need)
      .length;

  const corridorPool = cleanScored
    .filter(
      (s) => s.minPolylineDistMeters <= 1250 && !selected.has(s.place.id)
    )
    .sort((a, b) => {
      const scoreA = a.minPolylineDistMeters - a.place.confidence * 220;
      const scoreB = b.minPolylineDistMeters - b.place.confidence * 220;
      if (scoreA !== scoreB) return scoreA - scoreB;
      return a.place.id.localeCompare(b.place.id);
    });

  // First pass: ensure every leg gets representation across needs
  for (const leg of preset.legs) {
    for (const need of [
      "coffee",
      "quick_food",
      "grocery_restroom",
    ] as PlaceBreakNeed[]) {
      if (countNeed(need) >= targetPerNeed[need]) continue;
      const match = corridorPool.find(
        (s) =>
          !selected.has(s.place.id) &&
          s.place.breakNeed === need &&
          s.nearestLegIndex === leg.legIndex &&
          Array.from(selected.values()).filter(
            (e) =>
              normalizeNameKey(e.place.name) === normalizeNameKey(s.place.name)
          ).length < 2
      );
      if (match) {
        addEntry(match, `Corridor candidate near Leg ${leg.legIndex}`);
      }
    }
  }

  // Second pass: top up each need to targetPerNeed
  for (const need of [
    "coffee",
    "quick_food",
    "grocery_restroom",
  ] as PlaceBreakNeed[]) {
    for (const item of corridorPool) {
      if (countNeed(need) >= targetPerNeed[need]) break;
      if (selected.has(item.place.id)) continue;
      if (item.place.breakNeed !== need) continue;

      const sameBrandCount = Array.from(selected.values()).filter(
        (e) =>
          normalizeNameKey(e.place.name) === normalizeNameKey(item.place.name)
      ).length;
      if (sameBrandCount >= 2) continue;

      const veryCloseSameNeed = Array.from(selected.values()).some(
        (e) =>
          e.place.breakNeed === need &&
          pointToSegmentMeters(
            item.place.coordinates,
            e.place.coordinates,
            e.place.coordinates
          ) < 120
      );
      if (veryCloseSameNeed) continue;

      addEntry(item, `Corridor candidate near Leg ${item.nearestLegIndex}`);
    }
  }

  return Array.from(selected.values());
}

async function buildCacheForPreset(
  presetId: PresetId,
  deduped: OverturePlace[],
  sourceGeoJsonCount: number
) {
  const preset = ROUTE_PRESETS[presetId];
  const outputPath = path.resolve(process.cwd(), "data", preset.cacheFileName);
  const isTenStop = presetId === "campbell-10-deliveries";

  console.log(`\n=== Building OSRM route cache for ${preset.name} ===`);

  // 1. Compute exact OSRM baseline routes for all legs
  const baselineLegs: BaselineLegRoute[] = [];
  for (const leg of preset.legs) {
    const from = getStopById(leg.fromStopId, preset.stops);
    const to = getStopById(leg.toStopId, preset.stops);
    const res = await fetchOsrmWithRetry([from.coordinates, to.coordinates]);
    if (!res.ok) {
      throw new Error(`Failed to route baseline ${leg.label}: ${res.error}`);
    }
    baselineLegs.push({
      legIndex: leg.legIndex,
      durationSec: res.durationSec,
      distanceMeters: res.distanceMeters,
      geometry: isTenStop ? roundGeometry(res.geometry) : res.geometry,
    });
    console.log(
      `  ${leg.label}: ${Math.round(res.durationSec)}s (${(res.distanceMeters / 1000).toFixed(2)} km)`
    );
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
    `Total baseline drive: ${(baselineTotalDurationSec / 60).toFixed(1)} min (${(baselineTotalDistanceMeters / 1000).toFixed(2)} km)`
  );

  // 2. Select deterministic candidate shortlist
  const shortlist = selectShortlist(deduped, preset, baselineLegs);
  const byNeed = shortlist.reduce(
    (acc, s) => {
      acc[s.place.breakNeed] = (acc[s.place.breakNeed] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );
  const unverifiedCount = shortlist.filter(
    (s) => s.place.operatingStatus === "unverified"
  ).length;
  console.log(
    `Selected ${shortlist.length} candidates:`,
    byNeed,
    `| unverified: ${unverifiedCount}`
  );

  // 3. For 10-stop route, run a single polite OSRM Table API call first to pre-rank all 10 legs
  //    and validate driving durations, then fetch exact routed detour geometries for every leg
  //    (for 4-stop: 4 legs; for 10-stop: exact OSRM route for top 5 cheapest legs + any leg <= 1.2km,
  //    and Table API driving duration for any remaining distant legs? NO — let's fetch exact OSRM route
  //    for top 6 cheapest legs per candidate OR all 10 legs? Actually: top 6 cheapest legs + any leg within 1.4km
  //    already covers ~60% of calls, or wait: 42 * 5 = 210 calls takes only ~45s and for all 42 candidates
  //    let's fetch exact OSRM Route API for ALL 10 legs (42 * 10 = 420 calls? Or 38 * 10 = 380 calls)
  //    Wait: using Table API to pick the best 4 legs for exact route geometry keeps total calls to ~168 (35s),
  //    while non-routed far legs clearly show "Route unavailable" OR wait: what if user picks Leg 8 in the dropdown?
  //    If we route ALL 10 legs for all 38 candidates (380 calls @ 180ms = ~75s), then EVERY Leg 1..10 filter AND
  //    every row in the Cross-Leg Comparison Table has an exact OSRM routed duration & clickable map geometry!)
  const tableCoords: LngLat[] = [
    ...preset.stops.map((s) => s.coordinates),
    ...shortlist.map((s) => s.place.coordinates),
  ];
  const tableMatrix =
    tableCoords.length <= 95 ? await fetchOsrmDurationTable(tableCoords) : null;
  if (tableMatrix) {
    console.log(
      `OSRM Table API returned ${tableMatrix.length}x${tableMatrix.length} driving matrix.`
    );
    await sleep(REQUEST_DELAY_MS);
  }

  // Fetch exact OSRM route(A -> P -> B) for all legs so every leg filter and comparison row is exact.
  const candidates: CachedCandidateEntry[] = [];
  for (let i = 0; i < shortlist.length; i++) {
    const { place, selectionReason, distByLegSegment } = shortlist[i];
    const legRoutes: Record<number, CandidateLegRoute> = {};
    let bestLeg: LegIndex | null = null;
    let bestAdded = Infinity;

    for (const leg of preset.legs) {
      const from = getStopById(leg.fromStopId, preset.stops);
      const to = getStopById(leg.toStopId, preset.stops);
      const base = baselineLegs.find((b) => b.legIndex === leg.legIndex)!;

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
          geometry: isTenStop ? roundGeometry(res.geometry) : res.geometry,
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

    candidates.push({
      place,
      legRoutes,
      bestCachedLegIndex: bestLeg,
      selectionReason,
    });

    const bestSummary =
      bestLeg !== null
        ? `Best Leg ${bestLeg}: +${(bestAdded / 60).toFixed(1)} min`
        : "Route unavailable";
    console.log(
      `[${String(i + 1).padStart(2, "0")}/${shortlist.length}] ${place.name} (${place.primaryCategory}, ${place.operatingStatus}) -> ${bestSummary}`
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

  // Compact JSON for 10-stop cache keeps repo & Vercel serverless payload fast and lean
  const serialized = isTenStop
    ? JSON.stringify(payload)
    : JSON.stringify(payload, null, 2);
  fs.writeFileSync(outputPath, serialized, "utf8");
  console.log(
    `Wrote verified OSRM route cache to ${outputPath} (${(serialized.length / 1024).toFixed(0)} KB)`
  );

  const safewayEntry = candidates.find(
    (c) => c.place.id === SAFEWAY_WINCHESTER_GERS_ID
  );
  if (safewayEntry) {
    console.log("\nSafeway (1305 S Winchester Blvd) cross-leg breakdown:");
    for (const leg of preset.legs) {
      const lr = safewayEntry.legRoutes[leg.legIndex];
      console.log(
        `  ${leg.label}: added=${lr.addedDriveSec !== null ? (lr.addedDriveSec / 60).toFixed(1) + " min" : "unavailable"}, straight-line=${lr.straightLineToSegmentMeters}m`
      );
    }
  }
}

async function main() {
  console.log("Reading Overture GeoJSON:", GEOJSON_PATH);
  const raw = JSON.parse(
    fs.readFileSync(GEOJSON_PATH, "utf8")
  ) as RawOvertureFeatureCollection;
  const parsed = parseOvertureGeoJson(raw);
  const deduped = deduplicatePlaces(parsed);
  console.log(
    `Loaded ${parsed.length} valid Overture places (${deduped.length} after deduplication).`
  );

  const presetArg = process.argv.find((arg) => arg.startsWith("--preset="));
  const target = presetArg ? presetArg.split("=")[1] : "all";

  if (target === "4" || target === "campbell-4-deliveries" || target === "all") {
    await buildCacheForPreset("campbell-4-deliveries", deduped, parsed.length);
  }
  if (
    target === "10" ||
    target === "campbell-10-deliveries" ||
    target === "all"
  ) {
    await buildCacheForPreset("campbell-10-deliveries", deduped, parsed.length);
  }
}

main().catch((err) => {
  console.error("Failed to build route cache:", err);
  process.exit(1);
});
