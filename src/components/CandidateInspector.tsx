"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { EvaluatedCandidate, LegIndex } from "@/types/planner";
import { extractSourceDatasets } from "@/lib/overture";
import { formatPrimaryCategory } from "@/lib/categories";
import { formatAddedDrive } from "@/lib/evaluator";
import { formatBreakTimeLeftShortCell } from "@/lib/timeFormatting";
import { FitStatusLabel, ReplaceBreakLabel } from "@/components/CandidateCard";

interface CandidateInspectorProps {
  candidate: EvaluatedCandidate;
  activePreviewLegIndex: LegIndex;
  minStopSec: number;
  isAdded: boolean;
  activeBreakLabel: string | null;
  checkingLiveLegKey?: string | null;
  onCheckLiveLeg?: (placeId: string, legIndex: LegIndex) => string | undefined;
  onSelectLegToPreview: (legIndex: LegIndex) => void;
  onAddBreakOnLeg: (candidate: EvaluatedCandidate, legIndex: LegIndex) => void;
  onRemoveBreak: () => void;
  onClose: () => void;
}

export function CandidateInspector({
  candidate,
  activePreviewLegIndex,
  minStopSec,
  isAdded,
  activeBreakLabel,
  checkingLiveLegKey,
  onCheckLiveLeg,
  onSelectLegToPreview,
  onAddBreakOnLeg,
  onRemoveBreak,
  onClose,
}: CandidateInspectorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [cacheError, setCacheError] = useState<string>();
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const { place, allLegs } = candidate;
  const bestLeg = allLegs.reduce<typeof allLegs[number] | null>((best, leg) => {
    if (!leg.routeAvailable || leg.addedDriveSec === null) return best;
    return leg.addedDriveSec < (best?.addedDriveSec ?? Infinity) ? leg : best;
  }, null);
  const activeLegOption =
    allLegs.find((l) => l.legIndex === activePreviewLegIndex) ??
    candidate.selectedLeg;

  const datasets = extractSourceDatasets(place.sources);
  const [lon, lat] = place.coordinates;
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${place.name} ${lat.toFixed(6)},${lon.toFixed(6)}`
  )}`;

  const handleCopyGersId = async () => {
    try {
      await navigator.clipboard.writeText(place.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard API unavailable in non-secure context; ignore gracefully.
    }
  };

  const statusText =
    place.operatingStatus === "open"
      ? "Overture status: Open — live daily hours unverified"
      : "Overture status: Unverified";

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-label={`Compare legs for ${place.name}`}
      {...({ closedby: "any" } as Record<string, string>)}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[540px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/35 open:flex lg:top-[112px] lg:left-[436px] lg:max-h-[min(680px,calc(100dvh-152px))]"
    >
      {/* Inspector Header */}
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 bg-slate-50">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
              Compare legs
            </span>
            <h2 className="text-sm font-bold text-slate-900 truncate">
              {place.name}
            </h2>
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600 truncate">
            <MapPin className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
            <span>
              {[place.addressFreeform, place.locality]
                .filter(Boolean)
                .join(", ") || `${lat.toFixed(5)}, ${lon.toFixed(5)}`}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label={`Close comparison for ${place.name}`}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {cacheError && (
        <p role="alert" className="shrink-0 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
          {cacheError}
        </p>
      )}

      {/* Scrollable Inspector Body */}
      <div className="rail-scroll min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-3">
        {/* Amber Honesty Callout */}
        <div
          role="note"
          className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-950"
        >
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0 text-amber-600 mt-0.5"
            aria-hidden="true"
          />
          <div>
            <strong className="font-semibold">
              Unverified in Overture Places:
            </strong>{" "}
            Live daily hours, parking difficulty, queue length, and restroom
            access.
          </div>
        </div>

        {/* Cross-Leg Comparison Mini-Table */}
        <div>
          <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Preview on Leg {activeLegOption.legIndex} · {minStopSec / 60} min minimum
          </h3>
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="w-full border-collapse text-left text-[11px]">
              <caption className="visually-hidden">
                Comparison of routed detour duration across all {allLegs.length}{" "}
                fixed legs for {place.name}
              </caption>
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="px-2 py-1.5 font-semibold">
                    Leg
                  </th>
                  <th scope="col" className="whitespace-nowrap px-2 py-1.5 font-semibold text-right">
                    +Drive
                  </th>
                  <th scope="col" className="whitespace-nowrap px-2 py-1.5 font-semibold text-right">
                    Break time
                  </th>
                  <th scope="col" className="whitespace-nowrap px-2 py-1.5 font-semibold text-right">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allLegs.map((legOpt) => {
                  const isSelected = legOpt.legIndex === activeLegOption.legIndex;
                  const isBest =
                    legOpt.legIndex === bestLeg?.legIndex;
                  const stopLeftCell = formatBreakTimeLeftShortCell(
                    legOpt.timeLeftSec,
                    minStopSec
                  );

                  return (
                    <tr
                      key={legOpt.legIndex}
                      className={
                        isSelected
                          ? "bg-amber-50/70 font-medium"
                          : "bg-white hover:bg-slate-50"
                      }
                    >
                      <td className="px-2 py-1.5">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setCacheError(undefined);
                            onSelectLegToPreview(legOpt.legIndex);
                          }}
                          className="group text-left"
                        >
                          <div className="flex items-center gap-1">
                            <span className="font-semibold text-slate-900 underline decoration-slate-300 underline-offset-2 group-hover:text-blue-700 group-hover:decoration-blue-600">
                              Leg {legOpt.legIndex}
                            </span>
                            {isBest && (
                              <span className="text-[9px] font-bold uppercase tracking-wide text-blue-700">
                                Best
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {legOpt.shortLegLabel} ·{" "}
                            {(legOpt.straightLineToSegmentMeters / 1000).toFixed(
                              2
                            )}{" "}
                            km crow-flies
                          </div>
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums font-semibold text-slate-900">
                        {legOpt.routeAvailable
                          ? formatAddedDrive(legOpt.addedDriveSec)
                          : "N/A"}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-slate-700">
                        {legOpt.routeAvailable ? stopLeftCell : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {!legOpt.routeAvailable &&
                        legOpt.error?.startsWith("Not yet routed for ") &&
                        onCheckLiveLeg ? (
                          <button
                            type="button"
                            disabled={
                              checkingLiveLegKey ===
                              `${place.id}:${legOpt.legIndex}`
                            }
                            onClick={() =>
                              setCacheError(onCheckLiveLeg(place.id, legOpt.legIndex))
                            }
                            className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50"
                          >
                            {checkingLiveLegKey ===
                            `${place.id}:${legOpt.legIndex}` ? (
                              <Loader2
                                className="h-2.5 w-2.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <RefreshCw
                                className="h-2.5 w-2.5"
                                aria-hidden="true"
                              />
                            )}
                            Check cache
                          </button>
                        ) : (
                          <FitStatusLabel status={legOpt.status} availableSec={legOpt.timeLeftSec} minStopSec={minStopSec} compact />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Real Overture Metadata */}
        <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <Database className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            Overture Places v2.0.0 Record
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
            <div className="col-span-2">
              <dt className="text-slate-500">GERS ID</dt>
              <dd className="mt-0.5 flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2 py-1">
                <code className="font-mono text-[10px] text-slate-800 truncate">
                  {place.id}
                </code>
                <button
                  type="button"
                  onClick={handleCopyGersId}
                  aria-label="Copy Overture GERS ID"
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 shadow-2xs hover:bg-slate-100 hover:border-slate-400"
                >
                  {copiedId ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              </dd>
            </div>

            <div>
              <dt className="text-slate-500">primary_category</dt>
              <dd className="font-mono text-[11px] font-medium text-slate-900">
                {place.primaryCategory}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">basic_category</dt>
              <dd className="font-mono text-[11px] text-slate-800">
                {place.basicCategory ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Confidence</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {place.confidence.toFixed(4)} ({Math.round(place.confidence * 100)}
                %)
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Category label</dt>
              <dd className="text-slate-800">
                {formatPrimaryCategory(place.primaryCategory)}
              </dd>
            </div>

            <div className="col-span-2">
              <dt className="text-slate-500">Operating status</dt>
              <dd
                className={`mt-0.5 inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium ${
                  place.operatingStatus === "open"
                    ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                    : "bg-amber-100 text-amber-950 border border-amber-300"
                }`}
              >
                {statusText}
              </dd>
            </div>

            <div className="col-span-2">
              <dt className="text-slate-500">Source datasets</dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {datasets.length > 0 ? (
                  datasets.map((ds) => (
                    <span
                      key={ds}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                    >
                      {ds}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-500">None listed</span>
                )}
              </dd>
            </div>
          </dl>
        </div>

        {/* Footer Actions: Google Maps Verification + Add/Remove Break */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded px-1 py-1 text-xs font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900"
          >
            Check live hours in Google Maps
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>

          {isAdded ? (
            <button
              type="button"
              onClick={onRemoveBreak}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs hover:bg-rose-50 hover:border-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove
            </button>
          ) : (
            <button
              type="button"
              aria-label={activeBreakLabel
                ? `Replace break at ${activeBreakLabel} with ${place.name} on ${activeLegOption.legLabel}`
                : undefined}
              disabled={!activeLegOption.routeAvailable}
              onClick={() =>
                onAddBreakOnLeg(candidate, activeLegOption.legIndex)
              }
              className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {activeBreakLabel
                ? <ReplaceBreakLabel current={activeBreakLabel} />
                : `Add on Leg ${activeLegOption.legIndex}`}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
