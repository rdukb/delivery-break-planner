import fs from "node:fs";
import path from "node:path";
import {
  OVERTURE_COVERAGE_BBOX,
  ROUTE_PRESETS,
} from "@/data/itinerary";
import type { PresetId, RouteCachePayload } from "@/types/planner";

// Suppress only the known bad listings in the bundled release. Keep the
// original extract and never transfer a detour to a different location.
const excludedPlaceIds = new Set([
  "eccc9844-cbd0-4c10-930b-08e79c2af99e", // Western Bloom Bagels duplicate
  "c946c990-9665-44e6-bed1-085012b365ab", // Stale Campbell Psycho Donuts
]);

const cacheByPreset = new Map<PresetId, RouteCachePayload>();

export function loadRouteCache(
  presetId: PresetId = "campbell-4-deliveries"
): RouteCachePayload {
  const existing = cacheByPreset.get(presetId);
  if (existing) {
    return existing;
  }

  const preset = ROUTE_PRESETS[presetId];
  const cachePath = path.join(process.cwd(), "data", preset.cacheFileName);
  const raw = fs.readFileSync(cachePath, "utf8");
  const parsed = JSON.parse(raw) as RouteCachePayload;

  const candidates = parsed.candidates.filter(({ place }) => !excludedPlaceIds.has(place.id));
  const enriched: RouteCachePayload = {
    ...parsed,
    candidates,
    presetId: preset.id,
    presetName: parsed.presetName ?? preset.name,
    presetDescription: parsed.presetDescription ?? preset.description,
    bounds: parsed.bounds ?? OVERTURE_COVERAGE_BBOX,
    metadata: {
      ...parsed.metadata,
      candidateCount: candidates.length,
      presetId: preset.id,
    },
  };

  cacheByPreset.set(presetId, enriched);
  return enriched;
}

export function loadAllRouteCaches(): Record<PresetId, RouteCachePayload> {
  return {
    "campbell-4-deliveries": loadRouteCache("campbell-4-deliveries"),
    "campbell-10-deliveries": loadRouteCache("campbell-10-deliveries"),
    "campbell-8-easy-choice": loadRouteCache("campbell-8-easy-choice"),
    "campbell-10-now-or-later": loadRouteCache("campbell-10-now-or-later"),
    "campbell-12-no-good-fit": loadRouteCache("campbell-12-no-good-fit"),
  };
}
