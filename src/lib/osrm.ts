import type { LineStringGeometry, LngLat } from "@/types/planner";

export const OSRM_BASE_URL = "https://router.project-osrm.org";

export interface OsrmRouteSuccess {
  ok: true;
  durationSec: number;
  distanceMeters: number;
  geometry: LineStringGeometry;
}

export interface OsrmRouteFailure {
  ok: false;
  error: string;
}

export type OsrmRouteResult = OsrmRouteSuccess | OsrmRouteFailure;

interface OsrmApiResponse {
  code: string;
  message?: string;
  routes?: Array<{
    duration: number;
    distance: number;
    geometry: {
      type: "LineString";
      coordinates: LngLat[];
    };
  }>;
}

/**
 * Fetches a real driving route from public OSRM.
 * NEVER falls back to straight-line distance or speed estimates if OSRM fails.
 */
export async function fetchOsrmRoute(
  waypoints: readonly LngLat[],
  options?: {
    timeoutMs?: number;
    endpoint?: string;
    overview?: "full" | "simplified";
  }
): Promise<OsrmRouteResult> {
  if (waypoints.length < 2) {
    return { ok: false, error: "At least two waypoints are required." };
  }

  const endpoint = options?.endpoint ?? OSRM_BASE_URL;
  const timeoutMs = options?.timeoutMs ?? 8000;
  const overview = options?.overview ?? "full";
  const coordStr = waypoints
    .map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`)
    .join(";");
  const url = `${endpoint}/route/v1/driving/${coordStr}?overview=${overview}&geometries=geojson&steps=false`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "DeliveryBreakPlanner/1.0 (Overture Maps Take-Home Demo)",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `OSRM HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as OsrmApiResponse;
    if (data.code !== "Ok" || !data.routes || data.routes.length === 0) {
      return {
        ok: false,
        error: data.message || `OSRM returned ${data.code}`,
      };
    }

    const primary = data.routes[0];
    if (
      !Number.isFinite(primary.duration) ||
      !Number.isFinite(primary.distance) ||
      primary.geometry?.type !== "LineString"
    ) {
      return { ok: false, error: "Invalid OSRM route payload" };
    }

    return {
      ok: true,
      durationSec: Math.round(primary.duration * 10) / 10,
      distanceMeters: Math.round(primary.distance),
      geometry: {
        type: "LineString",
        coordinates: primary.geometry.coordinates,
      },
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? "OSRM request timed out"
          : err.message
        : "Unknown OSRM error";
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
