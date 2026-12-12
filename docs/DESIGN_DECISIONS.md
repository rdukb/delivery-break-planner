# Design Decisions

Routebreak (*Delivery Break Planner*) is scoped around one operational decision for a courier or field technician: **finding a break stop that fits a fixed-order route without blowing the planned finish time.** The four choices below govern how dispatch edits and routing behave.

## 1. Replace changes the address, not the stop order

Replacing an interior delivery stop swaps only the destination at stop `k` (`Prev → Replacement → Next`) and recalculates its two adjacent road legs (`Leg k` and `Leg k+1`). All other deliveries keep their exact original sequence and stop numbers.

Drivers load vehicles and track packages by stop order, and dispatchers often have upstream constraints that are not encoded in a simple map tool. Silently running a traveling-salesman re-optimization after a single address change would break driver expectations and make before/after comparisons harder to trust. Keeping the order fixed isolates the exact cost of the address change.

## 2. Skip preserves the order of remaining deliveries

Skipping a canceled interior stop removes its two adjacent legs (`Prev → Stop k` and `Stop k → Next`) and bridges directly from `Prev → Next` with a single road route. Every remaining delivery keeps its original order and original stop number (for example, `5 → 7`, with Stop 6 explicitly marked skipped rather than renumbering Stop 7 to 6).

Preserving stop numbers avoids package-tracking mismatches mid-shift, and keeping the original cached legs in memory allows **Undo** to restore the skipped stop instantaneously with zero routing calls.

## 3. The finish target affects available break time

Every **Skip** or **Replace** is evaluated against the **original route’s planned finish target**, not a reset budget:

```text
route_delta_sec      = new_affected_legs_sec - original_affected_legs_sec
effective_slack_sec  = original_slack_sec - route_delta_sec
stop_time_left_sec   = effective_slack_sec - break_added_drive_sec
```

- **Skipping a stop** normally saves driving time (`route_delta_sec < 0`), increasing `effective_slack_sec` so a break that was previously **Tight** can flip to **Fits budget** without moving the break.
- **Replacing a stop** with a farther landmark adds driving time (`route_delta_sec > 0`), shrinking `effective_slack_sec` and immediately rechecking even an active break that sits on an unchanged leg.

This keeps the driver honest about finishing on time instead of masking schedule creep after a route edit. Note that **Fits budget** checks overall finish-target slack only; per-stop appointment windows are not modeled.

## 4. Refreshed routing does not mean live traffic

Built-in presets and bundled JSON imports use precomputed OSRM road routes stored in `data/` (`0` network routing calls). When a user applies **Skip** or **Replace**, Routebreak calls OSRM live for **only the affected legs** (1 call for a bridged skip, 2 calls for a replacement, plus 1 call if an active break sits on an edited leg) and rolls back atomically on failure without ever substituting straight-line distance.

Those refreshed requests reflect real road geometry for the edited stops, **not** live traffic, real-time congestion, or incident delays. All drive times remain OSRM road-network estimates, and venue details (restroom access, live daily hours, parking, and queue length) remain unconfirmed in Overture Places.
