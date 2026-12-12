import { NextRequest, NextResponse } from "next/server";
import { loadRouteCache } from "@/lib/routeCache";
import { evaluateAllCandidates } from "@/lib/evaluator";
import { PLANNER_DEFAULT_BUDGET } from "@/lib/workspaceUi";
import { isValidPresetId } from "@/data/itinerary";
import type { BreakNeed, EvaluateApiResponse, LegFilter } from "@/types/planner";

export const dynamic = "force-dynamic";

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

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const presetId = searchParams.get("preset") ?? "campbell-4-deliveries";
    if (!isValidPresetId(presetId) || (searchParams.get("mode") ?? "cached") !== "cached") {
      return NextResponse.json({ error: "Only cached routes are available in this build." }, { status: 400 });
    }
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

    const candidates = evaluateAllCandidates(
      cache.candidates,
      cache.baselineLegs,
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
      mode: "cached",
      metadata: cache.metadata,
      stops: cache.stops,
      legs: cache.legs,
      baselineLegs: cache.baselineLegs,
      baselineTotalDurationSec: cache.baselineTotalDurationSec,
      baselineTotalDistanceMeters: cache.baselineTotalDistanceMeters,
      candidates,
      allCandidateCount: cache.candidates.length,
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
