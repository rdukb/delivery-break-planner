"use client";

import React, { useEffect, useRef } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Loader2,
  MapPin,
  RefreshCw,
  X,
} from "lucide-react";
import type { FixedStop, LegIndex } from "@/types/planner";
import {
  UNCACHED_REPLACEMENT_LANDMARKS,
  getInteriorDeliveryStops,
} from "@/lib/replaceDelivery";
import type { StopActivationSource } from "@/lib/stopSelection";

interface ReplaceDeliveryPanelProps {
  stops: readonly FixedStop[];
  selectedStopIndex: number;
  onSelectStopIndex: (stopIndex: number) => void;
  selectedLandmarkId: string;
  onSelectLandmarkId: (landmarkId: string) => void;
  activeBreakLegIndex: LegIndex | null;
  activeBreakName: string | null;
  currentEditSummary?: string | null;
  isLoading: boolean;
  error: string | null;
  focusRequestId?: number;
  errorFocusRequestId?: number;
  demoHighlightLandmarkId?: string | null;
  demoHighlightApply?: boolean;
  onApply: (source?: StopActivationSource) => void;
  onRetry: (source?: StopActivationSource) => void;
  onClose: (source?: StopActivationSource) => void;
}

export function ReplaceDeliveryPanel({
  stops,
  selectedStopIndex,
  onSelectStopIndex,
  selectedLandmarkId,
  onSelectLandmarkId,
  activeBreakLegIndex,
  activeBreakName,
  currentEditSummary,
  isLoading,
  error,
  focusRequestId = 0,
  errorFocusRequestId = 0,
  demoHighlightLandmarkId = null,
  demoHighlightApply = false,
  onApply,
  onRetry,
  onClose,
}: ReplaceDeliveryPanelProps) {
  const landmarkFieldsetRef = useRef<HTMLFieldSetElement | null>(null);
  const demoLandmarkLabelRef = useRef<HTMLLabelElement | null>(null);
  const retryButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastHandledFocusIdRef = useRef<number>(0);
  const lastHandledErrorFocusIdRef = useRef<number>(0);

  // Bring the guided-demo target landmark comfortably into view inside the scrollable panel
  useEffect(() => {
    if (demoHighlightLandmarkId && demoLandmarkLabelRef.current) {
      demoLandmarkLabelRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [demoHighlightLandmarkId]);

  // Move focus into the replacement landmark radio group when opened via keyboard
  useEffect(() => {
    if (
      focusRequestId === 0 ||
      lastHandledFocusIdRef.current === focusRequestId
    ) {
      return;
    }
    const fieldset = landmarkFieldsetRef.current;
    if (!fieldset) return;
    const target =
      fieldset.querySelector<HTMLInputElement>('input[type="radio"]:checked') ??
      fieldset.querySelector<HTMLInputElement>('input[type="radio"]');
    lastHandledFocusIdRef.current = focusRequestId;
    if (target) {
      target.scrollIntoView({ block: "nearest" });
      target.focus({ preventScroll: true });
    }
  }, [focusRequestId]);

  // If keyboard Apply fails, focus Retry inside the error alert rather than dropping to body
  useEffect(() => {
    if (
      !error ||
      errorFocusRequestId === 0 ||
      lastHandledErrorFocusIdRef.current === errorFocusRequestId
    ) {
      return;
    }
    lastHandledErrorFocusIdRef.current = errorFocusRequestId;
    retryButtonRef.current?.focus();
  }, [error, errorFocusRequestId]);
  const interiorStops = getInteriorDeliveryStops(stops);
  const prevStop = stops[selectedStopIndex - 1];
  const targetStop = stops[selectedStopIndex];
  const nextStop = stops[selectedStopIndex + 1];

  const legK = selectedStopIndex;
  const legKPlus1 = selectedStopIndex + 1;

  const breakOnChangedLeg =
    activeBreakLegIndex !== null &&
    (activeBreakLegIndex === legK || activeBreakLegIndex === legKPlus1);

  return (
    <section
      aria-label="Replace interior delivery stop via live OSRM"
      data-testid="replace-delivery-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !isLoading) {
          e.preventDefault();
          onClose("keyboard");
        }
      }}
      className="flex min-h-[168px] max-h-[40vh] shrink flex-col overflow-hidden border-b-2 border-indigo-600 bg-indigo-50/40"
    >
      {/* Pinned Panel Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-indigo-200/70 bg-indigo-50/90 px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <ArrowRightLeft
            className="h-3.5 w-3.5 text-indigo-600 shrink-0"
            aria-hidden="true"
          />
          <h3 className="text-xs font-bold text-slate-900">
            Replace Delivery Stop
          </h3>
          <span className="rounded-full border border-indigo-200 bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
            Live OSRM
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => onClose(e.detail === 0 ? "keyboard" : "pointer")}
          disabled={isLoading}
          aria-label="Close replace delivery panel"
          className="rounded p-0.5 text-slate-500 hover:bg-indigo-100 hover:text-slate-900 disabled:opacity-40"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Middle Body: Stop Selector, Replacement Landmarks & Scope Summary */}
      <div
        data-testid="replace-delivery-scroll"
        className="rail-scroll flex-1 min-h-0 overflow-y-auto px-3.5 py-2 space-y-2"
      >
        {/* Note when another dispatch edit is currently active */}
        {currentEditSummary && (
          <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950">
            Applying this will replace your current edit ({currentEditSummary}).
          </p>
        )}

        {/* Step 1: Interior Stop Selector */}
        <div className="space-y-1">
          <label
            htmlFor="replace-stop-select"
            className="block text-[11px] font-semibold text-slate-700"
          >
            Interior stop to replace (keeps remaining order locked)
          </label>
          <select
            id="replace-stop-select"
            value={selectedStopIndex}
            disabled={isLoading}
            onChange={(e) => onSelectStopIndex(Number(e.target.value))}
            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
          >
            {interiorStops.map(({ stop, stopIndex }) => (
              <option key={stop.id} value={stopIndex}>
                Stop {stop.code}: {stop.name} (Leg {stopIndex} &amp; Leg{" "}
                {stopIndex + 1})
              </option>
            ))}
          </select>
        </div>

        {/* Step 2: Uncached Public Replacement Landmark */}
        <fieldset
          ref={landmarkFieldsetRef}
          className="space-y-1.5"
          disabled={isLoading}
        >
          <legend className="text-[11px] font-semibold text-slate-700">
            Uncached public replacement landmark
          </legend>
          <div className="space-y-1">
            {UNCACHED_REPLACEMENT_LANDMARKS.map((landmark) => {
              const checked = landmark.id === selectedLandmarkId;
              const isDemoTargetLandmark =
                demoHighlightLandmarkId === landmark.id && !checked;
              return (
                <label
                  key={landmark.id}
                  ref={isDemoTargetLandmark ? demoLandmarkLabelRef : undefined}
                  data-testid={`replace-landmark-${landmark.id}`}
                  data-demo-next={
                    isDemoTargetLandmark ? "landmark_campbell_park" : undefined
                  }
                  className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                    isDemoTargetLandmark
                      ? "demo-next-ring border-indigo-600 bg-indigo-50/70"
                      : checked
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
                      {isDemoTargetLandmark ? (
                        <span className="shrink-0 rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                          Next: Choose
                        </span>
                      ) : (
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-600">
                          Uncached
                        </span>
                      )}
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

        {/* Clear Scope Summary Before Applying */}
        {prevStop && targetStop && nextStop && (
          <div className="rounded-md border border-indigo-200 bg-white/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-700">
            <strong className="font-semibold text-indigo-900">
              Live OSRM:
            </strong>{" "}
            recalculates only{" "}
            <strong className="font-semibold text-slate-900">
              Leg {legK}
            </strong>{" "}
            ({prevStop.shortName} → Replacement) &amp;{" "}
            <strong className="font-semibold text-slate-900">
              Leg {legKPlus1}
            </strong>{" "}
            (Replacement → {nextStop.shortName}), keeps the original finish
            target fixed
            {breakOnChangedLeg && activeBreakName
              ? `, and atomically rechecks ${activeBreakName} on Leg ${activeBreakLegIndex}.`
              : activeBreakName
                ? `. ${activeBreakName} on unchanged Leg ${activeBreakLegIndex} will be rechecked offline against the updated slack.`
                : "."}
          </div>
        )}
      </div>

      {/* Pinned Footer: Atomic Failure Alert (if any) + Always-Visible Apply & Cancel Actions */}
      <div
        data-testid="replace-delivery-footer"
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
                ref={retryButtonRef}
                type="button"
                data-testid="replace-retry-button"
                onClick={(e) =>
                  onRetry(e.detail === 0 ? "keyboard" : "pointer")
                }
                disabled={isLoading}
                className="inline-flex items-center gap-1 rounded bg-rose-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-40"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
              <button
                type="button"
                onClick={(e) =>
                  onClose(e.detail === 0 ? "keyboard" : "pointer")
                }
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
            data-testid="replace-apply-button"
            data-demo-next={demoHighlightApply ? "replace_apply" : undefined}
            onClick={(e) => onApply(e.detail === 0 ? "keyboard" : "pointer")}
            disabled={isLoading}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 ${
              demoHighlightApply ? "demo-next-ring" : ""
            }`}
          >
            {isLoading ? (
              <>
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Routing Leg {legK} &amp; Leg {legKPlus1}…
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
            data-testid="replace-cancel-button"
            onClick={(e) => onClose(e.detail === 0 ? "keyboard" : "pointer")}
            disabled={isLoading}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Cancel
          </button>
        </div>
      </div>
    </section>
  );
}
