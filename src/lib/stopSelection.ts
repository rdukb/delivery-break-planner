import type { FixedStop, LegIndex } from "@/types/planner";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";

export type StopActionMode = "overview" | "skip" | "replace";

export type StopActivationSource = "pointer" | "keyboard";

export type SelectedStopStatus = "start" | "normal" | "replaced" | "skipped";

export interface SelectedStopEligibility {
  readonly stopIndex: number;
  readonly stop: FixedStop;
  readonly status: SelectedStopStatus;
  readonly canSkip: boolean;
  readonly canReplace: boolean;
  readonly canUndoSkip: boolean;
  readonly canRevertReplace: boolean;
  readonly ineligibleReason: string | null;
  readonly affectedLegIndices: [LegIndex, LegIndex] | null;
}

export interface StopSelectionState {
  readonly selectedStopIndex: number | null;
  readonly mode: StopActionMode;
}

export const INITIAL_STOP_SELECTION: StopSelectionState = {
  selectedStopIndex: null,
  mode: "overview",
};

/**
 * Pure state reducer for unified stop selection (shared by map pins and itinerary rows).
 * - Selecting a new stop opens the unified Stop Action Card in "overview" mode.
 * - Re-selecting the same stop in "overview" mode closes the card cleanly.
 * - Re-selecting the same stop while in "skip"/"replace" returns to "overview" or closes when toggle=true.
 */
export function toggleSelectedStop(
  current: StopSelectionState,
  stopIndex: number,
  stopsLength: number
): StopSelectionState {
  if (stopIndex < 0 || stopIndex >= stopsLength) {
    return INITIAL_STOP_SELECTION;
  }
  if (current.selectedStopIndex === stopIndex && current.mode === "overview") {
    return INITIAL_STOP_SELECTION;
  }
  return {
    selectedStopIndex: stopIndex,
    mode: "overview",
  };
}

export function closeSelectedStop(): StopSelectionState {
  return INITIAL_STOP_SELECTION;
}

/**
 * Transitions from the persistent map-pin popup into the corresponding action:
 * - "skip": turns the same anchored pin popup into an inline Apply Skip / Cancel confirmation
 *   (activeDispatchPanel stays "none" so no left-side Skip panel opens).
 * - "replace": closes the pin popup and opens the Replace landmark panel in the sidebar.
 */
export function startActionFromStopPopup(
  stopIndex: number,
  action: "skip" | "replace"
): {
  stopSelection: StopSelectionState;
  activeDispatchPanel: "none" | "replace";
  targetStopIndex: number;
} {
  if (action === "skip") {
    return {
      stopSelection: {
        selectedStopIndex: stopIndex,
        mode: "skip",
      },
      activeDispatchPanel: "none",
      targetStopIndex: stopIndex,
    };
  }
  return {
    stopSelection: INITIAL_STOP_SELECTION,
    activeDispatchPanel: "replace",
    targetStopIndex: stopIndex,
  };
}

/**
 * Cancels inline Skip confirmation inside the pin popup, returning that same popup
 * directly to the stop actions ("overview") without changing the route.
 */
export function cancelSkipInStopPopup(
  current: StopSelectionState
): StopSelectionState {
  if (current.selectedStopIndex === null) {
    return INITIAL_STOP_SELECTION;
  }
  return {
    selectedStopIndex: current.selectedStopIndex,
    mode: "overview",
  };
}

/**
 * Resolves which actionable control inside the stop popup should receive
 * keyboard focus when opening from an eligible itinerary row or transitioning
 * between overview and inline Skip confirmation. Returns null for ineligible
 * stops (Start / Final) so focus is not unexpectedly moved when no actions exist.
 */
export function getPopupInitialFocusSelector(
  mode: StopActionMode,
  eligibility: SelectedStopEligibility | null,
  skipAction: "apply" | "cancel" | "dismiss-preview" = "apply"
): string | null {
  if (!eligibility) return null;
  if (mode === "skip" && eligibility.canSkip) {
    if (skipAction === "dismiss-preview") {
      return '[data-testid="stop-popup-dismiss-preview"]';
    }
    return skipAction === "cancel"
      ? '[data-testid="stop-popup-cancel-skip"]'
      : '[data-testid="stop-popup-apply-skip"]';
  }
  if (eligibility.canSkip) {
    return '[data-testid="stop-popup-skip"]';
  }
  if (eligibility.canReplace) {
    return '[data-testid="stop-popup-replace"]';
  }
  if (eligibility.canUndoSkip) {
    return '[data-testid="stop-popup-undo"]';
  }
  if (eligibility.canRevertReplace) {
    return '[data-testid="stop-popup-revert"]';
  }
  return null;
}

export type ReplacePanelFocusPhase =
  | "open"
  | "cancel"
  | "apply_success"
  | "apply_error";

export type ReplacePanelFocusTarget =
  | "landmark_radio"
  | "origin_stop"
  | "revert_button"
  | "cancel_button"
  | null;

/**
 * Resolves the keyboard focus target for Replace Delivery lifecycle transitions.
 * Pointer activations return null so mouse behavior stays completely unchanged.
 */
export function resolveReplacePanelFocusTarget(
  phase: ReplacePanelFocusPhase,
  source: StopActivationSource
): ReplacePanelFocusTarget {
  if (source !== "keyboard") return null;
  switch (phase) {
    case "open":
      return "landmark_radio";
    case "cancel":
      return "origin_stop";
    case "apply_success":
      return "revert_button";
    case "apply_error":
      return "cancel_button";
  }
}

/**
 * Keyboard helper for itinerary stop rows and Stop Action Card dismissal.
 */
export function resolveStopKeyboardAction(
  key: string,
  context: "row" | "card"
): "activate" | "close" | "ignore" {
  if (key === "Escape") {
    return "close";
  }
  if (context === "row" && (key === "Enter" || key === " ")) {
    return "activate";
  }
  return "ignore";
}

/**
 * Reuses the exact existing eligibility rules for Skip & Replace:
 * - Start (index 0) and final delivery stop (index stops.length - 1) cannot be skipped or replaced.
 * - Routes must have at least 4 stops (Start + >= 3 deliveries so skipping leaves >= 2 deliveries).
 * - An already-skipped stop surfaces Undo instead of Skip/Replace.
 * - An already-replaced stop surfaces Revert and remains eligible for a new Skip or Replace.
 */
export function getStopActionEligibility(params: {
  stops: readonly FixedStop[];
  stopIndex: number;
  activeDispatchEdit: ActiveDispatchEdit | null;
}): SelectedStopEligibility | null {
  const { stops, stopIndex, activeDispatchEdit } = params;
  const stop = stops[stopIndex];
  if (!stop) return null;

  const isStart = stopIndex === 0 || stop.role === "start";
  const isFinal = stopIndex === stops.length - 1;
  const isSkipped =
    activeDispatchEdit?.kind === "skip" &&
    activeDispatchEdit.skippedStopIndex === stopIndex;
  const isReplaced =
    activeDispatchEdit?.kind === "replace" &&
    activeDispatchEdit.replacedStopIndex === stopIndex;

  const status: SelectedStopStatus = isStart
    ? "start"
    : isSkipped
      ? "skipped"
      : isReplaced
        ? "replaced"
        : "normal";

  if (isStart) {
    return {
      stopIndex,
      stop,
      status,
      canSkip: false,
      canReplace: false,
      canUndoSkip: false,
      canRevertReplace: false,
      ineligibleReason:
        "Start location is fixed and cannot be skipped or replaced.",
      affectedLegIndices: null,
    };
  }

  if (isFinal) {
    return {
      stopIndex,
      stop,
      status,
      canSkip: false,
      canReplace: false,
      canUndoSkip: false,
      canRevertReplace: false,
      ineligibleReason:
        "Final delivery stop is locked to preserve the route finish target.",
      affectedLegIndices: null,
    };
  }

  if (stops.length < 4) {
    return {
      stopIndex,
      stop,
      status,
      canSkip: false,
      canReplace: false,
      canUndoSkip: false,
      canRevertReplace: false,
      ineligibleReason:
        "Route needs at least 3 delivery stops to skip or replace an interior stop.",
      affectedLegIndices: null,
    };
  }

  const affectedLegIndices: [LegIndex, LegIndex] = [stopIndex, stopIndex + 1];

  if (isSkipped) {
    return {
      stopIndex,
      stop,
      status,
      canSkip: false,
      canReplace: false,
      canUndoSkip: true,
      canRevertReplace: false,
      ineligibleReason: null,
      affectedLegIndices,
    };
  }

  return {
    stopIndex,
    stop,
    status,
    canSkip: true,
    canReplace: true,
    canUndoSkip: false,
    canRevertReplace: isReplaced,
    ineligibleReason: null,
    affectedLegIndices,
  };
}
