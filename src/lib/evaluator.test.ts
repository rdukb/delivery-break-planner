import { describe, expect, it } from "vitest";
import { FIXED_LEGS, FIXED_STOPS } from "@/data/itinerary";
import {
  buildItineraryTimeline,
  classifyFitStatus,
  evaluateAllCandidates,
  evaluateCandidate,
  getActiveBreakWarning,
} from "@/lib/evaluator";
import type {
  BaselineLegRoute,
  BreakInsertionSelection,
  CachedCandidateEntry,
  CandidateLegRoute,
  LegIndex,
  OverturePlace,
} from "@/types/planner";

const MOCK_BASELINE_LEGS: BaselineLegRoute[] = [
  {
    legIndex: 1,
    durationSec: 210,
    distanceMeters: 2050,
    geometry: {
      type: "LineString",
      coordinates: [FIXED_STOPS[0].coordinates, FIXED_STOPS[1].coordinates],
    },
  },
  {
    legIndex: 2,
    durationSec: 230,
    distanceMeters: 1990,
    geometry: {
      type: "LineString",
      coordinates: [FIXED_STOPS[1].coordinates, FIXED_STOPS[2].coordinates],
    },
  },
  {
    legIndex: 3,
    durationSec: 250,
    distanceMeters: 2000,
    geometry: {
      type: "LineString",
      coordinates: [FIXED_STOPS[2].coordinates, FIXED_STOPS[3].coordinates],
    },
  },
  {
    legIndex: 4,
    durationSec: 255,
    distanceMeters: 2360,
    geometry: {
      type: "LineString",
      coordinates: [FIXED_STOPS[3].coordinates, FIXED_STOPS[4].coordinates],
    },
  },
];

function makePlace(overrides: Partial<OverturePlace> = {}): OverturePlace {
  return {
    id: overrides.id ?? "test-gers-id-1",
    name: overrides.name ?? "Safeway",
    basicCategory: "food_and_beverage_store",
    primaryCategory: overrides.primaryCategory ?? "grocery_store",
    taxonomyHierarchy: ["shopping", "grocery_store"],
    confidence: overrides.confidence ?? 0.99,
    operatingStatus: overrides.operatingStatus ?? "open",
    addressFreeform: "1305 S Winchester Blvd",
    locality: "San Jose",
    sources: [{ property: "", dataset: "meta" }],
    coordinates: [-121.951698, 37.3009],
    breakNeed: overrides.breakNeed ?? "grocery_restroom",
  };
}

function makeLegRoute(
  legIndex: LegIndex,
  detourDurationSec: number | null,
  baselineSec: number,
  straightLineMeters = 300
): CandidateLegRoute {
  if (detourDurationSec === null) {
    return {
      legIndex,
      status: "unavailable",
      detourDurationSec: null,
      detourDistanceMeters: null,
      addedDriveSec: null,
      addedDistanceMeters: null,
      straightLineToSegmentMeters: straightLineMeters,
      geometry: null,
      error: "OSRM timeout",
    };
  }
  return {
    legIndex,
    status: "ok",
    detourDurationSec,
    detourDistanceMeters: 2600,
    addedDriveSec: Math.max(0, detourDurationSec - baselineSec),
    addedDistanceMeters: 500,
    straightLineToSegmentMeters: straightLineMeters,
    geometry: {
      type: "LineString",
      coordinates: [
        [-121.95, 37.31],
        [-121.9517, 37.3009],
        [-121.959, 37.3048],
      ],
    },
  };
}

describe("Fixed delivery stop order invariance", () => {
  const fixedStopIds = FIXED_STOPS.map((s) => s.id);

  const previewSelection: BreakInsertionSelection = {
    placeId: "place-safeway",
    placeName: "Safeway",
    primaryCategory: "grocery_store",
    legIndex: 3,
    addedDriveSec: 170,
    timeLeftSec: 730,
    fitStatus: "fits",
    geometry: null,
  };

  const addedSelection: BreakInsertionSelection = {
    placeId: "place-coffee",
    placeName: "Winchester Coffee House",
    primaryCategory: "coffee_shop",
    legIndex: 2,
    addedDriveSec: 140,
    timeLeftSec: 760,
    fitStatus: "fits",
    geometry: null,
  };

  it("preserves S -> 1 -> 2 -> 3 -> 4 in baseline state", () => {
    const timeline = buildItineraryTimeline(
      FIXED_STOPS,
      FIXED_LEGS,
      MOCK_BASELINE_LEGS,
      null,
      null
    );
    const renderedStopIds = timeline
      .filter((item) => item.kind === "fixed_stop")
      .map((item) => item.stop.id);
    expect(renderedStopIds).toEqual(fixedStopIds);
  });

  it("preserves exact stop order when previewing a break on Leg 3", () => {
    const timeline = buildItineraryTimeline(
      FIXED_STOPS,
      FIXED_LEGS,
      MOCK_BASELINE_LEGS,
      previewSelection,
      null
    );
    const renderedStopIds = timeline
      .filter((item) => item.kind === "fixed_stop")
      .map((item) => item.stop.id);
    expect(renderedStopIds).toEqual(fixedStopIds);

    // Preview break must appear strictly between stop-2 (Monroe) and stop-3 (Action Day)
    const stop2Idx = timeline.findIndex(
      (i) => i.kind === "fixed_stop" && i.stop.id === "stop-2"
    );
    const previewIdx = timeline.findIndex(
      (i) => i.kind === "break_stop" && i.state === "preview"
    );
    const stop3Idx = timeline.findIndex(
      (i) => i.kind === "fixed_stop" && i.stop.id === "stop-3"
    );
    expect(previewIdx).toBeGreaterThan(stop2Idx);
    expect(previewIdx).toBeLessThan(stop3Idx);
  });

  it("preserves exact stop order across add, concurrent preview, and remove transitions", () => {
    const withAddedAndPreview = buildItineraryTimeline(
      FIXED_STOPS,
      FIXED_LEGS,
      MOCK_BASELINE_LEGS,
      previewSelection,
      addedSelection
    );
    expect(
      withAddedAndPreview
        .filter((i) => i.kind === "fixed_stop")
        .map((i) => i.stop.id)
    ).toEqual(fixedStopIds);

    const afterRemove = buildItineraryTimeline(
      FIXED_STOPS,
      FIXED_LEGS,
      MOCK_BASELINE_LEGS,
      null,
      null
    );
    expect(
      afterRemove
        .filter((i) => i.kind === "fixed_stop")
        .map((i) => i.stop.id)
    ).toEqual(fixedStopIds);
    expect(afterRemove.some((i) => i.kind === "break_stop")).toBe(false);
  });
});

describe("Cross-leg selection & fit classification", () => {
  it("chooses the leg with the lowest added drive time in Best Leg (All 4) mode", () => {
    const entry: CachedCandidateEntry = {
      place: makePlace({ id: "safeway", name: "Safeway" }),
      bestCachedLegIndex: 3,
      legRoutes: {
        1: makeLegRoute(1, 210 + 360, 210, 1200), // +6 min
        2: makeLegRoute(2, 230 + 240, 230, 800), // +4 min
        3: makeLegRoute(3, 250 + 120, 250, 500), // +2 min (lowest!)
        4: makeLegRoute(4, 255 + 210, 255, 700), // +3.5 min
      },
    };

    const result = evaluateCandidate(entry, MOCK_BASELINE_LEGS, FIXED_LEGS, {
      slackBudgetSec: 15 * 60,
      minStopSec: 8 * 60,
      legFilter: "all",
    });

    expect(result.selectedLeg.legIndex).toBe(3);
    expect(result.addedDriveSec).toBe(120);
    expect(result.timeLeftSec).toBe(15 * 60 - 120);
    expect(result.fitStatus).toBe("fits");
  });

  it("classifies Fits, Tight, Over Budget, and Route Unavailable accurately", () => {
    expect(classifyFitStatus(true, 8 * 60, 8 * 60)).toBe("fits");
    expect(classifyFitStatus(true, 10 * 60, 8 * 60)).toBe("fits");
    expect(classifyFitStatus(true, 7 * 60, 8 * 60)).toBe("tight");
    expect(classifyFitStatus(true, 1, 8 * 60)).toBe("tight");
    expect(classifyFitStatus(true, 0, 8 * 60)).toBe("over_budget");
    expect(classifyFitStatus(true, -120, 8 * 60)).toBe("over_budget");
    expect(classifyFitStatus(false, null, 8 * 60)).toBe("route_unavailable");
    expect(classifyFitStatus(false, 600, 8 * 60)).toBe("route_unavailable");
  });

  it("never substitutes straight-line distance when OSRM routing fails", () => {
    // Candidate is 50 meters straight-line from Leg 1, but OSRM failed on all 4 legs
    const unavailableEntry: CachedCandidateEntry = {
      place: makePlace({ id: "unroutable", name: "Broken Route Cafe" }),
      bestCachedLegIndex: null,
      legRoutes: {
        1: makeLegRoute(1, null, 210, 50),
        2: makeLegRoute(2, null, 230, 80),
        3: makeLegRoute(3, null, 250, 90),
        4: makeLegRoute(4, null, 255, 100),
      },
    };

    const evaluated = evaluateCandidate(
      unavailableEntry,
      MOCK_BASELINE_LEGS,
      FIXED_LEGS,
      {
        slackBudgetSec: 30 * 60,
        minStopSec: 5 * 60,
        legFilter: "all",
      }
    );

    expect(evaluated.fitStatus).toBe("route_unavailable");
    expect(evaluated.addedDriveSec).toBeNull();
    expect(evaluated.timeLeftSec).toBeNull();
    expect(evaluated.selectedLeg.routeAvailable).toBe(false);
    expect(evaluated.selectedLeg.geometry).toBeNull();
  });

  it("sorts Fits -> Tight -> Over Budget -> Route Unavailable, then lowest added drive, then highest confidence", () => {
    const entries: CachedCandidateEntry[] = [
      {
        place: makePlace({ id: "na", name: "Unavailable Place", confidence: 1.0 }),
        bestCachedLegIndex: null,
        legRoutes: {
          1: makeLegRoute(1, null, 210, 20),
          2: makeLegRoute(2, null, 230, 20),
          3: makeLegRoute(3, null, 250, 20),
          4: makeLegRoute(4, null, 255, 20),
        },
      },
      {
        place: makePlace({ id: "over", name: "Over Budget Place", confidence: 0.99 }),
        bestCachedLegIndex: 1,
        legRoutes: {
          1: makeLegRoute(1, 210 + 960, 210), // +16 min -> Over Budget at 15m slack
          2: makeLegRoute(2, 230 + 1100, 230),
          3: makeLegRoute(3, 250 + 1200, 250),
          4: makeLegRoute(4, 255 + 1300, 255),
        },
      },
      {
        place: makePlace({ id: "tight", name: "Tight Place", confidence: 0.99 }),
        bestCachedLegIndex: 2,
        legRoutes: {
          1: makeLegRoute(1, 210 + 700, 210),
          2: makeLegRoute(2, 230 + 600, 230), // +10 min -> 5m left (<8m min stop) -> Tight
          3: makeLegRoute(3, 250 + 800, 250),
          4: makeLegRoute(4, 255 + 900, 255),
        },
      },
      {
        place: makePlace({ id: "fits-low-conf", name: "Fits Lower Conf", confidence: 0.80 }),
        bestCachedLegIndex: 3,
        legRoutes: {
          1: makeLegRoute(1, 210 + 400, 210),
          2: makeLegRoute(2, 230 + 400, 230),
          3: makeLegRoute(3, 250 + 180, 250), // +3 min
          4: makeLegRoute(4, 255 + 400, 255),
        },
      },
      {
        place: makePlace({ id: "fits-high-conf", name: "Fits Higher Conf", confidence: 0.98 }),
        bestCachedLegIndex: 3,
        legRoutes: {
          1: makeLegRoute(1, 210 + 400, 210),
          2: makeLegRoute(2, 230 + 400, 230),
          3: makeLegRoute(3, 250 + 180, 250), // +3 min (tie on drive, higher confidence)
          4: makeLegRoute(4, 255 + 400, 255),
        },
      },
    ];

    const ranked = evaluateAllCandidates(
      entries,
      MOCK_BASELINE_LEGS,
      FIXED_LEGS,
      {
        slackBudgetSec: 15 * 60,
        minStopSec: 8 * 60,
        needFilter: "all",
        legFilter: "all",
      }
    );

    expect(ranked.map((r) => r.place.id)).toEqual([
      "fits-high-conf",
      "fits-low-conf",
      "tight",
      "over",
      "na",
    ]);
  });

  it("produces an actionable, boundary-safe active-break warning when constraints tighten below min stop time", () => {
    // 552s = 9m 12s against 10m (600s) minimum (within 60s of cutoff -> exact min & sec)
    expect(getActiveBreakWarning("tight", 552, 10 * 60)).toBe(
      "9 min 12 sec available (10 min minimum) · 48 sec short"
    );
    expect(getActiveBreakWarning("tight", 180, 10 * 60)).toBe(
      "3 min available (10 min minimum) · 7 min short"
    );
    expect(getActiveBreakWarning("tight", 30, 8 * 60)).toBe(
      "30 sec available (8 min minimum) · 7 min 30 sec short"
    );
    expect(getActiveBreakWarning("fits", 720, 10 * 60)).toBeNull();
    expect(getActiveBreakWarning("over_budget", -180, 10 * 60)).toBe(
      "Over budget by 3 min (10 min minimum)"
    );
    expect(getActiveBreakWarning("route_unavailable", null, 10 * 60)).toBe(
      "Driving route unavailable — unable to confirm stop time."
    );
  });
});
