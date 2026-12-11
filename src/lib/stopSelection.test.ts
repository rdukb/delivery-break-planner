import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAllRouteCaches } from "@/lib/routeCache";
import {
  INITIAL_STOP_SELECTION,
  closeSelectedStop,
  getStopActionEligibility,
  resolveStopKeyboardAction,
  startActionFromStopPopup,
  toggleSelectedStop,
} from "@/lib/stopSelection";
import {
  deriveProposedReplacementPreview,
  deriveProposedSkipPreview,
} from "@/lib/workspaceUi";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  executeReplaceDelivery,
  type RouteFetcher,
} from "@/lib/replaceDelivery";
import { executeSkipDelivery } from "@/lib/skipDelivery";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Unified delivery stop selection & eligibility", () => {
  it("opens, switches, toggles closed, and resets cleanly via shared stop-selection state", () => {
    // Selecting Stop 6 from either map pin or itinerary row opens Stop Action Card in overview mode
    const opened = toggleSelectedStop(INITIAL_STOP_SELECTION, 6, 11);
    expect(opened).toEqual({ selectedStopIndex: 6, mode: "overview" });

    // Switching to Stop 3 selects Stop 3 in overview mode
    const switched = toggleSelectedStop(opened, 3, 11);
    expect(switched).toEqual({ selectedStopIndex: 3, mode: "overview" });

    // Re-selecting Stop 3 in overview mode toggles the card closed
    const toggledClosed = toggleSelectedStop(switched, 3, 11);
    expect(toggledClosed).toEqual(INITIAL_STOP_SELECTION);

    // Re-selecting the same stop while in skip/replace mode returns cleanly to overview
    const backToOverview = toggleSelectedStop(
      { selectedStopIndex: 5, mode: "replace" },
      5,
      11
    );
    expect(backToOverview).toEqual({ selectedStopIndex: 5, mode: "overview" });

    // Explicit close (Escape / Close button) clears selection and mode
    expect(closeSelectedStop()).toEqual(INITIAL_STOP_SELECTION);

    // Out-of-bounds index resets safely
    expect(toggleSelectedStop(opened, -1, 11)).toEqual(INITIAL_STOP_SELECTION);
    expect(toggleSelectedStop(opened, 11, 11)).toEqual(INITIAL_STOP_SELECTION);
  });

  it("handles keyboard actions cleanly (Enter/Space on itinerary rows, Escape to close)", () => {
    expect(resolveStopKeyboardAction("Enter", "row")).toBe("activate");
    expect(resolveStopKeyboardAction(" ", "row")).toBe("activate");
    expect(resolveStopKeyboardAction("Escape", "row")).toBe("close");
    expect(resolveStopKeyboardAction("Escape", "card")).toBe("close");
    expect(resolveStopKeyboardAction("Enter", "card")).toBe("ignore");
    expect(resolveStopKeyboardAction("Tab", "row")).toBe("ignore");
  });

  it("enforces exact eligibility rules for Start, Final, interior, short routes, skipped, and replaced stops", async () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];

    // Start (index 0) cannot be skipped or replaced
    const startElig = getStopActionEligibility({
      stops: cache10.stops,
      stopIndex: 0,
      activeDispatchEdit: null,
    });
    expect(startElig?.status).toBe("start");
    expect(startElig?.canSkip).toBe(false);
    expect(startElig?.canReplace).toBe(false);
    expect(startElig?.ineligibleReason).toMatch(/start/i);

    // Final stop (index 10) cannot be skipped or replaced
    const finalElig = getStopActionEligibility({
      stops: cache10.stops,
      stopIndex: 10,
      activeDispatchEdit: null,
    });
    expect(finalElig?.canSkip).toBe(false);
    expect(finalElig?.canReplace).toBe(false);
    expect(finalElig?.ineligibleReason).toMatch(/final/i);

    // Interior stops (1..9) are eligible for both Skip and Replace
    for (let idx = 1; idx <= 9; idx++) {
      const elig = getStopActionEligibility({
        stops: cache10.stops,
        stopIndex: idx,
        activeDispatchEdit: null,
      });
      expect(elig?.status).toBe("normal");
      expect(elig?.canSkip).toBe(true);
      expect(elig?.canReplace).toBe(true);
      expect(elig?.affectedLegIndices).toEqual([idx, idx + 1]);
    }

    // Short route (< 4 stops) disables Skip & Replace on interior stop
    const shortElig = getStopActionEligibility({
      stops: cache10.stops.slice(0, 3),
      stopIndex: 1,
      activeDispatchEdit: null,
    });
    expect(shortElig?.canSkip).toBe(false);
    expect(shortElig?.canReplace).toBe(false);

    // Already-skipped Stop 6 surfaces Undo instead of Skip/Replace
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

    const skippedElig = getStopActionEligibility({
      stops: cache10.stops,
      stopIndex: 6,
      activeDispatchEdit: skipRes.skip,
    });
    expect(skippedElig?.status).toBe("skipped");
    expect(skippedElig?.canUndoSkip).toBe(true);
    expect(skippedElig?.canSkip).toBe(false);
    expect(skippedElig?.canReplace).toBe(false);

    // Already-replaced Stop 5 surfaces Revert and stays eligible for switching edits
    const replaceRes = await executeReplaceDelivery({
      stops: cache10.stops,
      baselineLegs: cache10.baselineLegs,
      stopIndex: 5,
      replacementLandmark: UNCACHED_REPLACEMENT_LANDMARKS[2],
      routeFetcher: okFetcher,
    });
    expect(replaceRes.ok).toBe(true);
    if (!replaceRes.ok) return;

    const replacedElig = getStopActionEligibility({
      stops: cache10.stops,
      stopIndex: 5,
      activeDispatchEdit: { kind: "replace", ...replaceRes.replacement },
    });
    expect(replacedElig?.status).toBe("replaced");
    expect(replacedElig?.canRevertReplace).toBe(true);
    expect(replacedElig?.canSkip).toBe(true);
    expect(replacedElig?.canReplace).toBe(true);
  });

  it("activates pre-Apply map previews for Skip and Replace modes with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];

    // Overview mode -> neither proposedSkip nor proposedReplacement is active
    expect(
      deriveProposedSkipPreview({
        isSkipPanelOpen: false,
        stops: cache10.stops,
        selectedStopIndex: 6,
      })
    ).toBeNull();
    expect(
      deriveProposedReplacementPreview({
        isReplacePanelOpen: false,
        stops: cache10.stops,
        selectedStopIndex: 6,
        selectedLandmarkId: UNCACHED_REPLACEMENT_LANDMARKS[0].id,
      })
    ).toBeNull();

    // Skip mode -> highlights Stop 6 and bridge anchors 5 & 7 with 0 fetch calls
    const skipPreview = deriveProposedSkipPreview({
      isSkipPanelOpen: true,
      stops: cache10.stops,
      selectedStopIndex: 6,
    });
    expect(skipPreview?.skippedStop.code).toBe("6");
    expect(skipPreview?.prevStop.code).toBe("5");
    expect(skipPreview?.nextStop.code).toBe("7");

    // Replace mode -> previews proposed landmark alongside Stop 5 with 0 fetch calls
    const replacePreview = deriveProposedReplacementPreview({
      isReplacePanelOpen: true,
      stops: cache10.stops,
      selectedStopIndex: 5,
      selectedLandmarkId: UNCACHED_REPLACEMENT_LANDMARKS[2].id,
    });
    expect(replacePreview?.targetStop.code).toBe("5");
    expect(replacePreview?.landmark.name).toBe("John D. Morgan Park");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("starts Skip or Replace directly from the persistent map-pin popup and has no duplicate sidebar action card", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Duplicate sidebar StopActionCard component must be removed
    const removedCardPath = path.resolve(
      process.cwd(),
      "src/components/StopActionCard.tsx"
    );
    expect(fs.existsSync(removedCardPath)).toBe(false);

    // Selecting Stop 1 (Lynhaven) opens the persistent map-pin popup
    const opened = toggleSelectedStop(INITIAL_STOP_SELECTION, 1, 5);
    expect(opened).toEqual({ selectedStopIndex: 1, mode: "overview" });

    // Starting "Skip Stop 1" from popup transitions straight to skip confirmation for Stop 1
    const skipStart = startActionFromStopPopup(1, "skip");
    expect(skipStart).toEqual({
      stopSelection: INITIAL_STOP_SELECTION,
      activeDispatchPanel: "skip",
      targetStopIndex: 1,
    });

    // Starting "Replace Stop 1" from popup transitions straight to replace landmark panel for Stop 1
    const replaceStart = startActionFromStopPopup(1, "replace");
    expect(replaceStart).toEqual({
      stopSelection: INITIAL_STOP_SELECTION,
      activeDispatchPanel: "replace",
      targetStopIndex: 1,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
