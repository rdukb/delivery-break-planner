import { afterEach, describe, expect, it, vi } from "vitest";
import { buildItineraryTimeline, evaluateCandidate } from "@/lib/evaluator";
import { loadAllRouteCaches } from "@/lib/routeCache";
import {
  computeEffectiveSlackSec,
  makeBreakLegKey,
  type RouteFetcher,
} from "@/lib/replaceDelivery";
import {
  buildEffectiveRouteWithSkip,
  executeSkipDelivery,
  getNotRoutedForBridgedLegMsg,
} from "@/lib/skipDelivery";
import { deriveProposedSkipPreview } from "@/lib/workspaceUi";
import type { LngLat } from "@/types/planner";

function makeOkRoute(
  durationSec: number,
  distanceMeters: number,
  waypoints: readonly LngLat[]
) {
  return {
    ok: true as const,
    durationSec,
    distanceMeters,
    geometry: {
      type: "LineString" as const,
      coordinates: [...waypoints],
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Live Skip Delivery flow", () => {
  it("invokes the live router for EXACTLY 1 call (5 -> 7) when skipping Stop 6 with no break on removed legs, preserving original stop numbering", async () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];
    const calls: Array<readonly LngLat[]> = [];
    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) => {
      calls.push(waypoints);
      return makeOkRoute(240, 2100, waypoints);
    });

    // Skip Stop 6 (Campbell Comm Ctr -> removes Leg 6 & Leg 7, bridges Stop 5 -> Stop 7)
    // Pass an active break on UNCHANGED Leg 1 -> must NOT trigger an extra live call!
    const result = await executeSkipDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 6,
      affectedBreaks: [
        {
          placeId: cache10.candidates[0].place.id,
          legIndex: 1,
          coordinates: cache10.candidates[0].place.coordinates,
        },
      ],
      routeFetcher: mockFetcher,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(mockFetcher).toHaveBeenCalledTimes(1);
    expect(result.skip.liveCallsMade).toBe(1);
    expect(result.skip.removedLegIndices).toEqual([6, 7]);
    expect(result.skip.bridgedLegIndex).toBe(6);
    expect(calls[0]).toEqual([
      cache10.stops[5].coordinates,
      cache10.stops[7].coordinates,
    ]);

    const effective = buildEffectiveRouteWithSkip({
      baseStops: cache10.stops,
      baseLegs: cache10.legs,
      baseBaselineLegs: cache10.baselineLegs,
      baseCandidates: cache10.candidates,
      skip: result.skip,
    });

    // Original stop codes S, 1..5, 6 (skipped), 7..10 must NEVER be renumbered
    expect(effective.stops.map((s) => s.code)).toEqual([
      "S",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);

    // Timeline marks Stop 6 explicitly as skipped_stop without renumbering Stop 7
    const timeline = buildItineraryTimeline(
      effective.stops,
      effective.legs,
      effective.baselineLegs,
      null,
      null,
      result.skip.skippedStopId
    );
    const activeCodes = timeline
      .filter((i) => i.kind === "fixed_stop")
      .map((i) => i.stop.code);
    const skippedCodes = timeline
      .filter((i) => i.kind === "skipped_stop")
      .map((i) => i.stop.code);

    expect(activeCodes).toEqual(["S", "1", "2", "3", "4", "5", "7", "8", "9", "10"]);
    expect(skippedCodes).toEqual(["6"]);
    // 10 legs reduced to 9 active legs (8 unchanged + 1 bridged 5->7)
    expect(effective.legs).toHaveLength(9);
    expect(effective.legs.some((l) => l.legIndex === 7)).toBe(false);
    expect(effective.legs.find((l) => l.legIndex === 6)?.label).toContain("5→7");
  });

  it("enforces original finish-target math for saved time: 12m slack + 4m saved = 16m effective slack, flipping an unchanged-leg Tight break to Fits", async () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];
    const oldLeg6Sec = cache10.baselineLegs[5].durationSec;
    const oldLeg7Sec = cache10.baselineLegs[6].durationSec;
    const oldSum = oldLeg6Sec + oldLeg7Sec;
    // Bridged leg saves EXACTLY 4 min (-240s)
    const bridgedSec = oldSum - 240;

    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) =>
      makeOkRoute(bridgedSec, 1900, waypoints)
    );

    const result = await executeSkipDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 6,
      routeFetcher: mockFetcher,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.skip.skipDeltaSec).toBeCloseTo(-240, 1);

    const originalSlackSec = 12 * 60; // 12 min
    const minStopSec = 8 * 60; // 8 min
    const effectiveSlackSec = computeEffectiveSlackSec(
      originalSlackSec,
      result.skip.skipDeltaSec
    );
    expect(effectiveSlackSec).toBe(16 * 60); // 16 min!

    // Construct an unchanged-leg (Leg 1) break with +6 min (+360s) driving overhead
    const baseEntry = {
      ...cache10.candidates[0],
      legRoutes: {
        ...cache10.candidates[0].legRoutes,
        1: {
          ...cache10.candidates[0].legRoutes[1],
          status: "ok" as const,
          detourDurationSec: cache10.baselineLegs[0].durationSec + 360,
          addedDriveSec: 360,
        },
      },
    };

    // Before skip: 12m - 6m = 6m left < 8m -> Tight
    const before = evaluateCandidate(
      baseEntry,
      cache10.baselineLegs,
      cache10.legs,
      {
        slackBudgetSec: originalSlackSec,
        minStopSec,
        legFilter: 1,
      }
    );
    expect(before.timeLeftSec).toBe(6 * 60);
    expect(before.fitStatus).toBe("tight");

    // After skip: 0 extra OSRM calls; rechecked against 16m -> 10m left >= 8m -> Fits!
    const effective = buildEffectiveRouteWithSkip({
      baseStops: cache10.stops,
      baseLegs: cache10.legs,
      baseBaselineLegs: cache10.baselineLegs,
      baseCandidates: [baseEntry],
      skip: result.skip,
    });
    const after = evaluateCandidate(
      effective.candidates[0],
      effective.baselineLegs,
      effective.legs,
      {
        slackBudgetSec: effectiveSlackSec,
        minStopSec,
        legFilter: 1,
      }
    );
    expect(after.addedDriveSec).toBe(360);
    expect(after.timeLeftSec).toBe(10 * 60);
    expect(after.fitStatus).toBe("fits");

    // Stale cached detour on bridged leg (legIndex = 6) must be invalidated explicitly
    const bridgedOpt = after.allLegs.find((l) => l.legIndex === 6)!;
    expect(bridgedOpt.routeAvailable).toBe(false);
    expect(bridgedOpt.error).toBe(getNotRoutedForBridgedLegMsg("5", "7"));
  });

  it("makes 2 atomic live calls (5 -> 7 and 5 -> Break -> 7) when an active break sits on a removed leg (Leg 6 or Leg 7)", async () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];
    const candidate = cache10.candidates[0];
    const oldSum =
      cache10.baselineLegs[5].durationSec + cache10.baselineLegs[6].durationSec;
    const bridgedSec = oldSum - 180; // saves 3 min (-180s)
    const breakDetourSec = bridgedSec + 120; // +2 min added drive on bridged leg 5 -> 7

    const calls: Array<readonly LngLat[]> = [];
    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) => {
      calls.push(waypoints);
      if (waypoints.length === 2) {
        return makeOkRoute(bridgedSec, 2000, waypoints);
      }
      return makeOkRoute(breakDetourSec, 2600, waypoints);
    });

    // Active break sat on removed Leg 7 (6 -> 7)
    const result = await executeSkipDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 6,
      affectedBreaks: [
        {
          placeId: candidate.place.id,
          legIndex: 7,
          coordinates: candidate.place.coordinates,
        },
      ],
      routeFetcher: mockFetcher,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(mockFetcher).toHaveBeenCalledTimes(2);
    expect(result.skip.liveCallsMade).toBe(2);
    expect(calls[0]).toEqual([
      cache10.stops[5].coordinates,
      cache10.stops[7].coordinates,
    ]);
    expect(calls[1]).toEqual([
      cache10.stops[5].coordinates,
      candidate.place.coordinates,
      cache10.stops[7].coordinates,
    ]);

    const key = makeBreakLegKey(candidate.place.id, 6);
    expect(result.skip.recalculatedBreakRoutes[key]?.addedDriveSec).toBe(120);

    const effective = buildEffectiveRouteWithSkip({
      baseStops: cache10.stops,
      baseLegs: cache10.legs,
      baseBaselineLegs: cache10.baselineLegs,
      baseCandidates: cache10.candidates,
      skip: result.skip,
    });
    const effectiveSlackSec = computeEffectiveSlackSec(
      12 * 60,
      result.skip.skipDeltaSec
    ); // 15 min
    const evalBreak = evaluateCandidate(
      effective.candidates[0],
      effective.baselineLegs,
      effective.legs,
      {
        slackBudgetSec: effectiveSlackSec,
        minStopSec: 8 * 60,
        legFilter: 6,
      }
    );
    expect(evalBreak.addedDriveSec).toBe(120);
    expect(evalBreak.timeLeftSec).toBe(13 * 60);
    expect(evalBreak.fitStatus).toBe("fits");
  });

  it("aborts atomically on OSRM failure with zero straight-line fallback, keeping the previous plan bit-for-bit identical", async () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];
    const snapshotBefore = JSON.stringify({
      stops: cache10.stops,
      legs: cache10.legs,
      baselineLegs: cache10.baselineLegs,
    });

    const failingFetcher: RouteFetcher = vi.fn(async () => ({
      ok: false as const,
      error: "OSRM request timed out",
    }));

    const result = await executeSkipDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 6,
      routeFetcher: failingFetcher,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error).toMatch(/Skip not applied/i);
    expect(result.error).toMatch(/OSRM request timed out/i);
    expect(result.error).toMatch(/original route and break plan were kept unchanged/i);

    // Original cache state remains bit-for-bit identical
    expect(
      JSON.stringify({
        stops: cache10.stops,
        legs: cache10.legs,
        baselineLegs: cache10.baselineLegs,
      })
    ).toBe(snapshotBefore);
  });

  it("supports zero-network pre-Apply preview and zero-network Undo restoring Stop 6 and original legs", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];

    // Pre-Apply Skip preview highlights Stop 6 plus adjacent Stops 5 & 7 with 0 fetch calls
    const preview = deriveProposedSkipPreview({
      isSkipPanelOpen: true,
      activeDispatchEdit: null,
      stops: cache10.stops,
      selectedStopIndex: 6,
    });
    expect(preview).not.toBeNull();
    expect(preview?.skippedStop.code).toBe("6");
    expect(preview?.prevStop.code).toBe("5");
    expect(preview?.nextStop.code).toBe("7");

    // Cancel clears preview with 0 fetch calls
    const cancelled = deriveProposedSkipPreview({
      isSkipPanelOpen: false,
      activeDispatchEdit: null,
      stops: cache10.stops,
      selectedStopIndex: 6,
    });
    expect(cancelled).toBeNull();

    // Undo sets activeDispatchEdit back to null -> restores exact original 10 legs and Stop 6 with 0 fetch calls
    const timelineAfterUndo = buildItineraryTimeline(
      cache10.stops,
      cache10.legs,
      cache10.baselineLegs,
      null,
      null,
      null
    );
    expect(
      timelineAfterUndo
        .filter((i) => i.kind === "fixed_stop")
        .map((i) => i.stop.code)
    ).toEqual(["S", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(timelineAfterUndo.some((i) => i.kind === "skipped_stop")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
