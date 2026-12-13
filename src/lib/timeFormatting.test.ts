import { describe, expect, it } from "vitest";
import { classifyFitStatus, formatAddedDrive } from "@/lib/evaluator";
import {
  belowMinimumLabel,
  formatBreakConstraintWarning,
  formatBreakTimeLeftCompact,
  formatBreakTimeLeftShortCell,
  formatBreakTimeLeftValue,
} from "@/lib/timeFormatting";

describe("Boundary-safe break duration formatting", () => {
  it("shows the 8-stop Shell allowance on Leg 3 to the nearest second", () => {
    const available = 15 * 60 - (284.9 - 255.6);
    expect(formatAddedDrive(284.9 - 255.6)).toBe("+29s");
    expect(formatAddedDrive(143.1)).toBe("+2m 23s");
    expect(classifyFitStatus(true, available, 480)).toBe("fits");
    expect(formatBreakTimeLeftValue(available, 480)).toBe("14m 31s");
    expect(formatBreakTimeLeftCompact(available, 480)).toBe("14m 31s left");
    expect(formatBreakTimeLeftShortCell(available, 480)).toBe("14m 31s");
    expect(formatBreakTimeLeftValue(899.9, 480)).toBe("14m 59s");
  });

  it("distinguishes a near miss from a short break without changing classification", () => {
    expect(belowMinimumLabel(540, 600)).toBe("Tight");
    expect(belowMinimumLabel(539, 600)).toBe("Too short");
    expect(belowMinimumLabel(51.3, 600)).toBe("Too short");
    expect(formatBreakConstraintWarning("tight", 51.3, 600)).toBe(
      "51 sec available (10 min minimum) · 9 min 9 sec short"
    );
  });

  it("keeps the same seconds on a Too short card and its warning", () => {
    expect(formatBreakTimeLeftValue(245, 600)).toBe("4m 5s");
    expect(formatBreakConstraintWarning("tight", 245, 600)).toBe(
      "4 min 5 sec available (10 min minimum) · 5 min 55 sec short"
    );
  });

  it("formats 577s (9m 37s) against 10m (600s) minimum without rounding up to 10 min", () => {
    const status = classifyFitStatus(true, 577, 600);
    expect(status).toBe("tight");
    expect(formatBreakConstraintWarning(status, 577, 600)).toBe(
      "9 min 37 sec available (10 min minimum) · 23 sec short"
    );
    expect(formatBreakTimeLeftCompact(577, 600)).toBe("9m 37s left");
    expect(formatBreakTimeLeftValue(577, 600)).toBe("9m 37s");
    expect(formatBreakTimeLeftShortCell(577, 600)).toBe("9m 37s");
    expect(formatBreakTimeLeftCompact(577, 600)).not.toMatch(/10\s*m/);
  });

  it("formats 599s (and fractional 599.8s) against 600s as 9 min 59 sec", () => {
    expect(classifyFitStatus(true, 599, 600)).toBe("tight");
    expect(formatBreakConstraintWarning("tight", 599, 600)).toBe(
      "9 min 59 sec available (10 min minimum) · 1 sec short"
    );
    expect(formatBreakTimeLeftCompact(599, 600)).toBe("9m 59s left");

    // Fractional sub-second below cutoff must still never round up to 10m 0s
    expect(classifyFitStatus(true, 599.8, 600)).toBe("tight");
    expect(formatBreakConstraintWarning("tight", 599.8, 600)).toBe(
      "9 min 59 sec available (10 min minimum) · 1 sec short"
    );
    expect(formatBreakTimeLeftCompact(599.8, 600)).toBe("9m 59s left");
  });

  it("formats sub-minute tight availability (42s) in exact seconds", () => {
    expect(classifyFitStatus(true, 42, 600)).toBe("tight");
    expect(formatBreakConstraintWarning("tight", 42, 600)).toBe(
      "42 sec available (10 min minimum) · 9 min 18 sec short"
    );
    expect(formatBreakTimeLeftCompact(42, 600)).toBe("42s left");
    expect(formatBreakTimeLeftShortCell(42, 600)).toBe("42s");
  });

  it("keeps whole-minute copy concise when cleanly below the cutoff (180s vs 600s)", () => {
    expect(classifyFitStatus(true, 180, 600)).toBe("tight");
    expect(formatBreakConstraintWarning("tight", 180, 600)).toBe(
      "3 min available (10 min minimum) · 7 min short"
    );
    expect(formatBreakTimeLeftCompact(180, 600)).toBe("3 min left");
  });

  it("classifies 600s (10m 0s) against 600s as Fits with no Tight warning", () => {
    const status = classifyFitStatus(true, 600, 600);
    expect(status).toBe("fits");
    expect(formatBreakConstraintWarning(status, 600, 600)).toBeNull();
    expect(formatBreakTimeLeftCompact(600, 600)).toBe("10 min left");
    expect(formatBreakTimeLeftShortCell(600, 600)).toBe("10m");
  });

  it("keeps the exact overrun consistent across summaries and comparison rows", () => {
    expect(formatBreakConstraintWarning("over_budget", -91, 600)).toBe(
      "Over budget by 1 min 31 sec (10 min minimum)"
    );
    expect(formatBreakTimeLeftCompact(-91, 600)).toBe("Over by 1m 31s");
    expect(formatBreakTimeLeftShortCell(-91, 600)).toBe("-1m 31s");
  });

  it("formats small negative Over Budget shortfalls (-25s) in exact seconds instead of 0 min", () => {
    const status = classifyFitStatus(true, -25, 600);
    expect(status).toBe("over_budget");
    expect(formatBreakConstraintWarning(status, -25, 600)).toBe(
      "Over budget by 25 sec (10 min minimum)"
    );
    expect(formatBreakTimeLeftCompact(-25, 600)).toBe("Over by 25s");
    expect(formatBreakTimeLeftShortCell(-25, 600)).toBe("-25s");
  });

  it("enforces the boundary invariant: no Tight break (0 < availableSec < minStopSec) ever displays >= minStopMin", () => {
    for (const minStopMin of [5, 8, 10, 12, 15]) {
      const minStopSec = minStopMin * 60;
      const samples = [
        0.5,
        1,
        29,
        30,
        59,
        59.9,
        60,
        minStopSec - 61,
        minStopSec - 60,
        minStopSec - 59,
        minStopSec - 30,
        minStopSec - 23,
        minStopSec - 1,
        minStopSec - 0.1,
      ];

      for (const availableSec of samples) {
        const status = classifyFitStatus(true, availableSec, minStopSec);
        expect(status).toBe("tight");

        const warning = formatBreakConstraintWarning(
          status,
          availableSec,
          minStopSec
        )!;
        const compact = formatBreakTimeLeftCompact(availableSec, minStopSec);
        const value = formatBreakTimeLeftValue(availableSec, minStopSec);

        // Extract the leading minute count if minutes are displayed in the available-time part
        const availablePart = warning.split(" available")[0];
        const minMatchWarning = availablePart.match(/^(\d+)\s*min/);
        if (minMatchWarning) {
          expect(Number(minMatchWarning[1])).toBeLessThan(minStopMin);
        }

        const minMatchCompact = compact.match(/^(\d+)\s*(?:m|min)/);
        if (minMatchCompact) {
          expect(Number(minMatchCompact[1])).toBeLessThan(minStopMin);
        }

        const minMatchValue = value.match(/^(\d+)\s*(?:m|min)/);
        if (minMatchValue) {
          expect(Number(minMatchValue[1])).toBeLessThan(minStopMin);
        }
      }
    }
  });
});
