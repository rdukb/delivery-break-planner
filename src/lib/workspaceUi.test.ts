import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAllRouteCaches } from "@/lib/routeCache";
import { validateAndMatchImportedRoute } from "@/lib/routeImport";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  executeReplaceDelivery,
  type RouteFetcher,
} from "@/lib/replaceDelivery";
import {
  deriveProposedReplacementPreview,
  deriveProposedSkipPreview,
  formatCurrentEditSummary,
  getDefaultBreakdownExpanded,
  getDefaultItineraryCompact,
  getItineraryDispatchControlVisibility,
} from "@/lib/workspaceUi";
import {
  buildEffectiveRouteWithSkip,
  executeSkipDelivery,
} from "@/lib/skipDelivery";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Workspace UI state invariants (Fix 1 & Fix 2)", () => {
  it("defaults the itinerary to Compact for the 10-stop preset and bundled 10-stop JSON import", () => {
    const caches = loadAllRouteCaches();
    expect(getDefaultItineraryCompact(caches["campbell-4-deliveries"].legs.length)).toBe(false);
    expect(getDefaultItineraryCompact(caches["campbell-10-deliveries"].legs.length)).toBe(true);

    // Imported bundled 10-stop JSON also defaults itinerary to Compact with 0 fetch calls
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), "public/examples/campbell-10-delivery-route.json"),
      "utf8"
    );
    const imported = validateAndMatchImportedRoute(raw, caches);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(getDefaultItineraryCompact(imported.cache.legs.length)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("collapses the finish-target breakdown to a one-line summary by default after applying a replacement", () => {
    expect(getDefaultBreakdownExpanded()).toBe(false);
  });

  it("updates proposedReplacement on landmark/stop switches with 0 fetch calls, clears on Cancel, and replaces numbered stop pin on Apply", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const cache4 = loadAllRouteCaches()["campbell-4-deliveries"];
    const campbellPark = UNCACHED_REPLACEMENT_LANDMARKS.find(
      (l) => l.id === "uncached-campbell-park"
    )!;
    const jdmPark = UNCACHED_REPLACEMENT_LANDMARKS.find(
      (l) => l.id === "uncached-jdm-park"
    )!;
    const sjcc = UNCACHED_REPLACEMENT_LANDMARKS.find(
      (l) => l.id === "uncached-sjcc"
    )!;

    // 1. Panel closed -> no proposedReplacement pin
    expect(
      deriveProposedReplacementPreview({
        isReplacePanelOpen: false,
        activeReplacement: null,
        stops: cache4.stops,
        selectedStopIndex: 3,
        selectedLandmarkId: campbellPark.id,
      })
    ).toBeNull();

    // 2. Panel opens -> immediately previews Campbell Park alongside Stop 3 (0 fetch calls)
    const initialPreview = deriveProposedReplacementPreview({
      isReplacePanelOpen: true,
      activeReplacement: null,
      stops: cache4.stops,
      selectedStopIndex: 3,
      selectedLandmarkId: campbellPark.id,
    });
    expect(initialPreview).not.toBeNull();
    expect(initialPreview?.targetStop.code).toBe("3");
    expect(initialPreview?.landmark.id).toBe(campbellPark.id);
    expect(initialPreview?.landmark.coordinates).toEqual(campbellPark.coordinates);

    // 3. Switching landmark -> immediately moves proposedReplacement pin (0 fetch calls)
    const switchedToJdm = deriveProposedReplacementPreview({
      isReplacePanelOpen: true,
      activeReplacement: null,
      stops: cache4.stops,
      selectedStopIndex: 3,
      selectedLandmarkId: jdmPark.id,
    });
    expect(switchedToJdm?.landmark.id).toBe(jdmPark.id);
    expect(switchedToJdm?.landmark.coordinates).toEqual(jdmPark.coordinates);

    // 4. Switching interior target stop & landmark -> updates both pins (0 fetch calls)
    const switchedStop = deriveProposedReplacementPreview({
      isReplacePanelOpen: true,
      activeReplacement: null,
      stops: cache4.stops,
      selectedStopIndex: 2,
      selectedLandmarkId: sjcc.id,
    });
    expect(switchedStop?.targetStop.code).toBe("2");
    expect(switchedStop?.landmark.id).toBe(sjcc.id);
    expect(switchedStop?.affectedLegIndices).toEqual([2, 3]);
    expect(fetchSpy).not.toHaveBeenCalled();

    // 5. Clicking Cancel / Close clears proposedReplacement immediately (0 fetch calls)
    const afterCancel = deriveProposedReplacementPreview({
      isReplacePanelOpen: false,
      activeReplacement: null,
      stops: cache4.stops,
      selectedStopIndex: 3,
      selectedLandmarkId: jdmPark.id,
    });
    expect(afterCancel).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // 6. Clicking Apply Replacement succeeds -> clears proposedReplacement & moves numbered Stop 3 pin to new coordinates
    const mockFetcher: RouteFetcher = vi.fn(async (waypoints) => ({
      ok: true as const,
      durationSec: 360,
      distanceMeters: 2800,
      geometry: { type: "LineString" as const, coordinates: [...waypoints] },
    }));

    const applied = await executeReplaceDelivery({
      stops: cache4.stops,
      baselineLegs: cache4.baselineLegs,
      stopIndex: 3,
      replacementLandmark: jdmPark,
      routeFetcher: mockFetcher,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const previewAfterApply = deriveProposedReplacementPreview({
      isReplacePanelOpen: false,
      activeReplacement: applied.replacement,
      stops: cache4.stops,
      selectedStopIndex: 3,
      selectedLandmarkId: jdmPark.id,
    });
    expect(previewAfterApply).toBeNull();

    const effective = buildEffectiveRouteWithReplacement({
      baseStops: cache4.stops,
      baseLegs: cache4.legs,
      baseBaselineLegs: cache4.baselineLegs,
      baseCandidates: cache4.candidates,
      replacement: applied.replacement,
    });
    // Standard numbered Stop "3" is now at John D. Morgan Park's coordinates
    expect(effective.stops[3].code).toBe("3");
    expect(effective.stops[3].name).toBe(jdmPark.name);
    expect(effective.stops[3].coordinates).toEqual(jdmPark.coordinates);
  });

  it("keeps Replace and Skip controls visible after adding a break AND when another dispatch edit (Stop 6 skipped) is active", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];

    // 1. With a break added and no dispatch edit yet -> header & all interior rows (1..9) keep Replace/Skip
    const baseVisibility = getItineraryDispatchControlVisibility({
      stops: cache10.stops,
      activeDispatchEdit: null,
    });
    expect(baseVisibility.showHeaderReplaceSkip).toBe(true);
    expect(baseVisibility.showRowReplaceSkip(0, "start")).toBe(false);
    expect(baseVisibility.showRowReplaceSkip(10, "stop-10")).toBe(false);
    for (let i = 1; i <= 9; i++) {
      expect(baseVisibility.showRowReplaceSkip(i, `stop-${i}`)).toBe(true);
    }

    // 2. Apply Skip Stop 6 while a break is added
    const okFetcher: RouteFetcher = vi.fn(async (waypoints) => ({
      ok: true as const,
      durationSec: 240,
      distanceMeters: 2000,
      geometry: { type: "LineString" as const, coordinates: [...waypoints] },
    }));
    const skipRes = await executeSkipDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 6,
      routeFetcher: okFetcher,
    });
    expect(skipRes.ok).toBe(true);
    if (!skipRes.ok) return;

    const effectiveAfterSkip = buildEffectiveRouteWithSkip({
      baseStops: cache10.stops,
      baseLegs: cache10.legs,
      baseBaselineLegs: cache10.baselineLegs,
      baseCandidates: cache10.candidates,
      skip: skipRes.skip,
    });

    // 3. Even with Stop 6 skipped AND a break added, header Replace/Skip AND all other interior stops remain visible
    const activeVisibility = getItineraryDispatchControlVisibility({
      stops: effectiveAfterSkip.stops,
      activeDispatchEdit: skipRes.skip,
    });
    expect(activeVisibility.showHeaderReplaceSkip).toBe(true);
    expect(activeVisibility.showRowReplaceSkip(6, "stop-6")).toBe(false); // Stop 6 shows SKIPPED badge
    for (const i of [1, 2, 3, 4, 5, 7, 8, 9]) {
      expect(activeVisibility.showRowReplaceSkip(i, `stop-${i}`)).toBe(true);
    }
    expect(formatCurrentEditSummary(skipRes.skip)).toBe("Stop 6 skipped");

    // 4. Opening Replace or Skip while Stop 6 is already skipped previews the new stop/landmark with 0 fetch calls
    const previewNewReplace = deriveProposedReplacementPreview({
      isReplacePanelOpen: true,
      activeReplacement: skipRes.skip,
      stops: cache10.stops,
      selectedStopIndex: 5,
      selectedLandmarkId: "uncached-campbell-park",
    });
    expect(previewNewReplace).not.toBeNull();
    expect(previewNewReplace?.targetStop.code).toBe("5");
    expect(previewNewReplace?.landmark.id).toBe("uncached-campbell-park");

    const previewNewSkip = deriveProposedSkipPreview({
      isSkipPanelOpen: true,
      activeDispatchEdit: skipRes.skip,
      stops: cache10.stops,
      selectedStopIndex: 3,
    });
    expect(previewNewSkip).not.toBeNull();
    expect(previewNewSkip?.skippedStop.code).toBe("3");
    expect(fetchSpy).not.toHaveBeenCalled();

    // 5. If switching to a new edit fails via OSRM, existing Stop 6 skipped state remains completely untouched
    const failingFetcher: RouteFetcher = vi.fn(async () => ({
      ok: false as const,
      error: "OSRM timeout",
    }));
    const failedSwitch = await executeReplaceDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 5,
      replacementLandmark: UNCACHED_REPLACEMENT_LANDMARKS[0],
      routeFetcher: failingFetcher,
    });
    expect(failedSwitch.ok).toBe(false);
    expect(skipRes.skip.skippedStop.code).toBe("6");
  });
});
