import type {
  FixedStop,
  LegDefinition,
  PresetId,
  RouteBounds,
} from "@/types/planner";

export const OVERTURE_RELEASE = "2026-11-18.0";
export const OVERTURE_SCHEMA_VERSION = "v2.0.0";
export const SAFEWAY_WINCHESTER_GERS_ID =
  "17229b6c-3b9e-4c47-98a1-f7a64a58ab58";

export const EXAMPLE_ROUTE_SCHEMA_VERSION = "1.0" as const;
export const EXAMPLE_ROUTE_FORMAT =
  "delivery-break-planner-example-route" as const;
export const ROUTE_AREA = "Campbell / West San Jose";
export const EXAMPLE_ROUTE_REGION =
  "campbell-west-sj-overture-2026-11-18" as const;

/**
 * Exact Overture Maps Places extract coverage bounding box from scripts/extract_overture.sql.
 */
export const OVERTURE_COVERAGE_BBOX: RouteBounds = {
  xmin: -121.985,
  xmax: -121.925,
  ymin: 37.285,
  ymax: 37.335,
};

/**
 * Fixed 4-stop delivery itinerary in Campbell / West San Jose, CA (default benchmark).
 * Coordinates verified against OpenStreetMap / Nominatim.
 * Delivery stop order is immutable across all break previews and additions.
 */
export const FIXED_STOPS: readonly FixedStop[] = [
  {
    id: "start",
    code: "S",
    name: "Stevens Creek Blvd & S Winchester Blvd",
    shortName: "Start",
    address: "Stevens Creek Blvd & S Winchester Blvd, San Jose, CA",
    coordinates: [-121.950328, 37.322364],
    role: "start",
  },
  {
    id: "stop-1",
    code: "1",
    name: "Lynhaven Elementary School",
    shortName: "Lynhaven",
    address: "881 S Cypress Ave, San Jose, CA",
    coordinates: [-121.959861, 37.31149],
    role: "delivery",
  },
  {
    id: "stop-2",
    code: "2",
    name: "Monroe Middle School",
    shortName: "Monroe",
    address: "1055 S Monroe St, San Jose, CA",
    coordinates: [-121.944348, 37.30767],
    role: "delivery",
  },
  {
    id: "stop-3",
    code: "3",
    name: "Action Day Primary Plus / Elementary",
    shortName: "Action Day",
    address: "2001 Amber Dr, San Jose, CA",
    coordinates: [-121.959305, 37.304822],
    role: "delivery",
  },
  {
    id: "stop-4",
    code: "4",
    name: "George C. Payne Elementary School",
    shortName: "Payne",
    address: "3750 Gleason Ave, San Jose, CA",
    coordinates: [-121.967332, 37.296088],
    role: "delivery",
  },
] as const;

export const FIXED_LEGS: readonly LegDefinition[] = [
  {
    legIndex: 1,
    id: "leg-1",
    label: "Leg 1: Start → Lynhaven",
    shortLabel: "Start → Lynhaven",
    fromStopId: "start",
    toStopId: "stop-1",
  },
  {
    legIndex: 2,
    id: "leg-2",
    label: "Leg 2: Lynhaven → Monroe",
    shortLabel: "Lynhaven → Monroe",
    fromStopId: "stop-1",
    toStopId: "stop-2",
  },
  {
    legIndex: 3,
    id: "leg-3",
    label: "Leg 3: Monroe → Action Day",
    shortLabel: "Monroe → Action Day",
    fromStopId: "stop-2",
    toStopId: "stop-3",
  },
  {
    legIndex: 4,
    id: "leg-4",
    label: "Leg 4: Action Day → Payne",
    shortLabel: "Action Day → Payne",
    fromStopId: "stop-3",
    toStopId: "stop-4",
  },
] as const;

/**
 * Fixed 10-delivery public landmark loop in Campbell / West San Jose, CA.
 * Counter-clockwise non-crisscrossing sequence strictly inside OVERTURE_COVERAGE_BBOX,
 * spanning Stevens Creek, Cypress, Boynton, San Tomas Expy, Payne, Hamilton,
 * Campbell Ave, Bascom Ave, Monroe, and Santana corridors.
 * Every coordinate verified against OpenStreetMap / Nominatim.
 */
export const TEN_STOP_FIXED_STOPS: readonly FixedStop[] = [
  {
    id: "start",
    code: "S",
    name: "Stevens Creek Blvd & S Winchester Blvd",
    shortName: "Start",
    address: "Stevens Creek Blvd & S Winchester Blvd, San Jose, CA",
    coordinates: [-121.950328, 37.322364],
    role: "start",
  },
  {
    id: "stop-1",
    code: "1",
    name: "Lynhaven Elementary School",
    shortName: "Lynhaven",
    address: "881 S Cypress Ave, San Jose, CA",
    coordinates: [-121.959861, 37.31149],
    role: "delivery",
  },
  {
    id: "stop-2",
    code: "2",
    name: "Starbird Park & Youth Center",
    shortName: "Starbird Park",
    address: "1050 Boynton Ave, San Jose, CA",
    coordinates: [-121.965749, 37.306994],
    role: "delivery",
  },
  {
    id: "stop-3",
    code: "3",
    name: "Hathaway Park",
    shortName: "Hathaway Park",
    address: "Colombo Dr & Valle Vista Ave, San Jose, CA",
    coordinates: [-121.979448, 37.296644],
    role: "delivery",
  },
  {
    id: "stop-4",
    code: "4",
    name: "George C. Payne Elementary School",
    shortName: "Payne",
    address: "3750 Gleason Ave, San Jose, CA",
    coordinates: [-121.967332, 37.296088],
    role: "delivery",
  },
  {
    id: "stop-5",
    code: "5",
    name: "Rosemary Elementary School",
    shortName: "Rosemary",
    address: "401 W Hamilton Ave, Campbell, CA",
    coordinates: [-121.957262, 37.294264],
    role: "delivery",
  },
  {
    id: "stop-6",
    code: "6",
    name: "Campbell Community Center",
    shortName: "Campbell Comm Ctr",
    address: "1 W Campbell Ave, Campbell, CA",
    coordinates: [-121.951981, 37.288994],
    role: "delivery",
  },
  {
    id: "stop-7",
    code: "7",
    name: "Campbell Library",
    shortName: "Campbell Library",
    address: "77 Harrison Ave, Campbell, CA",
    coordinates: [-121.943231, 37.288213],
    role: "delivery",
  },
  {
    id: "stop-8",
    code: "8",
    name: "Bascom Branch Library",
    shortName: "Bascom Library",
    address: "1000 S Bascom Ave, San Jose, CA",
    coordinates: [-121.931156, 37.307591],
    role: "delivery",
  },
  {
    id: "stop-9",
    code: "9",
    name: "Monroe Middle School",
    shortName: "Monroe",
    address: "1055 S Monroe St, San Jose, CA",
    coordinates: [-121.944348, 37.30767],
    role: "delivery",
  },
  {
    id: "stop-10",
    code: "10",
    name: "Frank M. Santana Park",
    shortName: "Santana Park",
    address: "Tisch Way, San Jose, CA",
    coordinates: [-121.944468, 37.317825],
    role: "delivery",
  },
] as const;

function buildLegsFromStops(stops: readonly FixedStop[]): LegDefinition[] {
  return stops.slice(0, -1).map((fromStop, idx) => {
    const toStop = stops[idx + 1];
    const legIndex = idx + 1;
    const shortLabel = `${fromStop.shortName} → ${toStop.shortName}`;
    return {
      legIndex,
      id: `leg-${legIndex}`,
      label: `Leg ${legIndex}: ${shortLabel}`,
      shortLabel,
      fromStopId: fromStop.id,
      toStopId: toStop.id,
    };
  });
}

export const TEN_STOP_FIXED_LEGS: readonly LegDefinition[] =
  buildLegsFromStops(TEN_STOP_FIXED_STOPS);

/**
 * Sample 1 (8 stops — Easy Choice):
 * Clean counter-clockwise loop through Winchester, Cypress, Payne, Hamilton, Campbell Ave, and Monroe.
 * Multiple coffee/food/grocery breaks fit the 15m slack budget, with a clear +4–5 min stop-time win
 * for picking an on-corridor break over an off-corridor option that also fits.
 */
export const EIGHT_STOP_EASY_CHOICE_STOPS: readonly FixedStop[] = [
  {
    id: "start",
    code: "S",
    name: "Stevens Creek Blvd & S Winchester Blvd",
    shortName: "Start",
    address: "Stevens Creek Blvd & S Winchester Blvd, San Jose, CA",
    coordinates: [-121.950328, 37.322364],
    role: "start",
  },
  {
    id: "stop-1",
    code: "1",
    name: "Lynhaven Elementary School",
    shortName: "Lynhaven",
    address: "881 S Cypress Ave, San Jose, CA",
    coordinates: [-121.959861, 37.31149],
    role: "delivery",
  },
  {
    id: "stop-2",
    code: "2",
    name: "Action Day Primary Plus / Elementary",
    shortName: "Action Day",
    address: "2001 Amber Dr, San Jose, CA",
    coordinates: [-121.959305, 37.304822],
    role: "delivery",
  },
  {
    id: "stop-3",
    code: "3",
    name: "George C. Payne Elementary School",
    shortName: "Payne",
    address: "3750 Gleason Ave, San Jose, CA",
    coordinates: [-121.967332, 37.296088],
    role: "delivery",
  },
  {
    id: "stop-4",
    code: "4",
    name: "Rosemary Elementary School",
    shortName: "Rosemary",
    address: "401 W Hamilton Ave, Campbell, CA",
    coordinates: [-121.957262, 37.294264],
    role: "delivery",
  },
  {
    id: "stop-5",
    code: "5",
    name: "Campbell Community Center",
    shortName: "Campbell Comm Ctr",
    address: "1 W Campbell Ave, Campbell, CA",
    coordinates: [-121.951981, 37.288994],
    role: "delivery",
  },
  {
    id: "stop-6",
    code: "6",
    name: "Castlemont Elementary School",
    shortName: "Castlemont",
    address: "3040 E Payne Ave, San Jose, CA",
    coordinates: [-121.946692, 37.300944],
    role: "delivery",
  },
  {
    id: "stop-7",
    code: "7",
    name: "Monroe Middle School",
    shortName: "Monroe",
    address: "1055 S Monroe St, San Jose, CA",
    coordinates: [-121.944348, 37.30767],
    role: "delivery",
  },
  {
    id: "stop-8",
    code: "8",
    name: "Frank M. Santana Park",
    shortName: "Santana Park",
    address: "Tisch Way, San Jose, CA",
    coordinates: [-121.944468, 37.317825],
    role: "delivery",
  },
] as const;

export const EIGHT_STOP_EASY_CHOICE_LEGS: readonly LegDefinition[] =
  buildLegsFromStops(EIGHT_STOP_EASY_CHOICE_STOPS);

/**
 * Sample 2 (10 stops — Stop Now or Later):
 * Compares stopping early on Leg 1 (where nearby-looking stops across I-280 / Stevens Creek
 * add +4–5 min of driving) vs. waiting for Legs 6–7 along Campbell Ave (+0–1 min driving).
 */
export const TEN_STOP_NOW_OR_LATER_STOPS: readonly FixedStop[] = [
  {
    id: "start",
    code: "S",
    name: "Stevens Creek Blvd & S Winchester Blvd",
    shortName: "Start",
    address: "Stevens Creek Blvd & S Winchester Blvd, San Jose, CA",
    coordinates: [-121.950328, 37.322364],
    role: "start",
  },
  {
    id: "stop-1",
    code: "1",
    name: "Boynton High School",
    shortName: "Boynton High",
    address: "901 Boynton Ave, San Jose, CA",
    coordinates: [-121.966946, 37.310617],
    role: "delivery",
  },
  {
    id: "stop-2",
    code: "2",
    name: "Starbird Park & Youth Center",
    shortName: "Starbird Park",
    address: "1050 Boynton Ave, San Jose, CA",
    coordinates: [-121.965749, 37.306994],
    role: "delivery",
  },
  {
    id: "stop-3",
    code: "3",
    name: "Hathaway Park",
    shortName: "Hathaway Park",
    address: "Colombo Dr & Valle Vista Ave, San Jose, CA",
    coordinates: [-121.979448, 37.296644],
    role: "delivery",
  },
  {
    id: "stop-4",
    code: "4",
    name: "George C. Payne Elementary School",
    shortName: "Payne",
    address: "3750 Gleason Ave, San Jose, CA",
    coordinates: [-121.967332, 37.296088],
    role: "delivery",
  },
  {
    id: "stop-5",
    code: "5",
    name: "Rosemary Elementary School",
    shortName: "Rosemary",
    address: "401 W Hamilton Ave, Campbell, CA",
    coordinates: [-121.957262, 37.294264],
    role: "delivery",
  },
  {
    id: "stop-6",
    code: "6",
    name: "Campbell Community Center",
    shortName: "Campbell Comm Ctr",
    address: "1 W Campbell Ave, Campbell, CA",
    coordinates: [-121.951981, 37.288994],
    role: "delivery",
  },
  {
    id: "stop-7",
    code: "7",
    name: "Campbell Library",
    shortName: "Campbell Library",
    address: "77 Harrison Ave, Campbell, CA",
    coordinates: [-121.943231, 37.288213],
    role: "delivery",
  },
  {
    id: "stop-8",
    code: "8",
    name: "Del Mar High School",
    shortName: "Del Mar High",
    address: "1224 Del Mar Ave, San Jose, CA",
    coordinates: [-121.928335, 37.30299],
    role: "delivery",
  },
  {
    id: "stop-9",
    code: "9",
    name: "Marijane Hamann Park",
    shortName: "Hamann Park",
    address: "2747 Westfield Ave, San Jose, CA",
    coordinates: [-121.941996, 37.304266],
    role: "delivery",
  },
  {
    id: "stop-10",
    code: "10",
    name: "Monroe Middle School",
    shortName: "Monroe",
    address: "1055 S Monroe St, San Jose, CA",
    coordinates: [-121.944348, 37.30767],
    role: "delivery",
  },
] as const;

export const TEN_STOP_NOW_OR_LATER_LEGS: readonly LegDefinition[] =
  buildLegsFromStops(TEN_STOP_NOW_OR_LATER_STOPS);

/**
 * Sample 3 (12 stops — No Good Fit):
 * Tightly scheduled 12-delivery residential/school/park loop with 11 min slack and a 10 min
 * minimum on-site stop. Every real Overture option adds >1 min of arterial driving, leaving
 * <10 min on-site (0 Fits budget) — surfaced honestly instead of recommending a least-bad stop.
 */
export const TWELVE_STOP_NO_GOOD_FIT_STOPS: readonly FixedStop[] = [
  {
    id: "start",
    code: "S",
    name: "Stevens Creek Blvd & S Winchester Blvd",
    shortName: "Start",
    address: "Stevens Creek Blvd & S Winchester Blvd, San Jose, CA",
    coordinates: [-121.950328, 37.322364],
    role: "start",
  },
  {
    id: "stop-1",
    code: "1",
    name: "Lynhaven Elementary School",
    shortName: "Lynhaven",
    address: "881 S Cypress Ave, San Jose, CA",
    coordinates: [-121.959861, 37.31149],
    role: "delivery",
  },
  {
    id: "stop-2",
    code: "2",
    name: "Boynton High School",
    shortName: "Boynton High",
    address: "901 Boynton Ave, San Jose, CA",
    coordinates: [-121.966946, 37.310617],
    role: "delivery",
  },
  {
    id: "stop-3",
    code: "3",
    name: "West San Jose Community Center",
    shortName: "West SJ Comm Ctr",
    address: "3707 Williams Rd, San Jose, CA",
    coordinates: [-121.966344, 37.308765],
    role: "delivery",
  },
  {
    id: "stop-4",
    code: "4",
    name: "Starbird Park & Youth Center",
    shortName: "Starbird Park",
    address: "1050 Boynton Ave, San Jose, CA",
    coordinates: [-121.965749, 37.306994],
    role: "delivery",
  },
  {
    id: "stop-5",
    code: "5",
    name: "Hathaway Park",
    shortName: "Hathaway Park",
    address: "Colombo Dr & Valle Vista Ave, San Jose, CA",
    coordinates: [-121.979448, 37.296644],
    role: "delivery",
  },
  {
    id: "stop-6",
    code: "6",
    name: "George C. Payne Elementary School",
    shortName: "Payne",
    address: "3750 Gleason Ave, San Jose, CA",
    coordinates: [-121.967332, 37.296088],
    role: "delivery",
  },
  {
    id: "stop-7",
    code: "7",
    name: "Rosemary Elementary School",
    shortName: "Rosemary",
    address: "401 W Hamilton Ave, Campbell, CA",
    coordinates: [-121.957262, 37.294264],
    role: "delivery",
  },
  {
    id: "stop-8",
    code: "8",
    name: "Campbell Community Center",
    shortName: "Campbell Comm Ctr",
    address: "1 W Campbell Ave, Campbell, CA",
    coordinates: [-121.951981, 37.288994],
    role: "delivery",
  },
  {
    id: "stop-9",
    code: "9",
    name: "Castlemont Elementary School",
    shortName: "Castlemont",
    address: "3040 E Payne Ave, San Jose, CA",
    coordinates: [-121.946692, 37.300944],
    role: "delivery",
  },
  {
    id: "stop-10",
    code: "10",
    name: "Marijane Hamann Park",
    shortName: "Hamann Park",
    address: "2747 Westfield Ave, San Jose, CA",
    coordinates: [-121.941996, 37.304266],
    role: "delivery",
  },
  {
    id: "stop-11",
    code: "11",
    name: "Monroe Middle School",
    shortName: "Monroe",
    address: "1055 S Monroe St, San Jose, CA",
    coordinates: [-121.944348, 37.30767],
    role: "delivery",
  },
  {
    id: "stop-12",
    code: "12",
    name: "Frank M. Santana Park",
    shortName: "Santana Park",
    address: "Tisch Way, San Jose, CA",
    coordinates: [-121.944468, 37.317825],
    role: "delivery",
  },
] as const;

export const TWELVE_STOP_NO_GOOD_FIT_LEGS: readonly LegDefinition[] =
  buildLegsFromStops(TWELVE_STOP_NO_GOOD_FIT_STOPS);

export interface RoutePresetDefinition {
  id: PresetId;
  shortTitle: string;
  name: string;
  description: string;
  cacheFileName: string;
  exampleJsonFileName?: string;
  defaults: {
    slackMinutes: number;
    minStopMinutes: number;
  };
  showInHeaderPresets: boolean;
  stops: readonly FixedStop[];
  legs: readonly LegDefinition[];
}

export const ROUTE_PRESETS: Record<PresetId, RoutePresetDefinition> = {
  "campbell-4-deliveries": {
    id: "campbell-4-deliveries",
    shortTitle: "4-stop route",
    name: "4-Stop Benchmark (Campbell / West SJ)",
    description:
      "Original 4-delivery fixed school corridor across Winchester, Cypress, Monroe, and Payne.",
    cacheFileName: "route_cache_campbell.json",
    defaults: { slackMinutes: 15, minStopMinutes: 8 },
    showInHeaderPresets: true,
    stops: FIXED_STOPS,
    legs: FIXED_LEGS,
  },
  "campbell-10-deliveries": {
    id: "campbell-10-deliveries",
    shortTitle: "10-stop route",
    name: "10-Stop Public Landmark Loop (Campbell / West SJ)",
    description:
      "10-delivery counter-clockwise public landmark loop (schools, parks, libraries, community center) strictly inside the Campbell / West San Jose Overture 2026-11-18.0 coverage box.",
    cacheFileName: "route_cache_campbell_10.json",
    exampleJsonFileName: "campbell-10-delivery-route.json",
    defaults: { slackMinutes: 15, minStopMinutes: 8 },
    showInHeaderPresets: true,
    stops: TEN_STOP_FIXED_STOPS,
    legs: TEN_STOP_FIXED_LEGS,
  },
  "campbell-8-easy-choice": {
    id: "campbell-8-easy-choice",
    shortTitle: "8-Stop Easy Choice",
    name: "8-Stop Easy Choice (Campbell / West SJ)",
    description:
      "8-delivery public landmark loop where multiple breaks fit the 15-minute budget, showing how an on-corridor stop preserves noticeably more break time than an off-corridor option.",
    cacheFileName: "route_cache_campbell_8_easy.json",
    exampleJsonFileName: "campbell-8-stop-easy-choice.json",
    defaults: { slackMinutes: 15, minStopMinutes: 8 },
    showInHeaderPresets: false,
    stops: EIGHT_STOP_EASY_CHOICE_STOPS,
    legs: EIGHT_STOP_EASY_CHOICE_LEGS,
  },
  "campbell-10-now-or-later": {
    id: "campbell-10-now-or-later",
    shortTitle: "10-Stop Now or Later",
    name: "10-Stop Stop Now or Later (Campbell / West SJ)",
    description:
      "10-delivery route comparing an early-leg stop that looks close as-the-crow-flies across I-280/Stevens Creek against waiting for a later leg where driving overhead drops near zero.",
    cacheFileName: "route_cache_campbell_10_tradeoff.json",
    exampleJsonFileName: "campbell-10-stop-now-or-later.json",
    defaults: { slackMinutes: 12, minStopMinutes: 8 },
    showInHeaderPresets: false,
    stops: TEN_STOP_NOW_OR_LATER_STOPS,
    legs: TEN_STOP_NOW_OR_LATER_LEGS,
  },
  "campbell-12-no-good-fit": {
    id: "campbell-12-no-good-fit",
    shortTitle: "12-Stop No Good Fit",
    name: "12-Stop Tight Shift — No Good Fit (Campbell / West SJ)",
    description:
      "12-delivery residential school and park loop with 11 minutes of slack and a 10-minute minimum stop: every real Overture candidate adds >1 minute of driving, so none fit honestly.",
    cacheFileName: "route_cache_campbell_12_nofit.json",
    exampleJsonFileName: "campbell-12-stop-no-good-fit.json",
    defaults: { slackMinutes: 11, minStopMinutes: 10 },
    showInHeaderPresets: false,
    stops: TWELVE_STOP_NO_GOOD_FIT_STOPS,
    legs: TWELVE_STOP_NO_GOOD_FIT_LEGS,
  },
};

export function isValidPresetId(value: string | null | undefined): value is PresetId {
  return typeof value === "string" && Object.hasOwn(ROUTE_PRESETS, value);
}

export function getStopById(
  id: string,
  stops: readonly FixedStop[] = FIXED_STOPS
): FixedStop {
  const stop = stops.find((s) => s.id === id);
  if (!stop) {
    throw new Error(`Unknown fixed stop id: ${id}`);
  }
  return stop;
}
