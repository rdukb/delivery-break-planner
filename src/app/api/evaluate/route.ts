import { NextRequest, NextResponse } from "next/server";
import { loadRouteCache } from "@/lib/routeCache";
import { evaluateAllCandidates } from "@/lib/evaluator";
import { PLANNER_DEFAULT_BUDGET } from "@/lib/workspaceUi";
import { fetchOsrmRoute, sleep } from "@/lib/osrm";
import { getStopById, isValidPresetId } from "@/data/itinerary";
import type {
  BaselineLegRoute,
  BreakNeed,
  CachedCandidateEntry,
  CandidateLegRoute,
  EvaluateApiResponse,
  LegFilter,
  LegIndex,
  PresetId,
  RouteSourceMode,
} from "@/types/planner";

export const dynamic = "force-dynamic";

function parsePresetId(value: string | null): PresetId {
  return isValidPresetId(value) ? value : "campbell-4-deliveries";
}

function parseNeedFilter(value: string | null): BreakNeed {
  if (
    value === "coffee" ||
    value === "quick_food" ||
    value === "grocery_restroom"
  ) {
    return value;
  }
  return "all";
}

function parseLegFilter(value: string | null, maxLeg: number): LegFilter {
  if (!value || value === "all") return "all";
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= maxLeg) {
    return parsed;
  }
  return "all";
}

function parseMode(value: string | null): RouteSourceMode {
  return value === "live" ? "live" : "cached";
}

function parseNumberParam(
  value: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

async function computeLiveEvaluation(
  cache: ReturnType<typeof loadRouteCache>,
  needFilter: BreakNeed,
  legFilter: LegFilter
): Promise<{
  baselineLegs: BaselineLegRoute[];
  baselineTotalDurationSec: number;
  baselineTotalDistanceMeters: number;
  candidates: CachedCandidateEntry[];
  liveErrors: number;
}> {
  let liveErrors = 0;

  // 1. Recompute baseline legs live via OSRM
  const baselineLegs: BaselineLegRoute[] = [];
  for (const leg of cache.legs) {
    const from = getStopById(leg.fromStopId, cache.stops);
    const to = getStopById(leg.toStopId, cache.stops);
    const cachedBase = cache.baselineLegs.find(
      (b) => b.legIndex === leg.legIndex
    )!;
    const res = await fetchOsrmRoute([from.coordinates, to.coordinates], {
      timeoutMs: 6500,
    });
    if (res.ok) {
      baselineLegs.push({
        legIndex: leg.legIndex,
        durationSec: res.durationSec,
        distanceMeters: res.distanceMeters,
        geometry: res.geometry,
      });
    } else {
      liveErrors++;
      baselineLegs.push(cachedBase);
    }
    await sleep(60);
  }

  const baselineTotalDurationSec =
    Math.round(baselineLegs.reduce((s, l) => s + l.durationSec, 0) * 10) / 10;
  const baselineTotalDistanceMeters = baselineLegs.reduce(
    (s, l) => s + l.distanceMeters,
    0
  );

  // 2. Recompute candidates matching the current need filter live on their best leg / selected leg
  const targetEntries = cache.candidates.filter(
    (c) => needFilter === "all" || c.place.breakNeed === needFilter
  );

  const liveEntries: CachedCandidateEntry[] = [];
  const batchSize = 3;

  for (let i = 0; i < targetEntries.length; i += batchSize) {
    const batch = targetEntries.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (entry) => {
        const legsToQuery: LegIndex[] =
          legFilter !== "all"
            ? [legFilter]
            : entry.bestCachedLegIndex
              ? [entry.bestCachedLegIndex]
              : cache.legs.map((l) => l.legIndex);

        const updatedLegRoutes: Record<number, CandidateLegRoute> = {
          ...entry.legRoutes,
        };

        for (const legIndex of legsToQuery) {
          const leg = cache.legs.find((l) => l.legIndex === legIndex)!;
          const from = getStopById(leg.fromStopId, cache.stops);
          const to = getStopById(leg.toStopId, cache.stops);
          const base = baselineLegs.find((b) => b.legIndex === legIndex)!;
          const prev = entry.legRoutes[legIndex];

          const res = await fetchOsrmRoute(
            [from.coordinates, entry.place.coordinates, to.coordinates],
            { timeoutMs: 6500 }
          );

          if (res.ok) {
            const addedDriveSec = Math.max(
              0,
              Math.round((res.durationSec - base.durationSec) * 10) / 10
            );
            updatedLegRoutes[legIndex] = {
              legIndex,
              status: "ok",
              detourDurationSec: res.durationSec,
              detourDistanceMeters: res.distanceMeters,
              addedDriveSec,
              addedDistanceMeters: Math.max(
                0,
                res.distanceMeters - base.distanceMeters
              ),
              straightLineToSegmentMeters:
                prev?.straightLineToSegmentMeters ?? 0,
              geometry: res.geometry,
            };
          } else {
            liveErrors++;
            // Strictly NEVER fall back to straight-line duration on live OSRM failure
            updatedLegRoutes[legIndex] = {
              legIndex,
              status: "unavailable",
              detourDurationSec: null,
              detourDistanceMeters: null,
              addedDriveSec: null,
              addedDistanceMeters: null,
              straightLineToSegmentMeters:
                prev?.straightLineToSegmentMeters ?? 0,
              geometry: null,
              error: `Live OSRM unavailable (${res.error})`,
            };
          }
        }

        return {
          ...entry,
          legRoutes: updatedLegRoutes,
        };
      })
    );

    liveEntries.push(...results);
    if (i + batchSize < targetEntries.length) {
      await sleep(80);
    }
  }

  return {
    baselineLegs,
    baselineTotalDurationSec,
    baselineTotalDistanceMeters,
    candidates: liveEntries,
    liveErrors,
  };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const presetId = parsePresetId(searchParams.get("preset"));
    const cache = loadRouteCache(presetId);

    const slackMin = parseNumberParam(
      searchParams.get("slackMin"),
      PLANNER_DEFAULT_BUDGET.slackMin,
      5,
      60
    );
    const minStopMin = parseNumberParam(
      searchParams.get("minStopMin"),
      PLANNER_DEFAULT_BUDGET.minStopMin,
      2,
      30
    );
    const needFilter = parseNeedFilter(searchParams.get("need"));
    const legFilter = parseLegFilter(searchParams.get("leg"), cache.legs.length);
    const searchQuery = searchParams.get("q") ?? "";
    const mode = parseMode(searchParams.get("mode"));

    let baselineLegs = cache.baselineLegs;
    let baselineTotalDurationSec = cache.baselineTotalDurationSec;
    let baselineTotalDistanceMeters = cache.baselineTotalDistanceMeters;
    let candidateEntries = cache.candidates;
    let liveErrors: number | undefined;

    if (mode === "live") {
      const live = await computeLiveEvaluation(cache, needFilter, legFilter);
      baselineLegs = live.baselineLegs;
      baselineTotalDurationSec = live.baselineTotalDurationSec;
      baselineTotalDistanceMeters = live.baselineTotalDistanceMeters;
      candidateEntries = live.candidates;
      liveErrors = live.liveErrors;
    }

    const candidates = evaluateAllCandidates(
      candidateEntries,
      baselineLegs,
      cache.legs,
      {
        slackBudgetSec: slackMin * 60,
        minStopSec: minStopMin * 60,
        needFilter,
        legFilter,
        searchQuery,
      }
    );

    const payload: EvaluateApiResponse = {
      presetId,
      mode,
      metadata: cache.metadata,
      stops: cache.stops,
      legs: cache.legs,
      baselineLegs,
      baselineTotalDurationSec,
      baselineTotalDistanceMeters,
      candidates,
      allCandidateCount: cache.candidates.length,
      liveErrors,
      evaluatedAt: new Date().toISOString(),
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error("/api/evaluate error:", err);
    return NextResponse.json(
      { error: "Failed to evaluate break candidates." },
      { status: 500 }
    );
  }
}
