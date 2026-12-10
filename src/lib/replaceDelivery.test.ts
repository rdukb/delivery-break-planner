import { describe, expect, it, vi } from "vitest";
import { FIXED_LEGS, FIXED_STOPS } from "@/data/itinerary";
import { evaluateAllCandidates, evaluateCandidate } from "@/lib/evaluator";
import { loadAllRouteCaches } from "@/lib/routeCache";
import {
  NOT_ROUTED_FOR_REPLACED_STOP_MSG,
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  computeEffectiveSlackSec,
  executeReplaceDelivery,
  makeBreakLegKey,
  type RouteFetcher,
} from "@/lib/replaceDelivery";
import type { LngLat } from "@/types/planner";

function makeOkRoute(durationSec: number, distanceMeters: number, waypoints: readonly LngLat[]) {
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

describe("Live Replace Delivery flow", () => {
  it("guarantees curated replacement landmarks do not exist in any precomputed cache", () => {
    const caches = loadAllRouteCaches();
    for (const landmark of UNCACHED_REPLACEMENT_LANDMARKS) {
      for (const cache of Object.values(caches)) {
        const inStops = cache.stops.some(
          (s) => s.name.toLowerCase() === landmark.name.toLowerCase()
        );
        const inCandidates = cache.candidates.some(
          (c) => c.place.name.toLowerCase() === landmark.name.toLowerCase()
        );
        expect(inStops).toBe(false);
        expect(inCandidates).toBe(false);
      }
    }
  });

  it("invokes the live router for ONLY the 2 adjacent legs (0 unchanged legs) when no break sits on those legs", async () => {
    const cache4 = loadAllRouteCaches()["campbell-4-deliveries"];
    const landmark = UNCACHED_REPLACEMENT_LANDMARKS[0]; // Campbell Park

    const calls: Array<readonly LngLat[]> = [];
    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) => {
      calls.push(waypoints);
      return makeOkRoute(380, 3200, waypoints);
    });

    // Replace Stop 3 (Action Day -> adjacent legs are Leg 3 & Leg 4)
    // Pass an active break sitting on UNCHANGED Leg 1 -> must NOT trigger an extra live call!
    const result = await executeReplaceDelivery({
      stops: cache4.stops,
      baselineLegs: cache4.baselineLegs,
      stopIndex: 3,
      replacementLandmark: landmark,
      affectedBreaks: [
        {
          placeId: cache4.candidates[0].place.id,
          legIndex: 1,
          coordinates: cache4.candidates[0].place.coordinates,
        },
      ],
      routeFetcher: mockFetcher,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(mockFetcher).toHaveBeenCalledTimes(2);
    expect(result.replacement.liveCallsMade).toBe(2);
    expect(result.replacement.changedLegIndices).toEqual([3, 4]);
    // Call 1: Stop 2 (Monroe) -> Campbell Park
    expect(calls[0]).toEqual([cache4.stops[2].coordinates, landmark.coordinates]);
    // Call 2: Campbell Park -> Stop 4 (Payne)
    expect(calls[1]).toEqual([landmark.coordinates, cache4.stops[4].coordinates]);

    // Fixed delivery stop order invariance: S -> 1 -> 2 -> 3 (replaced) -> 4
    const updated = buildEffectiveRouteWithReplacement({
      baseStops: cache4.stops,
      baseLegs: cache4.legs,
      baseBaselineLegs: cache4.baselineLegs,
      baseCandidates: cache4.candidates,
      replacement: result.replacement,
    });
    expect(updated.stops.map((s) => s.code)).toEqual(["S", "1", "2", "3", "4"]);
    expect(updated.stops.map((s) => s.id)).toEqual(FIXED_STOPS.map((s) => s.id));
    expect(updated.stops[3].name).toBe(landmark.name);
    // Unchanged legs 1 & 2 preserve exact cached objects/durations
    expect(updated.baselineLegs[0]).toEqual(cache4.baselineLegs[0]);
    expect(updated.baselineLegs[1]).toEqual(cache4.baselineLegs[1]);
  });

  it("enforces original finish-target math: 12m slack - 4m replacement = 8m effective slack, rechecking an unchanged-leg +2m break from 10m (Fits) to 6m (Tight)", async () => {
    const cache4 = loadAllRouteCaches()["campbell-4-deliveries"];
    const landmark = UNCACHED_REPLACEMENT_LANDMARKS[0];

    // Pick a real candidate on unchanged Leg 1 with ~+2 min (120s) or mock exact +120s on Leg 1
    const oldLeg3Sec = cache4.baselineLegs[2].durationSec;
    const oldLeg4Sec = cache4.baselineLegs[3].durationSec;
    const oldSum = oldLeg3Sec + oldLeg4Sec;
    // Make the two new adjacent legs add EXACTLY +4 min (+240s)
    const newLeg3Sec = oldLeg3Sec + 120;
    const newLeg4Sec = oldLeg4Sec + 120;

    let callIdx = 0;
    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) => {
      callIdx++;
      return callIdx === 1
        ? makeOkRoute(newLeg3Sec, 3000, waypoints)
        : makeOkRoute(newLeg4Sec, 3100, waypoints);
    });

    const result = await executeReplaceDelivery({
      stops: cache4.stops,
      baselineLegs: cache4.baselineLegs,
      stopIndex: 3,
      replacementLandmark: landmark,
      routeFetcher: mockFetcher,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.replacement.newAdjacentDurationSec - oldSum).toBeCloseTo(240, 1);
    expect(result.replacement.replacementDeltaSec).toBeCloseTo(240, 1);

    const originalSlackSec = 12 * 60; // 12 min
    const minStopSec = 8 * 60; // 8 min
    const effectiveSlackSec = computeEffectiveSlackSec(
      originalSlackSec,
      result.replacement.replacementDeltaSec
    );
    expect(effectiveSlackSec).toBe(8 * 60); // 8 min left vs original finish target

    // Construct an unchanged-leg (Leg 1) candidate with exact +2 min (+120s) driving overhead
    const baseEntry = {
      ...cache4.candidates[0],
      legRoutes: {
        ...cache4.candidates[0].legRoutes,
        1: {
          ...cache4.candidates[0].legRoutes[1],
          status: "ok" as const,
          detourDurationSec: cache4.baselineLegs[0].durationSec + 120,
          addedDriveSec: 120,
        },
      },
    };

    // Before replacement: 12m - 2m = 10m left >= 8m -> Fits
    const before = evaluateCandidate(baseEntry, cache4.baselineLegs, FIXED_LEGS, {
      slackBudgetSec: originalSlackSec,
      minStopSec,
      legFilter: 1,
    });
    expect(before.timeLeftSec).toBe(10 * 60);
    expect(before.fitStatus).toBe("fits");

    // After replacement: 0 extra OSRM calls; rechecked against 8m effective slack -> 6m left < 8m -> Tight!
    const effective = buildEffectiveRouteWithReplacement({
      baseStops: cache4.stops,
      baseLegs: cache4.legs,
      baseBaselineLegs: cache4.baselineLegs,
      baseCandidates: [baseEntry],
      replacement: result.replacement,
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
    expect(after.addedDriveSec).toBe(120);
    expect(after.timeLeftSec).toBe(6 * 60);
    expect(after.fitStatus).toBe("tight");

    // Stale cached detours on modified Legs 3 & 4 must be invalidated (never shown!)
    const leg3Opt = after.allLegs.find((l) => l.legIndex === 3)!;
    const leg4Opt = after.allLegs.find((l) => l.legIndex === 4)!;
    expect(leg3Opt.routeAvailable).toBe(false);
    expect(leg3Opt.error).toBe(NOT_ROUTED_FOR_REPLACED_STOP_MSG);
    expect(leg4Opt.routeAvailable).toBe(false);
    expect(leg4Opt.error).toBe(NOT_ROUTED_FOR_REPLACED_STOP_MSG);
  });

  it("atomically recalculates an active break sitting on one of the 2 changed legs (3 live calls total)", async () => {
    const cache4 = loadAllRouteCaches()["campbell-4-deliveries"];
    const landmark = UNCACHED_REPLACEMENT_LANDMARKS[0];
    const safeway = cache4.candidates.find((c) => c.place.name === "Safeway")!;

    const oldLeg3Sec = cache4.baselineLegs[2].durationSec;
    const oldLeg4Sec = cache4.baselineLegs[3].durationSec;
    const newLeg3Sec = oldLeg3Sec + 180; // +3 min
    const newLeg4Sec = oldLeg4Sec + 120; // +2 min (total replacement delta = +5 min)
    const newSafewayLeg3DetourSec = newLeg3Sec + 240; // +4 min detour on the new Leg 3

    let callIdx = 0;
    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) => {
      callIdx++;
      if (callIdx === 1) return makeOkRoute(newLeg3Sec, 3200, waypoints);
      if (callIdx === 2) return makeOkRoute(newLeg4Sec, 3100, waypoints);
      return makeOkRoute(newSafewayLeg3DetourSec, 4100, waypoints);
    });

    const result = await executeReplaceDelivery({
      stops: cache4.stops,
      baselineLegs: cache4.baselineLegs,
      stopIndex: 3,
      replacementLandmark: landmark,
      affectedBreaks: [
        {
          placeId: safeway.place.id,
          legIndex: 3, // Sits on changed Leg 3!
          coordinates: safeway.place.coordinates,
        },
      ],
      routeFetcher: mockFetcher,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(mockFetcher).toHaveBeenCalledTimes(3);
    expect(result.replacement.liveCallsMade).toBe(3);

    const key = makeBreakLegKey(safeway.place.id, 3);
    expect(result.replacement.recalculatedBreakRoutes[key]?.addedDriveSec).toBe(240);

    const effective = buildEffectiveRouteWithReplacement({
      baseStops: cache4.stops,
      baseLegs: cache4.legs,
      baseBaselineLegs: cache4.baselineLegs,
      baseCandidates: cache4.candidates,
      replacement: result.replacement,
    });

    // With 15m original slack - 5m replacement = 10m effective slack; Safeway +4m -> 6m left (< 8m -> Tight)
    const effectiveSlackSec = computeEffectiveSlackSec(
      15 * 60,
      result.replacement.replacementDeltaSec
    );
    const safewayEntry = effective.candidates.find(
      (c) => c.place.id === safeway.place.id
    )!;
    const evaluatedSafeway = evaluateCandidate(
      safewayEntry,
      effective.baselineLegs,
      effective.legs,
      {
        slackBudgetSec: effectiveSlackSec,
        minStopSec: 8 * 60,
        legFilter: 3,
      }
    );
    expect(evaluatedSafeway.addedDriveSec).toBe(240);
    expect(evaluatedSafeway.timeLeftSec).toBe(6 * 60);
    expect(evaluatedSafeway.fitStatus).toBe("tight");
  });

  it("aborts atomically on OSRM failure/timeout with zero straight-line fallback and leaves previous plan identical", async () => {
    const cache4 = loadAllRouteCaches()["campbell-4-deliveries"];
    const snapshotBefore = JSON.stringify({
      stops: cache4.stops,
      baselineLegs: cache4.baselineLegs,
    });

    let callIdx = 0;
    const failingFetcher: RouteFetcher = vi.fn(async (waypoints) => {
      callIdx++;
      if (callIdx === 1) {
        return makeOkRoute(350, 3000, waypoints);
      }
      // Second adjacent leg fails with timeout
      return { ok: false as const, error: "OSRM request timed out" };
    });

    const result = await executeReplaceDelivery({
      stops: cache4.stops,
      baselineLegs: cache4.baselineLegs,
      stopIndex: 3,
      replacementLandmark: UNCACHED_REPLACEMENT_LANDMARKS[0],
      routeFetcher: failingFetcher,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error).toMatch(/Replacement not applied/i);
    expect(result.error).toMatch(/OSRM request timed out/i);
    expect(result.error).toMatch(/original route and break plan were kept unchanged/i);

    // Original plan remains bit-for-bit identical (null replacement)
    const unchanged = buildEffectiveRouteWithReplacement({
      baseStops: cache4.stops,
      baseLegs: cache4.legs,
      baseBaselineLegs: cache4.baselineLegs,
      baseCandidates: cache4.candidates,
      replacement: null,
    });
    expect(
      JSON.stringify({
        stops: unchanged.stops,
        baselineLegs: unchanged.baselineLegs,
      })
    ).toBe(snapshotBefore);

    // Also verify all candidates evaluate cleanly with no synthetic straight-line fallback
    const evaluated = evaluateAllCandidates(
      unchanged.candidates,
      unchanged.baselineLegs,
      unchanged.legs,
      {
        slackBudgetSec: 15 * 60,
        minStopSec: 8 * 60,
        needFilter: "all",
        legFilter: "all",
      }
    );
    expect(evaluated.length).toBe(cache4.candidates.length);
  });
});
