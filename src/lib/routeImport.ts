import {
  EXAMPLE_ROUTE_FORMAT,
  EXAMPLE_ROUTE_REGION,
  EXAMPLE_ROUTE_SCHEMA_VERSION,
  OVERTURE_COVERAGE_BBOX,
} from "@/data/itinerary";
import { PLANNER_DEFAULT_BUDGET } from "@/lib/workspaceUi";
import type {
  ExampleRouteJson,
  LngLat,
  PresetId,
  RouteBounds,
  RouteCachePayload,
} from "@/types/planner";

export type RouteImportErrorCode =
  | "malformed_json"
  | "invalid_schema"
  | "invalid_stops"
  | "out_of_region"
  | "uncached_route";

export type ImportRouteResult =
  | {
      ok: true;
      matchedPresetId: PresetId;
      route: ExampleRouteJson;
      cache: RouteCachePayload;
      statusMessage: string;
    }
  | {
      ok: false;
      code: RouteImportErrorCode;
      error: string;
    };

function isValidLngLat(value: unknown): value is LngLat {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    value[0] >= -180 &&
    value[0] <= 180 &&
    value[1] >= -90 &&
    value[1] <= 90
  );
}

export function isWithinCoverageBounds(
  coords: LngLat,
  bounds: RouteBounds = OVERTURE_COVERAGE_BBOX
): boolean {
  const [lon, lat] = coords;
  return (
    lon >= bounds.xmin &&
    lon <= bounds.xmax &&
    lat >= bounds.ymin &&
    lat <= bounds.ymax
  );
}

function normalizeCoord(n: number): string {
  return n.toFixed(5);
}

/**
 * Computes a deterministic canonical fingerprint of the ordered start + stops sequence
 * (IDs and [lon, lat] coordinates in exact order). Matching against this fingerprint ensures
 * imports cannot bypass validation by renaming files or spoofing presetId.
 */
export function computeRouteFingerprint(
  start: { id: string; coordinates: LngLat },
  stops: ReadonlyArray<{ id: string; coordinates: LngLat }>
): string {
  const parts = [
    `S:${start.id.trim()}:${normalizeCoord(start.coordinates[0])},${normalizeCoord(start.coordinates[1])}`,
    ...stops.map(
      (s, idx) =>
        `${idx + 1}:${s.id.trim()}:${normalizeCoord(s.coordinates[0])},${normalizeCoord(s.coordinates[1])}`
    ),
  ];
  return parts.join("|");
}

export function computeCacheFingerprint(cache: RouteCachePayload): string {
  if (cache.stops.length < 2) {
    return "";
  }
  const [start, ...deliveries] = cache.stops;
  return computeRouteFingerprint(
    { id: start.id, coordinates: start.coordinates },
    deliveries.map((s) => ({ id: s.id, coordinates: s.coordinates }))
  );
}

const SCOPE_HINT =
  "Import currently supports only the bundled Campbell / West San Jose example route format (offline cache; no live OSRM requests are made on import).";

/**
 * Strictly validates an imported example route JSON file and matches its canonical
 * ordered start + stops fingerprint against bundled precomputed route caches.
 * Makes ZERO network or OSRM calls.
 */
export function validateAndMatchImportedRoute(
  rawJsonText: string,
  bundledCaches: Record<PresetId, RouteCachePayload>
): ImportRouteResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return {
      ok: false,
      code: "malformed_json",
      error: `Invalid JSON syntax: could not parse file. ${SCOPE_HINT}`,
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      code: "invalid_schema",
      error: `Expected a JSON object matching the example route schema. ${SCOPE_HINT}`,
    };
  }

  const obj = parsed as Record<string, unknown>;

  if (obj.schemaVersion !== EXAMPLE_ROUTE_SCHEMA_VERSION) {
    return {
      ok: false,
      code: "invalid_schema",
      error: `Unsupported schemaVersion (${String(obj.schemaVersion ?? "missing")}); expected "${EXAMPLE_ROUTE_SCHEMA_VERSION}". ${SCOPE_HINT}`,
    };
  }

  if (obj.format !== EXAMPLE_ROUTE_FORMAT) {
    return {
      ok: false,
      code: "invalid_schema",
      error: `Unsupported route format (${String(obj.format ?? "missing")}); expected "${EXAMPLE_ROUTE_FORMAT}". ${SCOPE_HINT}`,
    };
  }

  if (obj.region !== EXAMPLE_ROUTE_REGION) {
    return {
      ok: false,
      code: "out_of_region",
      error: `Unsupported region "${String(obj.region ?? "missing")}". Only the Campbell / West San Jose Overture 2026-11-18.0 region ("${EXAMPLE_ROUTE_REGION}") is supported.`,
    };
  }

  // Validate start object
  const start = obj.start as Record<string, unknown> | undefined;
  if (
    !start ||
    typeof start !== "object" ||
    typeof start.id !== "string" ||
    !start.id.trim() ||
    typeof start.label !== "string" ||
    !start.label.trim() ||
    typeof start.address !== "string" ||
    !isValidLngLat(start.coordinates)
  ) {
    return {
      ok: false,
      code: "invalid_stops",
      error: `Missing or malformed "start" stop (requires id, label, address, and [lon, lat] coordinates). ${SCOPE_HINT}`,
    };
  }

  // Validate ordered stops array
  if (!Array.isArray(obj.stops) || obj.stops.length === 0) {
    return {
      ok: false,
      code: "invalid_stops",
      error: `Missing or empty "stops" array. ${SCOPE_HINT}`,
    };
  }

  const seenIds = new Set<string>([start.id.trim()]);
  const validatedStops: ExampleRouteJson["stops"] = [];

  for (let i = 0; i < obj.stops.length; i++) {
    const rawStop = obj.stops[i] as Record<string, unknown> | null;
    if (
      !rawStop ||
      typeof rawStop !== "object" ||
      typeof rawStop.id !== "string" ||
      !rawStop.id.trim() ||
      typeof rawStop.order !== "number" ||
      rawStop.order !== i + 1 ||
      typeof rawStop.label !== "string" ||
      !rawStop.label.trim() ||
      typeof rawStop.address !== "string" ||
      !isValidLngLat(rawStop.coordinates)
    ) {
      return {
        ok: false,
        code: "invalid_stops",
        error: `Stop #${i + 1} is malformed or out of 1..N order (requires id, sequential order=${i + 1}, label, address, and [lon, lat] coordinates). ${SCOPE_HINT}`,
      };
    }

    if (seenIds.has(rawStop.id.trim())) {
      return {
        ok: false,
        code: "invalid_stops",
        error: `Duplicate stop id "${rawStop.id}" detected. Stop IDs must be unique.`,
      };
    }
    seenIds.add(rawStop.id.trim());

    validatedStops.push({
      id: rawStop.id.trim(),
      order: rawStop.order,
      label: rawStop.label.trim(),
      address: rawStop.address.trim(),
      coordinates: rawStop.coordinates,
    });
  }

  // Validate coverage bounds for start + all stops
  if (!isWithinCoverageBounds(start.coordinates, OVERTURE_COVERAGE_BBOX)) {
    return {
      ok: false,
      code: "out_of_region",
      error: `Start coordinates [${start.coordinates[0]}, ${start.coordinates[1]}] fall outside the Campbell / West San Jose Overture coverage box (lon ${OVERTURE_COVERAGE_BBOX.xmin}..${OVERTURE_COVERAGE_BBOX.xmax}, lat ${OVERTURE_COVERAGE_BBOX.ymin}..${OVERTURE_COVERAGE_BBOX.ymax}).`,
    };
  }

  for (const stop of validatedStops) {
    if (!isWithinCoverageBounds(stop.coordinates, OVERTURE_COVERAGE_BBOX)) {
      return {
        ok: false,
        code: "out_of_region",
        error: `Stop ${stop.order} ("${stop.label}") at [${stop.coordinates[0]}, ${stop.coordinates[1]}] falls outside the Campbell / West San Jose Overture coverage box (lon ${OVERTURE_COVERAGE_BBOX.xmin}..${OVERTURE_COVERAGE_BBOX.xmax}, lat ${OVERTURE_COVERAGE_BBOX.ymin}..${OVERTURE_COVERAGE_BBOX.ymax}).`,
      };
    }
  }

  // Match canonical ordered start + stops fingerprint against bundled caches
  const importedFingerprint = computeRouteFingerprint(
    { id: start.id.trim(), coordinates: start.coordinates },
    validatedStops.map((s) => ({ id: s.id, coordinates: s.coordinates }))
  );

  let matchedEntry: [PresetId, RouteCachePayload] | null = null;
  for (const [presetId, cache] of Object.entries(bundledCaches) as Array<
    [PresetId, RouteCachePayload]
  >) {
    if (computeCacheFingerprint(cache) === importedFingerprint) {
      matchedEntry = [presetId, cache];
      break;
    }
  }

  if (!matchedEntry) {
    return {
      ok: false,
      code: "uncached_route",
      error: `This stop sequence or its coordinates do not match any bundled precomputed Campbell / West San Jose example route. No live OSRM request was made and straight-line estimates are never substituted. ${SCOPE_HINT}`,
    };
  }

  const [matchedPresetId, matchedCache] = matchedEntry;
  const defaultsRaw = obj.defaults as Record<string, unknown> | undefined;
  const slackMinutes =
    typeof defaultsRaw?.slackMinutes === "number" &&
    Number.isFinite(defaultsRaw.slackMinutes)
      ? Math.max(8, Math.min(35, Math.round(defaultsRaw.slackMinutes)))
      : PLANNER_DEFAULT_BUDGET.slackMin;
  const minStopMinutes =
    typeof defaultsRaw?.minStopMinutes === "number" &&
    Number.isFinite(defaultsRaw.minStopMinutes)
      ? Math.max(5, Math.min(15, Math.round(defaultsRaw.minStopMinutes)))
      : PLANNER_DEFAULT_BUDGET.minStopMin;

  const validatedRoute: ExampleRouteJson = {
    schemaVersion: EXAMPLE_ROUTE_SCHEMA_VERSION,
    format: EXAMPLE_ROUTE_FORMAT,
    region: EXAMPLE_ROUTE_REGION,
    bounds: OVERTURE_COVERAGE_BBOX,
    presetId: matchedPresetId,
    name:
      typeof obj.name === "string" && obj.name.trim()
        ? obj.name.trim()
        : (matchedCache.presetName ?? matchedPresetId),
    description:
      typeof obj.description === "string"
        ? obj.description.trim()
        : (matchedCache.presetDescription ?? ""),
    defaults: {
      slackMinutes,
      minStopMinutes,
    },
    start: {
      id: start.id.trim(),
      label: start.label.trim(),
      address: start.address.trim(),
      coordinates: start.coordinates,
    },
    stops: validatedStops,
  };

  return {
    ok: true,
    matchedPresetId,
    route: validatedRoute,
    cache: matchedCache,
    statusMessage: "Imported example route (offline cache · 0 OSRM calls)",
  };
}
