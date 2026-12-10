import type { LngLat } from "@/types/planner";

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in meters.
 * IMPORTANT: Strictly for spatial corridor pre-selection and geometric comparison.
 * NEVER used as a substitute for routed drive duration.
 */
export function haversineMeters(a: LngLat, b: LngLat): number {
  const dLat = toRadians(b[1] - a[1]);
  const dLon = toRadians(b[0] - a[0]);
  const lat1 = toRadians(a[1]);
  const lat2 = toRadians(b[1]);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);

  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Shortest planar-projected distance in meters from point P to segment A->B.
 * Accurate at city scale (~37°N) for corridor pre-filtering.
 */
export function pointToSegmentMeters(
  p: LngLat,
  a: LngLat,
  b: LngLat
): number {
  const midLatRad = toRadians((a[1] + b[1]) / 2);
  const mPerDegLat = 111132.95;
  const mPerDegLon = 111412.84 * Math.cos(midLatRad);

  const px = p[0] * mPerDegLon;
  const py = p[1] * mPerDegLat;
  const ax = a[0] * mPerDegLon;
  const ay = a[1] * mPerDegLat;
  const bx = b[0] * mPerDegLon;
  const by = b[1] * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;

  return Math.hypot(px - projX, py - projY);
}

/**
 * Shortest distance from point P to any segment of a polyline (e.g., an OSRM route).
 */
export function pointToPolylineMeters(
  p: LngLat,
  coords: readonly LngLat[]
): number {
  if (coords.length === 0) return Infinity;
  if (coords.length === 1) return haversineMeters(p, coords[0]);

  let minDist = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const d = pointToSegmentMeters(p, coords[i], coords[i + 1]);
    if (d < minDist) {
      minDist = d;
    }
  }
  return minDist;
}
