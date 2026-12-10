"use client";

import React from "react";
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  SkipForward,
  X,
} from "lucide-react";
import type { FixedStop, LegIndex } from "@/types/planner";
import { getInteriorDeliveryStops } from "@/lib/replaceDelivery";

interface SkipDeliveryPanelProps {
  stops: readonly FixedStop[];
  selectedStopIndex: number;
  onSelectStopIndex: (stopIndex: number) => void;
  activeBreakLegIndex: LegIndex | null;
  activeBreakName: string | null;
  currentEditSummary?: string | null;
  isLoading: boolean;
  error: string | null;
  onApply: () => void;
  onRetry: () => void;
  onClose: () => void;
}

export function SkipDeliveryPanel({
  stops,
  selectedStopIndex,
  onSelectStopIndex,
  activeBreakLegIndex,
  activeBreakName,
  currentEditSummary,
  isLoading,
  error,
  onApply,
  onRetry,
  onClose,
}: SkipDeliveryPanelProps) {
  const interiorStops = getInteriorDeliveryStops(stops);
  const prevStop = stops[selectedStopIndex - 1];
  const targetStop = stops[selectedStopIndex];
  const nextStop = stops[selectedStopIndex + 1];

  const legK = selectedStopIndex;
  const legKPlus1 = selectedStopIndex + 1;

  const breakOnRemovedLeg =
    activeBreakLegIndex !== null &&
    (activeBreakLegIndex === legK || activeBreakLegIndex === legKPlus1);

  return (
    <section
      aria-label="Skip interior delivery stop via live OSRM"
      className="shrink-0 rail-scroll max-h-[38vh] overflow-y-auto border-b-2 border-indigo-600 bg-indigo-50/40 px-3.5 py-2.5 space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SkipForward
            className="h-3.5 w-3.5 text-indigo-600 shrink-0"
            aria-hidden="true"
          />
          <h3 className="text-xs font-bold text-slate-900">
            Skip Delivery Stop
          </h3>
          <span className="rounded-full border border-indigo-200 bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
            Live OSRM
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isLoading}
          aria-label="Close skip delivery panel"
          className="rounded p-0.5 text-slate-500 hover:bg-indigo-100 hover:text-slate-900 disabled:opacity-40"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Note when another dispatch edit is currently active */}
      {currentEditSummary && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950">
          Applying this will replace your current edit ({currentEditSummary}).
        </p>
      )}

      {/* Interior Stop Selector */}
      <div className="space-y-1">
        <label
          htmlFor="skip-stop-select"
          className="block text-[11px] font-semibold text-slate-700"
        >
          Cancelled interior stop to skip (keeps all other stop numbers &amp;
          order locked)
        </label>
        <select
          id="skip-stop-select"
          value={selectedStopIndex}
          disabled={isLoading}
          onChange={(e) => onSelectStopIndex(Number(e.target.value))}
          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
        >
          {interiorStops.map(({ stop, stopIndex }) => {
            const p = stops[stopIndex - 1];
            const n = stops[stopIndex + 1];
            return (
              <option key={stop.id} value={stopIndex}>
                Stop {stop.code}: {stop.name} (bridge {p.code} → {n.code})
              </option>
            );
          })}
        </select>
      </div>

      {/* Clear Scope Summary Before Applying */}
      {prevStop && targetStop && nextStop && (
        <div className="rounded-md border border-indigo-200 bg-white/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-700">
          <strong className="font-semibold text-indigo-900">
            Live OSRM:
          </strong>{" "}
          bridges{" "}
          <strong className="font-semibold text-slate-900">
            Stop {prevStop.code} → Stop {nextStop.code}
          </strong>{" "}
          ({prevStop.shortName} → {nextStop.shortName},{" "}
          {breakOnRemovedLeg ? "2 live calls" : "1 live call"}) and keeps
          original finish target
          {breakOnRemovedLeg && activeBreakName
            ? `, atomically re-anchoring ${activeBreakName} onto ${prevStop.code} → ${nextStop.code}.`
            : activeBreakName
              ? `. ${activeBreakName} on unchanged Leg ${activeBreakLegIndex} will be rechecked offline against the updated slack.`
              : "."}
        </div>
      )}

      {/* Atomic Failure Alert */}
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
              onClick={onRetry}
              disabled={isLoading}
              className="inline-flex items-center gap-1 rounded bg-rose-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-900 hover:bg-rose-100"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onApply}
          disabled={isLoading}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {isLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Bridging {prevStop?.code} → {nextStop?.code}…
            </>
          ) : (
            <>
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              Apply Skip (Live)
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={isLoading}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
