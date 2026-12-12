"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Coffee,
  HelpCircle,
  Info,
  Route,
  X,
} from "lucide-react";
import type { BreakInsertionSelection } from "@/types/planner";
import { ROUTE_AREA } from "@/data/itinerary";
import { formatAddedDrive, getActiveBreakWarning } from "@/lib/evaluator";
import { formatSignedMinutes } from "@/lib/replaceDelivery";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";
import { PlannerControlsModal } from "@/components/PlannerControlsModal";

const SLACK_PRESETS = [12, 15, 20, 30] as const;

interface HeaderBarProps {
  overtureRelease: string;
  onOpenRoutePicker: () => void;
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
  isDemoMode?: boolean;
}

export function HeaderBar({
  overtureRelease,
  onOpenRoutePicker,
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
  isDemoMode = false,
}: HeaderBarProps) {
  const dataDetailsRef = useRef<HTMLDivElement | null>(null);
  const dataDetailsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const helpTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [isDataOpen, setIsDataOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);

  const baselineMins = Math.round(baselineTotalDurationSec / 60);
  const effectiveSlackMins = Math.round(effectiveSlackSec / 60);
  const editDeltaSec =
    activeDispatchEdit?.kind === "replace"
      ? activeDispatchEdit.replacementDeltaSec
      : activeDispatchEdit?.kind === "skip"
        ? activeDispatchEdit.skipDeltaSec
        : 0;

  useEffect(() => {
    if (!isDataOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        dataDetailsRef.current &&
        target &&
        !dataDetailsRef.current.contains(target)
      ) {
        setIsDataOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const trigger = dataDetailsTriggerRef.current;
      setIsDataOpen(false);
      requestAnimationFrame(() => trigger?.focus());
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [isDataOpen]);

  const routingSummaryText =
    activeDispatchEdit?.kind === "replace"
      ? `Live OSRM · Leg ${activeDispatchEdit.changedLegIndices[0]} & Leg ${activeDispatchEdit.changedLegIndices[1]} (${activeDispatchEdit.liveCallsMade} ${activeDispatchEdit.liveCallsMade === 1 ? "live call" : "live calls"})`
      : activeDispatchEdit?.kind === "skip"
        ? `Live OSRM · Stop ${activeDispatchEdit.skippedStop.code} skipped, ${activeDispatchEdit.prevStop.code}→${activeDispatchEdit.nextStop.code} (${activeDispatchEdit.liveCallsMade} ${activeDispatchEdit.liveCallsMade === 1 ? "live call" : "live calls"})`
        : "OSRM Driving Routes · Offline Cache";

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white px-3.5 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] z-20 space-y-1.5">
      {/* Row 1: Navigation, brand and budget controls */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
          {!isDemoMode && (
            <button
              type="button"
              autoFocus
              onClick={onOpenRoutePicker}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to routes
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <Coffee className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 leading-tight">
                Delivery Break Planner
              </h1>
              <p className="text-[11px] text-slate-600 leading-tight">
                Find a break without finishing late.
              </p>
            </div>
          </div>
        </div>

        {/* Budget Controls: Extra time budget + Minimum break (gently de-emphasized during walkthrough) */}
        <div
          className={`flex flex-wrap items-center gap-2 transition-opacity ${
            isDemoMode
              ? "opacity-65 hover:opacity-100 focus-within:opacity-100"
              : ""
          }`}
        >
          {/* Extra Time Budget Control */}
          <div
            title="Extra time for the detour and the break."
            className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1"
          >
            <div className="flex items-center gap-1">
              <Clock
                className="h-3.5 w-3.5 text-slate-500"
                aria-hidden="true"
              />
              <label
                htmlFor="slack-budget-slider"
                data-testid="extra-time-budget-label"
                className="text-[11px] font-semibold text-slate-700 whitespace-nowrap"
              >
                Extra time budget
              </label>
            </div>
            <div
              className="flex items-center gap-1"
              role="group"
              aria-label="Extra time budget presets"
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
              <span
                data-testid="extra-time-budget-value"
                className="min-w-[2.9rem] text-right text-[11px] font-bold text-slate-900 tabular-nums"
              >
                {slackMin} min
              </span>
            </div>
            {activeDispatchEdit && (
              <span
                data-testid="effective-budget-left"
                className={`cursor-default select-none pl-1 text-[11px] font-bold tabular-nums ${
                  effectiveSlackSec <= 0
                    ? "text-rose-800"
                    : editDeltaSec < 0
                      ? "text-emerald-800"
                      : "text-indigo-800"
                }`}
              >
                ·{" "}
                {effectiveSlackSec <= 0
                  ? "0m left"
                  : `${effectiveSlackMins}m left`}
              </span>
            )}
          </div>

          {/* Minimum Break Control */}
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1">
            <label
              htmlFor="min-stop-select"
              data-testid="minimum-break-label"
              className="text-[11px] font-semibold text-slate-700 whitespace-nowrap"
            >
              Minimum break
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Decrease minimum break"
                disabled={minStopMin <= 5}
                onClick={() => onMinStopMinChange(Math.max(5, minStopMin - 1))}
                className="flex h-5.5 w-5.5 items-center justify-center rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-100 hover:border-slate-400 disabled:opacity-40"
              >
                −
              </button>
              <select
                id="min-stop-select"
                value={minStopMin}
                onChange={(e) => onMinStopMinChange(Number(e.target.value))}
                className="h-5.5 rounded border border-slate-300 bg-white px-1 text-[11px] font-bold text-slate-900 tabular-nums"
              >
                {Array.from({ length: 11 }, (_, idx) => idx + 5).map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Increase minimum break"
                disabled={minStopMin >= 15}
                onClick={() => onMinStopMinChange(Math.min(15, minStopMin + 1))}
                className="flex h-5.5 w-5.5 items-center justify-center rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-100 hover:border-slate-400 disabled:opacity-40"
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Route details, active break, data and help */}
      <div
        className={`flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 border-t border-slate-100 pt-1.5 transition-opacity ${
          isDemoMode
            ? "opacity-70 hover:opacity-100 focus-within:opacity-100"
            : ""
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          {/* Route Details (stops, drive time, area name) */}
          <p
            data-testid="route-details-summary"
            className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-600 tabular-nums"
          >
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
              <Route className="h-3 w-3 text-blue-600" aria-hidden="true" />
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
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-600">{ROUTE_AREA}</span>
          </p>
        </div>

        {/* During the tour, the map and itinerary already show the active break. */}
        <div className="flex flex-wrap items-center gap-1.5">
          {addedBreak &&
            !isDemoMode &&
            (() => {
              const warning = getActiveBreakWarning(
                addedBreak.fitStatus,
                addedBreak.timeLeftSec,
                minStopMin * 60
              );
              const isOver = addedBreak.fitStatus === "over_budget";
              const isTight = addedBreak.fitStatus === "tight";
              const isUnavailable =
                addedBreak.fitStatus === "route_unavailable";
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
                  <span className="truncate max-w-[360px]">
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
            })()}

          {/* Data & Routing Details Popover (release, routing provenance & credits kept accessible) */}
          <div ref={dataDetailsRef} className="relative">
            <button
              ref={dataDetailsTriggerRef}
              type="button"
              data-testid="data-details-button"
              aria-expanded={isDataOpen}
              onClick={() => setIsDataOpen((prev) => !prev)}
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold shadow-2xs transition-colors ${
                isDataOpen
                  ? "border-slate-400 bg-slate-100 text-slate-950"
                  : activeDispatchEdit
                    ? "border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100"
                    : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 hover:border-slate-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  activeDispatchEdit ? "bg-indigo-600" : "bg-emerald-600"
                }`}
                aria-hidden="true"
              />
              <span>{activeDispatchEdit ? "Live OSRM" : "Data & routing"}</span>
              <Info className="h-3 w-3 opacity-70" aria-hidden="true" />
            </button>

            {isDataOpen && (
              <div
                role="dialog"
                aria-label="Data sources, routing details, and credits"
                data-testid="data-details-popover"
                className="absolute right-0 top-full z-30 mt-1 w-80 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-lg space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    Data &amp; Routing Details
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDataOpen(false);
                      requestAnimationFrame(() =>
                        dataDetailsTriggerRef.current?.focus()
                      );
                    }}
                    aria-label="Close data and routing details"
                    className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <dl className="space-y-1.5 text-[11px] leading-snug text-slate-600">
                  <div>
                    <dt className="font-semibold text-slate-800">
                      Places Dataset
                    </dt>
                    <dd className="font-mono text-[10px] text-slate-700">
                      Overture Maps Places · release {overtureRelease}
                    </dd>
                    <dd className="text-slate-500">
                      Coverage: Campbell / West San Jose. Live hours, parking,
                      queue length, and restroom access are unverified.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-800">
                      Driving Routes
                    </dt>
                    <dd className="text-slate-700">{routingSummaryText}</dd>
                    <dd className="text-slate-500">
                      Drive times are OSRM estimates without live traffic.
                    </dd>
                  </div>
                  <div className="border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                    <dt className="font-semibold text-slate-700">Credits</dt>
                    <dd>
                      Places © Overture Maps Foundation (CDLA-Permissive-2.0 /
                      upstream contributors). Routing by OSRM using ©
                      OpenStreetMap contributors. Basemap by OpenFreeMap /
                      OpenMapTiles / CARTO.
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          {/* Quick Help Modal Trigger (never shown on launch; does not modify route, break, settings, or tour) */}
          <button
            ref={helpTriggerRef}
            type="button"
            data-testid="quick-help-button"
            aria-haspopup="dialog"
            aria-expanded={isHelpModalOpen}
            aria-controls={isHelpModalOpen ? "planner-controls-modal" : undefined}
            onClick={() => {
              setIsDataOpen(false);
              setIsHelpModalOpen(true);
            }}
            className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold shadow-2xs transition-colors ${
              isHelpModalOpen
                ? "border-slate-400 bg-slate-100 text-slate-950"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100 hover:border-slate-400"
            }`}
          >
            <HelpCircle
              className="h-3 w-3 text-slate-600"
              aria-hidden="true"
            />
            <span>Help</span>
          </button>

          <PlannerControlsModal
            isOpen={isHelpModalOpen}
            onClose={() => setIsHelpModalOpen(false)}
            returnFocusToRef={helpTriggerRef}
          />
        </div>
      </div>
    </header>
  );
}
