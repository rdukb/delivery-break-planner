import { NextRequest, NextResponse } from "next/server";
import { loadAllRouteCaches, loadRouteCache } from "@/lib/routeCache";
import { isValidPresetId } from "@/data/itinerary";
import { CACHE_MISS, cachedCandidateLeg, cachedEditInputs } from "@/lib/cachedRouting";
import { UNCACHED_REPLACEMENT_LANDMARKS, executeReplaceDelivery } from "@/lib/replaceDelivery";
import { executeSkipDelivery } from "@/lib/skipDelivery";
import type { LegIndex } from "@/types/planner";

export const dynamic = "force-dynamic";

function parseLegIndex(raw: string | null, maxLeg: number): LegIndex | null {
  if (!raw) return null;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= maxLeg) {
    return parsed;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const presetId = searchParams.get("preset") ?? "campbell-4-deliveries";
  if (!isValidPresetId(presetId) || (searchParams.get("mode") ?? "cached") !== "cached") {
    return NextResponse.json({ error: "Only cached routes are available in this build." }, { status: 400 });
  }
  const cache = loadRouteCache(presetId);

  const placeId = searchParams.get("placeId");
  const legIndex = parseLegIndex(
    searchParams.get("legIndex"),
    cache.legs.length
  );
  const mode = "cached";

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

  const baseline = cache.baselineLegs.find((b) => b.legIndex === legIndex)!;

  const cached = entry.legRoutes[legIndex];
  if (cached?.status !== "ok") {
    return NextResponse.json({
      presetId, mode, placeId, legIndex,
      status: "unavailable",
      error: "No cached detour for this leg in this build.",
    });
  }
  return NextResponse.json({
    presetId, mode, placeId, legIndex,
    status: "ok",
    baselineDurationSec: baseline.durationSec,
    detourDurationSec: cached.detourDurationSec,
    addedDriveSec: cached.addedDriveSec,
    addedDistanceMeters: cached.addedDistanceMeters,
    geometry: cached.geometry,
  });
}

function unavailable() {
  return NextResponse.json(
    { ok: false, mode: "cached", error: CACHE_MISS, liveCallsAttempted: 0 },
    { status: 422 }
  );
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || !isValidPresetId(body.presetId) ||
      (body.mode ?? "cached") !== "cached" ||
      (request.nextUrl.searchParams.get("mode") ?? "cached") !== "cached") {
    return NextResponse.json(
      { ok: false, error: "A valid cached preset is required in this build." },
      { status: 400 }
    );
  }

  const presets = loadAllRouteCaches();
  const { presetId, action, stopIndex } = body;
  if (action === "check_candidate_leg") {
    if (!Array.isArray(body.fromCoordinates) || !Array.isArray(body.toCoordinates)) {
      return unavailable();
    }
    const legRoute = cachedCandidateLeg(
      presets, presetId, body.placeId, body.legIndex, body.fromCoordinates, body.toCoordinates
    );
    return legRoute
      ? NextResponse.json({ ok: true, mode: "cached", legRoute })
      : unavailable();
  }

  const inputs = cachedEditInputs(presets, presetId, body.affectedBreaks);
  if (!inputs || !Number.isInteger(stopIndex)) return unavailable();
  if (action === "skip_delivery") {
    const result = await executeSkipDelivery({ ...inputs, stopIndex });
    return result.ok
      ? NextResponse.json({ ...result, mode: "cached" })
      : unavailable();
  }

  const replacementLandmark = UNCACHED_REPLACEMENT_LANDMARKS.find(
    (landmark) => landmark.id === body.replacementLandmarkId
  );
  if (action !== "replace_delivery" || !replacementLandmark) return unavailable();
  const result = await executeReplaceDelivery({ ...inputs, stopIndex, replacementLandmark });
  return result.ok
    ? NextResponse.json({ ...result, mode: "cached" })
    : unavailable();
}
