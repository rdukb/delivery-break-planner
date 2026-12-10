"use client";

import React, { useRef } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coffee,
  Download,
  FileCheck2,
  Info,
  Play,
  Route,
  Upload,
  X,
} from "lucide-react";
import type { BreakInsertionSelection, PresetId } from "@/types/planner";
import { ROUTE_PRESETS } from "@/data/itinerary";
import { formatAddedDrive, getActiveBreakWarning } from "@/lib/evaluator";
import { formatSignedMinutes } from "@/lib/replaceDelivery";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";

const SLACK_PRESETS = [12, 15, 20, 30] as const;
const PRESET_ORDER: readonly PresetId[] = [
  "campbell-4-deliveries",
  "campbell-10-deliveries",
];

const IMPORT_SCOPE_TOOLTIP =
  "Supports the bundled Campbell / West SJ example JSON format (offline cache). Custom routes outside this example are not yet supported.";

export interface ImportedRouteBannerState {
  fileName: string;
  routeName: string;
  statusMessage: string;
}

interface HeaderBarProps {
  overtureRelease: string;
  activePresetId: PresetId;
  onSelectPreset: (presetId: PresetId) => void;
  onTrySample: () => void;
  onImportRouteFile: (file: File) => void;
  importStatus: ImportedRouteBannerState | null;
  deliveryStopCount: number;
  baselineTotalDurationSec: number;
  slackMin: number;
  effectiveSlackSec: number;
  onSlackMinChange: (mins: number) => void;
  minStopMin: number;
  onMinStopMinChange: (mins: number) => void;
  addedBreak: BreakInsertionSelection | null;
  onRemoveAddedBreak: () => void;
  activeDispatchEdit: ActiveDispatchEdit | null;
}

export function HeaderBar({
  overtureRelease,
  activePresetId,
  onSelectPreset,
  onTrySample,
  onImportRouteFile,
  importStatus,
  deliveryStopCount,
  baselineTotalDurationSec,
  slackMin,
  effectiveSlackSec,
  onSlackMinChange,
  minStopMin,
  onMinStopMinChange,
  addedBreak,
  onRemoveAddedBreak,
  activeDispatchEdit,
}: HeaderBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const baselineMins = Math.round(baselineTotalDurationSec / 60);
  const effectiveSlackMins = Math.round(effectiveSlackSec / 60);
  const editDeltaSec =
    activeDispatchEdit?.kind === "replace"
      ? activeDispatchEdit.replacementDeltaSec
      : activeDispatchEdit?.kind === "skip"
        ? activeDispatchEdit.skipDeltaSec
        : 0;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onImportRouteFile(file);
    }
    event.target.value = "";
  };

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white px-3.5 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] z-20 space-y-1.5">
      {/* Row 1: Brand, Budget Controls & Active Break */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        {/* Brand, Primary Demo CTA & Fixed Route Summary */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <Coffee className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-sm font-bold tracking-tight text-slate-900 leading-none">
                  Delivery Break Planner
                </h1>
                <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.2 text-[10px] font-medium text-blue-800 font-mono">
                  Overture {overtureRelease}
                </span>
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-600 tabular-nums">
                <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                  <Route
                    className="h-3 w-3 text-blue-600"
                    aria-hidden="true"
                  />
                  {deliveryStopCount} Fixed Stops
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  {activeDispatchEdit ? "Updated Drive: " : "Baseline Drive: "}
                  <strong className="font-semibold text-slate-900">
                    {baselineMins} min
                  </strong>
                  {activeDispatchEdit && (
                    <span
                      className={`ml-1 font-semibold ${
                        editDeltaSec < 0 ? "text-emerald-700" : "text-indigo-700"
                      }`}
                    >
                      ({formatSignedMinutes(editDeltaSec)})
                    </span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className="text-slate-300 hidden xl:inline"
                >
                  ·
                </span>
                <span className="hidden xl:inline text-slate-500">
                  Campbell / West San Jose
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onTrySample}
            data-testid="try-sample-button"
            title="Load the cached 10-stop route with 12 min slack, 10 min min stop, and Safeway (Leg 9) added"
            className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 active:bg-indigo-800 transition-colors"
          >
            <Play
              className="h-3 w-3 fill-current shrink-0"
              aria-hidden="true"
            />
            Try the 30-second demo
          </button>
        </div>

        {/* Controls: Schedule Slack + Min Stop Time */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Slack Budget Control */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1">
            <div className="flex items-center gap-1">
              <Clock
                className="h-3.5 w-3.5 text-slate-500"
                aria-hidden="true"
              />
              <label
                htmlFor="slack-budget-slider"
                className="text-[11px] font-semibold text-slate-700 whitespace-nowrap"
              >
                {activeDispatchEdit ? "Original Slack" : "Overall Slack"}
              </label>
            </div>
            <div
              className="flex items-center gap-1"
              role="group"
              aria-label="Schedule slack presets"
            >
              {SLACK_PRESETS.map((preset) => {
                const active = slackMin === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSlackMinChange(preset)}
                    className={`min-h-5.5 min-w-7 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums transition-colors ${
                      active
                        ? "bg-slate-900 text-white shadow-xs"
                        : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {preset}m
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 pl-0.5">
              <input
                id="slack-budget-slider"
                type="range"
                min={8}
                max={35}
                step={1}
                value={slackMin}
                onChange={(e) => onSlackMinChange(Number(e.target.value))}
                className="h-1.5 w-16 sm:w-20 cursor-pointer accent-blue-600"
              />
              <span className="min-w-[2.9rem] text-right text-[11px] font-bold text-slate-900 tabular-nums">
                {slackMin} min
              </span>
            </div>
            {activeDispatchEdit && (
              <span
                className={`rounded-full border px-2 py-0.2 text-[10px] font-bold tabular-nums ${
                  effectiveSlackSec <= 0
                    ? "border-rose-300 bg-rose-50 text-rose-800"
                    : editDeltaSec < 0
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-indigo-200 bg-indigo-50 text-indigo-800"
                }`}
              >
                {effectiveSlackSec <= 0
                  ? "0m left"
                  : `${effectiveSlackMins}m left`}
              </span>
            )}
          </div>

          {/* Min On-Site Stop Time Control */}
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1">
            <label
              htmlFor="min-stop-select"
              className="text-[11px] font-semibold text-slate-700 whitespace-nowrap"
            >
              Min Stop
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Decrease minimum on-site stop time"
                disabled={minStopMin <= 5}
                onClick={() => onMinStopMinChange(Math.max(5, minStopMin - 1))}
                className="flex h-5.5 w-5.5 items-center justify-center rounded border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                −
              </button>
              <select
                id="min-stop-select"
                value={minStopMin}
                onChange={(e) => onMinStopMinChange(Number(e.target.value))}
                className="h-5.5 rounded border border-slate-200 bg-white px-1 text-[11px] font-bold text-slate-900 tabular-nums"
              >
                {Array.from({ length: 11 }, (_, idx) => idx + 5).map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Increase minimum on-site stop time"
                disabled={minStopMin >= 15}
                onClick={() => onMinStopMinChange(Math.min(15, minStopMin + 1))}
                className="flex h-5.5 w-5.5 items-center justify-center rounded border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Active Break Status Pill */}
        <div className="flex flex-wrap items-center gap-1.5">
          {addedBreak ? (
            (() => {
              const warning = getActiveBreakWarning(
                addedBreak.fitStatus,
                addedBreak.timeLeftSec,
                minStopMin * 60
              );
              const isOver = addedBreak.fitStatus === "over_budget";
              const isTight = addedBreak.fitStatus === "tight";
              const isUnavailable = addedBreak.fitStatus === "route_unavailable";
              const pillClasses = isOver
                ? "border-rose-400 bg-rose-50 text-rose-950"
                : isTight
                  ? "border-amber-400 bg-amber-50 text-amber-950"
                  : isUnavailable
                    ? "border-slate-300 bg-slate-100 text-slate-800"
                    : "border-emerald-300 bg-emerald-50 text-emerald-900";
              const removeBtnClasses = isOver
                ? "border-rose-300 text-rose-900 hover:bg-rose-100"
                : isTight
                  ? "border-amber-300 text-amber-950 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                  : "border-emerald-200 text-emerald-900 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200";

              return (
                <div
                  role={warning ? "status" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full border pl-2 pr-1 py-0.5 text-[11px] font-semibold shadow-2xs ${pillClasses}`}
                >
                  {warning ? (
                    <AlertTriangle
                      className={`h-3 w-3 shrink-0 ${
                        isOver ? "text-rose-600" : "text-amber-600"
                      }`}
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="h-3 w-3 text-emerald-600 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate max-w-[460px]">
                    {warning ? (
                      <>
                        Leg {addedBreak.legIndex}: {addedBreak.placeName} ·{" "}
                        <strong className="font-bold">
                          {isOver
                            ? "Over"
                            : isTight
                              ? "Tight"
                              : "Unavailable"}
                          :
                        </strong>{" "}
                        {warning}
                      </>
                    ) : (
                      <>
                        Added on Leg {addedBreak.legIndex}:{" "}
                        {addedBreak.placeName} (
                        {formatAddedDrive(addedBreak.addedDriveSec)} drive)
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={onRemoveAddedBreak}
                    aria-label={`Remove added break ${addedBreak.placeName}`}
                    className={`inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold border transition-colors ${removeBtnClasses}`}
                  >
                    <X className="h-2.5 w-2.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              );
            })()
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
              <span
                className="h-1.5 w-1.5 rounded-full bg-slate-400"
                aria-hidden="true"
              />
              No break added
            </span>
          )}
        </div>
      </div>

      {/* Row 2: Compact Preset Switcher, Offline Example JSON Import/Download, and Provenance */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-slate-100 pt-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {/* Built-in Route Preset Switcher */}
          <div
            role="group"
            aria-label="Route preset selector"
            className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-100/80 p-0.5"
          >
            {PRESET_ORDER.map((presetId) => {
              const preset = ROUTE_PRESETS[presetId];
              const active = activePresetId === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectPreset(presetId)}
                  className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    active
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {preset.shortTitle}
                </button>
              );
            })}
          </div>

          {/* Offline Example JSON Import + Download (wraps cleanly with zero clipping) */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <input
              ref={fileInputRef}
              id="route-json-file-input"
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="visually-hidden"
              aria-label="Import example route JSON file"
            />
            <button
              type="button"
              title={IMPORT_SCOPE_TOOLTIP}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Upload className="h-3 w-3 text-slate-500" aria-hidden="true" />
              Import Route JSON
            </button>
            <a
              href="/examples/campbell-10-delivery-route.json"
              download="campbell-10-delivery-route.json"
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3 w-3 text-slate-500" aria-hidden="true" />
              Download 10-Stop JSON
            </a>

            {importStatus ? (
              <span
                role="status"
                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-900"
              >
                <FileCheck2
                  className="h-3 w-3 text-emerald-600 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {importStatus.routeName.replace(" (Campbell / West SJ)", "")}{" "}
                  · {importStatus.statusMessage}
                </span>
              </span>
            ) : (
              <span
                title={IMPORT_SCOPE_TOOLTIP}
                className="inline-flex items-center gap-1 text-[10px] text-slate-500"
              >
                <Info
                  className="h-3 w-3 text-slate-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="hidden 2xl:inline">
                  Bundled Campbell / West SJ example JSON only (offline)
                </span>
                <span className="2xl:hidden">Bundled JSON only</span>
              </span>
            )}
          </div>
        </div>

        {/* Routing Provenance Pill (single Revert/Undo lives in the Finish-Target summary bar) */}
        <div className="flex items-center gap-1.5">
          {activeDispatchEdit?.kind === "replace" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-900">
              <span
                className="h-1.5 w-1.5 rounded-full bg-indigo-600"
                aria-hidden="true"
              />
              Live OSRM · Leg {activeDispatchEdit.changedLegIndices[0]} &amp;
              Leg {activeDispatchEdit.changedLegIndices[1]} (
              {activeDispatchEdit.liveCallsMade}{" "}
              {activeDispatchEdit.liveCallsMade === 1
                ? "live call"
                : "live calls"}
              )
            </span>
          ) : activeDispatchEdit?.kind === "skip" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-900">
              <span
                className="h-1.5 w-1.5 rounded-full bg-indigo-600"
                aria-hidden="true"
              />
              Live OSRM · Stop {activeDispatchEdit.skippedStop.code} skipped,{" "}
              {activeDispatchEdit.prevStop.code}→
              {activeDispatchEdit.nextStop.code} (
              {activeDispatchEdit.liveCallsMade}{" "}
              {activeDispatchEdit.liveCallsMade === 1
                ? "live call"
                : "live calls"}
              )
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-600"
                aria-hidden="true"
              />
              OSRM Driving Routes · Offline Cache
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
