"use client";

import React, { useEffect } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  SkipForward,
  X,
} from "lucide-react";
import type { FixedStop, LegIndex } from "@/types/planner";
import { UNCACHED_REPLACEMENT_LANDMARKS } from "@/lib/replaceDelivery";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";
import {
  getStopActionEligibility,
  resolveStopKeyboardAction,
  type StopActionMode,
} from "@/lib/stopSelection";

interface StopActionCardProps {
  /** Base cached stops (used for Skip/Replace preview & eligibility) */
  baseStops: readonly FixedStop[];
  /** Effective displayed stops (reflects replaced stop label/address if replaced) */
  effectiveStops: readonly FixedStop[];
  selectedStopIndex: number;
  mode: StopActionMode;
  onModeChange: (mode: StopActionMode) => void;
  selectedLandmarkId: string;
  onSelectLandmarkId: (landmarkId: string) => void;
  activeBreakLegIndex: LegIndex | null;
  activeBreakName: string | null;
  activeDispatchEdit: ActiveDispatchEdit | null;
  currentEditSummary: string | null;
  isLoading: boolean;
  error: string | null;
  onApplySkip: () => void;
  onApplyReplace: () => void;
  onUndoDispatchEdit: () => void;
  onClose: (restoreFocus?: boolean) => void;
}

export function StopActionCard({
  baseStops,
  effectiveStops,
  selectedStopIndex,
  mode,
  onModeChange,
  selectedLandmarkId,
  onSelectLandmarkId,
  activeBreakLegIndex,
  activeBreakName,
  activeDispatchEdit,
  currentEditSummary,
  isLoading,
  error,
  onApplySkip,
  onApplyReplace,
  onUndoDispatchEdit,
  onClose,
}: StopActionCardProps) {
  const eligibility = getStopActionEligibility({
    stops: effectiveStops,
    stopIndex: selectedStopIndex,
    activeDispatchEdit,
  });

  // Allow Escape anywhere while the card is open to close cleanly and restore focus
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isLoading) return;
      if (resolveStopKeyboardAction(event.key, "card") === "close") {
        event.preventDefault();
        onClose(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isLoading, onClose]);

  if (!eligibility) return null;

  const {
    stop,
    status,
    canSkip,
    canReplace,
    canUndoSkip,
    canRevertReplace,
    ineligibleReason,
  } = eligibility;

  const prevBaseStop = baseStops[selectedStopIndex - 1];
  const nextBaseStop = baseStops[selectedStopIndex + 1];
  const legK = selectedStopIndex;
  const legKPlus1 = selectedStopIndex + 1;
  const breakOnAffectedLeg =
    activeBreakLegIndex !== null &&
    (activeBreakLegIndex === legK || activeBreakLegIndex === legKPlus1);

  const isEditingDifferentStop =
    currentEditSummary !== null &&
    !(
      (activeDispatchEdit?.kind === "skip" &&
        activeDispatchEdit.skippedStopIndex === selectedStopIndex) ||
      (activeDispatchEdit?.kind === "replace" &&
        activeDispatchEdit.replacedStopIndex === selectedStopIndex)
    );

  const badgeStyle =
    status === "start"
      ? "bg-slate-800 text-white"
      : status === "skipped"
        ? "bg-slate-300 text-slate-700 line-through"
        : status === "replaced"
          ? "bg-indigo-600 text-white"
          : "bg-blue-600 text-white";

  const statusPill =
    status === "start"
      ? {
          label: "Start",
          cls: "border-slate-300 bg-slate-100 text-slate-700",
        }
      : status === "skipped"
        ? {
            label: "Skipped",
            cls: "border-slate-300 bg-slate-200 text-slate-800",
          }
        : status === "replaced"
          ? {
              label: "Replaced · Live OSRM",
              cls: "border-indigo-300 bg-indigo-100 text-indigo-900",
            }
          : {
              label: `Stop ${stop.code}`,
              cls: "border-blue-200 bg-blue-50 text-blue-800",
            };

  return (
    <section
      aria-label={`Stop ${stop.code} actions: ${stop.name}`}
      data-testid="stop-action-card"
      data-stop-index={selectedStopIndex}
      data-stop-action-mode={mode}
      className={`flex max-h-[42vh] shrink flex-col overflow-hidden border-b-2 border-indigo-600 bg-indigo-50/40 ${
        mode === "overview" ? "min-h-0" : "min-h-[168px]"
      }`}
    >
      {/* Pinned Card Header */}
      <div className="shrink-0 flex items-start justify-between gap-2 border-b border-indigo-200/70 bg-indigo-50/90 px-3.5 py-2">
        <div className="flex items-start gap-2 min-w-0">
          <span
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${badgeStyle}`}
          >
            {stop.code}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-xs font-bold text-slate-900 truncate">
                {stop.name}
              </h3>
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wide ${statusPill.cls}`}
              >
                {statusPill.label}
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-600 truncate">
              <MapPin className="h-2.5 w-2.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="truncate">{stop.address}</span>
            </p>
            {status === "replaced" && activeDispatchEdit?.kind === "replace" && (
              <p className="mt-0.5 text-[10px] font-medium text-indigo-800 truncate">
                Original stop: {activeDispatchEdit.originalStop.name}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onClose(true)}
          disabled={isLoading}
          aria-label="Close stop action card"
          className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-indigo-100 hover:text-slate-900 disabled:opacity-40"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Middle Body */}
      <div
        data-testid="stop-action-scroll"
        className="rail-scroll flex-1 min-h-0 overflow-y-auto px-3.5 py-2 space-y-2"
      >
        {/* Overview Mode */}
        {mode === "overview" && (
          <>
            {ineligibleReason && (
              <div
                data-testid="stop-ineligible-note"
                className="flex items-start gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-700"
              >
                <Lock
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                  aria-hidden="true"
                />
                <span>{ineligibleReason}</span>
              </div>
            )}

            {canUndoSkip && activeDispatchEdit?.kind === "skip" && (
              <div className="rounded-md border border-indigo-200 bg-white px-2.5 py-2 text-[11px] text-slate-700 space-y-2">
                <p>
                  Stop {stop.code} is currently skipped (bridged{" "}
                  <strong className="font-semibold text-slate-900">
                    Stop {activeDispatchEdit.prevStop.code} → Stop{" "}
                    {activeDispatchEdit.nextStop.code}
                  </strong>{" "}
                  via live OSRM).
                </p>
                <button
                  type="button"
                  data-testid="stop-card-undo"
                  onClick={() => {
                    onUndoDispatchEdit();
                    onClose(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Undo Skip (0 OSRM calls)
                </button>
              </div>
            )}

            {canRevertReplace && activeDispatchEdit?.kind === "replace" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700">
                <span>
                  Replaced{" "}
                  <strong className="font-semibold text-slate-900">
                    {activeDispatchEdit.originalStop.shortName}
                  </strong>{" "}
                  (Leg {activeDispatchEdit.changedLegIndices[0]} &amp;{" "}
                  {activeDispatchEdit.changedLegIndices[1]} live).
                </span>
                <button
                  type="button"
                  data-testid="stop-card-revert"
                  onClick={() => {
                    onUndoDispatchEdit();
                    onClose(false);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Revert
                </button>
              </div>
            )}

            {isEditingDifferentStop && (canSkip || canReplace) && (
              <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950">
                Applying a new edit will replace your current edit (
                {currentEditSummary}).
              </p>
            )}

            {(canSkip || canReplace) && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="stop-card-skip-button"
                  disabled={!canSkip}
                  onClick={() => onModeChange("skip")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-40"
                >
                  <SkipForward className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Skip Stop {stop.code}
                </button>
                <button
                  type="button"
                  data-testid="stop-card-replace-button"
                  disabled={!canReplace}
                  onClick={() => onModeChange("replace")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-40"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Replace Stop {stop.code}
                </button>
              </div>
            )}
          </>
        )}

        {/* Skip Confirmation Mode */}
        {mode === "skip" && prevBaseStop && nextBaseStop && (
          <>
            {currentEditSummary && (
              <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950">
                Applying this will replace your current edit (
                {currentEditSummary}).
              </p>
            )}
            <div className="rounded-md border border-indigo-200 bg-white/95 px-2.5 py-2 text-[11px] leading-snug text-slate-700 space-y-1">
              <p className="font-semibold text-slate-900">
                Skip Stop {stop.code}: {baseStops[selectedStopIndex]?.name}
              </p>
              <p>
                <strong className="font-semibold text-indigo-900">
                  Live OSRM:
                </strong>{" "}
                bridges{" "}
                <strong className="font-semibold text-slate-900">
                  Stop {prevBaseStop.code} → Stop {nextBaseStop.code}
                </strong>{" "}
                ({prevBaseStop.shortName} → {nextBaseStop.shortName},{" "}
                {breakOnAffectedLeg ? "2 live calls" : "1 live call"}) and keeps
                original finish target
                {breakOnAffectedLeg && activeBreakName
                  ? `, atomically re-anchoring ${activeBreakName} onto ${prevBaseStop.code} → ${nextBaseStop.code}.`
                  : activeBreakName
                    ? `. ${activeBreakName} on unchanged Leg ${activeBreakLegIndex} will be rechecked offline against the updated slack.`
                    : "."}
              </p>
            </div>
          </>
        )}

        {/* Replace Confirmation Mode */}
        {mode === "replace" && prevBaseStop && nextBaseStop && (
          <>
            {currentEditSummary && (
              <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950">
                Applying this will replace your current edit (
                {currentEditSummary}).
              </p>
            )}
            <fieldset className="space-y-1.5" disabled={isLoading}>
              <legend className="text-[11px] font-semibold text-slate-700">
                Uncached public replacement landmark for Stop {stop.code}
              </legend>
              <div className="space-y-1">
                {UNCACHED_REPLACEMENT_LANDMARKS.map((landmark) => {
                  const checked = landmark.id === selectedLandmarkId;
                  return (
                    <label
                      key={landmark.id}
                      className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                        checked
                          ? "border-indigo-500 bg-white ring-1 ring-indigo-500/30"
                          : "border-slate-200 bg-white/80 hover:bg-white"
                      }`}
                    >
                      <input
                        type="radio"
                        name="replacement-landmark"
                        value={landmark.id}
                        checked={checked}
                        onChange={() => onSelectLandmarkId(landmark.id)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-semibold text-slate-900 truncate">
                            {landmark.name}
                          </span>
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-600">
                            Uncached
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500">
                          <MapPin
                            className="h-2.5 w-2.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">{landmark.address}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] font-medium text-indigo-700">
                          {landmark.note}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="rounded-md border border-indigo-200 bg-white/95 px-2.5 py-1.5 text-[11px] leading-snug text-slate-700">
              <strong className="font-semibold text-indigo-900">
                Live OSRM:
              </strong>{" "}
              recalculates only{" "}
              <strong className="font-semibold text-slate-900">
                Leg {legK}
              </strong>{" "}
              ({prevBaseStop.shortName} → Replacement) &amp;{" "}
              <strong className="font-semibold text-slate-900">
                Leg {legKPlus1}
              </strong>{" "}
              (Replacement → {nextBaseStop.shortName}), keeps the original
              finish target fixed
              {breakOnAffectedLeg && activeBreakName
                ? `, and atomically rechecks ${activeBreakName} on Leg ${activeBreakLegIndex}.`
                : activeBreakName
                  ? `. ${activeBreakName} on unchanged Leg ${activeBreakLegIndex} will be rechecked offline against the updated slack.`
                  : "."}
            </div>
          </>
        )}
      </div>

      {/* Pinned Footer for Skip / Replace Confirmation + Atomic Failure Alert */}
      {(mode === "skip" || mode === "replace") && (
        <div
          data-testid="stop-action-footer"
          className="shrink-0 border-t border-indigo-200 bg-white px-3.5 py-2 space-y-2"
        >
          {error && (
            <div
              role="alert"
              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] leading-snug text-rose-950 space-y-1.5"
            >
              <div className="flex items-start gap-1.5">
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
              <div className="flex items-center gap-2 pl-5">
                <button
                  type="button"
                  onClick={mode === "skip" ? onApplySkip : onApplyReplace}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1 rounded bg-rose-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-40"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => onClose(true)}
                  disabled={isLoading}
                  className="rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-900 hover:bg-rose-100"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onModeChange("overview")}
              disabled={isLoading}
              aria-label="Back to stop overview"
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              onClick={mode === "skip" ? onApplySkip : onApplyReplace}
              disabled={isLoading}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  {mode === "skip"
                    ? `Bridging ${prevBaseStop?.code} → ${nextBaseStop?.code}…`
                    : `Routing Leg ${legK} & Leg ${legKPlus1}…`}
                </>
              ) : mode === "skip" ? (
                <>
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply Skip (Live)
                </>
              ) : (
                <>
                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply Replacement (Live)
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onClose(true)}
              disabled={isLoading}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
