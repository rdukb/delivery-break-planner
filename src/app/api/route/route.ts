import { NextRequest, NextResponse } from "next/server";
import { loadRouteCache } from "@/lib/routeCache";
import { fetchOsrmRoute } from "@/lib/osrm";
import { getStopById, isValidPresetId } from "@/data/itinerary";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  executeReplaceDelivery,
  type BreakWaypointForRecalc,
} from "@/lib/replaceDelivery";
import { executeSkipDelivery } from "@/lib/skipDelivery";
import type {
  LegIndex,
  LngLat,
  PresetId,
  RouteSourceMode,
} from "@/types/planner";

export const dynamic = "force-dynamic";

function parsePresetId(raw: string | null | undefined): PresetId {
  return isValidPresetId(raw) ? raw : "campbell-4-deliveries";
}

function parseLegIndex(raw: string | null, maxLeg: number): LegIndex | null {
  if (!raw) return null;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= maxLeg) {
    return parsed;
  }
  return null;
}

/**
 * GET /api/route: Returns a cached or live single-leg detour route (A -> Break -> B).
 * Never substitutes straight-line duration if live OSRM fails.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const presetId = parsePresetId(searchParams.get("preset"));
  const cache = loadRouteCache(presetId);

  const placeId = searchParams.get("placeId");
  const legIndex = parseLegIndex(
    searchParams.get("legIndex"),
    cache.legs.length
  );
  const mode: RouteSourceMode =
    searchParams.get("mode") === "live" ? "live" : "cached";

  if (!placeId || !legIndex) {
    return NextResponse.json(
      {
        error: `Missing required query params: placeId and legIndex (1-${cache.legs.length}).`,
      },
      { status: 400 }
    );
  }

  const entry = cache.candidates.find((c) => c.place.id === placeId);
  if (!entry) {
    return NextResponse.json(
      { error: `Unknown candidate placeId: ${placeId}` },
      { status: 404 }
    );
  }

  const legDef = cache.legs.find((l) => l.legIndex === legIndex)!;
  const baseline = cache.baselineLegs.find((b) => b.legIndex === legIndex)!;

  if (mode === "cached") {
    const cached = entry.legRoutes[legIndex];
    if (!cached || cached.status !== "ok") {
      return NextResponse.json({
        presetId,
        mode: "cached",
        placeId,
        legIndex,
        status: "unavailable",
        error: cached?.error ?? "Route unavailable",
      });
    }
    return NextResponse.json({
      presetId,
      mode: "cached",
      placeId,
      legIndex,
      status: "ok",
      baselineDurationSec: baseline.durationSec,
      detourDurationSec: cached.detourDurationSec,
      addedDriveSec: cached.addedDriveSec,
      addedDistanceMeters: cached.addedDistanceMeters,
      geometry: cached.geometry,
    });
  }

  const from = getStopById(legDef.fromStopId, cache.stops);
  const to = getStopById(legDef.toStopId, cache.stops);

  const [baseRes, detourRes] = await Promise.all([
    fetchOsrmRoute([from.coordinates, to.coordinates], { timeoutMs: 7000 }),
    fetchOsrmRoute(
      [from.coordinates, entry.place.coordinates, to.coordinates],
      { timeoutMs: 7000 }
    ),
  ]);

  if (!baseRes.ok || !detourRes.ok) {
    return NextResponse.json({
      presetId,
      mode: "live",
      placeId,
      legIndex,
      status: "unavailable",
      error: !detourRes.ok
        ? detourRes.error
        : !baseRes.ok
          ? baseRes.error
          : "Route unavailable",
    });
  }

  const addedDriveSec = Math.max(
    0,
    Math.round((detourRes.durationSec - baseRes.durationSec) * 10) / 10
  );

  return NextResponse.json({
    presetId,
    mode: "live",
    placeId,
    legIndex,
    status: "ok",
    baselineDurationSec: baseRes.durationSec,
    detourDurationSec: detourRes.durationSec,
    addedDriveSec,
    addedDistanceMeters: Math.max(
      0,
      detourRes.distanceMeters - baseRes.distanceMeters
    ),
    geometry: detourRes.geometry,
  });
}

interface ReplaceDeliveryRequestBody {
  action?: "replace_delivery" | "skip_delivery" | "check_candidate_leg";
  presetId?: PresetId;
  stopIndex?: number;
  replacementLandmarkId?: string;
  affectedBreaks?: Array<{
    placeId: string;
    legIndex: number;
  }>;
  // For on-demand single candidate live check on one of the 2 replaced legs:
  placeId?: string;
  legIndex?: number;
  fromCoordinates?: LngLat;
  toCoordinates?: LngLat;
  baselineDurationSec?: number;
  baselineDistanceMeters?: number;
}

/**
 * POST /api/route:
 * 1. action === "replace_delivery": Atomically queries OSRM for ONLY the 2 adjacent legs
 *    touching the replaced interior stop (+ 1 live call if an active/preview break sits on
 *    one of those 2 legs). Fails atomically with HTTP 502 if any OSRM call fails.
 * 2. action === "check_candidate_leg": Optional explicit on-demand live check for a single
 *    candidate on one of the 2 replaced legs.
 */
export async function POST(request: NextRequest) {
  let body: ReplaceDeliveryRequestBody;
  try {
    body = (await request.json()) as ReplaceDeliveryRequestBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const presetId = parsePresetId(body.presetId);
  const cache = loadRouteCache(presetId);

  if (body.action === "check_candidate_leg") {
    const {
      placeId,
      legIndex,
      fromCoordinates,
      toCoordinates,
      baselineDurationSec,
      baselineDistanceMeters,
    } = body;

    if (
      !placeId ||
      typeof legIndex !== "number" ||
      !Array.isArray(fromCoordinates) ||
      !Array.isArray(toCoordinates) ||
      typeof baselineDurationSec !== "number"
    ) {
      return NextResponse.json(
        { ok: false, error: "Missing required fields for candidate leg check." },
        { status: 400 }
      );
    }

    const entry = cache.candidates.find((c) => c.place.id === placeId);
    if (!entry) {
      return NextResponse.json(
        { ok: false, error: `Unknown candidate placeId: ${placeId}` },
        { status: 404 }
      );
    }

    const res = await fetchOsrmRoute(
      [fromCoordinates, entry.place.coordinates, toCoordinates],
      { timeoutMs: 7500 }
    );

    if (!res.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: `Live OSRM check failed for ${entry.place.name} on Leg ${legIndex} (${res.error}). Straight-line distance is never substituted.`,
        },
        { status: 502 }
      );
    }

    const addedDriveSec = Math.max(
      0,
      Math.round((res.durationSec - baselineDurationSec) * 10) / 10
    );
    const addedDistanceMeters = Math.max(
      0,
      res.distanceMeters - (baselineDistanceMeters ?? 0)
    );

    return NextResponse.json({
      ok: true,
      placeId,
      legIndex,
      legRoute: {
        legIndex,
        status: "ok",
        detourDurationSec: res.durationSec,
        detourDistanceMeters: res.distanceMeters,
        addedDriveSec,
        addedDistanceMeters,
        straightLineToSegmentMeters:
          entry.legRoutes[legIndex]?.straightLineToSegmentMeters ?? 0,
        geometry: res.geometry,
      },
    });
  }

  if (body.action === "skip_delivery") {
    const stopIndex = body.stopIndex;
    if (typeof stopIndex !== "number") {
      return NextResponse.json(
        { ok: false, error: "Missing required stopIndex for skip_delivery." },
        { status: 400 }
      );
    }

    const affectedBreaks: BreakWaypointForRecalc[] = [];
    for (const brk of body.affectedBreaks ?? []) {
      const entry = cache.candidates.find((c) => c.place.id === brk.placeId);
      if (entry && Number.isInteger(brk.legIndex)) {
        affectedBreaks.push({
          placeId: entry.place.id,
          legIndex: brk.legIndex,
          coordinates: entry.place.coordinates,
        });
      }
    }

    const result = await executeSkipDelivery({
      stops: cache.stops,
      baselineLegs: cache.baselineLegs,
      stopIndex,
      affectedBreaks,
      routeFetcher: (waypoints) => fetchOsrmRoute(waypoints, { timeoutMs: 7500 }),
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          liveCallsAttempted: result.liveCallsAttempted,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      skip: result.skip,
    });
  }

  // Default action: replace_delivery
  const stopIndex = body.stopIndex;
  const landmark = UNCACHED_REPLACEMENT_LANDMARKS.find(
    (l) => l.id === body.replacementLandmarkId
  );

  if (typeof stopIndex !== "number" || !landmark) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Invalid stopIndex or unknown uncached public replacement landmark.",
      },
      { status: 400 }
    );
  }

  const affectedBreaks: BreakWaypointForRecalc[] = [];
  for (const brk of body.affectedBreaks ?? []) {
    const entry = cache.candidates.find((c) => c.place.id === brk.placeId);
    if (entry && Number.isInteger(brk.legIndex)) {
      affectedBreaks.push({
        placeId: entry.place.id,
        legIndex: brk.legIndex,
        coordinates: entry.place.coordinates,
      });
    }
  }

  const result = await executeReplaceDelivery({
    stops: cache.stops,
    baselineLegs: cache.baselineLegs,
    stopIndex,
    replacementLandmark: landmark,
    affectedBreaks,
    routeFetcher: (waypoints) => fetchOsrmRoute(waypoints, { timeoutMs: 7500 }),
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        liveCallsAttempted: result.liveCallsAttempted,
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    replacement: result.replacement,
  });
}
