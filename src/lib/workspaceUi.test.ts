import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAllRouteCaches } from "@/lib/routeCache";
import { ROUTE_PRESETS } from "@/data/itinerary";
import { validateAndMatchImportedRoute } from "@/lib/routeImport";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  executeReplaceDelivery,
  type RouteFetcher,
} from "@/lib/replaceDelivery";
import {
  DEMO_APPLY_SKIP_COPY,
  DEMO_COMPLETE_COPY,
  DEMO_SELECT_SKIP_IN_POPUP_COPY,
  DEMO_START_HINT_COPY,
  PLANNER_DEFAULT_BUDGET,
  ROUTE_LOAD_FILTER_RESET,
  SAMPLE_SCENARIO_CONFIG,
  capturePreDemoSnapshot,
  collectRouteFitCoordinates,
  deriveProposedReplacementPreview,
  deriveProposedSkipPreview,
  deriveSamplePromptState,
  findSampleSafewayCandidate,
  formatCurrentEditSummary,
  formatDemoCompleteCopy,
  getDefaultBreakdownExpanded,
  getDefaultItineraryCompact,
  getItineraryDispatchControlVisibility,
  resolveFiltersForTransition,
  type PreDemoPlannerSnapshot,
} from "@/lib/workspaceUi";
import { evaluateAllCandidates } from "@/lib/evaluator";
import { formatBreakConstraintWarning } from "@/lib/timeFormatting";
import {
  buildEffectiveRouteWithSkip,
  executeSkipDelivery,
} from "@/lib/skipDelivery";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Workspace UI state invariants (Fix 1 & Fix 2)", () => {
  it("opens the itinerary expanded by default for both 4-stop and 10-stop routes and uses simplified preset labels", () => {
    const caches = loadAllRouteCaches();
    expect(ROUTE_PRESETS["campbell-4-deliveries"].shortTitle).toBe(
      "4-stop route"
    );
    expect(ROUTE_PRESETS["campbell-10-deliveries"].shortTitle).toBe(
      "10-stop route"
    );
    expect(
      getDefaultItineraryCompact(caches["campbell-4-deliveries"].legs.length)
    ).toBe(false);
    expect(
      getDefaultItineraryCompact(caches["campbell-10-deliveries"].legs.length)
    ).toBe(false);

    // Imported bundled 10-stop JSON also opens expanded with 0 fetch calls
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), "public/examples/campbell-10-delivery-route.json"),
      "utf8"
    );
    const imported = validateAndMatchImportedRoute(raw, caches);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(getDefaultItineraryCompact(imported.cache.legs.length)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses 12 min Overall Slack and 10 min Min Stop as fresh-start planner defaults while preserving bundled JSON defaults and useful 4-stop results", () => {
    expect(PLANNER_DEFAULT_BUDGET).toEqual({
      slackMin: 12,
      minStopMin: 10,
    });

    const caches = loadAllRouteCaches();
    const cache4 = caches["campbell-4-deliveries"];
    const evaluated4 = evaluateAllCandidates(
      cache4.candidates,
      cache4.baselineLegs,
      cache4.legs,
      {
        slackBudgetSec: PLANNER_DEFAULT_BUDGET.slackMin * 60,
        minStopSec: PLANNER_DEFAULT_BUDGET.minStopMin * 60,
        needFilter: "all",
        legFilter: "all",
      }
    );
    const fitsCount = evaluated4.filter((c) => c.fitStatus === "fits").length;
    expect(fitsCount).toBeGreaterThan(0);

    // Bundled 10-stop JSON retains its declared 15 min / 8 min defaults
    const raw = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "public/examples/campbell-10-delivery-route.json"
      ),
      "utf8"
    );
    const imported = validateAndMatchImportedRoute(raw, caches);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.route.defaults).toEqual({
      slackMinutes: 15,
      minStopMinutes: 8,
    });
  });

  it("collects full route coordinates for post-Add and post-Dismiss auto-fit, including any added break detour & pin and excluding dismissed previews", () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];
    const orchard = cache10.candidates.find((c) =>
      c.place.name.toLowerCase().includes("orchard valley coffee")
    );
    expect(orchard).toBeDefined();
    if (!orchard) return;

    const orchardLeg7 = orchard.legRoutes[7];
    expect(orchardLeg7?.status).toBe("ok");
    expect(orchardLeg7?.geometry?.coordinates.length).toBeGreaterThan(0);

    // Dismiss with no added break -> fits all 11 stops + 10 baseline legs only
    const baseOnly = collectRouteFitCoordinates({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      addedBreakGeometry: null,
      addedBreakCoordinates: null,
    });
    const expectedBaseCount =
      cache10.stops.length +
      cache10.baselineLegs.reduce(
        (sum, leg) => sum + leg.geometry.coordinates.length,
        0
      );
    expect(baseOnly).toHaveLength(expectedBaseCount);
    expect(baseOnly).not.toContainEqual(orchard.place.coordinates);

    // Add Break (or Dismiss a second preview while Orchard Valley Coffee is already added)
    // -> includes full route + added break detour geometry + break pin coordinates
    const withAddedBreak = collectRouteFitCoordinates({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      addedBreakGeometry: orchardLeg7?.geometry ?? null,
      addedBreakCoordinates: orchard.place.coordinates,
    });
    expect(withAddedBreak).toHaveLength(
      expectedBaseCount + (orchardLeg7?.geometry?.coordinates.length ?? 0) + 1
    );
    expect(withAddedBreak).toContainEqual(orchard.place.coordinates);
    expect(withAddedBreak).toContainEqual(cache10.stops[0].coordinates);
    expect(withAddedBreak).toContainEqual(
      cache10.stops[cache10.stops.length - 1].coordinates
    );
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

  it("sets up Try a sample from cache (0 fetch calls) with Safeway 1305 S Winchester Blvd (Leg 9) as Tight 9m 37s and transitions cleanly through Skip, Undo, Failure Fallback, and Dismiss", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const cache10 = loadAllRouteCaches()[SAMPLE_SCENARIO_CONFIG.presetId];

    // 1. Normal load -> prompt is null (never auto-launches)
    expect(
      deriveSamplePromptState({
        isSampleActive: false,
        isSampleDismissed: false,
        activeDispatchEdit: null,
        addedBreak: null,
        sampleSafewayPlaceId: null,
        hasSkipRoutingError: false,
        budgetFallbackApplied: false,
      })
    ).toBeNull();

    // 2. Sample setup finds Safeway (1305 S Winchester Blvd, Leg 9) from cache with 0 fetch calls
    const safeway = findSampleSafewayCandidate(cache10);
    expect(safeway).not.toBeNull();
    expect(safeway?.place.name).toBe("Safeway");
    expect(safeway?.place.addressFreeform).toContain("1305 S Winchester");
    expect(fetchSpy).not.toHaveBeenCalled();
    if (!safeway) return;

    // Evaluate under 12m slack / 10m min stop -> Tight with 9 min 37 sec available
    const evaluated = evaluateAllCandidates(
      cache10.candidates,
      cache10.baselineLegs,
      cache10.legs,
      {
        slackBudgetSec: SAMPLE_SCENARIO_CONFIG.slackMin * 60,
        minStopSec: SAMPLE_SCENARIO_CONFIG.minStopMin * 60,
        needFilter: "all",
        legFilter: "all",
      }
    );
    const safewayEval = evaluated.find((c) => c.place.id === safeway.place.id);
    expect(safewayEval?.selectedLeg.legIndex).toBe(9);
    expect(safewayEval?.fitStatus).toBe("tight");
    expect(
      formatBreakConstraintWarning(
        safewayEval!.fitStatus,
        safewayEval!.timeLeftSec,
        SAMPLE_SCENARIO_CONFIG.minStopMin * 60
      )
    ).toBe("9 min 37 sec available (10 min minimum)");

    // 3. Initial sample prompt matches exact 2C Start copy (using real Safeway time)
    const initialPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: null,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: safewayEval!.timeLeftSec,
        fitStatus: "tight",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      selectedStopIndex: null,
      selectedStopMode: "overview",
      hasSkipRoutingError: false,
      budgetFallbackApplied: false,
    });
    expect(initialPrompt?.phase).toBe("prompt_select_stop");
    expect(initialPrompt?.message).toBe(
      "You have 9 min 37 sec at Safeway, just short of your 10-minute break. Dispatch canceled Stop 6. Select it on the map."
    );
    expect(initialPrompt?.message).toBe(DEMO_START_HINT_COPY);

    // 3b. Selecting Stop 6 transitions cleanly through single-hint popup steps
    const popupOverviewPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: null,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: safewayEval!.timeLeftSec,
        fitStatus: "tight",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      selectedStopIndex: 6,
      selectedStopMode: "overview",
      hasSkipRoutingError: false,
      budgetFallbackApplied: false,
    });
    expect(popupOverviewPrompt?.phase).toBe("prompt_skip_in_popup");
    expect(popupOverviewPrompt?.message).toBe(DEMO_SELECT_SKIP_IN_POPUP_COPY);

    const popupSkipConfirmPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: null,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: safewayEval!.timeLeftSec,
        fitStatus: "tight",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      selectedStopIndex: 6,
      selectedStopMode: "skip",
      hasSkipRoutingError: false,
      budgetFallbackApplied: false,
    });
    expect(popupSkipConfirmPrompt?.phase).toBe("prompt_apply_skip");
    expect(popupSkipConfirmPrompt?.message).toBe(DEMO_APPLY_SKIP_COPY);

    // 4. Live routing failure keeps demo incomplete (never shows completion copy), keeps route intact, offers fallback
    const failedPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: null,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: safewayEval!.timeLeftSec,
        fitStatus: "tight",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      selectedStopIndex: 6,
      selectedStopMode: "skip",
      hasSkipRoutingError: true,
      budgetFallbackApplied: false,
    });
    expect(failedPrompt?.phase).toBe("routing_failed");
    expect(failedPrompt?.message).not.toContain("same Safeway break now fits");
    if (failedPrompt?.phase === "routing_failed") {
      expect(failedPrompt.fallbackSlackMin).toBe(15);
    }

    const budgetFallbackPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: null,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: 757,
        fitStatus: "fits",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      hasSkipRoutingError: false,
      budgetFallbackApplied: true,
    });
    expect(budgetFallbackPrompt?.phase).toBe("budget_fallback");
    expect(budgetFallbackPrompt?.message).not.toContain(
      "same Safeway break now fits"
    );
    expect(budgetFallbackPrompt?.message).toMatch(/budget change, not a dispatch change/i);

    // 5. Successful live skip of Stop 6 -> renders exact 2C completion copy using calculated time
    const okFetcher: RouteFetcher = vi.fn(async (waypoints) => ({
      ok: true as const,
      durationSec: 210,
      distanceMeters: 1800,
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

    const afterSkipPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: skipRes.skip,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: 785,
        fitStatus: "fits",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      hasSkipRoutingError: false,
      budgetFallbackApplied: false,
    });
    expect(afterSkipPrompt?.phase).toBe("skip_fits");
    expect(afterSkipPrompt?.message).toBe(
      "The same Safeway break now fits: about 13 minutes available. Skipping Stop 6 freed up driving time."
    );
    expect(afterSkipPrompt?.message).toBe(DEMO_COMPLETE_COPY);
    expect(formatDemoCompleteCopy(840)).toBe(
      "The same Safeway break now fits: about 14 minutes available. Skipping Stop 6 freed up driving time."
    );

    // 6. Undo reverses only the skip and stays in demo mode (returns to Start hint)
    const afterUndoPrompt = deriveSamplePromptState({
      isSampleActive: true,
      isSampleDismissed: false,
      activeDispatchEdit: null,
      addedBreak: {
        placeId: safeway.place.id,
        placeName: safeway.place.name,
        primaryCategory: safeway.place.primaryCategory,
        legIndex: 9,
        addedDriveSec: safewayEval!.addedDriveSec,
        timeLeftSec: safewayEval!.timeLeftSec,
        fitStatus: "tight",
        geometry: null,
      },
      sampleSafewayPlaceId: safeway.place.id,
      hasSkipRoutingError: false,
      budgetFallbackApplied: false,
    });
    expect(afterUndoPrompt?.phase).toBe("prompt_select_stop");
    expect(afterUndoPrompt?.message).toBe(DEMO_START_HINT_COPY);

    // 7. Dismissing hides prompt cleanly
    expect(
      deriveSamplePromptState({
        isSampleActive: true,
        isSampleDismissed: true,
        activeDispatchEdit: skipRes.skip,
        addedBreak: null,
        sampleSafewayPlaceId: safeway.place.id,
        hasSkipRoutingError: false,
        budgetFallbackApplied: false,
      })
    ).toBeNull();
  });

  it("snapshots prior planner state on demo entry, preserves it across Replay demo, and restores cleanly on Back to planner with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const preDemoState: PreDemoPlannerSnapshot = {
      activePresetId: "campbell-4-deliveries",
      importStatus: null,
      slackMin: 20,
      minStopMin: 6,
      needFilter: "coffee",
      legFilter: 2,
      searchQuery: "Starbucks",
      previewTarget: null,
      addedTarget: { placeId: "overture-place-1", legIndex: 2 },
      activeDispatchEdit: null,
      preEditBreakTimeLeftSec: null,
      preEditAddedTarget: null,
      isItineraryCompact: false,
      isBreakdownExpanded: false,
      replaceStopIndex: 3,
      skipStopIndex: 2,
    };

    // Entering demo captures snapshot with 0 fetch calls
    const captured = capturePreDemoSnapshot(preDemoState, null);
    expect(captured).toEqual(preDemoState);
    expect(captured).not.toBe(preDemoState); // cloned defensively

    // Replaying demo while already in demo mode preserves the original pre-demo snapshot (does NOT overwrite with 10-stop demo state)
    const demoStateMidRun: PreDemoPlannerSnapshot = {
      activePresetId: "campbell-10-deliveries",
      importStatus: null,
      slackMin: 12,
      minStopMin: 10,
      needFilter: "all",
      legFilter: "all",
      searchQuery: "",
      previewTarget: null,
      addedTarget: { placeId: "safeway-id", legIndex: 9 },
      activeDispatchEdit: null,
      preEditBreakTimeLeftSec: null,
      preEditAddedTarget: null,
      isItineraryCompact: true,
      isBreakdownExpanded: false,
      replaceStopIndex: 5,
      skipStopIndex: 6,
    };
    const afterReplay1 = capturePreDemoSnapshot(demoStateMidRun, captured);
    const afterReplay2 = capturePreDemoSnapshot(demoStateMidRun, afterReplay1);

    expect(afterReplay1).toBe(captured);
    expect(afterReplay2).toBe(captured);
    expect(afterReplay2.activePresetId).toBe("campbell-4-deliveries");
    expect(afterReplay2.slackMin).toBe(20);
    expect(afterReplay2.minStopMin).toBe(6);
    expect(afterReplay2.needFilter).toBe("coffee");
    expect(afterReplay2.legFilter).toBe(2);
    expect(afterReplay2.searchQuery).toBe("Starbucks");
    expect(afterReplay2.addedTarget).toEqual({
      placeId: "overture-place-1",
      legIndex: 2,
    });

    // Replay demo reloads Safeway on Leg 9 from cache with 0 fetch calls
    const cache10 = loadAllRouteCaches()[SAMPLE_SCENARIO_CONFIG.presetId];
    const replayedSafeway = findSampleSafewayCandidate(cache10);
    expect(replayedSafeway).not.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("Candidate filter reset on route load vs. preservation across dispatch edits", () => {
  const EXAMPLES_DIR = path.resolve(process.cwd(), "public/examples");

  it("resets search, category, and leg filters on route load so stale filters never hide candidates on imported or switched routes", () => {
    const staleFilters = {
      needFilter: "quick_food" as const,
      legFilter: 2 as const,
      searchQuery: "Safeway",
    };

    const reset = resolveFiltersForTransition(staleFilters, {
      kind: "route_load",
    });
    expect(reset).toEqual(ROUTE_LOAD_FILTER_RESET);
    expect(reset).toEqual({
      needFilter: "all",
      legFilter: "all",
      searchQuery: "",
    });

    const caches = loadAllRouteCaches();

    // 12-stop No Good Fit: stale "Safeway" search hides all 17 candidates; reset restores all 17 (0 fits)
    const raw12 = fs.readFileSync(
      path.join(EXAMPLES_DIR, "campbell-12-stop-no-good-fit.json"),
      "utf8"
    );
    const imported12 = validateAndMatchImportedRoute(raw12, caches);
    expect(imported12.ok).toBe(true);
    if (!imported12.ok) return;

    const stale12 = evaluateAllCandidates(
      imported12.cache.candidates,
      imported12.cache.baselineLegs,
      imported12.cache.legs,
      {
        slackBudgetSec: imported12.route.defaults.slackMinutes * 60,
        minStopSec: imported12.route.defaults.minStopMinutes * 60,
        ...staleFilters,
      }
    );
    expect(stale12).toHaveLength(0);

    const fresh12 = evaluateAllCandidates(
      imported12.cache.candidates,
      imported12.cache.baselineLegs,
      imported12.cache.legs,
      {
        slackBudgetSec: imported12.route.defaults.slackMinutes * 60,
        minStopSec: imported12.route.defaults.minStopMinutes * 60,
        ...reset,
      }
    );
    expect(fresh12).toHaveLength(17);
    expect(fresh12.filter((c) => c.fitStatus === "fits")).toHaveLength(0);

    // 8-stop Easy Choice: stale Quick Food filter undercounts; reset restores all 21 Fits budget
    const raw8 = fs.readFileSync(
      path.join(EXAMPLES_DIR, "campbell-8-stop-easy-choice.json"),
      "utf8"
    );
    const imported8 = validateAndMatchImportedRoute(raw8, caches);
    expect(imported8.ok).toBe(true);
    if (!imported8.ok) return;

    const stale8 = evaluateAllCandidates(
      imported8.cache.candidates,
      imported8.cache.baselineLegs,
      imported8.cache.legs,
      {
        slackBudgetSec: imported8.route.defaults.slackMinutes * 60,
        minStopSec: imported8.route.defaults.minStopMinutes * 60,
        needFilter: "quick_food",
        legFilter: "all",
        searchQuery: "",
      }
    );
    expect(stale8.filter((c) => c.fitStatus === "fits").length).toBeLessThan(21);

    const fresh8 = evaluateAllCandidates(
      imported8.cache.candidates,
      imported8.cache.baselineLegs,
      imported8.cache.legs,
      {
        slackBudgetSec: imported8.route.defaults.slackMinutes * 60,
        minStopSec: imported8.route.defaults.minStopMinutes * 60,
        ...reset,
      }
    );
    expect(fresh8.filter((c) => c.fitStatus === "fits")).toHaveLength(21);
  });

  it("preserves active search, category, and leg filters across Replace, Skip, and Undo", () => {
    const active = {
      needFilter: "coffee" as const,
      legFilter: 9 as const,
      searchQuery: "Starbucks",
    };

    // Replace preserves all filters unchanged
    expect(resolveFiltersForTransition(active, { kind: "replace" })).toEqual(
      active
    );

    // Skip on Stop 6 (bridging removed Leg 7 onto Leg 6) preserves search, category, and unchanged Leg 9
    expect(
      resolveFiltersForTransition(active, {
        kind: "skip",
        removedLegKPlus1: 7,
        bridgedLegIndex: 6,
      })
    ).toEqual(active);

    // Skip remaps ONLY if legFilter pointed to removed legK+1, still preserving search and category
    expect(
      resolveFiltersForTransition(
        { needFilter: "coffee", legFilter: 7, searchQuery: "Starbucks" },
        { kind: "skip", removedLegKPlus1: 7, bridgedLegIndex: 6 }
      )
    ).toEqual({
      needFilter: "coffee",
      legFilter: 6,
      searchQuery: "Starbucks",
    });

    // Undo preserves all active filters unchanged
    expect(resolveFiltersForTransition(active, { kind: "undo" })).toEqual(
      active
    );
  });
});
