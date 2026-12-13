import edits from "../../data/route_cache_campbell_edits.json";
import type { OsrmRouteResult } from "@/lib/osrm";
import type { BreakWaypointForRecalc, RouteFetcher } from "@/lib/replaceDelivery";
import type {
  CandidateLegRoute,
  LngLat,
  PresetId,
  RouteCachePayload,
} from "@/types/planner";

type Presets = Record<PresetId, RouteCachePayload>;
type BreakTarget = Pick<BreakWaypointForRecalc, "placeId" | "legIndex">;

export const CACHE_MISS =
  "This edit can’t be recalculated in this build. Your plan is unchanged.";

function samePoint(a: number[], b: number[]) {
  return a.length === 2 && b.length === 2 && a[0] === b[0] && a[1] === b[1];
}

// Match original request coordinates, never snapped geometry endpoints, stop
// numbers or venue names. A detour needs its own ordered three-waypoint route.
function lookup(
  presets: Presets,
  points: readonly LngLat[]
): OsrmRouteResult {
  const miss = { ok: false, error: CACHE_MISS } as const;
  if (points.length !== 2 && points.length !== 3) return miss;
  const from = points[0];
  const to = points[points.length - 1];

  const leg = edits.legs.find(({ waypoints }) =>
    waypoints.length === points.length &&
    waypoints.every((point, index) => samePoint(point, points[index]))
  );
  if (leg && leg.geometry.type === "LineString" && leg.geometry.coordinates.length >= 2) {
    return {
      ok: true,
      durationSec: leg.durationSec,
      distanceMeters: leg.distanceMeters,
      geometry: { type: "LineString", coordinates: leg.geometry.coordinates as LngLat[] },
    };
  }

  for (const cache of Object.values(presets)) {
    const index = cache.stops.findIndex((stop, i) =>
      i > 0 && samePoint(cache.stops[i - 1].coordinates, from) &&
      samePoint(stop.coordinates, to)
    );
    if (index < 1) continue;
    if (points.length === 2) {
      const road = cache.baselineLegs.find((leg) => leg.legIndex === index);
      if (road) return { ok: true, ...road };
    } else {
      const detour = cache.candidates.find((entry) =>
        samePoint(entry.place.coordinates, points[1])
      )?.legRoutes[index];
      if (detour?.status === "ok" && detour.geometry &&
          detour.detourDurationSec !== null && detour.detourDistanceMeters !== null) {
        return {
          ok: true,
          durationSec: detour.detourDurationSec,
          distanceMeters: detour.detourDistanceMeters,
          geometry: detour.geometry,
        };
      }
    }
  }
  return miss;
}

// Resolve every supplied break against the selected preset before attempting
// the edit. An unknown place or leg must never silently drop a required detour.
export function cachedEditInputs(
  presets: Presets,
  presetId: PresetId,
  breaks: readonly BreakTarget[] = []
) {
  if (!Array.isArray(breaks)) return null;
  const { stops, baselineLegs, candidates } = presets[presetId];
  const affectedBreaks: BreakWaypointForRecalc[] = [];
  for (const target of breaks) {
    const entry = candidates.find((c) => c.place.id === target?.placeId);
    if (!entry || !baselineLegs.some((leg) => leg.legIndex === target.legIndex)) {
      return null;
    }
    affectedBreaks.push({
      placeId: entry.place.id,
      legIndex: target.legIndex,
      coordinates: entry.place.coordinates,
    });
  }
  const routeFetcher: RouteFetcher = async (points) => lookup(presets, points);
  return { stops, baselineLegs, affectedBreaks, routeFetcher, routeSource: "cached" as const };
}

// Use the same ordered road and detour lookups as Apply, while the user
// can still cancel the edit or select another replacement.
export function cachedEditIssue(
  presets: Presets,
  inputs: ReturnType<typeof cachedEditInputs>,
  stopIndex: number,
  replacement?: LngLat
): string | null {
  const unavailable = "This edit isn’t available for this sample.";
  const prev = inputs?.stops[stopIndex - 1];
  const next = inputs?.stops[stopIndex + 1];
  if (!inputs || !prev || !next) return unavailable;

  const from = prev.coordinates;
  const to = next.coordinates;
  if (replacement) {
    if (!lookup(presets, [from, replacement]).ok ||
        !lookup(presets, [replacement, to]).ok) {
      return `${unavailable} A replacement leg is missing from the cache.`;
    }
  } else if (!lookup(presets, [from, to]).ok) {
    return `${unavailable} The route from Stop ${prev.code} to Stop ${next.code} isn’t cached.`;
  }

  for (const brk of inputs.affectedBreaks) {
    if (brk.legIndex !== stopIndex && brk.legIndex !== stopIndex + 1) continue;
    const start = replacement && brk.legIndex === stopIndex + 1 ? replacement : from;
    const end = replacement && brk.legIndex === stopIndex ? replacement : to;
    if (!lookup(presets, [start, brk.coordinates, end]).ok) {
      return `${unavailable} The break detour on the new route isn’t cached.`;
    }
  }
  return null;
}

// Always return the full inputs to Apply. The second check only decides
// whether explicitly dismissing the preview would make this Skip possible.
export function cachedEditProposal(
  presets: Presets,
  presetId: PresetId,
  stopIndex: number | undefined,
  saved: BreakTarget | null,
  preview: BreakTarget | null,
  replacement?: LngLat
) {
  if (stopIndex === undefined) {
    return { inputs: null, issue: null, canDismissPreview: false };
  }
  const savedOnly = saved ? [saved] : [];
  const inputs = cachedEditInputs(presets, presetId, preview ? [...savedOnly, preview] : savedOnly);
  const issue = cachedEditIssue(presets, inputs, stopIndex, replacement);
  const canDismissPreview = !!issue && !replacement && !!preview &&
    cachedEditIssue(presets, cachedEditInputs(presets, presetId, savedOnly), stopIndex) === null;
  return { inputs, issue, canDismissPreview };
}

export function cachedCandidateLeg(
  presets: Presets,
  presetId: PresetId,
  placeId: string,
  legIndex: number,
  from: LngLat,
  to: LngLat
): CandidateLegRoute | null {
  const { candidates, stops } = presets[presetId];
  const entry = candidates.find((c) => c.place.id === placeId);
  if (!entry || !Number.isInteger(legIndex) || legIndex < 1 || legIndex >= stops.length) {
    return null;
  }

  // A skip preserves the incoming leg number. Do not trust a caller's
  // baseline times or attribute a cached detour to a different leg.
  if (!samePoint(from, stops[legIndex - 1].coordinates) ||
      !(samePoint(to, stops[legIndex].coordinates) ||
        (stops[legIndex + 1] && samePoint(to, stops[legIndex + 1].coordinates)))) {
    return null;
  }
  const base = lookup(presets, [from, to]);
  const detour = lookup(presets, [from, entry.place.coordinates, to]);
  if (!base.ok || !detour.ok) return null;
  return {
    legIndex,
    status: "ok",
    detourDurationSec: detour.durationSec,
    detourDistanceMeters: detour.distanceMeters,
    addedDriveSec: Math.max(0, Math.round((detour.durationSec - base.durationSec) * 10) / 10),
    addedDistanceMeters: Math.max(0, detour.distanceMeters - base.distanceMeters),
    straightLineToSegmentMeters: entry.legRoutes[legIndex]?.straightLineToSegmentMeters ?? 0,
    geometry: detour.geometry,
  };
}
