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
import { needsExactSecondsForAvailable } from "@/lib/timeFormatting";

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

export type SamplePromptState =
  | {
      phase: "prompt_select_stop";
      message: string;
    }
  | {
      phase: "prompt_skip_in_popup";
      message: string;
    }
  | {
      phase: "prompt_apply_skip";
      message: string;
    }
  | {
      phase: "skip_fits";
      message: string;
    }
  | {
      phase: "routing_failed";
      message: string;
      fallbackSlackMin: number;
    }
  | {
      phase: "budget_fallback";
      message: string;
    };

export const DEMO_START_HINT_COPY =
  "You have 9 min 37 sec at Safeway, just short of your 10-minute break. Dispatch canceled Stop 6. Select it on the map." as const;

export const DEMO_SELECT_SKIP_IN_POPUP_COPY =
  "Click Skip Stop 6 in the popup, then Apply Skip to recalculate the route." as const;

export const DEMO_APPLY_SKIP_COPY =
  "Click Apply Skip to bridge Stop 5 → Stop 7 via live routing and recheck Safeway." as const;

export function formatDemoStartHint(timeLeftSec: number | null): string {
  if (timeLeftSec === null || !Number.isFinite(timeLeftSec)) {
    return DEMO_START_HINT_COPY;
  }
  const minStopSec = SAMPLE_SCENARIO_CONFIG.minStopMin * 60;
  let availableLabel: string;
  if (needsExactSecondsForAvailable(timeLeftSec, minStopSec)) {
    const boundedSec = Math.min(
      Math.max(1, Math.round(timeLeftSec)),
      Math.max(1, Math.floor(minStopSec) - 1)
    );
    const mins = Math.floor(boundedSec / 60);
    const secs = boundedSec % 60;
    availableLabel =
      mins === 0
        ? `${secs} sec`
        : secs === 0
          ? `${mins} min`
          : `${mins} min ${secs} sec`;
  } else {
    availableLabel = `${Math.max(0, Math.round(timeLeftSec / 60))} min`;
  }
  return `You have ${availableLabel} at Safeway, just short of your ${SAMPLE_SCENARIO_CONFIG.minStopMin}-minute break. Dispatch canceled Stop 6. Select it on the map.`;
}

export function formatDemoCompleteCopy(timeLeftSec: number | null): string {
  const approxMin =
    timeLeftSec !== null && Number.isFinite(timeLeftSec)
      ? Math.max(1, Math.round(timeLeftSec / 60))
      : 13;
  return `The same Safeway break now fits: about ${approxMin} ${approxMin === 1 ? "minute" : "minutes"} available. Skipping Stop 6 freed up driving time.`;
}

export const DEMO_COMPLETE_COPY = formatDemoCompleteCopy(13 * 60);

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
 * Pure state machine for the optional 30-second demo prompt near the map.
 * - Returns null on normal load (never auto-launches).
 * - Shows one hint at a time guiding through the real planner controls:
 *   Select Stop 6 -> Skip Stop 6 -> Apply Skip -> Completion (with calculated time).
 * - Never simulates a skip or marks the demo complete if live routing fails.
 * - Reversing the skip via Undo returns cleanly to the start prompt (stays in demo mode).
 */
export function deriveSamplePromptState(params: {
  isSampleActive: boolean;
  isSampleDismissed: boolean;
  activeDispatchEdit: ActiveDispatchEdit | null;
  addedBreak: BreakInsertionSelection | null;
  sampleSafewayPlaceId: string | null;
  selectedStopIndex?: number | null;
  selectedStopMode?: StopActionMode;
  hasSkipRoutingError: boolean;
  budgetFallbackApplied: boolean;
}): SamplePromptState | null {
  const {
    isSampleActive,
    isSampleDismissed,
    activeDispatchEdit,
    addedBreak,
    sampleSafewayPlaceId,
    selectedStopIndex = null,
    selectedStopMode = "overview",
    hasSkipRoutingError,
    budgetFallbackApplied,
  } = params;

  if (!isSampleActive || isSampleDismissed) {
    return null;
  }

  // If live Skip failed, keep route intact, never claim completion, and offer Retry/Replay/Back/15m fallback
  if (hasSkipRoutingError && !activeDispatchEdit) {
    return {
      phase: "routing_failed",
      message:
        "Live routing failed, so your demo route wasn’t changed. Retry Skip in the Stop 6 popup, replay, or return to the planner.",
      fallbackSlackMin: SAMPLE_SCENARIO_CONFIG.fallbackSlackMin,
    };
  }

  const isSameSafewayBreak =
    addedBreak !== null &&
    sampleSafewayPlaceId !== null &&
    addedBreak.placeId === sampleSafewayPlaceId &&
    addedBreak.legIndex === SAMPLE_SCENARIO_CONFIG.safewayLegIndex;

  // After a real live skip of Stop 6 succeeds and the same Safeway break now fits
  if (
    activeDispatchEdit?.kind === "skip" &&
    activeDispatchEdit.skippedStopIndex === SAMPLE_SCENARIO_CONFIG.skipStopIndex &&
    isSameSafewayBreak &&
    addedBreak.fitStatus === "fits"
  ) {
    return {
      phase: "skip_fits",
      message: formatDemoCompleteCopy(addedBreak.timeLeftSec),
    };
  }

  // If user chose the optional 15 min Overall Slack fallback after routing failed
  if (budgetFallbackApplied && !activeDispatchEdit) {
    return {
      phase: "budget_fallback",
      message:
        "Overall Slack set to 15 min (budget change, not a dispatch change). Your route stops weren’t modified.",
    };
  }

  // One hint at a time as the reviewer uses the real Stop 6 pin popup
  if (selectedStopIndex === SAMPLE_SCENARIO_CONFIG.skipStopIndex) {
    if (selectedStopMode === "skip") {
      return {
        phase: "prompt_apply_skip",
        message: DEMO_APPLY_SKIP_COPY,
      };
    }
    return {
      phase: "prompt_skip_in_popup",
      message: DEMO_SELECT_SKIP_IN_POPUP_COPY,
    };
  }

  return {
    phase: "prompt_select_stop",
    message: formatDemoStartHint(
      isSameSafewayBreak ? addedBreak.timeLeftSec : null
    ),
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
