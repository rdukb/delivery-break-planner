import type {
  BaselineLegRoute,
  CachedCandidateEntry,
  CandidateLegRoute,
  FixedStop,
  LegDefinition,
  LegIndex,
  LngLat,
  PresetId,
  RouteSourceMode,
} from "@/types/planner";
import {
  makeBreakLegKey,
  type ActiveDeliveryReplacement,
  type BreakWaypointForRecalc,
  type RouteFetcher,
} from "@/lib/replaceDelivery";

export const DEFAULT_SKIP_STOP_INDEX: Record<PresetId, number> = {
  "campbell-10-deliveries": 6, // Stop 6: Campbell Comm Ctr -> bridges 5 -> 7 (-3.0 min)
  "campbell-4-deliveries": 2, // Stop 2: Monroe Middle -> bridges 1 -> 3 (-5.8 min)
  "campbell-8-easy-choice": 5, // Stop 5: Campbell Comm Ctr -> bridges 4 -> 6
  "campbell-10-now-or-later": 6, // Stop 6: Campbell Comm Ctr -> bridges 5 -> 7
  "campbell-12-no-good-fit": 8, // Stop 8: Campbell Comm Ctr -> bridges 7 -> 9
};

export function getNotRoutedForBridgedLegMsg(
  prevCode: string,
  nextCode: string
): string {
  return `Not yet routed for bridged leg ${prevCode} → ${nextCode}`;
}

export interface ActiveDeliverySkip {
  kind: "skip";
  skippedStopId: string;
  skippedStopIndex: number;
  skippedStop: FixedStop;
  prevStop: FixedStop;
  nextStop: FixedStop;
  removedLegIndices: [LegIndex, LegIndex];
  bridgedLegIndex: LegIndex;
  bridgedLegLabel: string;
  bridgedShortLabel: string;
  bridgedLegRoute: BaselineLegRoute;
  oldAdjacentDurationSec: number;
  newBridgedDurationSec: number;
  skipDeltaSec: number;
  liveCallsMade: number;
  recalculatedBreakRoutes: Record<string, CandidateLegRoute>;
  appliedAt: string;
}

export type ActiveDispatchEdit =
  | ({ kind: "replace" } & ActiveDeliveryReplacement)
  | ActiveDeliverySkip;

// Retain the original leg index and both dispatch codes on a bridge.
export function legReference(
  index: LegIndex,
  edit?: ActiveDispatchEdit | null
): string {
  if (edit?.kind === "skip" && edit.bridgedLegIndex === index) {
    return bridgeLabel(index, edit.prevStop, edit.nextStop);
  }
  return `Leg ${index}`;
}

function bridgeLabel(index: LegIndex, from: FixedStop, to: FixedStop) {
  return `Leg ${index} (bridged ${from.code}→${to.code})`;
}

export type SkipDeliveryResult =
  | {
      ok: true;
      skip: ActiveDeliverySkip;
    }
  | {
      ok: false;
      error: string;
      liveCallsAttempted: number;
    };

/**
 * Resolve changed legs and affected break detours as one transaction.
 * If any route is unavailable the caller keeps the previous plan.
 */
export async function executeSkipDelivery(params: {
  stops: readonly FixedStop[];
  baselineLegs: readonly BaselineLegRoute[];
  stopIndex: number;
  affectedBreaks?: readonly BreakWaypointForRecalc[];
  routeFetcher: RouteFetcher;
  routeSource?: RouteSourceMode;
}): Promise<SkipDeliveryResult> {
  const {
    stops,
    baselineLegs,
    stopIndex,
    affectedBreaks = [],
    routeFetcher,
  } = params;

  // Must leave at least Start + 2 active delivery stops (stops.length >= 4) and target an interior stop
  if (stops.length < 4) {
    return {
      ok: false,
      error:
        "Cannot skip a stop when fewer than 3 delivery stops are scheduled.",
      liveCallsAttempted: 0,
    };
  }

  if (
    !Number.isInteger(stopIndex) ||
    stopIndex < 1 ||
    stopIndex > stops.length - 2
  ) {
    return {
      ok: false,
      error:
        "Only interior delivery stops (with both a previous and next stop) can be skipped.",
      liveCallsAttempted: 0,
    };
  }

  const prevStop = stops[stopIndex - 1];
  const skippedStop = stops[stopIndex];
  const nextStop = stops[stopIndex + 1];

  const legKIndex: LegIndex = stopIndex;
  const legKPlus1Index: LegIndex = stopIndex + 1;

  const oldPrevLeg = baselineLegs.find((l) => l.legIndex === legKIndex);
  const oldNextLeg = baselineLegs.find((l) => l.legIndex === legKPlus1Index);

  if (!oldPrevLeg || !oldNextLeg) {
    return {
      ok: false,
      error: `Missing baseline route data for legs ${legKIndex} and ${legKPlus1Index}.`,
      liveCallsAttempted: 0,
    };
  }

  // Deduplicate breaks sitting on EITHER removed leg by placeId (each re-anchors onto Prev -> B -> Next)
  const uniqueBreaksOnRemovedLegs: BreakWaypointForRecalc[] = [];
  const seenPlaceIds = new Set<string>();
  for (const brk of affectedBreaks) {
    if (brk.legIndex !== legKIndex && brk.legIndex !== legKPlus1Index) {
      continue;
    }
    if (!seenPlaceIds.has(brk.placeId)) {
      seenPlaceIds.add(brk.placeId);
      uniqueBreaksOnRemovedLegs.push(brk);
    }
  }

  const liveCalls = params.routeSource === "cached" ? 0 : 1 + uniqueBreaksOnRemovedLegs.length;

  const [bridgedRes, ...breakResults] = await Promise.all([
    routeFetcher([prevStop.coordinates, nextStop.coordinates]),
    ...uniqueBreaksOnRemovedLegs.map((brk) => {
      const waypoints: LngLat[] = [
        prevStop.coordinates,
        brk.coordinates,
        nextStop.coordinates,
      ];
      return routeFetcher(waypoints);
    }),
  ]);

  if (!bridgedRes.ok) {
    return {
      ok: false,
      error: `Skip not applied — routing failed while bridging Stop ${prevStop.code} → Stop ${nextStop.code} (${bridgedRes.error}). Your original route and break plan were kept unchanged.`,
      liveCallsAttempted: liveCalls,
    };
  }

  const recalculatedBreakRoutes: Record<string, CandidateLegRoute> = {};
  for (let i = 0; i < uniqueBreaksOnRemovedLegs.length; i++) {
    const brk = uniqueBreaksOnRemovedLegs[i];
    const brkRes = breakResults[i];
    if (!brkRes || !brkRes.ok) {
      return {
        ok: false,
        error: `Skip not applied — routing failed while rechecking your break on the bridged leg ${prevStop.code} → ${nextStop.code} (${brkRes ? brkRes.error : "unknown error"}). Your original route and break plan were kept unchanged.`,
        liveCallsAttempted: liveCalls,
      };
    }

    const addedDriveSec = Math.max(
      0,
      Math.round((brkRes.durationSec - bridgedRes.durationSec) * 10) / 10
    );
    const addedDistanceMeters = Math.max(
      0,
      brkRes.distanceMeters - bridgedRes.distanceMeters
    );

    recalculatedBreakRoutes[makeBreakLegKey(brk.placeId, legKIndex)] = {
      legIndex: legKIndex,
      status: "ok",
      detourDurationSec: brkRes.durationSec,
      detourDistanceMeters: brkRes.distanceMeters,
      addedDriveSec,
      addedDistanceMeters,
      straightLineToSegmentMeters: 0,
      geometry: brkRes.geometry,
    };
  }

  const bridgedLegRoute: BaselineLegRoute = {
    legIndex: legKIndex,
    durationSec: bridgedRes.durationSec,
    distanceMeters: bridgedRes.distanceMeters,
    geometry: bridgedRes.geometry,
  };

  const oldAdjacentDurationSec =
    Math.round((oldPrevLeg.durationSec + oldNextLeg.durationSec) * 10) / 10;
  const newBridgedDurationSec = Math.round(bridgedRes.durationSec * 10) / 10;
  const skipDeltaSec =
    Math.round((newBridgedDurationSec - oldAdjacentDurationSec) * 10) / 10;

  const bridgedShortLabel = `${prevStop.shortName} → ${nextStop.shortName}`;
  const bridgedLegLabel = `${bridgeLabel(legKIndex, prevStop, nextStop)}: ${bridgedShortLabel}`;

  return {
    ok: true,
    skip: {
      kind: "skip",
      skippedStopId: skippedStop.id,
      skippedStopIndex: stopIndex,
      skippedStop,
      prevStop,
      nextStop,
      removedLegIndices: [legKIndex, legKPlus1Index],
      bridgedLegIndex: legKIndex,
      bridgedLegLabel,
      bridgedShortLabel,
      bridgedLegRoute,
      oldAdjacentDurationSec,
      newBridgedDurationSec,
      skipDeltaSec,
      liveCallsMade: liveCalls,
      recalculatedBreakRoutes,
      appliedAt: new Date().toISOString(),
    },
  };
}

/**
 * Produces the updated route view after skipping Stop k:
 * - Preserves ALL original stops and their original stop codes (1..N) without renumbering.
 * - Replaces removed legs k and k+1 with the single bridged leg (legIndex = k, Prev -> Next).
 * - Keeps all unchanged legs at their exact original legIndex values with cached durations/geometries.
 * - Invalidates stale cached detours referencing the skipped stop on removed legs k & k+1,
 *   unless routed with matching waypoints on the bridged leg.
 */
export function buildEffectiveRouteWithSkip(params: {
  baseStops: readonly FixedStop[];
  baseLegs: readonly LegDefinition[];
  baseBaselineLegs: readonly BaselineLegRoute[];
  baseCandidates: readonly CachedCandidateEntry[];
  skip: ActiveDeliverySkip;
}): {
  stops: FixedStop[];
  legs: LegDefinition[];
  baselineLegs: BaselineLegRoute[];
  baselineTotalDurationSec: number;
  candidates: CachedCandidateEntry[];
} {
  const { baseStops, baseLegs, baseBaselineLegs, baseCandidates, skip } =
    params;
  const [legK, legKPlus1] = skip.removedLegIndices;
  const notRoutedMsg = getNotRoutedForBridgedLegMsg(
    skip.prevStop.code,
    skip.nextStop.code
  );

  // Keep ALL stops in original order with original stop numbers (never renumber Stop 7 to 6!)
  const stops = [...baseStops];

  // Replace legs k & k+1 with the single bridged leg (legIndex = k); keep unchanged legs untouched
  const legs: LegDefinition[] = [];
  for (const leg of baseLegs) {
    if (leg.legIndex === legK) {
      legs.push({
        legIndex: legK,
        id: `bridged-${skip.prevStop.code}-${skip.nextStop.code}`,
        label: skip.bridgedLegLabel,
        shortLabel: skip.bridgedShortLabel,
        fromStopId: skip.prevStop.id,
        toStopId: skip.nextStop.id,
      });
    } else if (leg.legIndex === legKPlus1) {
      // Removed leg (bridged over skipped stop)
      continue;
    } else {
      legs.push(leg);
    }
  }

  const baselineLegs: BaselineLegRoute[] = [];
  for (const baseLeg of baseBaselineLegs) {
    if (baseLeg.legIndex === legK) {
      baselineLegs.push(skip.bridgedLegRoute);
    } else if (baseLeg.legIndex === legKPlus1) {
      continue;
    } else {
      baselineLegs.push(baseLeg);
    }
  }

  const baselineTotalDurationSec =
    Math.round(baselineLegs.reduce((sum, l) => sum + l.durationSec, 0) * 10) /
    10;

  // Invalidate stale cached detours on the 2 removed legs; preserve unchanged legs (0 OSRM calls)
  const candidates: CachedCandidateEntry[] = baseCandidates.map((entry) => {
    const updatedLegRoutes: Record<number, CandidateLegRoute> = {};
    for (const [keyStr, val] of Object.entries(entry.legRoutes)) {
      const idx = Number(keyStr);
      if (idx === legKPlus1) {
        continue;
      }
      if (idx === legK) {
        const liveKey = makeBreakLegKey(entry.place.id, legK);
        const liveOverride = skip.recalculatedBreakRoutes[liveKey];
        if (liveOverride) {
          updatedLegRoutes[legK] = liveOverride;
        } else {
          updatedLegRoutes[legK] = {
            legIndex: legK,
            status: "unavailable",
            detourDurationSec: null,
            detourDistanceMeters: null,
            addedDriveSec: null,
            addedDistanceMeters: null,
            straightLineToSegmentMeters: val.straightLineToSegmentMeters,
            geometry: null,
            error: notRoutedMsg,
          };
        }
      } else {
        updatedLegRoutes[idx] = val;
      }
    }

    return {
      ...entry,
      legRoutes: updatedLegRoutes,
    };
  });

  return {
    stops,
    legs,
    baselineLegs,
    baselineTotalDurationSec,
    candidates,
  };
}
