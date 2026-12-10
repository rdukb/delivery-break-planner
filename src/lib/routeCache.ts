import fs from "node:fs";
import path from "node:path";
import {
  OVERTURE_COVERAGE_BBOX,
  ROUTE_PRESETS,
} from "@/data/itinerary";
import type { PresetId, RouteCachePayload } from "@/types/planner";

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

  const enriched: RouteCachePayload = {
    ...parsed,
    presetId: preset.id,
    presetName: parsed.presetName ?? preset.name,
    presetDescription: parsed.presetDescription ?? preset.description,
    bounds: parsed.bounds ?? OVERTURE_COVERAGE_BBOX,
    metadata: {
      ...parsed.metadata,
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
