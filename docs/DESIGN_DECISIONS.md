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

## 4. Delivery changes require exact cached road routes

Routebreak uses precomputed OSRM driving times and road geometry. A skip needs the direct route from the previous stop to the next. A replacement needs both legs through the new stop. If an added or previewed break lies on an affected leg, the planner also needs the route through that break in the correct direction. An old detour through different endpoints cannot be reused.

The planner checks the selected edit before enabling **Apply**. If a route is missing, it explains the limitation and leaves the plan unchanged. The driver can cancel or choose a different edit. Routebreak never requests a public route or substitutes a straight-line estimate. The basemap still uses online tiles, and the cached estimates exclude traffic and incidents. Restroom access, hours, parking and queue lengths remain unverified.

On the 10-stop planner route, skipping Stop 9 with a Shell break on Leg 9 requires both the direct route from Stop 8 to Stop 10 and the detour between those stops via Shell. The difference between their cached driving times gives the new detour cost.

In the Guided Demo, Skip affects Legs 6 and 7 and Replace affects Legs 5 and 6. The Safeway detour on Leg 9 stays the same. The change in driving time adjusts the available break time through the finish-target calculation above.

## AI assistance

Rajesh made the product decisions and owns testing and release approval.

- **ChatGPT Dot** helped brainstorm ideas, narrow the scope, prioritize usability issues and verify the release.
- **Gemini** refined prompts for implementation and testing.
- **Antigravity** implemented the initial interface and helped refine it and fix bugs.
- **Codex (Astra)** built the route picker, added cached routes for a limited set of delivery changes, and updated regression tests and documentation.

**ChatGPT, Gemini and Claude** also gave feedback on an earlier README. Those reviews covered the document only and did not validate the final app. Claude also proposed early interface changes.
