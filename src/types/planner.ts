export type LngLat = [number, number];

export type BreakNeed = "all" | "coffee" | "quick_food" | "grocery_restroom";
export type PlaceBreakNeed = Exclude<BreakNeed, "all">;

export type FitStatus =
  | "fits"
  | "tight"
  | "over_budget"
  | "route_unavailable";

export type LegIndex = number;
export type LegFilter = "all" | LegIndex;
export type RouteSourceMode = "cached" | "live";

export type PresetId =
  | "campbell-4-deliveries"
  | "campbell-10-deliveries"
  | "campbell-8-easy-choice"
  | "campbell-10-now-or-later"
  | "campbell-12-no-good-fit";

export interface RouteBounds {
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
}

export interface FixedStop {
  id: string;
  code: string;
  name: string;
  shortName: string;
  address: string;
  coordinates: LngLat;
  role: "start" | "delivery";
}

export interface LegDefinition {
  legIndex: LegIndex;
  id: string;
  label: string;
  shortLabel: string;
  fromStopId: string;
  toStopId: string;
}

export interface ExampleRouteStopJson {
  id: string;
  order: number;
  label: string;
  address: string;
  coordinates: LngLat;
}

export interface ExampleRouteJson {
  schemaVersion: "1.0";
  format: "delivery-break-planner-example-route";
  region: "campbell-west-sj-overture-2026-11-18";
  bounds: RouteBounds;
  presetId: PresetId;
  name: string;
  description: string;
  defaults: {
    slackMinutes: number;
    minStopMinutes: number;
  };
  start: {
    id: string;
    label: string;
    address: string;
    coordinates: LngLat;
  };
  stops: ExampleRouteStopJson[];
}

export interface OvertureSource {
  property: string;
  dataset: string;
  license?: string | null;
  record_id?: string | null;
  update_time?: string | null;
  confidence?: number | null;
  provider?: string | null;
  resource?: string | null;
  version?: string | null;
}

export interface OverturePlace {
  id: string;
  name: string;
  basicCategory: string | null;
  primaryCategory: string;
  taxonomyHierarchy: string[];
  confidence: number;
  operatingStatus: "open" | "unverified";
  addressFreeform: string | null;
  locality: string | null;
  sources: OvertureSource[];
  coordinates: LngLat;
  breakNeed: PlaceBreakNeed;
}

export interface LineStringGeometry {
  type: "LineString";
  coordinates: LngLat[];
}

export interface BaselineLegRoute {
  legIndex: LegIndex;
  durationSec: number;
  distanceMeters: number;
  geometry: LineStringGeometry;
}

export interface CandidateLegRoute {
  legIndex: LegIndex;
  status: "ok" | "unavailable";
  detourDurationSec: number | null;
  detourDistanceMeters: number | null;
  addedDriveSec: number | null;
  addedDistanceMeters: number | null;
  straightLineToSegmentMeters: number;
  geometry: LineStringGeometry | null;
  error?: string;
}

export interface CachedCandidateEntry {
  place: OverturePlace;
  legRoutes: Record<number, CandidateLegRoute>;
  bestCachedLegIndex: LegIndex | null;
  selectionReason?: string;
}

export interface RouteCacheMetadata {
  overtureRelease: string;
  overtureSchemaVersion: string;
  generatedAt: string;
  osrmEndpoint: string;
  osrmProfile: string;
  candidateCount: number;
  sourceGeoJsonCount: number;
  presetId?: PresetId;
}

export interface RouteCachePayload {
  presetId?: PresetId;
  presetName?: string;
  presetDescription?: string;
  bounds?: RouteBounds;
  metadata: RouteCacheMetadata;
  stops: FixedStop[];
  legs: LegDefinition[];
  baselineLegs: BaselineLegRoute[];
  baselineTotalDurationSec: number;
  baselineTotalDistanceMeters: number;
  candidates: CachedCandidateEntry[];
}

export interface EvaluatedLegOption {
  legIndex: LegIndex;
  legLabel: string;
  shortLegLabel: string;
  status: FitStatus;
  routeAvailable: boolean;
  baselineLegSec: number;
  detourDurationSec: number | null;
  addedDriveSec: number | null;
  addedDistanceMeters: number | null;
  timeLeftSec: number | null;
  straightLineToSegmentMeters: number;
  geometry: LineStringGeometry | null;
  error?: string;
}

export interface EvaluatedCandidate {
  place: OverturePlace;
  selectedLeg: EvaluatedLegOption;
  allLegs: EvaluatedLegOption[];
  fitStatus: FitStatus;
  addedDriveSec: number | null;
  timeLeftSec: number | null;
  selectionReason?: string;
}

export interface BreakInsertionSelection {
  placeId: string;
  placeName: string;
  primaryCategory: string;
  legIndex: LegIndex;
  addedDriveSec: number | null;
  timeLeftSec: number | null;
  fitStatus: FitStatus;
  geometry: LineStringGeometry | null;
}

export interface EvaluationOptions {
  slackBudgetSec: number;
  minStopSec: number;
  needFilter: BreakNeed;
  legFilter: LegFilter;
  searchQuery?: string;
}

export interface EvaluateApiResponse {
  presetId: PresetId;
  mode: RouteSourceMode;
  metadata: RouteCacheMetadata;
  stops: FixedStop[];
  legs: LegDefinition[];
  baselineLegs: BaselineLegRoute[];
  baselineTotalDurationSec: number;
  baselineTotalDistanceMeters: number;
  candidates: EvaluatedCandidate[];
  allCandidateCount: number;
  liveErrors?: number;
  evaluatedAt: string;
}
