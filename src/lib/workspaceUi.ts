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
import { classifyFitStatus, formatDurationDetailed } from "@/lib/evaluator";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";
import type { StopActionMode } from "@/lib/stopSelection";
import {
  formatBreakTimeLeftValue,
  formatAvailableTimeLong,
  formatOverrun,
  belowMinimumLabel,
} from "@/lib/timeFormatting";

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
  replaceLandmarkId: "uncached-campbell-park",
  replaceLandmarkName: "Campbell Park",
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
  | "landmark_campbell_park"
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
    return `over budget by ${formatOverrun(shortfall)}`;
  }
  return formatAvailableTimeLong(timeLeftSec, minStopSec);
}

export function removalAnnouncement(
  placeName: string,
  edit: ActiveDispatchEdit | null,
  deliveryCount: number
) {
  const summary = formatCurrentEditSummary(edit);
  return `Removed the break at ${placeName}. ${deliveryCount} deliveries remain.${
    summary ? ` Current edit: ${summary}.` : ""
  }`;
}

export function breakRecheck(before: number, after: number, minimum: number) {
  const status = classifyFitStatus(true, after, minimum);
  let verdict = "Over budget";
  if (status === "fits") {
    verdict = before < minimum ? "Now fits budget" : "Still fits budget";
  } else if (status === "tight") {
    verdict = belowMinimumLabel(after, minimum);
  }
  return `${formatBreakTimeLeftValue(before, minimum)} → ${formatBreakTimeLeftValue(after, minimum)} (${verdict})`;
}

export function timeForDetourAndBreak(seconds: number) {
  return seconds < 0
    ? `${formatDurationDetailed(-seconds)} past finish target`
    : `${formatDurationDetailed(seconds)} for detour + break`;
}

export function budgetSummary(budgetMin: number, effectiveSec: number) {
  const driveDelta = budgetMin * 60 - effectiveSec;
  const change = driveDelta === 0 ? "" : driveDelta < 0
    ? ` + ${formatDurationDetailed(-driveDelta)} saved`
    : ` − ${formatDurationDetailed(driveDelta)} extra driving`;
  return `${budgetMin} min budget${change} = ${timeForDetourAndBreak(effectiveSec)}`;
}

export function formatGuidedCh2AfterSkipCopy(
  timeLeftSec: number | null
): string {
  const minStopSec = SAMPLE_SCENARIO_CONFIG.minStopMin * 60;
  const status = classifyFitStatus(timeLeftSec !== null, timeLeftSec, minStopSec);
  const available = formatLongBreakTime(timeLeftSec, minStopSec);
  const fit = status === "fits"
    ? " (Fits budget)"
    : status === "tight" ? ` (${belowMinimumLabel(timeLeftSec, minStopSec)})` : "";
  return `Safeway now has ${available}${fit}. Click Undo to bring Stop 6 back.`;
}

export function formatGuidedCh3AfterReplaceCopy(params: {
  beforeTimeLeftSec: number | null;
  afterTimeLeftSec: number | null;
  replacementDeltaSec: number;
  minStopSec: number;
}): string {
  const { beforeTimeLeftSec, afterTimeLeftSec, replacementDeltaSec, minStopSec } =
    params;
  const beforeLabel = formatLongBreakTime(beforeTimeLeftSec, minStopSec);
  const afterLabel = formatBreakTimeLeftValue(afterTimeLeftSec, minStopSec);
  const deltaLabel = formatDurationDetailed(Math.abs(replacementDeltaSec));
  return `${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName} ${replacementDeltaSec < 0 ? "saves" : "adds"} ${deltaLabel} of driving. Safeway went from ${beforeLabel} to ${afterLabel} (${minStopSec / 60} min minimum). Click Revert to restore Stop 5.`;
}

export const GUIDED_DEMO_COMPLETE_COPY =
  "Walkthrough complete. Skipping Stop 6 gave Safeway enough time for a 10-minute break. Replacing Stop 5 with Campbell Park left too little time. The delivery order stayed the same." as const;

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
 *  - Chapter 3 of 3: Replace and revert (Stop 5 -> Replace -> Campbell Park -> Apply -> Revert)
 *  - Complete: Only after Revert succeeds in Chapter 3.
 *
 * Advances strictly on real completed user actions (never on timers or failed routing).
 * If a cached route is unavailable or the user goes off script, returns explicit recovery guidance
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
        "The guide needs its original time settings. Click Replay Demo to reset to the 10-stop sample (12 min extra time budget / 10 min minimum break), or Back to routes to exit.",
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
        message: previewBreak.fitStatus === "tight"
          ? `Safeway leaves ${availLabel} — short of your ${minStopMin}-min minimum (${belowMinimumLabel(previewBreak.timeLeftSec, minStopMin * 60)}). Click Add Break.`
          : `Safeway leaves ${availLabel}. Click Add Break.`,
        usesInlineCallout: true,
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
        "Preview Safeway (1305 S Winchester Blvd, Leg 9) to check its detour and stop time.",
      usesInlineCallout: true,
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
        "Safeway (Leg 9) is no longer on the route. Add Safeway back on Leg 9, click Replay Demo to restart, or Back to routes to exit.",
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
          "This build couldn’t recalculate the skip. Your plan is unchanged. Choose Replay Demo or Back to routes.",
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
          usesInlineCallout: true,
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
            "Click Apply Skip to use the cached route from Stop 5 to Stop 7 and recheck Safeway.",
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
        "This build couldn’t recalculate the replacement. Your plan is unchanged. Choose Replay Demo or Back to routes.",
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
        usesInlineCallout: true,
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
          "Select Stop 5 (Rosemary Elementary School) in the Replace panel, or close it and pick Stop 5 in Fixed Itinerary.",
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
        targetControl: "landmark_campbell_park",
        message: `Select ${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName} to preview moving Stop 5.`,
        usesInlineCallout: true,
        isOffScript: false,
        isRoutingError: false,
      };
    }

    return {
      stage,
      ...chapterMeta,
      stepId: "ch3_apply_replace",
      targetControl: "replace_apply",
      message: `${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName} is selected. Click Apply Replacement to see the trade-off.`,
      usesInlineCallout: true,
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
      message: `Click Replace Stop 5 to move this delivery to ${SAMPLE_SCENARIO_CONFIG.replaceLandmarkName}.`,
      usesInlineCallout: true,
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
    message: `Stop 6 is back (${availLabel}${addedBreak.fitStatus === "tight" ? `, ${belowMinimumLabel(addedBreak.timeLeftSec, minStopMin * 60)}` : ""}). Select Stop 5 to try a replacement.`,
    usesInlineCallout: true,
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
 *   without changing the route until Apply Skip is clicked.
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
