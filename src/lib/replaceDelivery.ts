import type {
  BaselineLegRoute,
  CachedCandidateEntry,
  CandidateLegRoute,
  FixedStop,
  LegDefinition,
  LegIndex,
  LngLat,
  PresetId,
} from "@/types/planner";
import type { OsrmRouteResult } from "@/lib/osrm";

export interface UncachedReplacementLandmark {
  id: string;
  name: string;
  shortName: string;
  address: string;
  coordinates: LngLat;
  note: string;
}

/**
 * Curated real public landmarks in the Campbell / West San Jose area.
 * Guaranteed NOT to exist in data/route_cache_campbell.json or
 * data/route_cache_campbell_10.json — every replacement genuinely requires live OSRM routing.
 */
export const UNCACHED_REPLACEMENT_LANDMARKS: readonly UncachedReplacementLandmark[] =
  [
    {
      id: "uncached-campbell-park",
      name: "Campbell Park",
      shortName: "Campbell Park",
      address: "601 E Campbell Ave, Campbell, CA",
      coordinates: [-121.939384, 37.285704],
      note: "East Campbell · typically adds +5 to +6 min driving",
    },
    {
      id: "uncached-sjcc",
      name: "San Jose City College",
      shortName: "SJ City College",
      address: "2100 Moorpark Ave, San Jose, CA",
      coordinates: [-121.92712, 37.313909],
      note: "East of CA-17 · typically adds +7 to +9 min driving",
    },
    {
      id: "uncached-jdm-park",
      name: "John D. Morgan Park",
      shortName: "J.D. Morgan Park",
      address: "540 W Rincon Ave, Campbell, CA",
      coordinates: [-121.959228, 37.284183],
      note: "South Campbell · typically adds +2 to +3 min driving",
    },
  ] as const;

export const DEFAULT_REPLACEMENT_STOP_INDEX: Record<PresetId, number> = {
  "campbell-4-deliveries": 3, // Stop 3: Action Day -> modifies Leg 3 & Leg 4 (+5.6 min to Campbell Park)
  "campbell-10-deliveries": 5, // Stop 5: Rosemary -> modifies Leg 5 & Leg 6 (+5.4 min to Campbell Park)
  "campbell-8-easy-choice": 4, // Stop 4: Rosemary -> modifies Leg 4 & Leg 5
  "campbell-10-now-or-later": 5, // Stop 5: Rosemary -> modifies Leg 5 & Leg 6
  "campbell-12-no-good-fit": 7, // Stop 7: Rosemary -> modifies Leg 7 & Leg 8
};

export const NOT_ROUTED_FOR_REPLACED_STOP_MSG =
  "Not yet routed for replaced stop";

export interface BreakWaypointForRecalc {
  placeId: string;
  legIndex: LegIndex;
  coordinates: LngLat;
}

export interface ActiveDeliveryReplacement {
  replacedStopId: string;
  replacedStopIndex: number;
  originalStop: FixedStop;
  replacementStop: FixedStop;
  changedLegIndices: [LegIndex, LegIndex];
  prevLegRoute: BaselineLegRoute;
  nextLegRoute: BaselineLegRoute;
  oldAdjacentDurationSec: number;
  newAdjacentDurationSec: number;
  replacementDeltaSec: number;
  liveCallsMade: number;
  recalculatedBreakRoutes: Record<string, CandidateLegRoute>;
  appliedAt: string;
}

export type ReplaceDeliveryResult =
  | {
      ok: true;
      replacement: ActiveDeliveryReplacement;
    }
  | {
      ok: false;
      error: string;
      liveCallsAttempted: number;
    };

export type RouteFetcher = (
  waypoints: readonly LngLat[]
) => Promise<OsrmRouteResult>;

export function makeBreakLegKey(placeId: string, legIndex: LegIndex): string {
  return `${placeId}:${legIndex}`;
}

/**
 * Computes effective slack remaining for a break against the ORIGINAL route finish target.
 * Original finish target stays fixed: adding +4 min of replacement driving subtracts 4 min from slack.
 */
export function computeEffectiveSlackSec(
  originalSlackSec: number,
  replacementDeltaSec: number
): number {
  return originalSlackSec - replacementDeltaSec;
}

export function getInteriorDeliveryStops(
  stops: readonly FixedStop[]
): Array<{ stop: FixedStop; stopIndex: number }> {
  const result: Array<{ stop: FixedStop; stopIndex: number }> = [];
  // Interior stops only: index 1..(stops.length - 2), so both Prev -> R and R -> Next exist.
  for (let i = 1; i < stops.length - 1; i++) {
    result.push({ stop: stops[i], stopIndex: i });
  }
  return result;
}

/**
 * Atomically executes a live delivery stop replacement for an interior stop.
 * - Queries ONLY the 2 adjacent road legs: Leg k (Prev -> R) and Leg k+1 (R -> Next).
 * - If an active or previewed break sits on Leg k or Leg k+1, includes 1 live OSRM call
 *   for that break's modified leg in the same atomic transaction.
 * - Makes 0 calls for unchanged legs and 0 calls for breaks on unchanged legs.
 * - If ANY required live call fails, aborts atomically with ok: false (never falls back to straight-line).
 */
export async function executeReplaceDelivery(params: {
  stops: readonly FixedStop[];
  baselineLegs: readonly BaselineLegRoute[];
  stopIndex: number;
  replacementLandmark: UncachedReplacementLandmark;
  affectedBreaks?: readonly BreakWaypointForRecalc[];
  routeFetcher: RouteFetcher;
}): Promise<ReplaceDeliveryResult> {
  const {
    stops,
    baselineLegs,
    stopIndex,
    replacementLandmark,
    affectedBreaks = [],
    routeFetcher,
  } = params;

  if (
    !Number.isInteger(stopIndex) ||
    stopIndex < 1 ||
    stopIndex > stops.length - 2
  ) {
    return {
      ok: false,
      error:
        "Only interior delivery stops (with both a previous and next stop) can be replaced.",
      liveCallsAttempted: 0,
    };
  }

  const prevStop = stops[stopIndex - 1];
  const originalStop = stops[stopIndex];
  const nextStop = stops[stopIndex + 1];

  const legKIndex: LegIndex = stopIndex;
  const legKPlus1Index: LegIndex = stopIndex + 1;

  const oldPrevLeg = baselineLegs.find((l) => l.legIndex === legKIndex);
  const oldNextLeg = baselineLegs.find((l) => l.legIndex === legKPlus1Index);

  if (!oldPrevLeg || !oldNextLeg) {
    return {
      ok: false,
      error: `Missing baseline route data for adjacent legs ${legKIndex} and ${legKPlus1Index}.`,
      liveCallsAttempted: 0,
    };
  }

  // Filter breaks strictly to those sitting on one of the 2 changed legs (deduplicated by placeId+legIndex)
  const uniqueBreaksOnChangedLegs: BreakWaypointForRecalc[] = [];
  const seenBreakKeys = new Set<string>();
  for (const brk of affectedBreaks) {
    if (brk.legIndex !== legKIndex && brk.legIndex !== legKPlus1Index) {
      continue;
    }
    const key = makeBreakLegKey(brk.placeId, brk.legIndex);
    if (!seenBreakKeys.has(key)) {
      seenBreakKeys.add(key);
      uniqueBreaksOnChangedLegs.push(brk);
    }
  }

  const totalCalls = 2 + uniqueBreaksOnChangedLegs.length;

  // Execute ONLY the 2 adjacent baseline legs (+ any break sitting on those 2 legs) atomically
  const [newPrevRes, newNextRes, ...breakResults] = await Promise.all([
    routeFetcher([prevStop.coordinates, replacementLandmark.coordinates]),
    routeFetcher([replacementLandmark.coordinates, nextStop.coordinates]),
    ...uniqueBreaksOnChangedLegs.map((brk) => {
      const waypoints: LngLat[] =
        brk.legIndex === legKIndex
          ? [
              prevStop.coordinates,
              brk.coordinates,
              replacementLandmark.coordinates,
            ]
          : [
              replacementLandmark.coordinates,
              brk.coordinates,
              nextStop.coordinates,
            ];
      return routeFetcher(waypoints);
    }),
  ]);

  if (!newPrevRes.ok) {
    return {
      ok: false,
      error: `Replacement not applied — live OSRM routing failed for Leg ${legKIndex} (${newPrevRes.error}). Your original route and break plan were kept unchanged.`,
      liveCallsAttempted: totalCalls,
    };
  }

  if (!newNextRes.ok) {
    return {
      ok: false,
      error: `Replacement not applied — live OSRM routing failed for Leg ${legKPlus1Index} (${newNextRes.error}). Your original route and break plan were kept unchanged.`,
      liveCallsAttempted: totalCalls,
    };
  }

  const recalculatedBreakRoutes: Record<string, CandidateLegRoute> = {};
  for (let i = 0; i < uniqueBreaksOnChangedLegs.length; i++) {
    const brk = uniqueBreaksOnChangedLegs[i];
    const brkRes = breakResults[i];
    if (!brkRes || !brkRes.ok) {
      return {
        ok: false,
        error: `Replacement not applied — live OSRM routing failed while rechecking your active break on Leg ${brk.legIndex} (${brkRes ? brkRes.error : "unknown error"}). Your original route and break plan were kept unchanged.`,
        liveCallsAttempted: totalCalls,
      };
    }

    const newBaseLeg =
      brk.legIndex === legKIndex ? newPrevRes : newNextRes;
    const addedDriveSec = Math.max(
      0,
      Math.round((brkRes.durationSec - newBaseLeg.durationSec) * 10) / 10
    );
    const addedDistanceMeters = Math.max(
      0,
      brkRes.distanceMeters - newBaseLeg.distanceMeters
    );

    recalculatedBreakRoutes[makeBreakLegKey(brk.placeId, brk.legIndex)] = {
      legIndex: brk.legIndex,
      status: "ok",
      detourDurationSec: brkRes.durationSec,
      detourDistanceMeters: brkRes.distanceMeters,
      addedDriveSec,
      addedDistanceMeters,
      straightLineToSegmentMeters: 0,
      geometry: brkRes.geometry,
    };
  }

  const prevLegRoute: BaselineLegRoute = {
    legIndex: legKIndex,
    durationSec: newPrevRes.durationSec,
    distanceMeters: newPrevRes.distanceMeters,
    geometry: newPrevRes.geometry,
  };

  const nextLegRoute: BaselineLegRoute = {
    legIndex: legKPlus1Index,
    durationSec: newNextRes.durationSec,
    distanceMeters: newNextRes.distanceMeters,
    geometry: newNextRes.geometry,
  };

  const oldAdjacentDurationSec =
    Math.round((oldPrevLeg.durationSec + oldNextLeg.durationSec) * 10) / 10;
  const newAdjacentDurationSec =
    Math.round((prevLegRoute.durationSec + nextLegRoute.durationSec) * 10) / 10;
  const replacementDeltaSec =
    Math.round((newAdjacentDurationSec - oldAdjacentDurationSec) * 10) / 10;

  const replacementStop: FixedStop = {
    id: originalStop.id,
    code: originalStop.code,
    name: replacementLandmark.name,
    shortName: replacementLandmark.shortName,
    address: replacementLandmark.address,
    coordinates: replacementLandmark.coordinates,
    role: "delivery",
  };

  return {
    ok: true,
    replacement: {
      replacedStopId: originalStop.id,
      replacedStopIndex: stopIndex,
      originalStop,
      replacementStop,
      changedLegIndices: [legKIndex, legKPlus1Index],
      prevLegRoute,
      nextLegRoute,
      oldAdjacentDurationSec,
      newAdjacentDurationSec,
      replacementDeltaSec,
      liveCallsMade: totalCalls,
      recalculatedBreakRoutes,
      appliedAt: new Date().toISOString(),
    },
  };
}

/**
 * Produces the updated fixed stops array (preserving exact stop order and codes),
 * updated leg labels, updated baseline legs, and updated candidate cache entries
 * where stale detours on the 2 replaced legs are invalidated unless explicitly live-recalculated.
 */
export function buildEffectiveRouteWithReplacement(params: {
  baseStops: readonly FixedStop[];
  baseLegs: readonly LegDefinition[];
  baseBaselineLegs: readonly BaselineLegRoute[];
  baseCandidates: readonly CachedCandidateEntry[];
  replacement: ActiveDeliveryReplacement | null;
}): {
  stops: FixedStop[];
  legs: LegDefinition[];
  baselineLegs: BaselineLegRoute[];
  baselineTotalDurationSec: number;
  candidates: CachedCandidateEntry[];
} {
  const {
    baseStops,
    baseLegs,
    baseBaselineLegs,
    baseCandidates,
    replacement,
  } = params;

  if (!replacement) {
    return {
      stops: [...baseStops],
      legs: [...baseLegs],
      baselineLegs: [...baseBaselineLegs],
      baselineTotalDurationSec:
        Math.round(
          baseBaselineLegs.reduce((sum, l) => sum + l.durationSec, 0) * 10
        ) / 10,
      candidates: [...baseCandidates],
    };
  }

  const [legK, legKPlus1] = replacement.changedLegIndices;

  // 1. Fixed stops preserve exact order and stop codes (1..N)
  const stops = baseStops.map((s, idx) =>
    idx === replacement.replacedStopIndex ? replacement.replacementStop : s
  );

  // 2. Update labels ONLY for the 2 adjacent legs
  const legs = baseLegs.map((leg) => {
    if (leg.legIndex !== legK && leg.legIndex !== legKPlus1) {
      return leg;
    }
    const fromStop = stops.find((s) => s.id === leg.fromStopId)!;
    const toStop = stops.find((s) => s.id === leg.toStopId)!;
    const shortLabel = `${fromStop.shortName} → ${toStop.shortName}`;
    return {
      ...leg,
      shortLabel,
      label: `Leg ${leg.legIndex}: ${shortLabel}`,
    };
  });

  // 3. Splice ONLY the 2 recalculated baseline legs; keep all unchanged legs untouched
  const baselineLegs = baseBaselineLegs.map((leg) => {
    if (leg.legIndex === legK) return replacement.prevLegRoute;
    if (leg.legIndex === legKPlus1) return replacement.nextLegRoute;
    return leg;
  });

  const baselineTotalDurationSec =
    Math.round(baselineLegs.reduce((sum, l) => sum + l.durationSec, 0) * 10) /
    10;

  // 4. Invalidate stale cached detour times on the 2 changed legs (unless freshly live-routed),
  //    while preserving all unchanged-leg cached routes untouched (0 OSRM calls).
  const candidates: CachedCandidateEntry[] = baseCandidates.map((entry) => {
    const updatedLegRoutes: Record<number, CandidateLegRoute> = {
      ...entry.legRoutes,
    };

    for (const changedLeg of [legK, legKPlus1]) {
      const liveKey = makeBreakLegKey(entry.place.id, changedLeg);
      const liveOverride = replacement.recalculatedBreakRoutes[liveKey];
      if (liveOverride) {
        updatedLegRoutes[changedLeg] = liveOverride;
      } else {
        const old = entry.legRoutes[changedLeg];
        updatedLegRoutes[changedLeg] = {
          legIndex: changedLeg,
          status: "unavailable",
          detourDurationSec: null,
          detourDistanceMeters: null,
          addedDriveSec: null,
          addedDistanceMeters: null,
          straightLineToSegmentMeters:
            old?.straightLineToSegmentMeters ?? Infinity,
          geometry: null,
          error: NOT_ROUTED_FOR_REPLACED_STOP_MSG,
        };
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

export function formatSignedMinutes(seconds: number): string {
  const roundedMins = Math.round(seconds / 60);
  if (roundedMins === 0) {
    if (Math.abs(seconds) < 10) return "0 min";
    return seconds > 0 ? "+<1 min" : "-<1 min";
  }
  return roundedMins > 0 ? `+${roundedMins} min` : `${roundedMins} min`;
}
