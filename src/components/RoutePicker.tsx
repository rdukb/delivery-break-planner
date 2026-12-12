import React from "react";
import { ArrowRight, Clock, Coffee, Play } from "lucide-react";
import { ROUTE_AREA } from "@/data/itinerary";
import type { PresetId, RouteCachePayload } from "@/types/planner";

const CHOICES = [
  { id: "demo", color: "bg-indigo-50 text-indigo-600" },
  { id: "campbell-10-now-or-later", color: "bg-blue-50 text-blue-600" },
  { id: "campbell-8-easy-choice", color: "bg-teal-50 text-teal-700" },
  { id: "campbell-12-no-good-fit", color: "bg-orange-50 text-orange-600" },
] as const;

export type StarterChoice = (typeof CHOICES)[number]["id"];

// Fit the cached driving geometry to a small schematic, with a dot at each delivery.
function RoutePreview({ cache }: { cache: RouteCachePayload }) {
  const points = cache.baselineLegs.flatMap((leg) => leg.geometry.coordinates);
  const longitudes = points.map(([lng]) => lng);
  const latitudes = points.map(([, lat]) => lat);
  const west = Math.min(...longitudes);
  const north = Math.max(...latitudes);
  const width = Math.max(...longitudes) - west;
  const height = north - Math.min(...latitudes);
  const x = (lng: number) => 12 + Math.round(((lng - west) / width) * 196);
  const y = (lat: number) => 14 + Math.round(((north - lat) / height) * 84);

  return (
    <svg
      viewBox="0 0 220 112"
      className="h-full"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
    >
      <polyline
        points={points.map(([lng, lat]) => `${x(lng)},${y(lat)}`).join(" ")}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {cache.baselineLegs.map(({ legIndex, geometry }) => {
        const [lng, lat] = geometry.coordinates[geometry.coordinates.length - 1];
        return (
          <circle key={legIndex} cx={x(lng)} cy={y(lat)} r="4.5" fill="white" />
        );
      })}
      <circle
        cx={x(points[0][0])}
        cy={y(points[0][1])}
        r="6"
        fill="currentColor"
        stroke="white"
      />
    </svg>
  );
}

interface RoutePickerProps {
  presets: Record<PresetId, RouteCachePayload>;
  lastChoice: StarterChoice | null;
  onChoose: (choice: StarterChoice) => void;
}

export function RoutePicker({ presets, lastChoice, onChoose }: RoutePickerProps) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-5 sm:py-8">
      <div className="w-full max-w-3xl">
        <h1 className="flex items-center justify-center gap-3 text-4xl font-bold tracking-tight sm:text-5xl">
          <span className="rounded-xl bg-slate-900 p-2.5 text-white">
            <Coffee aria-hidden="true" className="size-6 sm:size-7" />
          </span>
          Routebreak
        </h1>
        <p className="mt-3 text-center text-base text-slate-600 sm:text-lg">
          Choose a route and find a break that fits before you finish.
        </p>
        <div className="mt-5 grid auto-rows-fr gap-3 sm:mt-7 sm:grid-cols-2 sm:gap-5">
          {CHOICES.map(({ id, color }) => {
            const cache = id === "demo" ? null : presets[id];
            return (
              <button
                key={id}
                type="button"
                autoFocus={id === lastChoice}
                onClick={() => onChoose(id)}
                className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm transition hover:border-indigo-400 hover:shadow-md focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-indigo-600"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-20 w-full items-center justify-center bg-[radial-gradient(circle,rgba(15,23,42,0.09)_1px,transparent_1px)] bg-size-[16px_16px] bg-center sm:h-32 ${color}`}
                >
                  {cache ? (
                    <RoutePreview cache={cache} />
                  ) : (
                    <span className="rounded-full bg-indigo-600 p-4 text-white shadow-md ring-8 ring-indigo-100">
                      <Play className="size-6 translate-x-0.5 fill-current sm:size-7" />
                    </span>
                  )}
                </span>
                <span className="flex w-full flex-1 items-center justify-between gap-2 px-4 py-3 sm:p-5">
                  <span>
                    <span className="block text-xl font-bold tracking-tight">
                      {cache ? `${cache.legs.length}-stop route` : "Guided Demo"}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-600">
                      {cache ? (
                        <>
                          {ROUTE_AREA}
                          <span className="inline-flex items-center gap-1">
                            <Clock aria-hidden="true" className="size-3.5" />
                            <span>
                              <span className="sr-only">Estimated </span>
                              <span aria-hidden="true">~</span>
                              {Math.round(cache.baselineTotalDurationSec / 60)} min drive
                            </span>
                          </span>
                        </>
                      ) : (
                        "Follow the map and see how a route change can make room for a break."
                      )}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-5 shrink-0 text-slate-500 group-hover:text-indigo-600"
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
