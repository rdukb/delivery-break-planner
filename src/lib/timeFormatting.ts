import type { FitStatus } from "@/types/planner";

function formatMinSecLong(wholeSeconds: number): string {
  const safe = Math.max(0, Math.floor(wholeSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) {
    return `${secs} sec`;
  }
  if (secs === 0) {
    return `${mins} min`;
  }
  return `${mins} min ${secs} sec`;
}

function formatMinSecCompact(wholeSeconds: number): string {
  const safe = Math.max(0, Math.floor(wholeSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) {
    return `${secs}s`;
  }
  if (secs === 0) {
    return `${mins}m`;
  }
  return `${mins}m ${secs}s`;
}

/**
 * Returns true when whole-minute rounding would cross or obscure a decision boundary:
 * - Tight break within 60s of minStopSec, or whose Math.round would hit/exceed minStopMin
 * - Tight break below 60 seconds (e.g. 42s)
 */
export function needsExactSecondsForAvailable(
  availableSec: number,
  minStopSec: number
): boolean {
  if (!Number.isFinite(availableSec) || availableSec <= 0) {
    return false;
  }
  if (availableSec >= minStopSec) {
    return false;
  }
  const minStopMin = Math.round(minStopSec / 60);
  return (
    availableSec < 60 ||
    Math.round(availableSec / 60) >= minStopMin ||
    minStopSec - availableSec < 60
  );
}

/**
 * Formats the raw available time value (without trailing "left" or "for stop"),
 * strictly preventing rounding up across minStopSec or rounding small shortfalls to 0 min.
 *
 * Examples (minStopSec = 600 / 10m):
 *  - 577s  -> "9m 37s"
 *  - 599s  -> "9m 59s"
 *  - 42s   -> "42s"
 *  - 180s  -> "3 min"
 *  - 600s  -> "10 min"
 *  - -25s  -> "Over by 25s"
 *  - -180s -> "Over by 3 min"
 *  - 0s    -> "0s"
 */
export function formatBreakTimeLeftValue(
  availableSec: number | null,
  minStopSec: number
): string {
  if (availableSec === null || !Number.isFinite(availableSec)) {
    return "—";
  }

  if (availableSec <= 0) {
    const shortfall = Math.abs(availableSec);
    if (shortfall === 0) {
      return "0s";
    }
    if (shortfall < 60) {
      const secs = Math.max(1, Math.round(shortfall));
      return `Over by ${secs}s`;
    }
    const mins = Math.round(shortfall / 60);
    return `Over by ${mins} min`;
  }

  if (needsExactSecondsForAvailable(availableSec, minStopSec)) {
    // Round to nearest whole second, strictly clamped <= minStopSec - 1 so 599.8s never displays 10m 0s
    const boundedSec = Math.min(
      Math.max(1, Math.round(availableSec)),
      Math.max(1, Math.floor(minStopSec) - 1)
    );
    return formatMinSecCompact(boundedSec);
  }

  // Safe whole-minute display:
  // For Tight, floor/round is guaranteed < minStopMin; for Fits, round is guaranteed >= minStopMin.
  const roundedMins = Math.round(availableSec / 60);
  return `${roundedMins} min`;
}

/**
 * Compact pill/badge string for cards, map overlays, and itinerary chips.
 *
 * Examples (minStopSec = 600 / 10m):
 *  - 577s  -> "9m 37s left"
 *  - 42s   -> "42s left"
 *  - 180s  -> "3 min left"
 *  - 600s  -> "10 min left"
 *  - -25s  -> "Over by 25s"
 *  - -180s -> "Over by 3 min"
 *  - 0s    -> "0s left"
 */
export function formatBreakTimeLeftCompact(
  availableSec: number | null,
  minStopSec: number
): string {
  if (availableSec === null || !Number.isFinite(availableSec)) {
    return "Route unavailable";
  }
  const value = formatBreakTimeLeftValue(availableSec, minStopSec);
  if (availableSec < 0) {
    return value;
  }
  return `${value} left`;
}

/**
 * Compact table-cell string (e.g. Inspector cross-leg table).
 * Never rounds up across minStopSec or hides sub-minute shortfalls as 0m.
 */
export function formatBreakTimeLeftShortCell(
  availableSec: number | null,
  minStopSec: number
): string {
  if (availableSec === null || !Number.isFinite(availableSec)) {
    return "—";
  }
  if (availableSec <= 0) {
    const shortfall = Math.abs(availableSec);
    if (shortfall === 0) return "0s";
    if (shortfall < 60) {
      return `-${Math.max(1, Math.round(shortfall))}s`;
    }
    return `-${Math.round(shortfall / 60)}m`;
  }
  if (needsExactSecondsForAvailable(availableSec, minStopSec)) {
    const boundedSec = Math.min(
      Math.max(1, Math.round(availableSec)),
      Math.max(1, Math.floor(minStopSec) - 1)
    );
    return formatMinSecCompact(boundedSec);
  }
  return `${Math.round(availableSec / 60)}m`;
}

/**
 * Single shared constraint warning copy for Tight, Over Budget, and Route Unavailable breaks.
 * Returns null for Fits.
 *
 * Examples (minStopSec = 600 / 10m):
 *  - Tight, 577s  -> "9 min 37 sec available (10 min minimum)"
 *  - Tight, 599s  -> "9 min 59 sec available (10 min minimum)"
 *  - Tight, 42s   -> "42 sec available (10 min minimum)"
 *  - Tight, 180s  -> "3 min available (10 min minimum)"
 *  - Over, -25s   -> "Over budget by 25 sec (10 min minimum)"
 *  - Over, -180s  -> "Over budget by 3 min (10 min minimum)"
 *  - Over, 0s     -> "Over budget · 0 sec available (10 min minimum)"
 *  - Fits, 600s   -> null
 */
export function formatBreakConstraintWarning(
  fitStatus: FitStatus,
  availableSec: number | null,
  minStopSec: number
): string | null {
  const minStopMin = Math.round(minStopSec / 60);

  if (fitStatus === "fits") {
    return null;
  }

  if (fitStatus === "route_unavailable") {
    return "Driving route unavailable — unable to confirm stop time.";
  }

  if (fitStatus === "tight") {
    const safeSec = availableSec ?? 0;
    if (needsExactSecondsForAvailable(safeSec, minStopSec)) {
      const boundedSec = Math.min(
        Math.max(1, Math.round(safeSec)),
        Math.max(1, Math.floor(minStopSec) - 1)
      );
      return `${formatMinSecLong(boundedSec)} available (${minStopMin} min minimum)`;
    }
    const mins = Math.max(1, Math.round(safeSec / 60));
    return `${mins} min available (${minStopMin} min minimum)`;
  }

  // over_budget
  const shortfall = availableSec !== null ? Math.abs(availableSec) : 0;
  if (shortfall === 0) {
    return `Over budget · 0 sec available (${minStopMin} min minimum)`;
  }
  if (shortfall < 60) {
    const secs = Math.max(1, Math.round(shortfall));
    return `Over budget by ${secs} sec (${minStopMin} min minimum)`;
  }
  const mins = Math.round(shortfall / 60);
  return `Over budget by ${mins} min (${minStopMin} min minimum)`;
}
