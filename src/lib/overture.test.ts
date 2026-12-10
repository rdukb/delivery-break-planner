import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SAFEWAY_WINCHESTER_GERS_ID } from "@/data/itinerary";
import {
  extractSourceDatasets,
  parseOvertureGeoJson,
  safeParseJsonField,
  type RawOvertureFeatureCollection,
} from "@/lib/overture";

describe("Overture GeoJSON parsing", () => {
  it("handles both JSON-encoded strings and already-parsed arrays/objects", () => {
    expect(safeParseJsonField('["a","b"]', [])).toEqual(["a", "b"]);
    expect(safeParseJsonField(["a", "b"], [])).toEqual(["a", "b"]);
    expect(safeParseJsonField("{bad json", [])).toEqual([]);
    expect(safeParseJsonField(null, [])).toEqual([]);
  });

  it("parses real data/overture_places_campbell.geojson including Safeway Winchester", () => {
    const geojsonPath = path.resolve(
      process.cwd(),
      "data/overture_places_campbell.geojson"
    );
    const raw = JSON.parse(
      fs.readFileSync(geojsonPath, "utf8")
    ) as RawOvertureFeatureCollection;
    const places = parseOvertureGeoJson(raw);

    expect(places.length).toBeGreaterThan(200);

    const safeway = places.find((p) => p.id === SAFEWAY_WINCHESTER_GERS_ID);
    expect(safeway).toBeDefined();
    expect(safeway?.name).toBe("Safeway");
    expect(safeway?.addressFreeform).toBe("1305 S Winchester Blvd");
    expect(safeway?.primaryCategory).toBe("grocery_store");
    expect(safeway?.operatingStatus).toBe("open");
    expect(extractSourceDatasets(safeway?.sources ?? []).length).toBeGreaterThan(
      0
    );

    const unverifiedCount = places.filter(
      (p) => p.operatingStatus === "unverified"
    ).length;
    expect(unverifiedCount).toBeGreaterThan(10);
  });
});
