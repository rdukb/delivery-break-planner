import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as evaluate } from "@/app/api/evaluate/route";
import { GET as route, POST } from "@/app/api/route/route";
import { evaluateCandidate } from "@/lib/evaluator";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  computeEffectiveSlackSec,
  makeBreakLegKey,
  type ActiveDeliveryReplacement,
} from "@/lib/replaceDelivery";
import { loadRouteCache } from "@/lib/routeCache";
import {
  buildEffectiveRouteWithSkip,
  type ActiveDeliverySkip,
} from "@/lib/skipDelivery";
import {
  findSampleSafewayCandidate,
  SAMPLE_SCENARIO_CONFIG as demo,
} from "@/lib/workspaceUi";

const routeUrl = "http://localhost/api/route";
const twelveId = "campbell-12-no-good-fit";

function post(body: object, query = "") {
  return POST(
    new NextRequest(routeUrl + query, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

async function expectCacheMiss(body: object) {
  const response = await post(body);
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(response.status).toBeLessThan(500);
  const result = await response.json();
  expect(result.ok).toBe(false);
  expect(result.error).toMatch(/in this build/i);
  expect(result.skip ?? result.replacement ?? result.legRoute).toBeUndefined();
}

describe("Cached routing API", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
  });

  afterEach(() => {
    const callCount = vi.mocked(globalThis.fetch).mock.calls.length;
    vi.restoreAllMocks();
    expect(callCount).toBe(0);
  });

  it("serves cached detours and evaluations and rejects live requests to both endpoints", async () => {
    const cache = loadRouteCache(demo.presetId);
    const safeway = findSampleSafewayCandidate(cache)!;
    const query = `?preset=${demo.presetId}&placeId=${safeway.place.id}&legIndex=9`;
    const detour = await route(new NextRequest(routeUrl + query));
    expect(await detour.json()).toMatchObject({
      mode: "cached",
      status: "ok",
      geometry: safeway.legRoutes[9].geometry,
      detourDurationSec: safeway.legRoutes[9].detourDurationSec,
    });
    const evaluationUrl = "http://localhost/api/evaluate" + query;
    const evaluation = await evaluate(new NextRequest(evaluationUrl));
    expect(await evaluation.json()).toMatchObject({
      mode: "cached",
      baselineTotalDurationSec: cache.baselineTotalDurationSec,
    });
    for (const response of [
      await route(new NextRequest(routeUrl + query + "&mode=live")),
      await evaluate(new NextRequest(evaluationUrl + "&mode=live")),
    ]) {
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
    }
  });

  it("rejects live POST modes and invalid presets before dispatching an otherwise cached edit", async () => {
    const skip = { action: "skip_delivery", presetId: demo.presetId, stopIndex: 6 };
    for (const response of [
      await post({ ...skip, mode: "live" }),
      await post(skip, "?mode=live"),
      await post({ ...skip, presetId: "constructor" }),
      await post({ ...skip, presetId: [demo.presetId] }),
    ]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ ok: false });
    }
  });

  it("uses road legs and the original finish target for the same Safeway break through Revert", async () => {
    const cache = loadRouteCache(demo.presetId);
    const base = {
      baseStops: cache.stops,
      baseLegs: cache.legs,
      baseBaselineLegs: cache.baselineLegs,
      baseCandidates: cache.candidates,
    };
    const original = () => buildEffectiveRouteWithReplacement({ ...base, replacement: null });
    const safeway = findSampleSafewayCandidate(cache)!;
    function available(view: ReturnType<typeof original>, deltaSec = 0) {
      const slackBudgetSec = computeEffectiveSlackSec(demo.slackMin * 60, deltaSec);
      expect(view.baselineTotalDurationSec + slackBudgetSec).toBeCloseTo(
        cache.baselineTotalDurationSec + demo.slackMin * 60
      );
      const entry = view.candidates.find((c) => c.place.id === safeway.place.id)!;
      expect(entry.legRoutes[9]).toEqual(safeway.legRoutes[9]);
      return evaluateCandidate(entry, view.baselineLegs, view.legs, {
        slackBudgetSec,
        minStopSec: demo.minStopMin * 60,
        legFilter: 9,
      }).selectedLeg;
    }

    const before = available(original());
    expect(before.status).toBe("tight");
    const skipResponse = await post({
      action: "skip_delivery",
      presetId: demo.presetId,
      stopIndex: 6,
    });
    const { skip, mode }: { skip: ActiveDeliverySkip; mode: string } = await skipResponse.json();
    expect(mode).toBe("cached");
    expect(skip.liveCallsMade).toBe(0);
    expect(skip.bridgedLegRoute.durationSec).toBe(239.5);
    expect(skip.bridgedLegRoute.geometry.coordinates.length).toBeGreaterThan(2);
    const skipped = buildEffectiveRouteWithSkip({ ...base, skip });
    expect(skipped.legs.map((leg) => leg.toStopId)).toEqual(
      cache.legs.filter((leg) => leg.legIndex !== 6).map((leg) => leg.toStopId)
    );
    expect(available(skipped, skip.skipDeltaSec).status).toBe("fits");
    expect(available(original())).toEqual(before); // Undo

    const replaceResponse = await post({
      action: "replace_delivery",
      presetId: demo.presetId,
      stopIndex: 5,
      replacementLandmarkId: demo.replaceLandmarkId,
    });
    const result = await replaceResponse.json();
    expect(result.mode).toBe("cached");
    const replacement: ActiveDeliveryReplacement = result.replacement;
    expect(replacement.liveCallsMade).toBe(0);
    expect(replacement.replacementStop.name).toBe("Campbell Park");
    expect(replacement.prevLegRoute.durationSec).toBe(389);
    expect(replacement.nextLegRoute.durationSec).toBe(247.3);
    for (const leg of [replacement.prevLegRoute, replacement.nextLegRoute]) {
      expect(leg.geometry.coordinates.length).toBeGreaterThan(2);
    }
    const replaced = buildEffectiveRouteWithReplacement({ ...base, replacement });
    expect(replaced.stops.map((stop) => stop.id)).toEqual(cache.stops.map((stop) => stop.id));
    const after = available(replaced, replacement.replacementDeltaSec);
    expect(after.status).toBe("tight");
    expect(after.timeLeftSec).toBeLessThan(before.timeLeftSec!);
    expect(available(original())).toEqual(before); // Revert
  });

  it("allows only the documented edits on each picker route without an affected break", async () => {
    const routes = [
      { presetId: "campbell-10-now-or-later", skips: [6], park: 5 },
      { presetId: "campbell-8-easy-choice", skips: [], park: 4 },
      { presetId: twelveId, skips: [1, 3, 10], park: 7 },
    ] as const;
    for (const { presetId, skips, park } of routes) {
      const cache = loadRouteCache(presetId);
      for (let stopIndex = 1; stopIndex < cache.stops.length - 1; stopIndex++) {
        const skip = await post({ action: "skip_delivery", presetId, stopIndex });
        expect(skip.status).toBe(skips.some((index) => index === stopIndex) ? 200 : 422);
        for (const landmark of UNCACHED_REPLACEMENT_LANDMARKS) {
          const replacement = await post({
            action: "replace_delivery",
            presetId,
            stopIndex,
            replacementLandmarkId: landmark.id,
          });
          const hit = stopIndex === park && landmark.id === demo.replaceLandmarkId;
          expect(replacement.status).toBe(hit ? 200 : 422);
        }
      }
    }
  });

  it("reanchors an affected break only with the exact ordered detour, including on-demand checks", async () => {
    const cache = loadRouteCache(twelveId);
    const placeId = cache.candidates.find((c) => c.place.name === "Bloom Bagels")!.place.id;
    // The separate 10-stop route already runs from Start to Boynton. Match by ID, not chain name.
    const source = loadRouteCache("campbell-10-now-or-later");
    const expected = source.candidates.find((c) => c.place.id === placeId)!.legRoutes[1];
    const request = { action: "skip_delivery", presetId: twelveId, stopIndex: 1 };
    const response = await post({ ...request, affectedBreaks: [{ placeId, legIndex: 2 }] });
    const { skip }: { skip: ActiveDeliverySkip } = await response.json();
    expect(skip.bridgedLegRoute).toEqual(source.baselineLegs[0]);
    const detour = skip.recalculatedBreakRoutes[makeBreakLegKey(placeId, 1)];
    expect(detour).toMatchObject({
      status: "ok",
      geometry: expected.geometry,
      detourDurationSec: expected.detourDurationSec,
      addedDriveSec: expected.addedDriveSec,
    });

    const check = {
      action: "check_candidate_leg",
      presetId: twelveId,
      placeId,
      legIndex: 1,
      fromCoordinates: cache.stops[0].coordinates,
      toCoordinates: cache.stops[2].coordinates,
      baselineDurationSec: skip.bridgedLegRoute.durationSec,
      baselineDistanceMeters: skip.bridgedLegRoute.distanceMeters,
    };
    // Client-supplied durations cannot override the verified baseline.
    const checked = await post({ ...check, baselineDurationSec: 1 });
    expect(await checked.json()).toMatchObject({
      ok: true,
      mode: "cached",
      legRoute: { geometry: expected.geometry, addedDriveSec: expected.addedDriveSec },
    });
    const [lng, lat] = check.toCoordinates;
    await expectCacheMiss({ ...check, toCoordinates: [lng + 0.000001, lat] });

    // A single missing detour must invalidate the whole edit, even if the bridge and first break match.
    const missing = cache.candidates.find((c) => c.place.name === "BP")!.place.id;
    await expectCacheMiss({
      ...request,
      affectedBreaks: [{ placeId, legIndex: 2 }, { placeId: missing, legIndex: 1 }],
    });
    await expectCacheMiss({ ...check, placeId: missing });
  });

  it("rejects missing road legs and never silently drops an unknown affected break", async () => {
    const request = { action: "skip_delivery", presetId: twelveId, stopIndex: 1 };
    await expectCacheMiss({ ...request, stopIndex: 2 });
    const park = {
      action: "replace_delivery",
      presetId: twelveId,
      stopIndex: 7,
      replacementLandmarkId: demo.replaceLandmarkId,
    };
    const hit = await post(park);
    expect(await hit.json()).toMatchObject({ ok: true, mode: "cached" });
    await expectCacheMiss({
      ...park,
      affectedBreaks: [{ placeId: loadRouteCache(twelveId).candidates[0].place.id, legIndex: 7 }],
    });

    const invalid = await post({
      ...request,
      affectedBreaks: [{ placeId: "unknown", legIndex: 1 }],
    });
    expect(invalid.status).toBeGreaterThanOrEqual(400);
    expect(invalid.status).toBeLessThan(500);
    expect(await invalid.json()).toMatchObject({ ok: false });
  });
});
