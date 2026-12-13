import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as evaluate } from "@/app/api/evaluate/route";
import { GET as route, POST } from "@/app/api/route/route";
import { ROUTE_PRESETS } from "@/data/itinerary";
import { evaluateCandidate } from "@/lib/evaluator";
import type { PresetId } from "@/types/planner";
import edits from "../../data/route_cache_campbell_edits.json";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  computeEffectiveSlackSec,
  makeBreakLegKey,
  type ActiveDeliveryReplacement,
} from "@/lib/replaceDelivery";
import { cachedEditInputs, cachedEditIssue, cachedEditProposal } from "@/lib/cachedRouting";
import { loadAllRouteCaches, loadRouteCache } from "@/lib/routeCache";
import {
  buildEffectiveRouteWithSkip,
  legReference,
  type ActiveDeliverySkip,
} from "@/lib/skipDelivery";
import {
  findSampleSafewayCandidate,
  removalAnnouncement,
  breakRecheck,
  budgetSummary,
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

function verifySkipAndUndo(
  presetId: PresetId,
  skip: ActiveDeliverySkip,
  placeId: string,
  breakLeg: number
) {
  const cache = loadRouteCache(presetId);
  const { slackMinutes, minStopMinutes } = ROUTE_PRESETS[presetId].defaults;
  const base = {
    baseStops: cache.stops,
    baseLegs: cache.legs,
    baseBaselineLegs: cache.baselineLegs,
    baseCandidates: cache.candidates,
  };
  const original = () => buildEffectiveRouteWithReplacement({ ...base, replacement: null });
  function selection(view: ReturnType<typeof original>, legFilter: number, delta = 0) {
    const entry = view.candidates.find((c) => c.place.id === placeId)!;
    return evaluateCandidate(entry, view.baselineLegs, view.legs, {
      slackBudgetSec: computeEffectiveSlackSec(slackMinutes * 60, delta),
      minStopSec: minStopMinutes * 60,
      legFilter,
    }).selectedLeg;
  }

  const before = selection(original(), breakLeg);
  const changed = buildEffectiveRouteWithSkip({ ...base, skip });
  const newLeg = skip.removedLegIndices.includes(breakLeg) ? skip.bridgedLegIndex : breakLeg;
  const after = selection(changed, newLeg, skip.skipDeltaSec);
  expect(skip.liveCallsMade).toBe(0);
  expect(changed.baselineTotalDurationSec - cache.baselineTotalDurationSec)
    .toBeCloseTo(skip.skipDeltaSec);
  expect(after.legIndex).toBe(newLeg);
  expect(after.timeLeftSec).toBeGreaterThan(before.timeLeftSec!);
  expect(after.timeLeftSec! + after.addedDriveSec! + changed.baselineTotalDurationSec)
    .toBeCloseTo(cache.baselineTotalDurationSec + slackMinutes * 60);

  // Undo removes the active edit and restores the original leg, detour and slack.
  expect(selection(original(), breakLeg)).toEqual(before);
  return { before, after, changed };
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

  it("separates the configured budget from driving changes and marks only true crossings", () => {
    expect(budgetSummary(11, 714)).toBe("11 min budget + 54s saved = 11m 54s for detour + break");
    expect(budgetSummary(12, 395)).toBe("12 min budget − 5m 25s extra driving = 6m 35s for detour + break");
    expect(breakRecheck(599.9, 600, 600)).toContain("Now fits budget");
    expect(breakRecheck(600, 601, 600)).toContain("Still fits budget");
    expect(breakRecheck(51, 500, 600)).toContain("Too short");
    expect(removalAnnouncement("Shell", null, 10)).toBe("Removed the break at Shell. 10 deliveries remain.");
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
    expect(removalAnnouncement("Safeway", { ...replacement, kind: "replace" }, 10))
      .toContain("Stop 5 replaced with Campbell Park");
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
      { presetId: "campbell-10-now-or-later", skips: [6, 9], park: 5 },
      { presetId: "campbell-8-easy-choice", skips: [2], park: 4 },
      { presetId: twelveId, skips: [1, 3, 10], park: 7 },
    ] as const;
    const presets = loadAllRouteCaches();
    for (const { presetId, skips, park } of routes) {
      const inputs = cachedEditInputs(presets, presetId);
      const cache = loadRouteCache(presetId);
      for (let stopIndex = 1; stopIndex < cache.stops.length - 1; stopIndex++) {
        const skip = await post({ action: "skip_delivery", presetId, stopIndex });
        expect(skip.status).toBe(skips.some((index) => index === stopIndex) ? 200 : 422);
        expect(cachedEditIssue(presets, inputs, stopIndex) === null).toBe(skip.ok);
        for (const landmark of UNCACHED_REPLACEMENT_LANDMARKS) {
          const replacement = await post({
            action: "replace_delivery",
            presetId,
            stopIndex,
            replacementLandmarkId: landmark.id,
          });
          const hit = stopIndex === park && landmark.id === demo.replaceLandmarkId;
          expect(replacement.status).toBe(hit ? 200 : 422);
          const issue = cachedEditIssue(presets, inputs, stopIndex, landmark.coordinates);
          expect(issue === null).toBe(replacement.ok);
        }
      }
    }
  });

  it("checks every affected break before enabling Skip or Replace", () => {
    const presets = loadAllRouteCaches();
    const presetId = "campbell-10-now-or-later";
    const target = (name: string, legIndex: number) => ({
      placeId: presets[presetId].candidates.find((c) => c.place.name === name)!.place.id,
      legIndex,
    });
    const shell = target("Shell", 9);
    const inputs = cachedEditInputs(presets, presetId, [shell]);
    expect(cachedEditIssue(presets, inputs, 9)).toBeNull();
    const withPreview = cachedEditInputs(presets, presetId, [shell, target("Safeway", 9)]);
    expect(cachedEditIssue(presets, withPreview, 9)).toMatch(/detour/);
    const park = UNCACHED_REPLACEMENT_LANDMARKS[0].coordinates;
    expect(cachedEditIssue(presets, inputs, 5, park)).toBeNull();
    const changed = cachedEditInputs(presets, presetId, [target("Shell", 6)]);
    expect(cachedEditIssue(presets, changed, 5, park)).toMatch(/detour/);
  });

  it("offers dismissal only when a preview alone blocks Skip, without dropping it from Apply", async () => {
    const presets = loadAllRouteCaches();
    const target = (name: string, legIndex: number) => ({
      placeId: presets[twelveId].candidates.find((c) => c.place.name === name)!.place.id,
      legIndex,
    });
    const happi = target("Happi House Restaurants", 9);
    const ampm = target("ampm", 4);
    const request = { action: "skip_delivery", presetId: twelveId, stopIndex: 3 };
    for (const saved of [happi, null]) {
      const blocked = cachedEditProposal(presets, twelveId, 3, saved, ampm);
      expect(blocked.issue).toMatch(/detour/);
      expect(blocked.canDismissPreview).toBe(true);
      const breaks = saved ? [saved, ampm] : [ampm];
      expect(blocked.inputs?.affectedBreaks).toMatchObject(breaks);
      await expectCacheMiss({ ...request, affectedBreaks: breaks });

      const ready = cachedEditProposal(presets, twelveId, 3, saved, null);
      expect(ready.issue).toBeNull();
      expect(ready.canDismissPreview).toBe(false);
      expect(ready.inputs?.affectedBreaks).toMatchObject(saved ? [saved] : []);
      const result = await post({ ...request, affectedBreaks: saved ? [saved] : [] });
      expect(result.status).toBe(200);
      if (saved) {
        const { skip } = await result.json();
        const { before, after } = verifySkipAndUndo(twelveId, skip, saved.placeId, 9);
        expect(after.geometry).toEqual(before.geometry);
        expect(after.addedDriveSec).toBe(before.addedDriveSec);
        expect(after.timeLeftSec! - before.timeLeftSec!).toBeCloseTo(20.1);
      }
    }

    const cached = cachedEditProposal(presets, twelveId, 3, happi, target("Truezero", 4));
    expect(cached).toMatchObject({ issue: null, canDismissPreview: false });
    for (const blocked of [
      cachedEditProposal(presets, twelveId, 2, happi, ampm),
      cachedEditProposal(presets, twelveId, 3, ampm, target("Holder's Country Inn", 4)),
      cachedEditProposal(presets, twelveId, 7, happi, target("ampm", 7),
        UNCACHED_REPLACEMENT_LANDMARKS[0].coordinates),
    ]) {
      expect(blocked.issue).toBeTruthy();
      expect(blocked.canDismissPreview).toBe(false);
    }
  });

  it("uses the exact Del Mar → Shell → Monroe detour when skipping Stop 9", async () => {
    const presetId = "campbell-10-now-or-later";
    const cache = loadRouteCache(presetId);
    const shell = cache.candidates.find((c) => c.place.name === "Shell")!;
    const placeId = shell.place.id;
    const request = { action: "skip_delivery", presetId, stopIndex: 9 };
    const response = await post({ ...request, affectedBreaks: [{ placeId, legIndex: 9 }] });
    expect(response.status).toBe(200);
    const { skip }: { skip: ActiveDeliverySkip } = await response.json();
    const { before, after, changed } = verifySkipAndUndo(presetId, skip, placeId, 9);
    expect([before.status, after.status]).toEqual(["tight", "fits"]);
    const from = cache.stops[8].coordinates;
    const to = cache.stops[10].coordinates;
    expect(edits.legs).toContainEqual(expect.objectContaining({
      waypoints: [from, to],
      durationSec: after.baselineLegSec,
      geometry: skip.bridgedLegRoute.geometry,
    }));
    expect(edits.legs).toContainEqual(expect.objectContaining({
      waypoints: [from, shell.place.coordinates, to],
      durationSec: after.detourDurationSec,
      geometry: after.geometry,
    }));
    expect(after.geometry).not.toEqual(before.geometry);
    expect(after.addedDriveSec).toBeCloseTo(after.detourDurationSec! - after.baselineLegSec);

    const check = {
      action: "check_candidate_leg", presetId, placeId, legIndex: 9,
      fromCoordinates: from, toCoordinates: to,
    };
    expect(await (await post(check)).json()).toMatchObject({
      mode: "cached",
      legRoute: { geometry: after.geometry, detourDurationSec: after.detourDurationSec },
    });
    await expectCacheMiss({ ...check, legIndex: 8 });
    await expectCacheMiss({ ...check, fromCoordinates: to, toCoordinates: from });

    // Safeway has a baseline Leg 9 detour, but none for this bridge.
    const other = changed.candidates.find((c) => c.place.name === "Safeway")!;
    expect(other.legRoutes[9]).toMatchObject({ status: "unavailable", geometry: null });
    await expectCacheMiss({ ...check, placeId: other.place.id });
    await expectCacheMiss({
      ...request, affectedBreaks: [{ placeId: other.place.id, legIndex: 9 }],
    });
  });

  it("keeps Safeway on Leg 6 while replacing the two legs at Stop 2 with Lynhaven → Payne", async () => {
    const presetId = "campbell-8-easy-choice";
    const cache = loadRouteCache(presetId);
    const placeId = cache.candidates.find((c) => c.place.name === "Safeway")!.place.id;
    const request = { action: "skip_delivery", presetId, stopIndex: 2 };
    const response = await post({ ...request, affectedBreaks: [{ placeId, legIndex: 6 }] });
    expect(response.status).toBe(200);
    const { skip }: { skip: ActiveDeliverySkip } = await response.json();
    const { before, after } = verifySkipAndUndo(presetId, skip, placeId, 6);
    expect(edits.legs).toContainEqual(expect.objectContaining({
      waypoints: [cache.stops[1].coordinates, cache.stops[3].coordinates],
      durationSec: skip.bridgedLegRoute.durationSec,
      geometry: skip.bridgedLegRoute.geometry,
    }));
    expect([before.status, after.status]).toEqual(["fits", "fits"]);
    expect(removalAnnouncement("Safeway", skip, 7)).toBe(
      "Removed the break at Safeway. 7 deliveries remain. Current edit: Stop 2 skipped."
    );
    expect(breakRecheck(before.timeLeftSec!, after.timeLeftSec!, 480)).toContain("Still fits budget");
    expect(skip.recalculatedBreakRoutes).toEqual({});
    expect(after.geometry).toEqual(before.geometry);
    expect(after.detourDurationSec).toBe(before.detourDurationSec);
    expect(after.timeLeftSec).toBeCloseTo(before.timeLeftSec! - skip.skipDeltaSec);
    await expectCacheMiss({ ...request, affectedBreaks: [{ placeId, legIndex: 2 }] });
  });

  it("keeps distinct listings and suppresses only the two inaccurate venue IDs", () => {
    const presets = loadAllRouteCaches();
    for (const cache of Object.values(presets)) {
      const ids = cache.candidates.map(({ place }) => place.id);
      expect(ids).not.toContain("eccc9844-cbd0-4c10-930b-08e79c2af99e");
      expect(ids).not.toContain("c946c990-9665-44e6-bed1-085012b365ab");
      expect(cache.metadata.candidateCount).toBe(ids.length);
    }
    const ten = presets["campbell-10-now-or-later"];
    const blooms = ten.candidates.filter(({ place }) => place.name === "Bloom Bagels");
    expect(blooms.map(({ place }) => place.id)).toEqual(["2530fad6-5b7c-48cf-84b2-24d30eee66ee"]);
    expect(presets[twelveId].candidates.some(({ place }) => place.name === "Bloom Bagels")).toBe(false);
    expect(presets[twelveId].candidates.some(({ place }) =>
      place.id === "d7de85c7-b9ca-4cb3-8cb8-5aeba7fc5025"
    )).toBe(true);
  });

  it("keeps Holder's on Leg 5 below minimum through Skip Stop 3 and Undo", async () => {
    const cache = loadRouteCache(twelveId);
    const placeId = cache.candidates.find(({ place }) =>
      place.name === "Holder's Country Inn" && place.addressFreeform === "1424 Saratoga Ave"
    )!.place.id;
    const response = await post({
      action: "skip_delivery", presetId: twelveId, stopIndex: 3,
      affectedBreaks: [{ placeId, legIndex: 5 }],
    });
    expect(response.status).toBe(200);
    const { skip }: { skip: ActiveDeliverySkip } = await response.json();
    expect(skip.bridgedLegRoute.durationSec).toBe(88);
    expect(skip.skipDeltaSec).toBeCloseTo(-20.1);
    const { before, after } = verifySkipAndUndo(twelveId, skip, placeId, 5);
    expect(before.addedDriveSec).toBeCloseTo(136.3);
    expect(after.addedDriveSec).toBe(before.addedDriveSec);
    expect(after.geometry).toEqual(before.geometry);
    expect(before.timeLeftSec).toBeCloseTo(523.7);
    expect(after.timeLeftSec).toBeCloseTo(543.8);
    expect([before.status, after.status]).toEqual(["tight", "tight"]);
  });

  it("reanchors an affected break only with the exact ordered detour, including on-demand checks", async () => {
    const cache = loadRouteCache(twelveId);
    const placeId = cache.candidates.find((c) => c.place.name === "Truezero")!.place.id;
    // The separate 10-stop route already runs from Start to Boynton. Match by ID, not chain name.
    const source = loadRouteCache("campbell-10-now-or-later");
    const expected = source.candidates.find((c) => c.place.id === placeId)!.legRoutes[1];
    const request = { action: "skip_delivery", presetId: twelveId, stopIndex: 1 };
    const response = await post({ ...request, affectedBreaks: [{ placeId, legIndex: 2 }] });
    const { skip }: { skip: ActiveDeliverySkip } = await response.json();
    const { before, after } = verifySkipAndUndo(twelveId, skip, placeId, 2);
    expect([before.status, after.status]).toEqual(["tight", "tight"]);
    expect(after.legIndex).toBe(1);
    expect(legReference(after.legIndex, skip)).toBe("Leg 1 (bridged S→2)");
    expect(after.legLabel).toBe(`${legReference(after.legIndex, skip)}: ${after.shortLegLabel}`);
    expect(legReference(3, skip)).toBe("Leg 3");
    expect(after.geometry).toEqual(expected.geometry);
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
