"use client";

import React from "react";
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  MinusCircle,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from "lucide-react";
import type {
  EvaluatedCandidate,
  FitStatus,
  LegFilter,
  LegIndex,
} from "@/types/planner";
import { formatPrimaryCategory } from "@/lib/categories";
import { formatAddedDrive } from "@/lib/evaluator";
import {
  belowMinimumLabel,
  formatBreakConstraintWarning,
  formatBreakTimeLeftValue,
} from "@/lib/timeFormatting";

export function getFitBadgeClasses(
  status: FitStatus,
  availableSec: number | null,
  minStopSec: number
): {
  label: string;
  className: string;
} {
  switch (status) {
    case "fits":
      return {
        label: "Fits budget",
        className: "text-emerald-800",
      };
    case "tight":
      return {
        label: belowMinimumLabel(availableSec, minStopSec),
        className: "text-amber-900",
      };
    case "over_budget":
      return {
        label: "Over Budget",
        className: "text-rose-800",
      };
    case "route_unavailable":
      return {
        label: "Route Unavailable",
        className: "text-slate-600",
      };
  }
}

export function FitStatusLabel({
  status,
  availableSec,
  minStopSec,
  compact = false,
}: {
  status: FitStatus;
  availableSec: number | null;
  minStopSec: number;
  compact?: boolean;
}) {
  const meta = getFitBadgeClasses(status, availableSec, minStopSec);
  const iconClass = compact ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0";

  return (
    <span
      data-testid="fit-status-label"
      data-fit-status={status}
      className={`shrink-0 inline-flex items-center gap-1 cursor-default select-none font-semibold whitespace-nowrap ${
        compact ? "text-[10px]" : "text-[11px]"
      } ${meta.className}`}
    >
      {status === "fits" ? (
        <CheckCircle2 className={iconClass} aria-hidden="true" />
      ) : status === "tight" ? (
        <AlertTriangle className={iconClass} aria-hidden="true" />
      ) : status === "over_budget" ? (
        <XCircle className={iconClass} aria-hidden="true" />
      ) : (
        <MinusCircle className={iconClass} aria-hidden="true" />
      )}
      <span>{meta.label}</span>
    </span>
  );
}

export function ReplaceBreakLabel({ current }: { current: string }) {
  return (
    <span>
      Replace break
      <span className="block text-[10px] font-normal">Current: {current}</span>
    </span>
  );
}

interface CandidateCardProps {
  candidate: EvaluatedCandidate;
  legFilter: LegFilter;
  minStopSec: number;
  isPreviewed: boolean;
  isAdded: boolean;
  activeBreakLabel: string | null;
  demoHighlightAction?: "preview" | "add" | null;
  isDimmedForDemo?: boolean;
  checkingLiveLegKey?: string | null;
  onCheckLiveLeg?: (placeId: string, legIndex: LegIndex) => void;
  onPreview: (candidate: EvaluatedCandidate, keyboard: boolean) => void;
  onAddBreak: (candidate: EvaluatedCandidate) => void;
  onRemoveBreak: () => void;
}

export function CandidateCard({
  candidate,
  legFilter,
  minStopSec,
  isPreviewed,
  isAdded,
  activeBreakLabel,
  demoHighlightAction = null,
  isDimmedForDemo = false,
  checkingLiveLegKey,
  onCheckLiveLeg,
  onPreview,
  onAddBreak,
  onRemoveBreak,
}: CandidateCardProps) {
  const { place, selectedLeg, fitStatus, addedDriveSec, timeLeftSec } =
    candidate;
  const routeAvailable = selectedLeg.routeAvailable;
  const timeLeftLabel = formatBreakTimeLeftValue(timeLeftSec, minStopSec);
  const constraintWarning = formatBreakConstraintWarning(
    fitStatus,
    timeLeftSec,
    minStopSec
  );

  const legPrefix = legFilter === "all" ? "Best on" : "On";

  const borderStyle = demoHighlightAction
    ? "border-indigo-500 bg-indigo-50/35 ring-2 ring-indigo-500/35 shadow-sm"
    : isAdded
      ? "border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500/30"
      : isPreviewed
        ? "border-amber-500 bg-amber-50/40 ring-1 ring-amber-500/30"
        : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs";

  return (
    <article
      data-candidate-id={place.id}
      data-demo-target-card={demoHighlightAction ? "true" : undefined}
      className={`rounded-lg border p-3 transition-[background-color,border-color,box-shadow] ${borderStyle} ${
        isDimmedForDemo
          ? "opacity-55 hover:opacity-100 focus-within:opacity-100"
          : ""
      }`}
    >
      {/* Top Row: Clickable title area + Fit Badge */}
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={(event) => onPreview(candidate, event.detail === 0)}
          aria-pressed={isPreviewed}
          className="group text-left min-w-0 flex-1 rounded focus-visible:outline-offset-2"
        >
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-slate-900 group-hover:text-blue-700 group-hover:underline underline-offset-2 truncate">
              {place.name}
            </h3>
            {place.operatingStatus === "unverified" && (
              <span
                className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-semibold text-amber-800 cursor-default"
                title="Overture status: Unverified"
              >
                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                Unverified
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-600">
            <span className="font-medium text-slate-700">
              {formatPrimaryCategory(place.primaryCategory)}
            </span>
            {place.breakNeed === "grocery_restroom" && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-[10px] font-semibold text-amber-900">
                  Restroom unconfirmed
                </span>
              </>
            )}
            {place.addressFreeform && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-[11px] text-slate-500 truncate max-w-[195px]">
                  {place.addressFreeform}
                </span>
              </>
            )}
          </div>
        </button>

        <FitStatusLabel status={fitStatus} availableSec={timeLeftSec} minStopSec={minStopSec} />
      </div>

      {/* Insertion Leg Line */}
      <p className="mt-2 text-[11px] font-medium text-slate-600">
        {legPrefix}{" "}
        <span className="font-semibold text-slate-900">
          {selectedLeg.legLabel}
        </span>
      </p>

      {/* Two Visually Separate Metrics: Added Drive Time vs Stop Time Left */}
      {routeAvailable ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-md border border-slate-200/80 bg-slate-50 px-2.5 py-1.5">
            <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-500">
              <Car className="h-3 w-3 text-slate-400" aria-hidden="true" />
              Added drive
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {formatAddedDrive(addedDriveSec)}{" "}
              <span className="text-[11px] font-medium text-slate-500">
                driving
              </span>
            </div>
          </div>

          <div
            className={`rounded-md border px-2.5 py-1.5 ${
              fitStatus === "fits"
                ? "border-emerald-200/80 bg-emerald-50/60"
                : fitStatus === "tight"
                  ? "border-amber-200/80 bg-amber-50/60"
                  : "border-rose-200/80 bg-rose-50/60"
            }`}
          >
            <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-600">
              <Clock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              Stop time left
            </div>
            <div
              className={`mt-0.5 text-sm font-bold tabular-nums ${
                fitStatus === "fits"
                  ? "text-emerald-900"
                  : fitStatus === "tight"
                    ? "text-amber-900"
                    : "text-rose-900"
              }`}
            >
              {timeLeftSec !== null && timeLeftSec > 0 ? (
                <>
                  {timeLeftLabel}{" "}
                  <span className="text-[11px] font-medium opacity-80">
                    for stop
                  </span>
                </>
              ) : (
                <span>{timeLeftLabel}</span>
              )}
            </div>
          </div>
        </div>
      ) : (
        (() => {
          const isUnroutedLiveEdit = Boolean(
            selectedLeg.error?.startsWith("Not yet routed for ")
          );
          return (
            <div className="mt-2 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-2 text-xs font-medium text-slate-700 space-y-1.5">
              <div>
                {isUnroutedLiveEdit
                  ? "This leg changed. Check the cache for an exact detour."
                  : "No cached road detour is available for this leg."}
              </div>
              {isUnroutedLiveEdit && onCheckLiveLeg && (
                <button
                  type="button"
                  disabled={
                    checkingLiveLegKey ===
                    `${place.id}:${selectedLeg.legIndex}`
                  }
                  onClick={() =>
                    onCheckLiveLeg(place.id, selectedLeg.legIndex)
                  }
                  className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50"
                >
                  {checkingLiveLegKey ===
                  `${place.id}:${selectedLeg.legIndex}` ? (
                    <>
                      <Loader2
                        className="h-3 w-3 animate-spin"
                        aria-hidden="true"
                      />
                      Checking cache…
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Check cache for {selectedLeg.shortLegLabel}
                    </>
                  )}
                </button>
              )}
            </div>
          );
        })()
      )}

      {/* Explicit Tight / Over Budget constraint note matching exact seconds near cutoff */}
      {routeAvailable && constraintWarning && (
        <p
          className={`mt-1.5 flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold tabular-nums ${
            fitStatus === "over_budget"
              ? "bg-rose-50 text-rose-900 border border-rose-200"
              : "bg-amber-50 text-amber-950 border border-amber-200"
          }`}
        >
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{constraintWarning}</span>
        </p>
      )}

      {/* Action Buttons */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          data-demo-next={
            demoHighlightAction === "preview" ? "safeway_preview" : undefined
          }
          onClick={(event) => onPreview(candidate, event.detail === 0)}
          aria-label={`Preview ${place.name} on Leg ${selectedLeg.legIndex}`}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold shadow-2xs transition-colors ${
            demoHighlightAction === "preview"
              ? "demo-next-ring border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700"
              : isPreviewed
                ? "border-amber-500 bg-amber-50 text-amber-950 hover:bg-amber-100"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 hover:border-slate-400"
          }`}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          {isPreviewed ? "Previewing" : "Preview"}
        </button>

        {isAdded ? (
          <button
            type="button"
            onClick={onRemoveBreak}
            aria-label={`Remove ${place.name} from itinerary`}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs hover:bg-rose-50 hover:border-rose-400 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove Break
          </button>
        ) : (
          <button
            type="button"
            data-demo-next={
              demoHighlightAction === "add" ? "safeway_add" : undefined
            }
            disabled={!routeAvailable}
            onClick={() => onAddBreak(candidate)}
            aria-label={activeBreakLabel
              ? `Replace break at ${activeBreakLabel} with ${place.name} on ${selectedLeg.legLabel}`
              : `Add ${place.name} as break on ${selectedLeg.legLabel}`
            }
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold shadow-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              demoHighlightAction === "add"
                ? "demo-next-ring border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800"
                : "border-slate-900 bg-slate-900 text-white hover:bg-slate-800"
            }`}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {activeBreakLabel ? <ReplaceBreakLabel current={activeBreakLabel} /> : "Add Break"}
          </button>
        )}
      </div>
    </article>
  );
}
