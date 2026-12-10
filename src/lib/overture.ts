import type { OverturePlace, OvertureSource, LngLat } from "@/types/planner";
import { classifyPrimaryCategory } from "@/lib/categories";

export interface RawOvertureFeature {
  type: "Feature";
  properties: {
    id: string;
    name: string;
    basic_category?: string | null;
    primary_category: string;
    taxonomy_hierarchy_json?: string | string[] | null;
    taxonomy_json?: string | Record<string, unknown> | null;
    confidence: number;
    operating_status?: string | null;
    address_freeform?: string | null;
    locality?: string | null;
    sources_json?: string | OvertureSource[] | null;
  };
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
}

export interface RawOvertureFeatureCollection {
  type: "FeatureCollection";
  features: RawOvertureFeature[];
}

export function safeParseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function parseOvertureFeature(
  feature: RawOvertureFeature
): OverturePlace | null {
  const props = feature.properties;
  if (!props?.id || !props?.name || !props?.primary_category) {
    return null;
  }
  if (
    !feature.geometry ||
    feature.geometry.type !== "Point" ||
    !Array.isArray(feature.geometry.coordinates) ||
    feature.geometry.coordinates.length < 2
  ) {
    return null;
  }

  const breakNeed = classifyPrimaryCategory(props.primary_category);
  if (!breakNeed) {
    return null;
  }

  const hierarchy = safeParseJsonField<string[]>(
    props.taxonomy_hierarchy_json,
    []
  );
  const sources = safeParseJsonField<OvertureSource[]>(props.sources_json, []);

  const operatingStatus: "open" | "unverified" =
    props.operating_status === "open" ? "open" : "unverified";

  const coordinates: LngLat = [
    Number(feature.geometry.coordinates[0]),
    Number(feature.geometry.coordinates[1]),
  ];

  return {
    id: String(props.id),
    name: String(props.name).trim(),
    basicCategory: props.basic_category ? String(props.basic_category) : null,
    primaryCategory: String(props.primary_category),
    taxonomyHierarchy: Array.isArray(hierarchy) ? hierarchy.map(String) : [],
    confidence: Number(props.confidence ?? 0),
    operatingStatus,
    addressFreeform: props.address_freeform
      ? String(props.address_freeform).trim()
      : null,
    locality: props.locality ? String(props.locality).trim() : null,
    sources: Array.isArray(sources) ? sources : [],
    coordinates,
    breakNeed,
  };
}

export function parseOvertureGeoJson(
  collection: RawOvertureFeatureCollection
): OverturePlace[] {
  const places: OverturePlace[] = [];
  for (const feature of collection.features ?? []) {
    const parsed = parseOvertureFeature(feature);
    if (parsed) {
      places.push(parsed);
    }
  }
  return places;
}

export function extractSourceDatasets(sources: OvertureSource[]): string[] {
  const seen = new Set<string>();
  const datasets: string[] = [];
  for (const source of sources) {
    const name = source?.dataset?.trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      datasets.push(name);
    }
  }
  return datasets;
}
