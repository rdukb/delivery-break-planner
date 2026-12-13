import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CandidateInspector } from "@/components/CandidateInspector";
import { HeaderBar } from "@/components/HeaderBar";
import { RouteMap } from "@/components/RouteMap";
import { RoutePicker } from "@/components/RoutePicker";
import { OVERTURE_COVERAGE_BBOX, ROUTE_PRESETS } from "@/data/itinerary";
import { evaluateAllCandidates } from "@/lib/evaluator";
import { loadAllRouteCaches } from "@/lib/routeCache";
import {
  isWithinCoverageBounds,
  validateAndMatchImportedRoute,
} from "@/lib/routeImport";
import type { ExampleRouteJson } from "@/types/planner";

const EXAMPLES_DIR = path.resolve(process.cwd(), "public/examples");
const OVERTURE_GEOJSON_PATH = path.resolve(
  process.cwd(),
  "data/overture_places_campbell.geojson"
);

function loadOvertureIds(): Set<string> {
  const raw = JSON.parse(
    fs.readFileSync(OVERTURE_GEOJSON_PATH, "utf8")
  ) as { features: Array<{ properties: { id: string } }> };
  return new Set(raw.features.map((f) => f.properties.id));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Bundled sample route JSONs (8-stop, 10-stop, 12-stop)", () => {
  const cases = [
    {
      file: "campbell-8-stop-easy-choice.json",
      presetId: "campbell-8-easy-choice" as const,
      expectedStops: 8,
      expectedSlackMin: 15,
      expectedMinStopMin: 8,
    },
    {
      file: "campbell-10-stop-now-or-later.json",
      presetId: "campbell-10-now-or-later" as const,
      expectedStops: 10,
      expectedSlackMin: 12,
      expectedMinStopMin: 8,
    },
    {
      file: "campbell-12-stop-no-good-fit.json",
      presetId: "campbell-12-no-good-fit" as const,
      expectedStops: 12,
      expectedSlackMin: 11,
      expectedMinStopMin: 10,
    },
  ];

  it("offers the demo and three cached routes, using the 40-minute sample instead of the tour loop", () => {
    const html = renderToStaticMarkup(
      createElement(RoutePicker, {
        presets: loadAllRouteCaches(),
        lastChoice: null,
        onChoose: vi.fn(),
      })
    );
    const buttons = html.match(/<button\b.*?<\/button>/gs) ?? [];
    expect(html).toContain(
      "Choose a route and find a break that fits before you finish."
    );
    expect(buttons).toHaveLength(4);
    expect(buttons[0]).toContain("Guided Demo");
    expect(buttons[0]).toContain(
      "Follow the map and see how a route change can make room for a break."
    );
    for (const [index, stops, minutes] of [[1, 10, 40], [2, 8, 25], [3, 12, 32]]) {
      expect(buttons[index]).toContain(`${stops}-stop route`);
      expect(buttons[index]).toContain("Campbell / West San Jose");
      expect(buttons[index]).toContain(`${minutes} min drive`);
    }
  });

  it("keeps route selection and demo launch out of the planner header", () => {
    const cache = loadAllRouteCaches()["campbell-8-easy-choice"];
    const props = {
      overtureRelease: cache.metadata.overtureRelease,
      onOpenRoutePicker: vi.fn(),
      deliveryStopCount: cache.legs.length,
      baselineTotalDurationSec: cache.baselineTotalDurationSec,
      slackMin: 15,
      effectiveSlackSec: 900,
      onSlackMinChange: vi.fn(),
      minStopMin: 8,
      onMinStopMinChange: vi.fn(),
      activeDispatchEdit: null,
    };
    const header = renderToStaticMarkup(createElement(HeaderBar, props));
    expect(header).toContain("Back to routes");
    expect(header).toContain("Extra time budget");
    expect(header).toContain("Minimum break");
    expect(header).toContain("Data &amp; routing");
    expect(header).toContain("Help");
    expect(header).not.toMatch(/-stop route|guided demo|route files|type="file"/i);

    // In the tour the single exit lives in the spotlight's guide bar.
    const demo = renderToStaticMarkup(
      createElement(HeaderBar, { ...props, isDemoMode: true })
    );
    expect(demo).not.toMatch(/Back to routes|Back to Planner|guided demo/i);
  });

  it("shows the active break warning and Remove, with separate actions during preview", () => {
    const routeKey = "campbell-10-now-or-later";
    const cache = loadAllRouteCaches()[routeKey];
    const candidates = evaluateAllCandidates(
      cache.candidates,
      cache.baselineLegs,
      cache.legs,
      { slackBudgetSec: 720, minStopSec: 480, legFilter: 9, needFilter: "all" }
    );
    const shell = candidates.find((c) => c.place.name === "Shell")!;
    const addedBreak = {
      placeId: shell.place.id,
      placeName: shell.place.name,
      primaryCategory: shell.place.primaryCategory,
      legIndex: shell.selectedLeg.legIndex,
      addedDriveSec: shell.addedDriveSec,
      timeLeftSec: shell.timeLeftSec,
      fitStatus: shell.fitStatus,
      geometry: shell.selectedLeg.geometry,
    };
    const props = {
      routeKey,
      stops: cache.stops,
      baselineLegs: cache.baselineLegs,
      candidates,
      addedBreak,
      activeBreakLabel: "Shell on Leg 9",
      addedBreakCoordinates: shell.place.coordinates,
      minStopMin: 8,
      selectedCandidateId: null,
      onSelectCandidateFromMap: vi.fn(),
      previewActionsRef: { current: null },
      onCompareLegs: vi.fn(),
      onAddPreviewBreak: vi.fn(),
      onDismissPreview: vi.fn(),
      onRemoveAddedBreak: vi.fn(),
    };
    const active = renderToStaticMarkup(
      createElement(RouteMap, { ...props, previewBreak: null })
    );
    expect(active.match(/aria-label="Active break"/g)).toHaveLength(1);
    expect(active).toContain("Shell");
    expect(active).toContain("7 min 54 sec available (8 min minimum)");
    expect(active).toContain("Remove");

    const preview = renderToStaticMarkup(
      createElement(RouteMap, { ...props, previewBreak: addedBreak })
    );
    expect(preview).not.toContain('aria-label="Active break"');
    expect(preview).not.toContain("map-preview-add-break");
    const alternate = renderToStaticMarkup(
      createElement(RouteMap, {
        ...props,
        previewBreak: { ...addedBreak, placeId: "other", placeName: "Safeway" },
      })
    );
    expect(alternate).toContain("Replace break");
    expect(alternate).toContain("Current: Shell on Leg 9");
    expect(alternate).not.toContain("Add Break");
    expect(preview).toContain("Dismiss");
    expect(preview).toContain('aria-haspopup="dialog"');
    expect(alternate).toContain("Compare legs");
    expect(active).not.toContain("Compare legs");
    const ordinary = renderToStaticMarkup(
      createElement(RouteMap, { ...props, previewBreak: addedBreak, addedBreak: null, activeBreakLabel: null })
    );
    expect(ordinary).toContain("Add Break");
    expect(ordinary).toContain("Compare legs");
    expect(ordinary).not.toContain("<table");
    const guided = renderToStaticMarkup(
      createElement(RouteMap, { ...props, isDemoMode: true, previewBreak: addedBreak, addedBreak: null, activeBreakLabel: null })
    );
    expect(guided).toContain("Add Break");
    expect(guided).not.toContain("Compare legs");
  });

  it("keeps the selected leg and caveats in a separate named comparison dialog", () => {
    const cache = loadAllRouteCaches()["campbell-10-now-or-later"];
    const [candidate] = evaluateAllCandidates(
      cache.candidates, cache.baselineLegs, cache.legs,
      { slackBudgetSec: 720, minStopSec: 480, legFilter: 8, needFilter: "all" }
    );
    const dialog = renderToStaticMarkup(createElement(CandidateInspector, {
      candidate, activePreviewLegIndex: 8, minStopSec: 480,
      isAdded: false, activeBreakLabel: null,
      onSelectLegToPreview: vi.fn(), onAddBreakOnLeg: vi.fn(),
      onRemoveBreak: vi.fn(), onClose: vi.fn(),
    }));
    expect(dialog).toContain('<dialog aria-label="Compare legs for ');
    expect(dialog).toContain("Close comparison");
    expect(dialog).toContain("Unverified in Overture Places");
    expect(dialog.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(dialog.match(/aria-pressed=/g)).toHaveLength(10);
  });

  it("all 3 JSONs have valid schema, exact stop counts/ordering, coordinates inside Overture bounds, and import offline with 0 fetch calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const bundledCaches = loadAllRouteCaches();
    const realOvertureIds = loadOvertureIds();

    for (const tc of cases) {
      const filePath = path.join(EXAMPLES_DIR, tc.file);
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as ExampleRouteJson;

      expect(parsed.schemaVersion).toBe("1.0");
      expect(parsed.format).toBe("delivery-break-planner-example-route");
      expect(parsed.region).toBe("campbell-west-sj-overture-2026-11-18");
      expect(parsed.presetId).toBe(tc.presetId);
      expect(ROUTE_PRESETS[tc.presetId].defaults).toEqual(parsed.defaults);
      expect(parsed.defaults.slackMinutes).toBe(tc.expectedSlackMin);
      expect(parsed.defaults.minStopMinutes).toBe(tc.expectedMinStopMin);
      expect(
        isWithinCoverageBounds(parsed.start.coordinates, OVERTURE_COVERAGE_BBOX)
      ).toBe(true);

      expect(parsed.stops).toHaveLength(tc.expectedStops);
      parsed.stops.forEach((stop, index) => {
        expect(stop.order).toBe(index + 1);
        expect(
          isWithinCoverageBounds(stop.coordinates, OVERTURE_COVERAGE_BBOX)
        ).toBe(true);
      });

      const imported = validateAndMatchImportedRoute(raw, bundledCaches);
      expect(imported.ok).toBe(true);
      if (!imported.ok) continue;

      expect(imported.matchedPresetId).toBe(tc.presetId);
      expect(imported.statusMessage).toContain("0 OSRM calls");
      expect(imported.cache.stops).toHaveLength(tc.expectedStops + 1);
      expect(imported.cache.baselineLegs).toHaveLength(tc.expectedStops);
      expect(imported.cache.candidates.length).toBeGreaterThanOrEqual(15);

      // Every candidate must be a real Overture GERS ID from the verified extract
      for (const candidate of imported.cache.candidates) {
        expect(realOvertureIds.has(candidate.place.id)).toBe(true);
      }
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("8-stop easy choice: multiple breaks fit and the on-corridor stop leaves noticeably more time (>= 4 min) than another fitting stop", () => {
    const raw = fs.readFileSync(
      path.join(EXAMPLES_DIR, "campbell-8-stop-easy-choice.json"),
      "utf8"
    );
    const imported = validateAndMatchImportedRoute(raw, loadAllRouteCaches());
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const evaluated = evaluateAllCandidates(
      imported.cache.candidates,
      imported.cache.baselineLegs,
      imported.cache.legs,
      {
        slackBudgetSec: imported.route.defaults.slackMinutes * 60,
        minStopSec: imported.route.defaults.minStopMinutes * 60,
        needFilter: "coffee",
        legFilter: "all",
      }
    );

    const fitting = evaluated.filter((c) => c.fitStatus === "fits");
    expect(fitting.length).toBeGreaterThanOrEqual(2);

    const best = fitting[0];
    const slowestFitting = fitting[fitting.length - 1];
    expect(best.timeLeftSec).not.toBeNull();
    expect(slowestFitting.timeLeftSec).not.toBeNull();

    // Noticeably more time left at the better stop (>= 4 minutes difference)
    const timeAdvantageSec =
      (best.timeLeftSec as number) - (slowestFitting.timeLeftSec as number);
    expect(timeAdvantageSec).toBeGreaterThanOrEqual(240);
  });

  it("10-stop stop now or later: an early-leg stop that looks close adds more driving, so waiting for a later leg is meaningfully better", () => {
    const raw = fs.readFileSync(
      path.join(EXAMPLES_DIR, "campbell-10-stop-now-or-later.json"),
      "utf8"
    );
    const imported = validateAndMatchImportedRoute(raw, loadAllRouteCaches());
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const quickFood = evaluateAllCandidates(
      imported.cache.candidates,
      imported.cache.baselineLegs,
      imported.cache.legs,
      {
        slackBudgetSec: imported.route.defaults.slackMinutes * 60,
        minStopSec: imported.route.defaults.minStopMinutes * 60,
        needFilter: "quick_food",
        legFilter: "all",
      }
    );

    // Early Leg 1 option (Lori's Diner): close crow-flies (~393 m) but adds ~4.9 min driving -> Tight
    const earlyStop = quickFood.find(
      (c) => c.place.name === "Lori's Diner" && c.selectedLeg.legIndex === 1
    );
    // Later Leg 7 option (Manresa Bread): further down the route, ~0 min added driving -> Fits
    const laterStop = quickFood.find(
      (c) => c.place.name === "Manresa Bread" && c.selectedLeg.legIndex === 7
    );

    expect(earlyStop).toBeDefined();
    expect(laterStop).toBeDefined();
    if (!earlyStop || !laterStop) return;

    expect(earlyStop.selectedLeg.legIndex).toBeLessThan(
      laterStop.selectedLeg.legIndex
    );
    expect(earlyStop.fitStatus).toBe("tight");
    expect(laterStop.fitStatus).toBe("fits");
    expect(
      (earlyStop.addedDriveSec as number) - (laterStop.addedDriveSec as number)
    ).toBeGreaterThanOrEqual(240);

    // Also verify Lori's Diner sits close as-the-crow-flies to Leg 1 (< 450 m) despite adding ~5 min of driving
    const leg1EarlyCrowM =
      imported.cache.candidates.find((c) => c.place.name === "Lori's Diner")
        ?.legRoutes[1]?.straightLineToSegmentMeters ?? Infinity;
    expect(leg1EarlyCrowM).toBeLessThan(450);
  });

  it("12-stop no good fit: 0 displayed candidates fit the 11m slack / 10m minimum stop budget", () => {
    const raw = fs.readFileSync(
      path.join(EXAMPLES_DIR, "campbell-12-stop-no-good-fit.json"),
      "utf8"
    );
    const imported = validateAndMatchImportedRoute(raw, loadAllRouteCaches());
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const evaluated = evaluateAllCandidates(
      imported.cache.candidates,
      imported.cache.baselineLegs,
      imported.cache.legs,
      {
        slackBudgetSec: imported.route.defaults.slackMinutes * 60,
        minStopSec: imported.route.defaults.minStopMinutes * 60,
        needFilter: "all",
        legFilter: "all",
      }
    );

    expect(evaluated.length).toBeGreaterThanOrEqual(15);
    const fitting = evaluated.filter((c) => c.fitStatus === "fits");
    expect(fitting).toHaveLength(0);

    // Every single candidate must have less than 10 min (600s) left
    for (const c of evaluated) {
      expect(["tight", "over_budget"]).toContain(c.fitStatus);
      expect(c.timeLeftSec as number).toBeLessThan(600);
    }
  });
});
