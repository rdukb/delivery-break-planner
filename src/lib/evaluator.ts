import type {
  BaselineLegRoute,
  BreakInsertionSelection,
  CachedCandidateEntry,
  EvaluatedCandidate,
  EvaluatedLegOption,
  EvaluationOptions,
  FitStatus,
  FixedStop,
  LegDefinition,
  LegIndex,
} from "@/types/planner";
import { formatBreakConstraintWarning } from "@/lib/timeFormatting";

const STATUS_SORT_RANK: Record<FitStatus, number> = {
  fits: 0,
  tight: 1,
  over_budget: 2,
  route_unavailable: 3,
};

/**
 * Pure fit classification.
 * Never falls back to straight-line distance when routed duration is unavailable.
 */
export function classifyFitStatus(
  routeAvailable: boolean,
  timeLeftSec: number | null,
  minStopSec: number
): FitStatus {
  if (!routeAvailable || timeLeftSec === null || !Number.isFinite(timeLeftSec)) {
    return "route_unavailable";
  }
  if (timeLeftSec >= minStopSec) {
    return "fits";
  }
  if (timeLeftSec > 0) {
    return "tight";
  }
  return "over_budget";
}

export function evaluateCandidate(
  entry: CachedCandidateEntry,
  baselineLegs: readonly BaselineLegRoute[],
  legs: readonly LegDefinition[],
  options: Pick<EvaluationOptions, "slackBudgetSec" | "minStopSec" | "legFilter">
): EvaluatedCandidate {
  const baselineByLeg = new Map<LegIndex, BaselineLegRoute>();
  for (const leg of baselineLegs) {
    baselineByLeg.set(leg.legIndex, leg);
  }

  const allLegs: EvaluatedLegOption[] = legs.map((legDef) => {
    const baseline = baselineByLeg.get(legDef.legIndex);
    const legRoute = entry.legRoutes[legDef.legIndex];
    const baselineLegSec = baseline?.durationSec ?? 0;

    if (
      !baseline ||
      !legRoute ||
      legRoute.status !== "ok" ||
      legRoute.detourDurationSec === null ||
      !Number.isFinite(legRoute.detourDurationSec)
    ) {
      return {
        legIndex: legDef.legIndex,
        legLabel: legDef.label,
        shortLegLabel: legDef.shortLabel,
        status: "route_unavailable",
        routeAvailable: false,
        baselineLegSec,
        detourDurationSec: null,
        addedDriveSec: null,
        addedDistanceMeters: null,
        timeLeftSec: null,
        straightLineToSegmentMeters:
          legRoute?.straightLineToSegmentMeters ?? Infinity,
        geometry: null,
        error: legRoute?.error ?? "Route unavailable",
      };
    }

    const addedDriveSec = Math.max(
      0,
      legRoute.detourDurationSec - baselineLegSec
    );
    const timeLeftSec = options.slackBudgetSec - addedDriveSec;
    const status = classifyFitStatus(true, timeLeftSec, options.minStopSec);

    return {
      legIndex: legDef.legIndex,
      legLabel: legDef.label,
      shortLegLabel: legDef.shortLabel,
      status,
      routeAvailable: true,
      baselineLegSec,
      detourDurationSec: legRoute.detourDurationSec,
      addedDriveSec,
      addedDistanceMeters: legRoute.addedDistanceMeters,
      timeLeftSec,
      straightLineToSegmentMeters: legRoute.straightLineToSegmentMeters,
      geometry: legRoute.geometry,
    };
  });

  let selectedLeg: EvaluatedLegOption;
  if (options.legFilter !== "all") {
    const match = allLegs.find((l) => l.legIndex === options.legFilter);
    selectedLeg = match ?? allLegs[0];
  } else {
    // Pick the leg with minimum addedDriveSec among available routes.
    const available = allLegs.filter(
      (l) => l.routeAvailable && l.addedDriveSec !== null
    );
    if (available.length > 0) {
      available.sort((a, b) => {
        const diff = (a.addedDriveSec ?? Infinity) - (b.addedDriveSec ?? Infinity);
        if (diff !== 0) return diff;
        return a.legIndex - b.legIndex;
      });
      selectedLeg = available[0];
    } else {
      selectedLeg = allLegs[0];
    }
  }

  return {
    place: entry.place,
    selectedLeg,
    allLegs,
    fitStatus: selectedLeg.status,
    addedDriveSec: selectedLeg.addedDriveSec,
    timeLeftSec: selectedLeg.timeLeftSec,
    selectionReason: entry.selectionReason,
  };
}

export function evaluateAllCandidates(
  entries: readonly CachedCandidateEntry[],
  baselineLegs: readonly BaselineLegRoute[],
  legs: readonly LegDefinition[],
  options: EvaluationOptions
): EvaluatedCandidate[] {
  const query = (options.searchQuery ?? "").trim().toLowerCase();

  const evaluated = entries
    .filter((entry) => {
      if (
        options.needFilter !== "all" &&
        entry.place.breakNeed !== options.needFilter
      ) {
        return false;
      }
      if (query) {
        const haystack = [
          entry.place.name,
          entry.place.primaryCategory,
          entry.place.addressFreeform ?? "",
          entry.place.locality ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    })
    .map((entry) => evaluateCandidate(entry, baselineLegs, legs, options));

  evaluated.sort((a, b) => {
    const rankDiff =
      STATUS_SORT_RANK[a.fitStatus] - STATUS_SORT_RANK[b.fitStatus];
    if (rankDiff !== 0) return rankDiff;

    const aDrive = a.addedDriveSec ?? Number.POSITIVE_INFINITY;
    const bDrive = b.addedDriveSec ?? Number.POSITIVE_INFINITY;
    if (aDrive !== bDrive) return aDrive - bDrive;

    if (b.place.confidence !== a.place.confidence) {
      return b.place.confidence - a.place.confidence;
    }

    return a.place.name.localeCompare(b.place.name);
  });

  return evaluated;
}

export type ItineraryTimelineItem =
  | {
      kind: "fixed_stop";
      stop: FixedStop;
    }
  | {
      kind: "skipped_stop";
      stop: FixedStop;
    }
  | {
      kind: "baseline_leg";
      leg: LegDefinition;
      durationSec: number;
    }
  | {
      kind: "break_stop";
      state: "preview" | "added";
      leg: LegDefinition;
      selection: BreakInsertionSelection;
    };

/**
 * Builds the rendered fixed-order itinerary timeline.
 * Invariant: fixed stops ALWAYS appear in exact original order and original stop numbers
 * (S -> 1 -> ... -> N). A skipped interior stop is rendered explicitly as `skipped_stop`
 * without renumbering subsequent stops; previewed or added breaks are strictly inserted
 * inside a single active leg without reordering stops.
 */
export function buildItineraryTimeline(
  stops: readonly FixedStop[],
  legs: readonly LegDefinition[],
  baselineLegs: readonly BaselineLegRoute[],
  previewBreak: BreakInsertionSelection | null,
  addedBreak: BreakInsertionSelection | null,
  skippedStopId?: string | null
): ItineraryTimelineItem[] {
  const items: ItineraryTimelineItem[] = [];
  const durationByLeg = new Map<LegIndex, number>();
  for (const b of baselineLegs) {
    durationByLeg.set(b.legIndex, b.durationSec);
  }
  const legByFromStopId = new Map<string, LegDefinition>();
  for (const leg of legs) {
    legByFromStopId.set(leg.fromStopId, leg);
  }

  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    const isSkipped = Boolean(skippedStopId && stop.id === skippedStopId);

    if (isSkipped) {
      items.push({ kind: "skipped_stop", stop });
      continue;
    }

    items.push({ kind: "fixed_stop", stop });

    const outgoingLeg = legByFromStopId.get(stop.id);
    if (!outgoingLeg) {
      continue;
    }

    // If the next stop in sequence is the skipped stop, emit the skipped stop marker right
    // after Prev so the bridged leg reads cleanly: Prev -> (Skipped) -> Bridged Prev->Next -> Next.
    const nextStop = stops[i + 1];
    if (nextStop && skippedStopId && nextStop.id === skippedStopId) {
      items.push({ kind: "skipped_stop", stop: nextStop });
      i++; // advance past skippedStop since we just emitted it
    }

    const legDuration = durationByLeg.get(outgoingLeg.legIndex) ?? 0;

    const isAddedOnLeg = addedBreak?.legIndex === outgoingLeg.legIndex;
    const isPreviewOnLeg =
      previewBreak?.legIndex === outgoingLeg.legIndex &&
      (!addedBreak ||
        addedBreak.placeId !== previewBreak.placeId ||
        addedBreak.legIndex !== previewBreak.legIndex);

    if (isAddedOnLeg && addedBreak) {
      items.push({
        kind: "break_stop",
        state: "added",
        leg: outgoingLeg,
        selection: addedBreak,
      });
    }

    if (isPreviewOnLeg && previewBreak) {
      items.push({
        kind: "break_stop",
        state: "preview",
        leg: outgoingLeg,
        selection: previewBreak,
      });
    }

    if (!isAddedOnLeg && !isPreviewOnLeg) {
      items.push({
        kind: "baseline_leg",
        leg: outgoingLeg,
        durationSec: legDuration,
      });
    }
  }

  return items;
}

export function formatMinutes(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "—";
  }
  const mins = Math.round(seconds / 60);
  return `${mins} min`;
}

export function formatAddedDrive(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "Route unavailable";
  }
  if (seconds < 30) {
    return "+<1 min";
  }
  const mins = Math.round(seconds / 60);
  return `+${mins} min`;
}

export function formatDurationDetailed(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "Route unavailable";
  }
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

/**
 * Returns an explicit, boundary-safe warning when a break no longer satisfies
 * the user's schedule slack budget or minimum on-site stop time.
 * Delegates to the single shared helper in src/lib/timeFormatting.ts so
 * rounding never contradicts the Tight / Over Budget classification.
 */
export function getActiveBreakWarning(
  fitStatus: FitStatus,
  timeLeftSec: number | null,
  minStopSec: number
): string | null {
  return formatBreakConstraintWarning(fitStatus, timeLeftSec, minStopSec);
}
