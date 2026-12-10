import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OVERTURE_COVERAGE_BBOX,
  TEN_STOP_FIXED_LEGS,
  TEN_STOP_FIXED_STOPS,
} from "@/data/itinerary";
import { buildItineraryTimeline, evaluateAllCandidates } from "@/lib/evaluator";
import { loadAllRouteCaches } from "@/lib/routeCache";
import {
  isWithinCoverageBounds,
  validateAndMatchImportedRoute,
} from "@/lib/routeImport";
import type {
  BreakInsertionSelection,
  ExampleRouteJson,
} from "@/types/planner";

const EXAMPLE_JSON_PATH = path.resolve(
  process.cwd(),
  "public/examples/campbell-10-delivery-route.json"
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("10-delivery example JSON & offline import", () => {
  it("contains 10 stops strictly inside the Campbell / West SJ Overture coverage box in exact 1..10 order", () => {
    const raw = fs.readFileSync(EXAMPLE_JSON_PATH, "utf8");
    const parsed = JSON.parse(raw) as ExampleRouteJson;

    expect(parsed.schemaVersion).toBe("1.0");
    expect(parsed.format).toBe("delivery-break-planner-example-route");
    expect(parsed.region).toBe("campbell-west-sj-overture-2026-11-18");
    expect(parsed.presetId).toBe("campbell-10-deliveries");
    expect(isWithinCoverageBounds(parsed.start.coordinates, OVERTURE_COVERAGE_BBOX)).toBe(true);

    expect(parsed.stops).toHaveLength(10);
    parsed.stops.forEach((stop, index) => {
      expect(stop.order).toBe(index + 1);
      expect(
        isWithinCoverageBounds(stop.coordinates, OVERTURE_COVERAGE_BBOX)
      ).toBe(true);
    });
  });

  it("imports public/examples/campbell-10-delivery-route.json offline with ZERO fetch/OSRM calls and matches the 10-stop preset identically", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const raw = fs.readFileSync(EXAMPLE_JSON_PATH, "utf8");
    const bundledCaches = loadAllRouteCaches();

    const result = validateAndMatchImportedRoute(raw, bundledCaches);

    // Must make zero network / OSRM calls
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.matchedPresetId).toBe("campbell-10-deliveries");
    expect(result.statusMessage).toContain("0 OSRM calls");

    const builtInPreset = bundledCaches["campbell-10-deliveries"];

    // Exact stop order identity
    expect(result.cache.stops.map((s) => s.id)).toEqual(
      builtInPreset.stops.map((s) => s.id)
    );
    expect(result.cache.stops.map((s) => s.coordinates)).toEqual(
      builtInPreset.stops.map((s) => s.coordinates)
    );

    // Exact baseline leg durations identity
    expect(result.cache.baselineLegs.map((l) => l.durationSec)).toEqual(
      builtInPreset.baselineLegs.map((l) => l.durationSec)
    );

    // Exact ranked break candidates identity
    const evalOpts = {
      slackBudgetSec: result.route.defaults.slackMinutes * 60,
      minStopSec: result.route.defaults.minStopMinutes * 60,
      needFilter: "all" as const,
      legFilter: "all" as const,
    };
    const importedRanked = evaluateAllCandidates(
      result.cache.candidates,
      result.cache.baselineLegs,
      result.cache.legs,
      evalOpts
    );
    const presetRanked = evaluateAllCandidates(
      builtInPreset.candidates,
      builtInPreset.baselineLegs,
      builtInPreset.legs,
      evalOpts
    );

    expect(importedRanked.map((c) => c.place.id)).toEqual(
      presetRanked.map((c) => c.place.id)
    );
    expect(importedRanked.map((c) => c.selectedLeg.legIndex)).toEqual(
      presetRanked.map((c) => c.selectedLeg.legIndex)
    );
    expect(importedRanked.map((c) => c.addedDriveSec)).toEqual(
      presetRanked.map((c) => c.addedDriveSec)
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("strictly rejects malformed JSON, wrong schema/format, out-of-region coordinates, and modified/uncached stop sequences without calling fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const bundledCaches = loadAllRouteCaches();
    const validObj = JSON.parse(
      fs.readFileSync(EXAMPLE_JSON_PATH, "utf8")
    ) as ExampleRouteJson;

    // 1. Malformed JSON
    const malformed = validateAndMatchImportedRoute(
      "{ not valid json",
      bundledCaches
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.code).toBe("malformed_json");
      expect(malformed.error).toMatch(/Invalid JSON syntax/i);
    }

    // 2. Wrong schemaVersion / format
    const wrongFormat = validateAndMatchImportedRoute(
      JSON.stringify({ ...validObj, format: "generic-geojson" }),
      bundledCaches
    );
    expect(wrongFormat.ok).toBe(false);
    if (!wrongFormat.ok) {
      expect(wrongFormat.code).toBe("invalid_schema");
      expect(wrongFormat.error).toMatch(/Unsupported route format/i);
    }

    const wrongVersion = validateAndMatchImportedRoute(
      JSON.stringify({ ...validObj, schemaVersion: "2.0" }),
      bundledCaches
    );
    expect(wrongVersion.ok).toBe(false);
    if (!wrongVersion.ok) {
      expect(wrongVersion.code).toBe("invalid_schema");
      expect(wrongVersion.error).toMatch(/Unsupported schemaVersion/i);
    }

    // 3. Out-of-region coordinates (e.g. San Francisco)
    const outOfRegionStops = validObj.stops.map((s, idx) =>
      idx === 2 ? { ...s, coordinates: [-122.4194, 37.7749] as [number, number] } : s
    );
    const outOfRegion = validateAndMatchImportedRoute(
      JSON.stringify({ ...validObj, stops: outOfRegionStops }),
      bundledCaches
    );
    expect(outOfRegion.ok).toBe(false);
    if (!outOfRegion.ok) {
      expect(outOfRegion.code).toBe("out_of_region");
      expect(outOfRegion.error).toMatch(/outside the Campbell \/ West San Jose/i);
    }

    // 4. Modified / reordered stop sequence inside bbox (even when presetId is spoofed!)
    const reorderedStops = [...validObj.stops];
    const tmp = reorderedStops[0];
    reorderedStops[0] = { ...reorderedStops[1], order: 1 };
    reorderedStops[1] = { ...tmp, order: 2 };
    const modifiedOrder = validateAndMatchImportedRoute(
      JSON.stringify({ ...validObj, stops: reorderedStops }),
      bundledCaches
    );
    expect(modifiedOrder.ok).toBe(false);
    if (!modifiedOrder.ok) {
      expect(modifiedOrder.code).toBe("uncached_route");
      expect(modifiedOrder.error).toMatch(/No live OSRM request was made/i);
    }

    // 5. Coordinate tweaked slightly inside bbox
    const tweakedStops = validObj.stops.map((s, idx) =>
      idx === 4
        ? {
            ...s,
            coordinates: [s.coordinates[0] + 0.002, s.coordinates[1]] as [
              number,
              number,
            ],
          }
        : s
    );
    const tweaked = validateAndMatchImportedRoute(
      JSON.stringify({ ...validObj, stops: tweakedStops }),
      bundledCaches
    );
    expect(tweaked.ok).toBe(false);
    if (!tweaked.ok) {
      expect(tweaked.code).toBe("uncached_route");
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("preserves exact 10-delivery stop order (S -> 1..10) across preview, add, and remove transitions", () => {
    const cache10 = loadAllRouteCaches()["campbell-10-deliveries"];
    const expectedStopIds = TEN_STOP_FIXED_STOPS.map((s) => s.id);

    const previewBreak: BreakInsertionSelection = {
      placeId: "place-preview",
      placeName: "Safeway",
      primaryCategory: "grocery_store",
      legIndex: 6,
      addedDriveSec: 120,
      timeLeftSec: 780,
      fitStatus: "fits",
      geometry: null,
    };

    const addedBreak: BreakInsertionSelection = {
      placeId: "place-added",
      placeName: "Philz Coffee",
      primaryCategory: "coffee_shop",
      legIndex: 8,
      addedDriveSec: 150,
      timeLeftSec: 750,
      fitStatus: "fits",
      geometry: null,
    };

    const previewTimeline = buildItineraryTimeline(
      TEN_STOP_FIXED_STOPS,
      TEN_STOP_FIXED_LEGS,
      cache10.baselineLegs,
      previewBreak,
      null
    );
    expect(
      previewTimeline
        .filter((i) => i.kind === "fixed_stop")
        .map((i) => i.stop.id)
    ).toEqual(expectedStopIds);

    const stop5Idx = previewTimeline.findIndex(
      (i) => i.kind === "fixed_stop" && i.stop.id === "stop-5"
    );
    const previewIdx = previewTimeline.findIndex(
      (i) => i.kind === "break_stop" && i.state === "preview"
    );
    const stop6Idx = previewTimeline.findIndex(
      (i) => i.kind === "fixed_stop" && i.stop.id === "stop-6"
    );
    expect(previewIdx).toBeGreaterThan(stop5Idx);
    expect(previewIdx).toBeLessThan(stop6Idx);

    const addedTimeline = buildItineraryTimeline(
      TEN_STOP_FIXED_STOPS,
      TEN_STOP_FIXED_LEGS,
      cache10.baselineLegs,
      null,
      addedBreak
    );
    expect(
      addedTimeline
        .filter((i) => i.kind === "fixed_stop")
        .map((i) => i.stop.id)
    ).toEqual(expectedStopIds);

    const afterRemoveTimeline = buildItineraryTimeline(
      TEN_STOP_FIXED_STOPS,
      TEN_STOP_FIXED_LEGS,
      cache10.baselineLegs,
      null,
      null
    );
    expect(
      afterRemoveTimeline
        .filter((i) => i.kind === "fixed_stop")
        .map((i) => i.stop.id)
    ).toEqual(expectedStopIds);
    expect(afterRemoveTimeline.some((i) => i.kind === "break_stop")).toBe(
      false
    );
  });
});
