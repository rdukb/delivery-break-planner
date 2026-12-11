"use client";

import React, { useEffect, useRef } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  RotateCcw,
  X,
} from "lucide-react";
import type {
  BaselineLegRoute,
  BreakInsertionSelection,
  FixedStop,
  LegDefinition,
  LegFilter,
} from "@/types/planner";
import {
  buildItineraryTimeline,
  formatAddedDrive,
  formatMinutes,
  getActiveBreakWarning,
} from "@/lib/evaluator";
import { formatBreakTimeLeftCompact } from "@/lib/timeFormatting";
import { formatSignedMinutes } from "@/lib/replaceDelivery";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";
import type { StopActivationSource } from "@/lib/stopSelection";
import type { SamplePromptState } from "@/lib/workspaceUi";

interface ItineraryStripProps {
  stops: readonly FixedStop[];
  legs: readonly LegDefinition[];
  baselineLegs: readonly BaselineLegRoute[];
  previewBreak: BreakInsertionSelection | null;
  addedBreak: BreakInsertionSelection | null;
  originalSlackMin: number;
  effectiveSlackSec: number;
  minStopMin: number;
  activeLegFilter: LegFilter;
  activeDispatchEdit: ActiveDispatchEdit | null;
  activeDispatchPanel?: "none" | "replace" | "skip";
  selectedStopIndex?: number | null;
  onSelectDeliveryStop?: (
    stopIndex: number,
    source?: StopActivationSource
  ) => void;
  stopRowButtonRefs?: React.MutableRefObject<
    Record<number, HTMLButtonElement | null>
  >;
  isCompact: boolean;
  onToggleCompact: () => void;
  isBreakdownExpanded: boolean;
  onToggleBreakdownExpanded: () => void;
  onOpenReplaceForStop?: (stopIndex?: number) => void;
  onOpenSkipForStop?: (stopIndex?: number) => void;
  onUndoDispatchEdit: (source?: StopActivationSource) => void;
  undoDispatchButtonRef?: React.MutableRefObject<HTMLButtonElement | null>;
  onSelectLegFilter: (leg: LegFilter) => void;
  onRemoveAddedBreak: () => void;
  onDismissPreview: () => void;
  samplePrompt?: SamplePromptState | null;
  isDemoMode?: boolean;
  onDismissSamplePrompt?: () => void;
  onExitDemoToPlanner?: () => void;
  onReplayDemo?: () => void;
  onApplySampleBudgetFallback?: () => void;
}

export function ItineraryStrip({
  stops,
  legs,
  baselineLegs,
  previewBreak,
  addedBreak,
  originalSlackMin,
  effectiveSlackSec,
  minStopMin,
  activeLegFilter,
  activeDispatchEdit,
  selectedStopIndex = null,
  onSelectDeliveryStop,
  stopRowButtonRefs,
  isCompact,
  onToggleCompact,
  isBreakdownExpanded,
  onToggleBreakdownExpanded,
  onUndoDispatchEdit,
  undoDispatchButtonRef,
  onSelectLegFilter,
  onRemoveAddedBreak,
  onDismissPreview,
  samplePrompt,
  isDemoMode = false,
  onDismissSamplePrompt,
  onExitDemoToPlanner,
  onReplayDemo,
  onApplySampleBudgetFallback,
}: ItineraryStripProps) {
  const activeBreakRowRef = useRef<HTMLLIElement | null>(null);

  const skippedStopId =
    activeDispatchEdit?.kind === "skip"
      ? activeDispatchEdit.skippedStopId
      : null;

  const activeDeliveryCount = stops.filter(
    (s) => s.role === "delivery" && s.id !== skippedStopId
  ).length;
  const totalDeliveryCount = stops.filter((s) => s.role === "delivery").length;

  const timeline = buildItineraryTimeline(
    stops,
    legs,
    baselineLegs,
    previewBreak,
    addedBreak,
    skippedStopId
  );

  const liveEditedLegs = new Set<number>(
    activeDispatchEdit?.kind === "replace"
      ? activeDispatchEdit.changedLegIndices
      : activeDispatchEdit?.kind === "skip"
        ? [activeDispatchEdit.bridgedLegIndex]
        : []
  );

  // Automatically scroll the modified leg into view when expanded and previewing/adding a break
  const highlightedKey = previewBreak
    ? `preview-${previewBreak.legIndex}-${previewBreak.placeId}`
    : addedBreak
      ? `added-${addedBreak.legIndex}-${addedBreak.placeId}`
      : null;

  useEffect(() => {
    if (!isCompact && highlightedKey && activeBreakRowRef.current) {
      activeBreakRowRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [isCompact, highlightedKey]);

  const effectiveSlackMins = Math.round(effectiveSlackSec / 60);
  const editDeltaSec =
    activeDispatchEdit?.kind === "replace"
      ? activeDispatchEdit.replacementDeltaSec
      : activeDispatchEdit?.kind === "skip"
        ? activeDispatchEdit.skipDeltaSec
        : 0;
  const signedDeltaShort = activeDispatchEdit
    ? formatSignedMinutes(editDeltaSec).replace(" min", "m")
    : "";

  const addedWarning = addedBreak
    ? getActiveBreakWarning(
        addedBreak.fitStatus,
        addedBreak.timeLeftSec,
        minStopMin * 60
      )
    : null;

  return (
    <section
      aria-label="Fixed-order delivery itinerary"
      className="shrink-0 border-b border-slate-200 bg-slate-50/70 px-3.5 py-2 space-y-1.5"
    >
      {/* Header Row: Title + Compact/Expanded toggle (Skip & Replace live on each delivery stop) */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 truncate">
            Fixed Itinerary
          </h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {activeLegFilter !== "all" && (
            <button
              type="button"
              onClick={() => onSelectLegFilter("all")}
              className="text-[10px] font-medium text-blue-700 hover:underline mr-0.5"
            >
              All legs
            </button>
          )}
          <button
            type="button"
            aria-expanded={!isCompact}
            onClick={onToggleCompact}
            className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            {isCompact ? (
              <>
                Expanded
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              </>
            ) : (
              <>
                Compact
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Single Compact Demo Hint / Completion Bar (no modal, no auto-expand, never shrinks map) */}
      {samplePrompt ? (
        <div
          role="status"
          data-testid="sample-guide-prompt"
          data-sample-phase={samplePrompt.phase}
          className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${
            samplePrompt.phase === "skip_fits"
              ? "border-emerald-300 bg-emerald-50 text-emerald-950"
              : samplePrompt.phase === "routing_failed"
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : samplePrompt.phase === "budget_fallback"
                  ? "border-slate-300 bg-white text-slate-800"
                  : "border-indigo-300 bg-indigo-50 text-indigo-950"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="font-medium">{samplePrompt.message}</p>

              <div className="flex flex-wrap items-center gap-1.5">
                {samplePrompt.phase === "prompt_skip" && (
                  <span className="text-[10px] font-semibold text-indigo-700">
                    ↑ Skip above
                  </span>
                )}

                {samplePrompt.phase === "skip_fits" && onExitDemoToPlanner && (
                  <button
                    type="button"
                    data-testid="demo-back-to-planner"
                    onClick={onExitDemoToPlanner}
                    className="rounded border border-emerald-600 bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800"
                  >
                    Back to planner
                  </button>
                )}

                {samplePrompt.phase !== "skip_fits" && onExitDemoToPlanner && (
                  <button
                    type="button"
                    data-testid="demo-back-to-planner"
                    onClick={onExitDemoToPlanner}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    Back to planner
                  </button>
                )}

                {(samplePrompt.phase === "skip_fits" ||
                  samplePrompt.phase === "routing_failed" ||
                  samplePrompt.phase === "budget_fallback") &&
                  onReplayDemo && (
                    <button
                      type="button"
                      data-testid="demo-replay"
                      onClick={onReplayDemo}
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Replay demo
                    </button>
                  )}

                {samplePrompt.phase === "routing_failed" &&
                  onApplySampleBudgetFallback && (
                    <>
                      <button
                        type="button"
                        data-testid="sample-budget-fallback-button"
                        onClick={onApplySampleBudgetFallback}
                        className="rounded border border-amber-400 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-950 hover:bg-amber-100"
                      >
                        Set {samplePrompt.fallbackSlackMin} min Overall Slack
                      </button>
                      <span className="text-[10px] font-medium text-amber-900">
                        (budget change, not a dispatch change)
                      </span>
                    </>
                  )}
              </div>
            </div>
            {onDismissSamplePrompt && (
              <button
                type="button"
                onClick={onDismissSamplePrompt}
                aria-label="Dismiss sample prompt"
                className="shrink-0 rounded p-0.5 opacity-70 hover:bg-black/5 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : isDemoMode && onExitDemoToPlanner ? (
        /* If user dismissed the hint while still in demo mode, keep Back to planner & Replay demo compactly accessible */
        <div
          data-testid="demo-exit-strip"
          className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[10px] text-slate-700"
        >
          <span className="font-semibold text-slate-600">
            30-second demo active
          </span>
          <div className="flex items-center gap-1.5">
            {onReplayDemo && (
              <button
                type="button"
                data-testid="demo-replay"
                onClick={onReplayDemo}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-800 hover:bg-slate-50"
              >
                Replay demo
              </button>
            )}
            <button
              type="button"
              data-testid="demo-back-to-planner"
              onClick={onExitDemoToPlanner}
              className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-semibold text-slate-800 hover:bg-slate-100"
            >
              Back to planner
            </button>
          </div>
        </div>
      ) : null}

      {/* Single-Line Finish-Target Slack Summary Bar (collapsed by default; ONLY Revert/Undo button) */}
      {activeDispatchEdit && (
        <div
          role="status"
          className={`rounded-md border px-2.5 py-1.5 text-[11px] ${
            effectiveSlackSec <= 0
              ? "border-rose-300 bg-rose-50 text-rose-950"
              : editDeltaSec < 0
                ? "border-emerald-300 bg-emerald-50/90 text-emerald-950"
                : "border-indigo-200 bg-indigo-50/90 text-indigo-950"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="tabular-nums font-semibold truncate">
              Finish target: {originalSlackMin}m slack →{" "}
              <strong>
                {effectiveSlackSec <= 0
                  ? "0m left"
                  : `${effectiveSlackMins}m left`}
              </strong>{" "}
              <span className="font-normal opacity-85">
                {activeDispatchEdit.kind === "replace"
                  ? `(${signedDeltaShort} drive on Leg ${activeDispatchEdit.changedLegIndices[0]} & ${activeDispatchEdit.changedLegIndices[1]})`
                  : `(${signedDeltaShort} drive; Stop ${activeDispatchEdit.skippedStop.code} skipped, ${activeDispatchEdit.prevStop.code}→${activeDispatchEdit.nextStop.code} live)`}
              </span>
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-expanded={isBreakdownExpanded}
                onClick={onToggleBreakdownExpanded}
                className="inline-flex items-center gap-0.5 rounded border border-slate-300/80 bg-white/85 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 hover:bg-white"
              >
                Details
                {isBreakdownExpanded ? (
                  <ChevronUp className="h-2.5 w-2.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
                )}
              </button>
              <button
                ref={undoDispatchButtonRef}
                type="button"
                data-testid="dispatch-undo-revert-button"
                onClick={(e) =>
                  onUndoDispatchEdit(e.detail === 0 ? "keyboard" : "pointer")
                }
                className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                {activeDispatchEdit.kind === "skip" ? "Undo" : "Revert"}
              </button>
            </div>
          </div>

          {isBreakdownExpanded && (
            <div className="mt-1.5 grid grid-cols-1 gap-0.5 border-t border-current/15 pt-1.5 text-[11px] tabular-nums">
              <div className="flex items-center justify-between">
                <span className="opacity-80">Original slack:</span>
                <span className="font-semibold">{originalSlackMin} min</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="opacity-80">
                  {activeDispatchEdit.kind === "replace"
                    ? `Replacement impact (Stop ${activeDispatchEdit.replacementStop.code}: ${activeDispatchEdit.originalStop.shortName} → ${activeDispatchEdit.replacementStop.shortName}):`
                    : `Skip impact (Stop ${activeDispatchEdit.skippedStop.code} skipped; ${activeDispatchEdit.prevStop.code}→${activeDispatchEdit.nextStop.code} bridged live):`}
                </span>
                <span className="font-semibold">
                  {formatSignedMinutes(editDeltaSec)} driving
                </span>
              </div>
              <div className="flex items-center justify-between font-bold">
                <span>Slack left for break:</span>
                <span>
                  {effectiveSlackSec <= 0
                    ? "0 min slack left vs. original finish target"
                    : `${effectiveSlackMins} min`}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Summary Strip vs Bounded Expanded Stop List */}
      {isCompact ? (
        <div className="space-y-1">
          <button
            type="button"
            onClick={onToggleCompact}
            aria-expanded={false}
            className="flex w-full flex-wrap items-center justify-between gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-slate-800 text-[9px] font-bold text-white">
                S
              </span>
              <span className="font-semibold text-slate-900">
                →{" "}
                {activeDispatchEdit?.kind === "skip"
                  ? `${activeDeliveryCount} of ${totalDeliveryCount} stops`
                  : `${totalDeliveryCount} stops`}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600">Fixed order</span>
              {activeDispatchEdit?.kind === "replace" && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-semibold text-indigo-800">
                    Stop {activeDispatchEdit.replacementStop.code} →{" "}
                    {activeDispatchEdit.replacementStop.shortName} (Leg{" "}
                    {activeDispatchEdit.changedLegIndices[0]} &amp;{" "}
                    {activeDispatchEdit.changedLegIndices[1]} live)
                  </span>
                </>
              )}
              {activeDispatchEdit?.kind === "skip" && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-semibold text-indigo-800">
                    Stop {activeDispatchEdit.skippedStop.code} skipped (
                    {activeDispatchEdit.prevStop.code}→
                    {activeDispatchEdit.nextStop.code} live)
                  </span>
                </>
              )}
            </div>
            <span className="shrink-0 text-[10px] font-medium text-slate-500">
              Select a pin or expand
            </span>
          </button>

          {/* Compact active or previewed break strip when collapsed */}
          {addedBreak && (
            <div
              className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1 text-[11px] ${
                addedBreak.fitStatus === "over_budget"
                  ? "border-rose-400 bg-rose-50 text-rose-950"
                  : addedBreak.fitStatus === "tight"
                    ? "border-amber-400 bg-amber-50 text-amber-950"
                    : "border-emerald-400 bg-emerald-50 text-emerald-950"
              }`}
            >
              <div className="min-w-0 truncate">
                <span className="font-bold uppercase tracking-wide mr-1.5">
                  {addedBreak.fitStatus === "over_budget"
                    ? "Added · Over"
                    : addedBreak.fitStatus === "tight"
                      ? "Added · Tight"
                      : "Added"}
                </span>
                <span className="font-semibold">{addedBreak.placeName}</span>
                <span className="opacity-80">
                  {" "}
                  (
                  {activeDispatchEdit?.kind === "skip" &&
                  addedBreak.legIndex === activeDispatchEdit.bridgedLegIndex
                    ? `Bridged ${activeDispatchEdit.prevStop.code}→${activeDispatchEdit.nextStop.code}`
                    : `Leg ${addedBreak.legIndex}`}{" "}
                  ·{" "}
                  {addedWarning
                    ? addedWarning
                    : `${formatAddedDrive(addedBreak.addedDriveSec)} drive · ${formatBreakTimeLeftCompact(addedBreak.timeLeftSec, minStopMin * 60)}`}
                  )
                </span>
              </div>
              <button
                type="button"
                onClick={onRemoveAddedBreak}
                aria-label={`Remove added break ${addedBreak.placeName}`}
                className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-900 hover:bg-rose-50 hover:text-rose-700"
              >
                <X className="h-2.5 w-2.5" aria-hidden="true" />
                Remove
              </button>
            </div>
          )}

          {previewBreak &&
            (!addedBreak ||
              addedBreak.placeId !== previewBreak.placeId ||
              addedBreak.legIndex !== previewBreak.legIndex) && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-amber-500 bg-amber-50/90 px-2.5 py-1 text-[11px] text-amber-950">
                <div className="min-w-0 truncate">
                  <span className="font-bold uppercase tracking-wide mr-1.5">
                    Preview
                  </span>
                  <span className="font-semibold">{previewBreak.placeName}</span>
                  <span className="opacity-80">
                    {" "}
                    (Leg {previewBreak.legIndex} ·{" "}
                    {formatAddedDrive(previewBreak.addedDriveSec)} drive ·{" "}
                    {formatBreakTimeLeftCompact(
                      previewBreak.timeLeftSec,
                      minStopMin * 60
                    )}
                    )
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onDismissPreview}
                  aria-label={`Dismiss preview of ${previewBreak.placeName}`}
                  className="rounded p-0.5 text-amber-800 hover:bg-amber-100"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}
        </div>
      ) : (
        <ol
          data-testid="itinerary-stop-list"
          className="rail-scroll max-h-[22vh] overflow-y-auto space-y-0.5 pr-1"
        >
          {timeline.map((item) => {
            if (item.kind === "skipped_stop") {
              const stopIdx = stops.findIndex((s) => s.id === item.stop.id);
              const isSelected = selectedStopIndex === stopIdx;
              return (
                <li key={`skipped-${item.stop.id}`}>
                  <button
                    ref={(node) => {
                      if (stopRowButtonRefs && stopIdx >= 0) {
                        stopRowButtonRefs.current[stopIdx] = node;
                      }
                    }}
                    type="button"
                    data-testid="itinerary-stop-row"
                    data-stop-index={stopIdx}
                    aria-expanded={isSelected}
                    aria-label={`Stop ${item.stop.code}: ${item.stop.name} (Skipped) — open stop actions`}
                    onClick={(e) =>
                      onSelectDeliveryStop?.(
                        stopIdx,
                        e.detail === 0 ? "keyboard" : "pointer"
                      )
                    }
                    className={`flex w-full items-center justify-between gap-2 rounded border px-1.5 py-0.5 text-left text-xs transition-colors ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-500/40"
                        : "border-dashed border-slate-300 bg-slate-100/80 text-slate-500 hover:bg-slate-200/70"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-slate-300 text-[10px] font-bold text-slate-600 line-through">
                        {item.stop.code}
                      </span>
                      <span className="font-medium line-through truncate">
                        {item.stop.shortName}
                      </span>
                      <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wide text-slate-700">
                        Skipped
                      </span>
                    </div>
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            }

            if (item.kind === "fixed_stop") {
              const isStart = item.stop.role === "start";
              const stopIdx = stops.findIndex((s) => s.id === item.stop.id);
              const isSelected = selectedStopIndex === stopIdx;
              const isReplacedStop =
                activeDispatchEdit?.kind === "replace" &&
                activeDispatchEdit.replacedStopIndex === stopIdx;

              return (
                <li key={`stop-${item.stop.id}`}>
                  <button
                    ref={(node) => {
                      if (stopRowButtonRefs && stopIdx >= 0) {
                        stopRowButtonRefs.current[stopIdx] = node;
                      }
                    }}
                    type="button"
                    data-testid="itinerary-stop-row"
                    data-stop-index={stopIdx}
                    aria-expanded={isSelected}
                    aria-label={
                      isStart
                        ? `Start: ${item.stop.name} — view stop details`
                        : `Stop ${item.stop.code}: ${item.stop.name}${isReplacedStop ? " (Replaced)" : ""} — open stop actions`
                    }
                    onClick={(e) =>
                      onSelectDeliveryStop?.(
                        stopIdx,
                        e.detail === 0 ? "keyboard" : "pointer"
                      )
                    }
                    className={`flex w-full items-center justify-between gap-2 text-left text-xs rounded px-1.5 py-0.5 transition-colors ${
                      isSelected
                        ? "bg-indigo-100/90 border border-indigo-500 ring-1 ring-indigo-500/35"
                        : isReplacedStop
                          ? "bg-indigo-100/80 border border-indigo-300 hover:bg-indigo-100"
                          : "border border-transparent hover:bg-slate-200/60"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                          isReplacedStop || isSelected
                            ? "bg-indigo-600 text-white"
                            : isStart
                              ? "bg-slate-800 text-white"
                              : "bg-blue-600 text-white"
                        }`}
                      >
                        {item.stop.code}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 truncate">
                            {item.stop.shortName}
                          </span>
                          {isReplacedStop && (
                            <span className="shrink-0 rounded bg-indigo-600 px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wide text-white">
                              Replaced · Live OSRM
                            </span>
                          )}
                        </div>
                        {isReplacedStop &&
                          activeDispatchEdit?.kind === "replace" && (
                            <div className="text-[10px] text-indigo-800 truncate">
                              Replaced{" "}
                              {activeDispatchEdit.originalStop.shortName} ·{" "}
                              {item.stop.address.replace(
                                /, (San Jose|Campbell), CA$/,
                                ""
                              )}
                            </div>
                          )}
                      </div>
                      {!isReplacedStop && (
                        <span className="text-[11px] text-slate-500 truncate hidden sm:inline">
                          {item.stop.address.replace(
                            /, (San Jose|Campbell), CA$/,
                            ""
                          )}
                        </span>
                      )}
                    </div>
                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isSelected ? "text-indigo-700" : "text-slate-400"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            }

            if (item.kind === "baseline_leg") {
              const isFiltered = activeLegFilter === item.leg.legIndex;
              const isLiveRecalculated = liveEditedLegs.has(item.leg.legIndex);
              const isBridged =
                activeDispatchEdit?.kind === "skip" &&
                activeDispatchEdit.bridgedLegIndex === item.leg.legIndex;

              return (
                <li
                  key={`leg-${item.leg.id}`}
                  className="flex items-center pl-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onSelectLegFilter(isFiltered ? "all" : item.leg.legIndex)
                    }
                    aria-pressed={isFiltered}
                    className={`group flex w-full items-center justify-between rounded px-2 py-0.5 text-[11px] transition-colors border-l-2 ${
                      isFiltered
                        ? "border-blue-600 bg-blue-50/90 text-blue-900 font-semibold"
                        : isLiveRecalculated
                          ? "border-indigo-500 bg-indigo-50/80 text-indigo-950 font-semibold hover:bg-indigo-100/80"
                          : "border-slate-300 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="truncate">
                        {isBridged
                          ? item.leg.label
                          : `Leg ${item.leg.legIndex}: ${item.leg.shortLabel}`}
                      </span>
                      {isLiveRecalculated && (
                        <span className="shrink-0 rounded bg-indigo-600 px-1 py-0.2 text-[9px] font-bold uppercase text-white">
                          Live
                        </span>
                      )}
                    </span>
                    <span className="ml-2 shrink-0 tabular-nums font-medium">
                      {formatMinutes(item.durationSec)}
                    </span>
                  </button>
                </li>
              );
            }

            // Break stop inserted between two fixed stops (preview or added)
            const isAdded = item.state === "added";
            const isPrimaryHighlighted =
              (item.state === "preview" && Boolean(previewBreak)) ||
              (item.state === "added" && !previewBreak);
            const itemWarning = isAdded
              ? getActiveBreakWarning(
                  item.selection.fitStatus,
                  item.selection.timeLeftSec,
                  minStopMin * 60
                )
              : null;
            const isAddedOver =
              isAdded && item.selection.fitStatus === "over_budget";
            const isAddedTight =
              isAdded && item.selection.fitStatus === "tight";

            const rowStyle = isAdded
              ? isAddedOver
                ? "border border-rose-500 bg-rose-50 text-rose-950 shadow-2xs"
                : isAddedTight
                  ? "border border-amber-500 bg-amber-50 text-amber-950 shadow-2xs"
                  : "border border-emerald-500 bg-emerald-50 text-emerald-950 shadow-2xs"
              : "border border-dashed border-amber-500 bg-amber-50/90 text-amber-950";

            const pillStyle = isAdded
              ? isAddedOver
                ? "bg-rose-600 text-white"
                : isAddedTight
                  ? "bg-amber-600 text-white"
                  : "bg-emerald-600 text-white"
              : "bg-amber-500 text-white";

            const pillLabel = isAdded
              ? isAddedOver
                ? "Added · Over"
                : isAddedTight
                  ? "Added · Tight"
                  : "Added"
              : "Preview";

            return (
              <li
                key={`break-${item.state}-${item.leg.legIndex}-${item.selection.placeId}`}
                ref={isPrimaryHighlighted ? activeBreakRowRef : undefined}
                className="pl-2"
              >
                <div
                  className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs ${rowStyle}`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={`mt-0.5 inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${pillStyle}`}
                    >
                      {pillLabel}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {item.selection.placeName}
                      </div>
                      <div className="text-[10px] opacity-80 tabular-nums">
                        {activeDispatchEdit?.kind === "skip" &&
                        item.leg.legIndex === activeDispatchEdit.bridgedLegIndex
                          ? `On Bridged ${activeDispatchEdit.prevStop.code}→${activeDispatchEdit.nextStop.code}`
                          : `On Leg ${item.leg.legIndex}`}{" "}
                        · {formatAddedDrive(item.selection.addedDriveSec)} drive
                        {!itemWarning &&
                          item.selection.timeLeftSec !== null &&
                          ` · ${formatBreakTimeLeftCompact(item.selection.timeLeftSec, minStopMin * 60)}`}
                      </div>
                      {itemWarning && (
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold">
                          <AlertTriangle
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{itemWarning}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  {isAdded ? (
                    <button
                      type="button"
                      onClick={onRemoveAddedBreak}
                      aria-label={`Remove added break ${item.selection.placeName}`}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-900 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onDismissPreview}
                      aria-label={`Dismiss preview of ${item.selection.placeName}`}
                      className="inline-flex shrink-0 items-center rounded p-1 text-amber-800 hover:bg-amber-100"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
