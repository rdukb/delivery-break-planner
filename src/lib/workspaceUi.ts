import type {
  BaselineLegRoute,
  BreakInsertionSelection,
  BreakNeed,
  CachedCandidateEntry,
  FixedStop,
  LegFilter,
  LegIndex,
  LngLat,
  PresetId,
  RouteCachePayload,
} from "@/types/planner";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  type ActiveDeliveryReplacement,
  type UncachedReplacementLandmark,
} from "@/lib/replaceDelivery";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";
import type { StopActionMode } from "@/lib/stopSelection";
import {
  formatBreakTimeLeftValue,
  needsExactSecondsForAvailable,
} from "@/lib/timeFormatting";
import { formatSignedMinutes } from "@/lib/replaceDelivery";

export const PLANNER_DEFAULT_BUDGET = {
  slackMin: 12,
  minStopMin: 10,
} as const;

export const SAMPLE_SCENARIO_CONFIG = {
  presetId: "campbell-10-deliveries" as PresetId,
  slackMin: 12,
  minStopMin: 10,
  safewayName: "Safeway",
  safewayAddressMatch: "1305 S Winchester",
  safewayLegIndex: 9 as LegIndex,
  skipStopIndex: 6,
  replaceStopIndex: 5,
  replaceLandmarkId: "uncached-sjcc",
  replaceLandmarkName: "San Jose City College",
  fallbackSlackMin: 15,
} as const;

export interface CandidateFilterState {
  readonly needFilter: BreakNeed;
  readonly legFilter: LegFilter;
  readonly searchQuery: string;
}

/**
 * Filter state applied ONLY when loading a new route (preset switch, JSON import,
 * or starting the 30-second demo) so stale filters from a previous route never hide
 * valid candidates. Skip, Replace, and Undo intentionally preserve active filters.
 */
export const ROUTE_LOAD_FILTER_RESET: CandidateFilterState = {
  needFilter: "all",
  legFilter: "all",
  searchQuery: "",
};

/**
 * Pure helper computing the next candidate filter state for route loads vs.
 * in-place dispatch edits (Skip, Replace, Undo).
 */
export function resolveFiltersForTransition(
  current: CandidateFilterState,
  transition:
    | { kind: "route_load" }
    | { kind: "replace" }
    | { kind: "undo" }
    | { kind: "skip"; removedLegKPlus1: LegIndex; bridgedLegIndex: LegIndex }
): CandidateFilterState {
  if (transition.kind === "route_load") {
    return { ...ROUTE_LOAD_FILTER_RESET };
  }
  if (
    transition.kind === "skip" &&
    current.legFilter === transition.removedLegKPlus1
  ) {
    return {
      ...current,
      legFilter: transition.bridgedLegIndex,
    };
  }
  return current;
}

export interface PreDemoImportBannerSnapshot {
  readonly fileName: string;
  readonly routeName: string;
  readonly statusMessage: string;
}

export interface PreDemoPlannerSnapshot {
  readonly activePresetId: PresetId;
  readonly importStatus: PreDemoImportBannerSnapshot | null;
  readonly slackMin: number;
  readonly minStopMin: number;
  readonly needFilter: BreakNeed;
  readonly legFilter: LegFilter;
  readonly searchQuery: string;
  readonly previewTarget: {
    readonly placeId: string;
    readonly overrideLegIndex: LegIndex | null;
  } | null;
  readonly addedTarget: {
    readonly placeId: string;
    readonly legIndex: LegIndex;
  } | null;
  readonly activeDispatchEdit: ActiveDispatchEdit | null;
  readonly preEditBreakTimeLeftSec: number | null;
  readonly preEditAddedTarget: {
    readonly placeId: string;
    readonly legIndex: LegIndex;
  } | null;
  readonly isItineraryCompact: boolean;
  readonly isBreakdownExpanded: boolean;
  readonly replaceStopIndex: number;
  readonly skipStopIndex: number;
}

/**
 * Captures the user's pre-demo planner state when entering demo mode.
 * If a snapshot already exists (e.g. clicking "Replay demo" while already in the demo),
 * preserves the original snapshot so "Back to planner" always returns to what the user
 * had before starting the demo.
 */
export function capturePreDemoSnapshot(
  current: PreDemoPlannerSnapshot,
  existingSnapshot: PreDemoPlannerSnapshot | null
): PreDemoPlannerSnapshot {
  if (existingSnapshot) {
    return existingSnapshot;
  }
  return {
    ...current,
    importStatus: current.importStatus ? { ...current.importStatus } : null,
    previewTarget: current.previewTarget ? { ...current.previewTarget } : null,
    addedTarget: current.addedTarget ? { ...current.addedTarget } : null,
    preEditAddedTarget: current.preEditAddedTarget
      ? { ...current.preEditAddedTarget }
      : null,
  };
}

export type GuidedDemoStage =
  | "ch1_add_break"
  | "ch2_skip_and_undo"
  | "ch3_replace_and_revert"
  | "complete";

export type GuidedDemoStepId =
  | "ch1_preview_safeway"
  | "ch1_add_safeway"
  | "ch2_select_stop6"
  | "ch2_click_skip"
  | "ch2_apply_skip"
  | "ch2_undo_skip"
  | "ch3_select_stop5"
  | "ch3_click_replace"
  | "ch3_choose_landmark"
  | "ch3_apply_replace"
  | "ch3_revert_replace"
  | "complete"
  | "routing_failed"
  | "off_script";

export type GuidedDemoControlTarget =
  | "safeway_preview"
  | "safeway_add"
  | "stop6_select"
  | "stop6_skip"
  | "stop6_apply_skip"
  | "dispatch_undo"
  | "stop5_select"
  | "stop5_replace"
  | "landmark_sjcc"
  | "replace_apply"
  | "dispatch_revert"
  | null;

export interface GuidedDemoState {
  readonly stage: GuidedDemoStage;
  readonly chapter: 1 | 2 | 3 | "complete";
  readonly progressLabel: "1 of 3" | "2 of 3" | "3 of 3" | "Complete";
  readonly chapterTitle: string;
  readonly stepId: GuidedDemoStepId;
  readonly targetControl: GuidedDemoControlTarget;
  readonly message: string;
  readonly usesInlineCallout: boolean;
  readonly isOffScript: boolean;
  readonly isRoutingError: boolean;
}

export const DEMO_STOP6_CALLOUT_COPY =
  "Dispatch canceled Stop 6. Select the highlighted stop." as const;

export function formatLongBreakTime(
  timeLeftSec: number | null,
  minStopSec: number
): string {
  if (timeLeftSec === null || !Number.isFinite(timeLeftSec)) {
    return "unknown time";
  }
  if (timeLeftSec <= 0) {
    const shortfall = Math.abs(timeLeftSec);
    if (shortfall === 0) return "0 sec";
    if (shortfall < 60) {
      return `over budget by ${Math.max(1, Math.round(shortfall))} sec`;
    }
    const mins = Math.round(shortfall / 60);
    return `over budget by ${mins} ${mins === 1 ? "min" : "min"}`;
  }
  if (needsExactSecondsForAvailable(timeLeftSec, minStopSec)) {
    const boundedSec = Math.min(
      Math.max(1, Math.round(timeLeftSec)),
      Math.max(1, Math.floor(minStopSec) - 1)
    );
    const mins = Math.floor(boundedSec / 60);
    const secs = boundedSec % 60;
    return mins === 0
      ? `${secs} sec`
      : secs === 0
        ? `${mins} min`
        : `${mins} min ${secs} sec`;
  }
  return `about ${Math.max(1, Math.round(timeLeftSec / 60))} minutes`;
}

export function formatGuidedCh2AfterSkipCopy(
  timeLeftSec: number | null
): string {
  const approxMin =
    timeLeftSec !== null && Number.isFinite(timeLeftSec)
      ? Math.max(1, Math.round(timeLeftSec / 60))
      : 13;
  return `Skipping Stop 6 freed up driving time — Safeway now has about ${approxMin} ${approxMin === 1 ? "minute" : "minutes"} available (Fits budget). Click Undo to bring Stop 6 back and see Safeway turn Tight again.`;
}

export function formatGuidedCh3AfterReplaceCopy(params: {
  beforeTimeLeftSec: number | null;
  afterTimeLeftSec: number | null;
  replacementDeltaSec: number;
  minStopSec: number;
}): string {
  const { beforeTimeLeftSec, afterTimeLeftSec, replacementDeltaSec, minStopSec } =
    params;
  const beforeLabel =
    beforeTimeLeftSec !== null
      ? formatLongBreakTime(beforeTimeLeftSec, minStopSec)
      : "9 min 37 sec";
  const afterLabel =
    afterTimeLeftSec !== null
      ? formatBreakTimeLeftValue(afterTimeLeftSec, minStopSec)
      : "Over budget";
  const deltaLabel = formatSignedMinutes(replacementDeltaSec);
  return `Replacing Stop 5 with ${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName} added ${deltaLabel} driving without reordering stops — Safeway dropped from ${beforeLabel} to ${afterLabel}. Click Revert to restore Stop 5.`;
}

export const GUIDED_DEMO_COMPLETE_COPY =
  "Walkthrough complete. You added a tight break, freed time by skipping Stop 6, and saw how replacing Stop 5 squeezed the same break — all without reordering deliveries." as const;

/**
 * Finds the cached Safeway at 1305 S Winchester Blvd (Leg 9) in the 10-stop route.
 * Uses only the precomputed offline cache (0 OSRM calls).
 */
export function findSampleSafewayCandidate(
  cache: RouteCachePayload
): CachedCandidateEntry | null {
  const match = cache.candidates.find(
    (entry) =>
      entry.place.name.toLowerCase() ===
        SAMPLE_SCENARIO_CONFIG.safewayName.toLowerCase() &&
      (entry.place.addressFreeform ?? "")
        .toLowerCase()
        .includes(SAMPLE_SCENARIO_CONFIG.safewayAddressMatch.toLowerCase()) &&
      entry.legRoutes[SAMPLE_SCENARIO_CONFIG.safewayLegIndex]?.status === "ok"
  );
  return match ?? null;
}

/**
 * Pure state machine for the 3-chapter interactive guided walkthrough:
 *  - Chapter 1 of 3: Add a break (Preview Safeway Leg 9 -> Add Break)
 *  - Chapter 2 of 3: Skip and undo (Stop 6 -> Skip -> Apply Skip -> Undo)
 *  - Chapter 3 of 3: Replace and revert (Stop 5 -> Replace -> San Jose City College -> Apply -> Revert)
 *  - Complete: Only after Revert succeeds in Chapter 3.
 *
 * Advances strictly on real completed user actions (never on timers or failed routing).
 * If a live routing call fails or the user goes off script, returns explicit recovery guidance
 * without silently exiting or advancing.
 */
export function deriveGuidedDemoState(params: {
  isDemoActive: boolean;
  stage: GuidedDemoStage;
  activePresetId: PresetId;
  slackMin: number;
  minStopMin: number;
  sampleSafewayPlaceId: string | null;
  previewBreak: BreakInsertionSelection | null;
  addedBreak: BreakInsertionSelection | null;
  activeDispatchEdit: ActiveDispatchEdit | null;
  activeDispatchPanel: "none" | "replace";
  selectedStopIndex: number | null;
  selectedStopMode: StopActionMode;
  replaceStopIndex: number;
  selectedLandmarkId: string;
  dispatchEditError: string | null;
  preEditBreakTimeLeftSec: number | null;
}): GuidedDemoState | null {
  const {
    isDemoActive,
    stage,
    activePresetId,
    slackMin,
    minStopMin,
    sampleSafewayPlaceId,
    previewBreak,
    addedBreak,
    activeDispatchEdit,
    activeDispatchPanel,
    selectedStopIndex,
    selectedStopMode,
    replaceStopIndex,
    selectedLandmarkId,
    dispatchEditError,
    preEditBreakTimeLeftSec,
  } = params;

  if (!isDemoActive) {
    return null;
  }

  const minStopSec = SAMPLE_SCENARIO_CONFIG.minStopMin * 60;

  // Completion state (reached only after Chapter 3 Revert succeeds)
  if (stage === "complete") {
    return {
      stage: "complete",
      chapter: "complete",
      progressLabel: "Complete",
      chapterTitle: "Walkthrough complete",
      stepId: "complete",
      targetControl: null,
      message: GUIDED_DEMO_COMPLETE_COPY,
      usesInlineCallout: false,
      isOffScript: false,
      isRoutingError: false,
    };
  }

  const chapterMeta =
    stage === "ch1_add_break"
      ? ({
          chapter: 1 as const,
          progressLabel: "1 of 3" as const,
          chapterTitle: "Add a break",
        })
      : stage === "ch2_skip_and_undo"
        ? ({
            chapter: 2 as const,
            progressLabel: "2 of 3" as const,
            chapterTitle: "Skip and undo",
          })
        : ({
            chapter: 3 as const,
            progressLabel: "3 of 3" as const,
            chapterTitle: "Replace and revert",
          });

  // Guard: route or budget changed off-script during an active chapter
  if (
    activePresetId !== SAMPLE_SCENARIO_CONFIG.presetId ||
    slackMin !== SAMPLE_SCENARIO_CONFIG.slackMin ||
    minStopMin !== SAMPLE_SCENARIO_CONFIG.minStopMin
  ) {
    return {
      stage,
      ...chapterMeta,
      stepId: "off_script",
      targetControl: null,
      message:
        "You changed the route or time budget during the guide. Click Replay Demo to reset to the 10-stop sample (12 min slack / 10 min min), or Back to Planner to exit.",
      usesInlineCallout: false,
      isOffScript: true,
      isRoutingError: false,
    };
  }

  const isPreviewingSafeway =
    previewBreak !== null &&
    sampleSafewayPlaceId !== null &&
    previewBreak.placeId === sampleSafewayPlaceId &&
    previewBreak.legIndex === SAMPLE_SCENARIO_CONFIG.safewayLegIndex;

  const isSafewayAdded =
    addedBreak !== null &&
    sampleSafewayPlaceId !== null &&
    addedBreak.placeId === sampleSafewayPlaceId &&
    addedBreak.legIndex === SAMPLE_SCENARIO_CONFIG.safewayLegIndex;

  // --- CHAPTER 1: ADD A BREAK ---
  if (stage === "ch1_add_break") {
    if (activeDispatchEdit) {
      return {
        stage,
        ...chapterMeta,
        stepId: "off_script",
        targetControl:
          activeDispatchEdit.kind === "skip"
            ? "dispatch_undo"
            : "dispatch_revert",
        message: `You edited a delivery before adding Safeway. Click ${activeDispatchEdit.kind === "skip" ? "Undo" : "Revert"} to return to the baseline route, or click Replay Demo.`,
        usesInlineCallout: false,
        isOffScript: true,
        isRoutingError: false,
      };
    }

    if (addedBreak && !isSafewayAdded) {
      return {
        stage,
        ...chapterMeta,
        stepId: "off_script",
        targetControl: null,
        message: `You added ${addedBreak.placeName} instead of Safeway (1305 S Winchester Blvd, Leg 9). Remove it and preview Safeway, or click Replay Demo.`,
        usesInlineCallout: false,
        isOffScript: true,
        isRoutingError: false,
      };
    }

    if (isPreviewingSafeway) {
      const availLabel = formatLongBreakTime(
        previewBreak.timeLeftSec,
        minStopSec
      );
      return {
        stage,
        ...chapterMeta,
        stepId: "ch1_add_safeway",
        targetControl: "safeway_add",
        message: `Safeway leaves ${availLabel} — just short of your 10-minute minimum (Tight). Click Add Break to put it on Leg 9.`,
        usesInlineCallout: false,
        isOffScript: false,
        isRoutingError: false,
      };
    }

    return {
      stage,
      ...chapterMeta,
      stepId: "ch1_preview_safeway",
      targetControl: "safeway_preview",
      message:
        "Find Safeway (1305 S Winchester Blvd, Leg 9) in the list and click Preview to check its detour and stop time.",
      usesInlineCallout: false,
      isOffScript: false,
      isRoutingError: false,
    };
  }

  // Chapters 2 & 3 require Safeway (Leg 9) to remain added
  if (!isSafewayAdded) {
    return {
      stage,
      ...chapterMeta,
      stepId: "off_script",
      targetControl: null,
      message:
        "Safeway (Leg 9) is no longer on the route. Add Safeway back on Leg 9, click Replay Demo to restart, or Back to Planner to exit.",
      usesInlineCallout: false,
      isOffScript: true,
      isRoutingError: false,
    };
  }

  // --- CHAPTER 2: SKIP AND UNDO ---
  if (stage === "ch2_skip_and_undo") {
    if (dispatchEditError && !activeDispatchEdit) {
      return {
        stage,
        ...chapterMeta,
        stepId: "routing_failed",
        targetControl:
          selectedStopIndex === SAMPLE_SCENARIO_CONFIG.skipStopIndex &&
          selectedStopMode === "skip"
            ? "stop6_apply_skip"
            : null,
        message:
          "Live routing failed, so Stop 6 wasn't skipped. Click Retry Skip in the popup, or use Replay Demo / Back to Planner.",
        usesInlineCallout: false,
        isOffScript: false,
        isRoutingError: true,
      };
    }

    if (activeDispatchEdit) {
      if (
        activeDispatchEdit.kind === "skip" &&
        activeDispatchEdit.skippedStopIndex ===
          SAMPLE_SCENARIO_CONFIG.skipStopIndex
      ) {
        return {
          stage,
          ...chapterMeta,
          stepId: "ch2_undo_skip",
          targetControl: "dispatch_undo",
          message: formatGuidedCh2AfterSkipCopy(addedBreak.timeLeftSec),
          usesInlineCallout: false,
          isOffScript: false,
          isRoutingError: false,
        };
      }
      return {
        stage,
        ...chapterMeta,
        stepId: "off_script",
        targetControl:
          activeDispatchEdit.kind === "skip"
            ? "dispatch_undo"
            : "dispatch_revert",
        message: `You edited a different stop instead of skipping Stop 6. Click ${activeDispatchEdit.kind === "skip" ? "Undo" : "Revert"} to get back on track, or Replay Demo.`,
        usesInlineCallout: false,
        isOffScript: true,
        isRoutingError: false,
      };
    }

    if (selectedStopIndex === SAMPLE_SCENARIO_CONFIG.skipStopIndex) {
      if (selectedStopMode === "skip") {
        return {
          stage,
          ...chapterMeta,
          stepId: "ch2_apply_skip",
          targetControl: "stop6_apply_skip",
          message:
            "Click Apply Skip to recalculate Stop 5 → Stop 7 and recheck Safeway.",
          usesInlineCallout: true,
          isOffScript: false,
          isRoutingError: false,
        };
      }
      return {
        stage,
        ...chapterMeta,
        stepId: "ch2_click_skip",
        targetControl: "stop6_skip",
        message:
          "Click Skip Stop 6 to bridge around the canceled stop.",
        usesInlineCallout: true,
        isOffScript: false,
        isRoutingError: false,
      };
    }

    return {
      stage,
      ...chapterMeta,
      stepId: "ch2_select_stop6",
      targetControl: "stop6_select",
      message: DEMO_STOP6_CALLOUT_COPY,
      usesInlineCallout: true,
      isOffScript: false,
      isRoutingError: false,
    };
  }

  // --- CHAPTER 3: REPLACE AND REVERT ---
  if (dispatchEditError && !activeDispatchEdit) {
    return {
      stage,
      ...chapterMeta,
      stepId: "routing_failed",
      targetControl: null,
      message:
        "Live routing failed, so Stop 5 wasn't replaced. Click Retry in the Replace panel, or use Replay Demo / Back to Planner.",
      usesInlineCallout: false,
      isOffScript: false,
      isRoutingError: true,
    };
  }

  if (activeDispatchEdit) {
    if (
      activeDispatchEdit.kind === "replace" &&
      activeDispatchEdit.replacedStopIndex ===
        SAMPLE_SCENARIO_CONFIG.replaceStopIndex &&
      activeDispatchEdit.replacementStop.name ===
        SAMPLE_SCENARIO_CONFIG.replaceLandmarkName
    ) {
      return {
        stage,
        ...chapterMeta,
        stepId: "ch3_revert_replace",
        targetControl: "dispatch_revert",
        message: formatGuidedCh3AfterReplaceCopy({
          beforeTimeLeftSec: preEditBreakTimeLeftSec,
          afterTimeLeftSec: addedBreak.timeLeftSec,
          replacementDeltaSec: activeDispatchEdit.replacementDeltaSec,
          minStopSec,
        }),
        usesInlineCallout: false,
        isOffScript: false,
        isRoutingError: false,
      };
    }
    return {
      stage,
      ...chapterMeta,
      stepId: "off_script",
      targetControl:
        activeDispatchEdit.kind === "skip"
          ? "dispatch_undo"
          : "dispatch_revert",
      message: `Expected Stop 5 replaced with ${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName}. Click ${activeDispatchEdit.kind === "skip" ? "Undo" : "Revert"} to try Stop 5 → ${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName}, or Replay Demo.`,
      usesInlineCallout: false,
      isOffScript: true,
      isRoutingError: false,
    };
  }

  if (activeDispatchPanel === "replace") {
    if (replaceStopIndex !== SAMPLE_SCENARIO_CONFIG.replaceStopIndex) {
      return {
        stage,
        ...chapterMeta,
        stepId: "off_script",
        targetControl: null,
        message:
          "Select Stop 5 (Rosemary Elementary School) in the Replace panel, or close it and pick Stop 5 on the map.",
        usesInlineCallout: false,
        isOffScript: true,
        isRoutingError: false,
      };
    }

    if (selectedLandmarkId !== SAMPLE_SCENARIO_CONFIG.replaceLandmarkId) {
      return {
        stage,
        ...chapterMeta,
        stepId: "ch3_choose_landmark",
        targetControl: "landmark_sjcc",
        message: `Choose ${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName} in the Replace panel to preview the moved delivery on the map.`,
        usesInlineCallout: false,
        isOffScript: false,
        isRoutingError: false,
      };
    }

    return {
      stage,
      ...chapterMeta,
      stepId: "ch3_apply_replace",
      targetControl: "replace_apply",
      message:
        "Click Apply Replacement (Live) to recalculate Legs 5 & 6 and see how Safeway's break allowance changes.",
      usesInlineCallout: false,
      isOffScript: false,
      isRoutingError: false,
    };
  }

  if (selectedStopIndex === SAMPLE_SCENARIO_CONFIG.replaceStopIndex) {
    return {
      stage,
      ...chapterMeta,
      stepId: "ch3_click_replace",
      targetControl: "stop5_replace",
      message:
        "Click Replace Stop 5 in the popup to pick a replacement landmark in the sidebar.",
      usesInlineCallout: false,
      isOffScript: false,
      isRoutingError: false,
    };
  }

  const availLabel = formatLongBreakTime(addedBreak.timeLeftSec, minStopSec);
  return {
    stage,
    ...chapterMeta,
    stepId: "ch3_select_stop5",
    targetControl: "stop5_select",
    message: `Stop 6 is back and Safeway is Tight (${availLabel}) again. Now select Stop 5 (Rosemary) on the map or in the itinerary to see a stop replacement.`,
    usesInlineCallout: false,
    isOffScript: false,
    isRoutingError: false,
  };
}

export interface ProposedReplacementPreview {
  targetStop: FixedStop;
  targetStopIndex: number;
  landmark: UncachedReplacementLandmark;
  affectedLegIndices: [LegIndex, LegIndex];
}

export interface ItineraryStopActionVisibility {
  showHeaderReplaceSkip: boolean;
  showRowReplaceSkip: (stopIndex: number, stopId: string) => boolean;
}

/**
 * Pure visibility helper confirming that:
 * - Adding or previewing a break NEVER hides Replace / Skip controls.
 * - Having an active dispatch edit (e.g. Stop 6 skipped) NEVER hides header Replace / Skip
 *   or inline Replace / Skip on remaining active interior stops; only the already-skipped
 *   stop row itself shows its SKIPPED badge instead of Replace / Skip.
 */
export function getItineraryDispatchControlVisibility(params: {
  stops: readonly FixedStop[];
  activeDispatchEdit: ActiveDispatchEdit | null;
}): ItineraryStopActionVisibility {
  const { stops, activeDispatchEdit } = params;
  const skippedStopId =
    activeDispatchEdit?.kind === "skip"
      ? activeDispatchEdit.skippedStopId
      : null;

  return {
    showHeaderReplaceSkip: stops.length >= 4,
    showRowReplaceSkip: (stopIndex: number, stopId: string) => {
      const isInterior = stopIndex >= 1 && stopIndex <= stops.length - 2;
      if (!isInterior) return false;
      if (skippedStopId && stopId === skippedStopId) return false;
      return true;
    },
  };
}

export function formatCurrentEditSummary(
  edit: ActiveDispatchEdit | null
): string | null {
  if (!edit) return null;
  if (edit.kind === "skip") {
    return `Stop ${edit.skippedStop.code} skipped`;
  }
  return `Stop ${edit.replacementStop.code} replaced with ${edit.replacementStop.shortName}`;
}

export interface ProposedSkipPreview {
  skippedStop: FixedStop;
  skippedStopIndex: number;
  prevStop: FixedStop;
  prevStopIndex: number;
  nextStop: FixedStop;
  nextStopIndex: number;
  removedLegIndices: [LegIndex, LegIndex];
}

/**
 * Keeps the itinerary expanded by default in the planner (including the 10-stop route)
 * with its own bounded scroll container so break filters and results stay reachable.
 */
export function getDefaultItineraryCompact(_legCount?: number): boolean {
  void _legCount;
  return false;
}

/**
 * Finish-target slack breakdown always collapses to a compact one-line summary
 * by default after a delivery replacement or skip is applied.
 */
export function getDefaultBreakdownExpanded(): boolean {
  return false;
}

/**
 * Pure derivation of the pre-Apply map preview state for Replace Delivery.
 * - Active whenever the Replace Delivery panel is open (even if replacing a prior dispatch edit).
 * - Updating stopIndex or landmarkId immediately updates the pin preview with 0 network/OSRM calls.
 * - Closing/canceling the panel clears the preview immediately.
 */
export function deriveProposedReplacementPreview(params: {
  isReplacePanelOpen: boolean;
  activeReplacement?: ActiveDeliveryReplacement | ActiveDispatchEdit | null;
  stops: readonly FixedStop[];
  selectedStopIndex: number;
  selectedLandmarkId: string;
}): ProposedReplacementPreview | null {
  const {
    isReplacePanelOpen,
    stops,
    selectedStopIndex,
    selectedLandmarkId,
  } = params;

  if (!isReplacePanelOpen) {
    return null;
  }

  if (selectedStopIndex < 1 || selectedStopIndex > stops.length - 2) {
    return null;
  }

  const targetStop = stops[selectedStopIndex];
  const landmark = UNCACHED_REPLACEMENT_LANDMARKS.find(
    (l) => l.id === selectedLandmarkId
  );

  if (!targetStop || !landmark) {
    return null;
  }

  return {
    targetStop,
    targetStopIndex: selectedStopIndex,
    landmark,
    affectedLegIndices: [selectedStopIndex, selectedStopIndex + 1],
  };
}

/**
 * Collects all coordinates needed to fit the full current route after Add Break or Dismiss:
 * - Includes all route stops and baseline legs.
 * - Includes the committed added break detour geometry and pin when an added break exists.
 * - Intentionally excludes any dismissed preview detour.
 */
export function collectRouteFitCoordinates(params: {
  stops: readonly FixedStop[];
  baselineLegs: readonly BaselineLegRoute[];
  addedBreakGeometry?: { readonly coordinates: readonly LngLat[] } | null;
  addedBreakCoordinates?: LngLat | null;
}): LngLat[] {
  const coords: LngLat[] = [];
  for (const stop of params.stops) {
    coords.push(stop.coordinates);
  }
  for (const leg of params.baselineLegs) {
    for (const coord of leg.geometry.coordinates) {
      coords.push(coord);
    }
  }
  if (params.addedBreakGeometry) {
    for (const coord of params.addedBreakGeometry.coordinates) {
      coords.push(coord);
    }
  }
  if (params.addedBreakCoordinates) {
    coords.push(params.addedBreakCoordinates);
  }
  return coords;
}

/**
 * Pure derivation of the pre-Apply map preview state for Skip Delivery.
 * - Active whenever the Skip Delivery panel is open (even if replacing a prior dispatch edit).
 * - Highlights the target stop ("Skipping Stop k") and the two adjacent stops (Prev & Next)
 *   with ZERO route changes and ZERO OSRM calls until Apply Skip (Live) is clicked.
 */
export function deriveProposedSkipPreview(params: {
  isSkipPanelOpen: boolean;
  activeDispatchEdit?: ActiveDispatchEdit | null;
  stops: readonly FixedStop[];
  selectedStopIndex: number;
}): ProposedSkipPreview | null {
  const { isSkipPanelOpen, stops, selectedStopIndex } = params;

  if (!isSkipPanelOpen || stops.length < 4) {
    return null;
  }

  if (selectedStopIndex < 1 || selectedStopIndex > stops.length - 2) {
    return null;
  }

  const prevStop = stops[selectedStopIndex - 1];
  const skippedStop = stops[selectedStopIndex];
  const nextStop = stops[selectedStopIndex + 1];

  if (!prevStop || !skippedStop || !nextStop) {
    return null;
  }

  return {
    skippedStop,
    skippedStopIndex: selectedStopIndex,
    prevStop,
    prevStopIndex: selectedStopIndex - 1,
    nextStop,
    nextStopIndex: selectedStopIndex + 1,
    removedLegIndices: [selectedStopIndex, selectedStopIndex + 1],
  };
}
