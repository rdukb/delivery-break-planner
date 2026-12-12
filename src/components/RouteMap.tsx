"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import maplibregl from "maplibre-gl";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Compass,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  SkipForward,
  Trash2,
  X,
} from "lucide-react";
import type {
  BaselineLegRoute,
  BreakInsertionSelection,
  EvaluatedCandidate,
  FixedStop,
  LegIndex,
  LngLat,
} from "@/types/planner";
import { formatAddedDrive, getActiveBreakWarning } from "@/lib/evaluator";
import {
  formatBreakConstraintWarning,
  formatBreakTimeLeftCompact,
} from "@/lib/timeFormatting";
import {
  collectRouteFitCoordinates,
  type GuidedDemoState,
  type ProposedReplacementPreview,
  type ProposedSkipPreview,
} from "@/lib/workspaceUi";
import type { ActiveDispatchEdit } from "@/lib/skipDelivery";
import {
  getPopupInitialFocusSelector,
  getStopActionEligibility,
  resolveStopKeyboardAction,
  type StopActionMode,
  type StopActivationSource,
} from "@/lib/stopSelection";

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

const CARTO_POSITRON_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    "carto-positron": {
      type: "raster",
      tiles: [
        "https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png",
        "https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png",
        "https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png",
      ],
      tileSize: 256,
      attribution:
        "&copy; OpenStreetMap contributors &copy; CARTO",
    },
  },
  layers: [
    {
      id: "carto-positron-layer",
      type: "raster",
      source: "carto-positron",
      minzoom: 0,
      maxzoom: 20,
    },
  ],
};

function fitStatusColor(status: string): string {
  switch (status) {
    case "fits":
      return "#059669";
    case "tight":
      return "#d97706";
    case "over_budget":
      return "#94a3b8";
    default:
      return "#64748b";
  }
}

export interface StopPopupSkipConfirmState {
  readonly prevStopCode: string;
  readonly nextStopCode: string;
  readonly prevShortName: string;
  readonly nextShortName: string;
  readonly liveCallCount: number;
  readonly affectedBreakName: string | null;
  readonly activeBreakName: string | null;
  readonly activeBreakLegIndex: LegIndex | null;
  readonly currentEditSummary: string | null;
  readonly isLoading: boolean;
  readonly error: string | null;
}

interface RouteMapProps {
  routeKey: string;
  routeFitRequestId?: number;
  stops: readonly FixedStop[];
  baselineLegs: readonly BaselineLegRoute[];
  candidates: readonly EvaluatedCandidate[];
  previewBreak: BreakInsertionSelection | null;
  addedBreak: BreakInsertionSelection | null;
  addedBreakCoordinates?: LngLat | null;
  recheckNote?: string | null;
  replacedStopIndex?: number | null;
  skippedStopIndex?: number | null;
  liveRecalcLegIndices?: readonly LegIndex[] | null;
  liveRecalcLegendLabel?: string | null;
  proposedReplacement?: ProposedReplacementPreview | null;
  proposedSkip?: ProposedSkipPreview | null;
  minStopMin: number;
  selectedStopIndex?: number | null;
  selectedStopMode?: StopActionMode;
  stopPopupFocusRequestId?: number;
  skipConfirmState?: StopPopupSkipConfirmState | null;
  activeDispatchEdit?: ActiveDispatchEdit | null;
  guidedDemo?: GuidedDemoState | null;
  isDemoMode?: boolean;
  demoHighlightStopIndex?: number | null;
  demoHighlightStopTone?: "amber" | "indigo";
  demoHighlightStopBadge?: string | null;
  onExitDemoToPlanner?: () => void;
  onReplayDemo?: () => void;
  onSelectDeliveryStop?: (
    stopIndex: number,
    source?: StopActivationSource
  ) => void;
  onCloseStopPopup?: (restoreFocus?: boolean) => void;
  onStartSkipFromStopPopup?: (
    stopIndex: number,
    source?: StopActivationSource
  ) => void;
  onConfirmSkipFromStopPopup?: (stopIndex: number) => void;
  onCancelSkipInStopPopup?: (source?: StopActivationSource) => void;
  onStartReplaceFromStopPopup?: (
    stopIndex: number,
    source?: StopActivationSource
  ) => void;
  onUndoDispatchEdit?: (source?: StopActivationSource) => void;
  selectedCandidateId: string | null;
  onSelectCandidateFromMap: (candidateId: string) => void;
  onAddPreviewBreak: () => void;
  onDismissPreview: () => void;
  onRemoveAddedBreak: () => void;
}

export function RouteMap({
  routeKey,
  routeFitRequestId = 0,
  stops,
  baselineLegs,
  candidates,
  previewBreak,
  addedBreak,
  addedBreakCoordinates = null,
  recheckNote,
  replacedStopIndex,
  skippedStopIndex,
  liveRecalcLegIndices,
  liveRecalcLegendLabel,
  proposedReplacement,
  proposedSkip,
  minStopMin,
  selectedStopIndex = null,
  selectedStopMode = "overview",
  stopPopupFocusRequestId = 0,
  skipConfirmState = null,
  activeDispatchEdit = null,
  guidedDemo = null,
  isDemoMode = false,
  demoHighlightStopIndex = null,
  demoHighlightStopTone = "amber",
  demoHighlightStopBadge = null,
  onExitDemoToPlanner,
  onReplayDemo,
  onSelectDeliveryStop,
  onCloseStopPopup,
  onStartSkipFromStopPopup,
  onConfirmSkipFromStopPopup,
  onCancelSkipInStopPopup,
  onStartReplaceFromStopPopup,
  onUndoDispatchEdit,
  selectedCandidateId,
  onSelectCandidateFromMap,
  onAddPreviewBreak,
  onDismissPreview,
  onRemoveAddedBreak,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stopMarkersRef = useRef<maplibregl.Marker[]>([]);
  const breakMarkerRef = useRef<maplibregl.Marker | null>(null);
  const proposedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const stopActionPopupRef = useRef<maplibregl.Popup | null>(null);
  const [stopPopupHost, setStopPopupHost] = useState<HTMLDivElement | null>(
    null
  );
  const [spotlightPos, setSpotlightPos] = useState<{
    x: number;
    y: number;
    mapW: number;
    mapH: number;
  } | null>(null);
  const fallbackAppliedRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);

  const isStop6SpotlightPin = guidedDemo?.stepId === "ch2_select_stop6";
  const isStop6SpotlightPopup =
    guidedDemo?.stepId === "ch2_click_skip" ||
    guidedDemo?.stepId === "ch2_apply_skip";

  const onSelectCandidateRef = useRef(onSelectCandidateFromMap);
  onSelectCandidateRef.current = onSelectCandidateFromMap;
  const onSelectDeliveryStopRef = useRef(onSelectDeliveryStop);
  onSelectDeliveryStopRef.current = onSelectDeliveryStop;
  const onCloseStopPopupRef = useRef(onCloseStopPopup);
  onCloseStopPopupRef.current = onCloseStopPopup;
  const selectedStopIndexRef = useRef<number | null>(selectedStopIndex);
  selectedStopIndexRef.current = selectedStopIndex;
  const isSkipLoadingRef = useRef<boolean>(Boolean(skipConfirmState?.isLoading));
  isSkipLoadingRef.current = Boolean(skipConfirmState?.isLoading);
  const lastHandledFocusSeqRef = useRef<number>(0);
  const lastHandledRouteFitIdRef = useRef<number>(0);

  const fitRouteBounds = (overridePadding?: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  }) => {
    const map = mapRef.current;
    if (!map || stops.length === 0) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const stop of stops) {
      bounds.extend(stop.coordinates);
    }
    for (const leg of baselineLegs) {
      for (const coord of leg.geometry.coordinates) {
        bounds.extend(coord);
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: overridePadding ?? {
          top: 136,
          right: 64,
          bottom: 96,
          left: 64,
        },
        maxZoom: 14.6,
        duration: 450,
      });
    }
  };

  // Initialize MapLibre instance
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_STYLE,
      center: [-121.9545, 37.308],
      zoom: 13.2,
      attributionControl: { compact: true },
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-right"
    );

    const ensureCustomSourcesAndLayers = () => {
      if (!map.getSource("baseline-legs")) {
        map.addSource("baseline-legs", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
      }
      if (!map.getSource("ghost-leg")) {
        map.addSource("ghost-leg", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
      }
      if (!map.getSource("added-detour")) {
        map.addSource("added-detour", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
      }
      if (!map.getSource("preview-detour")) {
        map.addSource("preview-detour", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
      }
      if (!map.getSource("candidate-points")) {
        map.addSource("candidate-points", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
      }

      // Baseline active legs
      if (!map.getLayer("baseline-legs-casing")) {
        map.addLayer({
          id: "baseline-legs-casing",
          type: "line",
          source: "baseline-legs",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#ffffff",
            "line-width": 7,
            "line-opacity": ["case", ["==", ["get", "dimmed"], true], 0.35, 0.85],
          },
        });
      }

      if (!map.getLayer("baseline-legs-line")) {
        map.addLayer({
          id: "baseline-legs-line",
          type: "line",
          source: "baseline-legs",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "recalculated"], true],
              "#4f46e5",
              "#2563eb",
            ],
            "line-width": [
              "case",
              ["==", ["get", "recalculated"], true],
              5,
              4.2,
            ],
            "line-opacity": ["case", ["==", ["get", "dimmed"], true], 0.28, 0.92],
          },
        });
      }

      // Ghost baseline leg being replaced by preview or added detour
      if (!map.getLayer("ghost-leg-line")) {
        map.addLayer({
          id: "ghost-leg-line",
          type: "line",
          source: "ghost-leg",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#64748b",
            "line-width": 3,
            "line-dasharray": [2, 2],
            "line-opacity": 0.65,
          },
        });
      }

      // Committed / Added Break Detour (solid emerald)
      if (!map.getLayer("added-detour-casing")) {
        map.addLayer({
          id: "added-detour-casing",
          type: "line",
          source: "added-detour",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#ffffff",
            "line-width": 8.5,
            "line-opacity": 0.95,
          },
        });
      }
      if (!map.getLayer("added-detour-line")) {
        map.addLayer({
          id: "added-detour-line",
          type: "line",
          source: "added-detour",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["coalesce", ["get", "lineColor"], "#059669"],
            "line-width": 5,
            "line-opacity": 0.98,
          },
        });
      }

      // Previewed Break Detour (bold dashed violet over amber halo)
      if (!map.getLayer("preview-detour-halo")) {
        map.addLayer({
          id: "preview-detour-halo",
          type: "line",
          source: "preview-detour",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#f59e0b",
            "line-width": 8,
            "line-opacity": 0.28,
          },
        });
      }
      if (!map.getLayer("preview-detour-line")) {
        map.addLayer({
          id: "preview-detour-line",
          type: "line",
          source: "preview-detour",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#7c3aed",
            "line-width": 4.5,
            "line-dasharray": [2.2, 1.5],
            "line-opacity": 0.98,
          },
        });
      }

      // Candidate Pins
      if (!map.getLayer("candidate-circles")) {
        map.addLayer({
          id: "candidate-circles",
          type: "circle",
          source: "candidate-points",
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "selected"], true],
              9.5,
              ["==", ["get", "fitStatus"], "fits"],
              6.5,
              5.5,
            ],
            "circle-color": ["get", "color"],
            "circle-stroke-color": [
              "case",
              ["==", ["get", "selected"], true],
              "#0f172a",
              "#ffffff",
            ],
            "circle-stroke-width": [
              "case",
              ["==", ["get", "selected"], true],
              3,
              2,
            ],
            "circle-opacity": [
              "case",
              ["==", ["get", "selected"], true],
              1,
              ["==", ["get", "fitStatus"], "over_budget"],
              0.72,
              0.94,
            ],
          },
        });
      }

      setMapReady(true);
    };

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
    });

    map.on("style.load", () => {
      ensureCustomSourcesAndLayers();
      fitRouteBounds();
    });

    map.on("error", (e) => {
      // Fallback cleanly to Carto Positron raster if OpenFreeMap style fails to load
      if (!fallbackAppliedRef.current && !map.isStyleLoaded()) {
        fallbackAppliedRef.current = true;
        console.warn("Map style error, falling back to Carto Positron:", e.error);
        map.setStyle(CARTO_POSITRON_FALLBACK_STYLE);
      }
    });

    map.on("mouseenter", "candidate-circles", (e) => {
      map.getCanvas().style.cursor = "pointer";
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const coords = feature.geometry.coordinates as [number, number];
      const props = feature.properties ?? {};
      const html = `
        <div style="font-size:12px;line-height:1.35;color:#0f172a;">
          <div style="font-weight:700;">${String(props.name ?? "")}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px;">
            ${String(props.summary ?? "")}
          </div>
        </div>
      `;
      popup.setLngLat(coords).setHTML(html).addTo(map);
    });

    map.on("mouseleave", "candidate-circles", () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    });

    map.on("click", "candidate-circles", (e) => {
      const feature = e.features?.[0];
      const id = feature?.properties?.id;
      if (typeof id === "string") {
        onSelectCandidateRef.current(id);
      }
    });

    // Clicking empty map area closes any open persistent delivery-stop popup (unless a live skip is in flight)
    map.on("click", (e) => {
      if (selectedStopIndexRef.current === null) return;
      if (isSkipLoadingRef.current) return;
      const hitCandidate = map.getLayer("candidate-circles")
        ? map.queryRenderedFeatures(e.point, { layers: ["candidate-circles"] })
        : [];
      if (hitCandidate.length > 0) return;
      onCloseStopPopupRef.current?.(false);
    });

    mapRef.current = map;

    return () => {
      popup.remove();
      stopActionPopupRef.current?.remove();
      stopActionPopupRef.current = null;
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current = [];
      breakMarkerRef.current?.remove();
      breakMarkerRef.current = null;
      proposedMarkerRef.current?.remove();
      proposedMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update fixed stop markers (S, 1..N)
  // - Standard numbered stop pins stay consistent across baseline & post-Apply replacement.
  // - Skipped stop renders as a muted/dimmed ghost marker ("6 (Skipped)") clearly off the active route.
  // - Pre-Apply previews highlight the target stop ("Replacing Stop X" or "Skipping Stop X") and adjacent bridge stops.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    stopMarkersRef.current.forEach((m) => m.remove());
    stopMarkersRef.current = [];
    const activeTooltips: maplibregl.Popup[] = [];

    for (let idx = 0; idx < stops.length; idx++) {
      const stop = stops[idx];
      const isStart = stop.role === "start";
      const isReplaced = replacedStopIndex === idx;
      const isSkipped = skippedStopIndex === idx;
      const isSelectedStop = selectedStopIndex === idx;
      const isPendingReplacement =
        proposedReplacement?.targetStopIndex === idx;
      const isPendingSkip = proposedSkip?.skippedStopIndex === idx;
      const isPendingBridgeAnchor =
        proposedSkip !== null &&
        proposedSkip !== undefined &&
        (proposedSkip.prevStopIndex === idx ||
          proposedSkip.nextStopIndex === idx);
      const isDemoHighlight =
        demoHighlightStopIndex === idx &&
        !isSkipped &&
        !isPendingSkip &&
        !isPendingReplacement &&
        !isSelectedStop;

      const wrapper = document.createElement("div");
      wrapper.style.display = "flex";
      wrapper.style.flexDirection = "column";
      wrapper.style.alignItems = "center";
      wrapper.style.pointerEvents = "auto";
      if (
        (isDemoHighlight && isStop6SpotlightPin) ||
        (isSelectedStop && isStop6SpotlightPopup)
      ) {
        wrapper.style.zIndex = "25";
      }

      const el = document.createElement("button");
      el.type = "button";
      el.className = isDemoHighlight
        ? demoHighlightStopTone === "indigo"
          ? "fixed-stop-marker fixed-stop-marker--demo-target-indigo"
          : "fixed-stop-marker fixed-stop-marker--demo-target"
        : "fixed-stop-marker";
      el.dataset.stopCode = stop.code;
      el.dataset.stopIndex = String(idx);
      if (isDemoHighlight) {
        el.dataset.demoHighlightPin = stop.code;
      }
      el.setAttribute(
        "aria-label",
        isStart
          ? `Start: ${stop.name}`
          : `Stop ${stop.code}: ${stop.name}${isSkipped ? " (Skipped)" : isReplaced ? " (Replaced)" : isDemoHighlight ? " (Next in guided demo)" : ""}`
      );
      el.setAttribute("aria-expanded", String(isSelectedStop));
      if (isSkipped) {
        el.dataset.skippedStopMarker = stop.code;
      }
      el.style.width = isSkipped ? "24px" : "28px";
      el.style.height = isSkipped ? "24px" : "28px";
      el.style.padding = "0";
      el.style.borderRadius = "9999px";
      el.style.display = "flex";
      el.style.alignItems = "center";
      el.style.justifyContent = "center";
      el.style.fontWeight = "800";
      el.style.fontSize = stop.code.length > 1 ? "11px" : "12px";
      el.style.color = isSkipped ? "#475569" : "#ffffff";
      el.style.backgroundColor = isSkipped
        ? "rgba(226, 232, 240, 0.92)"
        : isStart
          ? "#0f172a"
          : "#1d4ed8";
      el.style.border = isPendingSkip
        ? "3px dashed #e11d48"
        : isPendingReplacement ||
            (isDemoHighlight && demoHighlightStopTone === "amber")
          ? "3px solid #f59e0b"
          : isPendingBridgeAnchor ||
              isSelectedStop ||
              (isDemoHighlight && demoHighlightStopTone === "indigo")
            ? "3px solid #4f46e5"
            : isSkipped
              ? "2px dashed #64748b"
              : "2.5px solid #ffffff";
      el.style.boxShadow = isPendingSkip
        ? "0 0 0 4px rgba(225, 29, 72, 0.28), 0 3px 10px rgba(15, 23, 42, 0.35)"
        : isPendingReplacement ||
            (isDemoHighlight && demoHighlightStopTone === "amber")
          ? "0 0 0 4px rgba(245, 158, 11, 0.4), 0 3px 10px rgba(15, 23, 42, 0.35)"
          : isPendingBridgeAnchor ||
              isSelectedStop ||
              (isDemoHighlight && demoHighlightStopTone === "indigo")
            ? "0 0 0 4px rgba(79, 70, 229, 0.32), 0 3px 10px rgba(15, 23, 42, 0.35)"
            : isSkipped
              ? "0 1px 4px rgba(15, 23, 42, 0.2)"
              : "0 2px 8px rgba(15, 23, 42, 0.35)";
      el.style.opacity = isSkipped ? "0.78" : "1";
      el.style.textDecoration = isSkipped ? "line-through" : "none";
      el.style.cursor = "pointer";
      el.textContent = stop.code;
      wrapper.appendChild(el);

      const showDemoBottomTag = isDemoHighlight && !isStop6SpotlightPin;
      const hasBottomTag =
        isPendingReplacement || isPendingSkip || isSkipped || showDemoBottomTag;

      if (isPendingReplacement) {
        const tag = document.createElement("div");
        tag.dataset.replacingStopBadge = stop.code;
        tag.style.marginTop = "4px";
        tag.style.padding = "2px 7px";
        tag.style.borderRadius = "9999px";
        tag.style.backgroundColor = "#fef3c7";
        tag.style.border = "1.5px solid #d97706";
        tag.style.color = "#78350f";
        tag.style.fontSize = "10px";
        tag.style.fontWeight = "700";
        tag.style.whiteSpace = "nowrap";
        tag.style.boxShadow = "0 2px 6px rgba(15, 23, 42, 0.18)";
        tag.textContent = `Replacing Stop ${stop.code}`;
        wrapper.appendChild(tag);
      } else if (isPendingSkip) {
        const tag = document.createElement("div");
        tag.dataset.skippingStopBadge = stop.code;
        tag.style.marginTop = "4px";
        tag.style.padding = "2px 8px";
        tag.style.borderRadius = "9999px";
        tag.style.backgroundColor = "#ffe4e6";
        tag.style.border = "1.5px solid #e11d48";
        tag.style.color = "#881337";
        tag.style.fontSize = "10px";
        tag.style.fontWeight = "700";
        tag.style.whiteSpace = "nowrap";
        tag.style.boxShadow = "0 2px 6px rgba(15, 23, 42, 0.2)";
        tag.textContent = `Skipping Stop ${stop.code}`;
        wrapper.appendChild(tag);
      } else if (showDemoBottomTag) {
        const tag = document.createElement("div");
        tag.dataset.demoTargetBadge = stop.code;
        tag.style.pointerEvents = "none";
        tag.style.marginTop = "5px";
        tag.style.padding = "2px 8px";
        tag.style.borderRadius = "9999px";
        if (demoHighlightStopTone === "indigo") {
          tag.style.backgroundColor = "#eef2ff";
          tag.style.border = "1.5px solid #4f46e5";
          tag.style.color = "#312e81";
        } else {
          tag.style.backgroundColor = "#fef3c7";
          tag.style.border = "1.5px solid #d97706";
          tag.style.color = "#78350f";
        }
        tag.style.fontSize = "10px";
        tag.style.fontWeight = "700";
        tag.style.whiteSpace = "nowrap";
        tag.style.boxShadow = "0 2px 6px rgba(15, 23, 42, 0.2)";
        tag.textContent =
          demoHighlightStopBadge ?? `Next: Select Stop ${stop.code}`;
        wrapper.appendChild(tag);
      } else if (isSkipped) {
        const tag = document.createElement("div");
        tag.dataset.skippedStopBadge = stop.code;
        tag.style.marginTop = "3px";
        tag.style.padding = "1px 6px";
        tag.style.borderRadius = "9999px";
        tag.style.backgroundColor = "rgba(241, 245, 249, 0.95)";
        tag.style.border = "1px dashed #64748b";
        tag.style.color = "#475569";
        tag.style.fontSize = "9px";
        tag.style.fontWeight = "700";
        tag.style.whiteSpace = "nowrap";
        tag.textContent = `${stop.code} (Skipped)`;
        wrapper.appendChild(tag);
      }

      const tooltip = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 16,
      }).setHTML(
        `<div style="font-size:12px;color:#0f172a;">
          <div style="font-weight:700;">${
            isStart
              ? "Start (S)"
              : isSkipped
                ? `Stop ${stop.code} (Skipped)`
                : isReplaced
                  ? `Stop ${stop.code} (Replaced · Live OSRM)`
                  : `Fixed Stop ${stop.code}`
          }: ${stop.shortName}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px;">${
            stop.address
          }</div>
        </div>`
      );

      const marker = new maplibregl.Marker({
        element: wrapper,
        anchor: hasBottomTag ? "top" : "center",
        offset: hasBottomTag ? [0, isSkipped ? -12 : -14] : [0, 0],
      })
        .setLngLat(stop.coordinates)
        .addTo(map);

      el.addEventListener("mouseenter", () => {
        // Keep hover text-only and do not conflict with an open persistent popup on the same pin
        if (selectedStopIndexRef.current === idx) return;
        tooltip.setLngLat(stop.coordinates).addTo(map);
      });
      el.addEventListener("mouseleave", () => {
        tooltip.remove();
      });
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        tooltip.remove();
        onSelectDeliveryStopRef.current?.(idx, "pointer");
      });

      stopMarkersRef.current.push(marker);
      activeTooltips.push(tooltip);
    }

    return () => {
      activeTooltips.forEach((t) => t.remove());
    };
  }, [
    stops,
    replacedStopIndex,
    skippedStopIndex,
    selectedStopIndex,
    proposedReplacement,
    proposedSkip,
    demoHighlightStopIndex,
    demoHighlightStopTone,
    demoHighlightStopBadge,
    isStop6SpotlightPin,
    isStop6SpotlightPopup,
    mapReady,
  ]);

  // Track Stop 6 screen coordinates live during the Driver.js-style pin spotlight
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !mapReady ||
      !isStop6SpotlightPin ||
      demoHighlightStopIndex === null
    ) {
      setSpotlightPos(null);
      return;
    }

    const stop = stops[demoHighlightStopIndex];
    if (!stop) {
      setSpotlightPos(null);
      return;
    }

    const updatePosition = () => {
      const canvas = map.getCanvas();
      const pt = map.project(stop.coordinates);
      setSpotlightPos({
        x: pt.x,
        y: pt.y,
        mapW: canvas.clientWidth,
        mapH: canvas.clientHeight,
      });
    };

    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    map.on("move", updatePosition);
    map.on("zoom", updatePosition);
    map.on("resize", updatePosition);
    map.on("moveend", updatePosition);

    return () => {
      cancelAnimationFrame(raf);
      map.off("move", updatePosition);
      map.off("zoom", updatePosition);
      map.off("resize", updatePosition);
      map.off("moveend", updatePosition);
    };
  }, [isStop6SpotlightPin, demoHighlightStopIndex, stops, mapReady]);

  // Persistent, Clickable Action Popup Anchored to the Selected Delivery Pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || selectedStopIndex === null) {
      stopActionPopupRef.current?.remove();
      stopActionPopupRef.current = null;
      setStopPopupHost(null);
      return;
    }

    const stop = stops[selectedStopIndex];
    if (!stop) {
      stopActionPopupRef.current?.remove();
      stopActionPopupRef.current = null;
      setStopPopupHost(null);
      return;
    }

    // Gently pan the pin into view if it is off-screen or too close to the map edge for the popup
    const canvas = map.getCanvas();
    const viewW = canvas.clientWidth;
    const viewH = canvas.clientHeight;
    const projected = map.project(stop.coordinates);
    const needsPan =
      projected.x < 160 ||
      projected.x > viewW - 160 ||
      projected.y < 185 ||
      projected.y > viewH - 135;

    if (needsPan) {
      map.easeTo({
        center: stop.coordinates,
        duration: 320,
      });
    }

    const host = document.createElement("div");
    const actionPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      maxWidth: "356px",
      offset: 18,
      className: "stop-action-map-popup",
    })
      .setLngLat(stop.coordinates)
      .setDOMContent(host)
      .addTo(map);

    stopActionPopupRef.current?.remove();
    stopActionPopupRef.current = actionPopup;
    setStopPopupHost(host);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (resolveStopKeyboardAction(event.key, "card") === "close") {
        if (isSkipLoadingRef.current) return;
        event.preventDefault();
        onCloseStopPopupRef.current?.(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      actionPopup.remove();
      if (stopActionPopupRef.current === actionPopup) {
        stopActionPopupRef.current = null;
      }
      setStopPopupHost(null);
    };
  }, [selectedStopIndex, stops, mapReady]);

  // Keep the persistent stop popup cleanly inside the map viewport when it opens,
  // transitions into Skip confirmation, shows an inline error, or after map animations settle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !stopPopupHost || selectedStopIndex === null) {
      return;
    }

    let rafId: number | null = null;
    const nudgePopupIntoViewport = () => {
      const popupEl = stopActionPopupRef.current?.getElement();
      const mapEl = containerRef.current;
      if (!popupEl || !mapEl) return;

      const mapRect = mapEl.getBoundingClientRect();
      const popRect = popupEl.getBoundingClientRect();
      if (popRect.width === 0 || popRect.height === 0) return;

      const padX = 16;
      const padTop = 16;
      const padBottom = 56;

      let dx = 0;
      let dy = 0;
      if (popRect.left < mapRect.left + padX) {
        dx = popRect.left - (mapRect.left + padX);
      } else if (popRect.right > mapRect.right - padX) {
        dx = popRect.right - (mapRect.right - padX);
      }
      if (popRect.top < mapRect.top + padTop) {
        dy = popRect.top - (mapRect.top + padTop);
      } else if (popRect.bottom > mapRect.bottom - padBottom) {
        dy = popRect.bottom - (mapRect.bottom - padBottom);
      }

      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        map.panBy([dx, dy], { duration: 240 });
      }
    };

    const scheduleCheck = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(nudgePopupIntoViewport);
    };

    scheduleCheck();
    map.once("moveend", scheduleCheck);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      map.off("moveend", scheduleCheck);
    };
  }, [
    stopPopupHost,
    selectedStopIndex,
    selectedStopMode,
    skipConfirmState?.error,
    mapReady,
  ]);

  // Keyboard focus handoff into the stop popup when opened from an eligible itinerary row
  // or transitioning between overview and inline Skip confirmation via keyboard.
  useEffect(() => {
    if (
      !stopPopupHost ||
      selectedStopIndex === null ||
      stopPopupFocusRequestId === 0 ||
      lastHandledFocusSeqRef.current === stopPopupFocusRequestId
    ) {
      return;
    }

    const eligibility = getStopActionEligibility({
      stops,
      stopIndex: selectedStopIndex,
      activeDispatchEdit,
    });
    const selector = getPopupInitialFocusSelector(
      selectedStopMode,
      eligibility
    );
    lastHandledFocusSeqRef.current = stopPopupFocusRequestId;
    if (!selector) return;

    const target = stopPopupHost.querySelector<HTMLElement>(selector);
    if (target) {
      target.focus({ preventScroll: true });
    }
  }, [
    stopPopupHost,
    selectedStopIndex,
    selectedStopMode,
    stopPopupFocusRequestId,
    stops,
    activeDispatchEdit,
  ]);

  // Pre-Apply Skip Preview Auto-Fit (ZERO route changes, ZERO OSRM calls)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !proposedSkip) return;

    const currentBounds = map.getBounds();
    const west = currentBounds.getWest();
    const east = currentBounds.getEast();
    const south = currentBounds.getSouth();
    const north = currentBounds.getNorth();
    const lonPad = (east - west) * 0.14;
    const latPad = (north - south) * 0.16;

    const isComfortablyVisible = ([lon, lat]: [number, number]) =>
      lon >= west + lonPad &&
      lon <= east - lonPad &&
      lat >= south + latPad &&
      lat <= north - latPad;

    const points = [
      proposedSkip.prevStop.coordinates,
      proposedSkip.skippedStop.coordinates,
      proposedSkip.nextStop.coordinates,
    ];

    if (points.some((pt) => !isComfortablyVisible(pt))) {
      const fit = new maplibregl.LngLatBounds();
      for (const pt of points) {
        fit.extend(pt);
      }
      map.fitBounds(fit, {
        padding: { top: 140, right: 120, bottom: 110, left: 120 },
        maxZoom: 14.3,
        duration: 500,
      });
    }
  }, [proposedSkip, mapReady]);

  // Pre-Apply Proposed Replacement Pin & Auto-Fit (ZERO route changes, ZERO OSRM calls)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    proposedMarkerRef.current?.remove();
    proposedMarkerRef.current = null;

    if (!proposedReplacement) return;

    const { targetStop, landmark } = proposedReplacement;

    const container = document.createElement("div");
    container.dataset.proposedReplacementPin = landmark.id;
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.alignItems = "center";
    container.style.pointerEvents = "none";

    // Clearly labeled pill anchored right above the proposed pin
    const label = document.createElement("div");
    label.style.marginBottom = "5px";
    label.style.padding = "3px 9px";
    label.style.borderRadius = "9999px";
    label.style.backgroundColor = "#312e81";
    label.style.color = "#ffffff";
    label.style.border = "1.5px dashed #fbbf24";
    label.style.fontSize = "11px";
    label.style.fontWeight = "700";
    label.style.whiteSpace = "nowrap";
    label.style.boxShadow = "0 4px 12px rgba(15, 23, 42, 0.28)";
    label.textContent = `Proposed replacement · ${landmark.shortName}`;
    container.appendChild(label);

    // Distinct dashed double-ring target pin (cannot be confused with numbered stops or break dots)
    const pinOuter = document.createElement("div");
    pinOuter.style.width = "30px";
    pinOuter.style.height = "30px";
    pinOuter.style.borderRadius = "9999px";
    pinOuter.style.backgroundColor = "rgba(255, 255, 255, 0.96)";
    pinOuter.style.border = "2.5px dashed #d97706";
    pinOuter.style.display = "flex";
    pinOuter.style.alignItems = "center";
    pinOuter.style.justifyContent = "center";
    pinOuter.style.boxShadow =
      "0 0 0 4px rgba(79, 70, 229, 0.24), 0 4px 12px rgba(15, 23, 42, 0.3)";

    const pinInner = document.createElement("div");
    pinInner.style.width = "12px";
    pinInner.style.height = "12px";
    pinInner.style.borderRadius = "9999px";
    pinInner.style.backgroundColor = "#4f46e5";
    pinInner.style.border = "2px solid #ffffff";
    pinOuter.appendChild(pinInner);
    container.appendChild(pinOuter);

    proposedMarkerRef.current = new maplibregl.Marker({
      element: container,
      anchor: "bottom",
      offset: [0, 15],
    })
      .setLngLat(landmark.coordinates)
      .addTo(map);

    // Bring both the original stop and proposed replacement comfortably into view if needed
    const currentBounds = map.getBounds();
    const west = currentBounds.getWest();
    const east = currentBounds.getEast();
    const south = currentBounds.getSouth();
    const north = currentBounds.getNorth();
    const lonPad = (east - west) * 0.14;
    const latPad = (north - south) * 0.16;

    const isComfortablyVisible = ([lon, lat]: [number, number]) =>
      lon >= west + lonPad &&
      lon <= east - lonPad &&
      lat >= south + latPad &&
      lat <= north - latPad;

    if (
      !isComfortablyVisible(targetStop.coordinates) ||
      !isComfortablyVisible(landmark.coordinates)
    ) {
      const fit = new maplibregl.LngLatBounds();
      fit.extend(targetStop.coordinates);
      fit.extend(landmark.coordinates);
      map.fitBounds(fit, {
        padding: { top: 140, right: 120, bottom: 110, left: 120 },
        maxZoom: 14.3,
        duration: 500,
      });
    }
  }, [proposedReplacement, mapReady]);

  // Auto-fit bounds smoothly whenever the active preset or imported route changes.
  // Resize first when the docked demo bar toggles so MapLibre computes bounds against
  // the actual map height and keeps highlighted stops + badges cleanly above the legend at 1280x720.
  const hasDemoBar = Boolean(isDemoMode && guidedDemo);
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.resize();
    fitRouteBounds(
      hasDemoBar ? { top: 112, right: 64, bottom: 122, left: 64 } : undefined
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, mapReady]);

  // Resize MapLibre canvas cleanly when the docked demo instruction bar appears, changes height, or disappears
  const demoUsesInlineCallout = Boolean(guidedDemo?.usesInlineCallout);
  useEffect(() => {
    if (!mapReady) return;
    const raf = requestAnimationFrame(() => {
      mapRef.current?.resize();
    });
    return () => cancelAnimationFrame(raf);
  }, [hasDemoBar, demoUsesInlineCallout, mapReady]);

  // Fit the full current route (including any committed break detour & pin) once after
  // Add Break or Dismiss preview, without overriding subsequent manual pan/zoom or unrelated updates.
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !mapReady ||
      routeFitRequestId === 0 ||
      lastHandledRouteFitIdRef.current === routeFitRequestId
    ) {
      return;
    }

    lastHandledRouteFitIdRef.current = routeFitRequestId;

    const coords = collectRouteFitCoordinates({
      stops,
      baselineLegs,
      addedBreakGeometry: addedBreak?.geometry ?? null,
      addedBreakCoordinates: addedBreak ? addedBreakCoordinates : null,
    });
    if (coords.length === 0) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of coords) {
      bounds.extend(coord);
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: hasDemoBar
          ? { top: 112, right: 64, bottom: 122, left: 64 }
          : { top: 136, right: 64, bottom: 96, left: 64 },
        maxZoom: 14.6,
        duration: 450,
      });
    }
  }, [
    routeFitRequestId,
    mapReady,
    stops,
    baselineLegs,
    addedBreak,
    addedBreakCoordinates,
    hasDemoBar,
  ]);

  // On larger routes (e.g. 10 stops), gently frame the previewed leg + break stop for clarity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !previewBreak?.geometry) return;
    if (baselineLegs.length <= 4) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of previewBreak.geometry.coordinates) {
      bounds.extend(coord);
    }
    const baseLeg = baselineLegs.find(
      (b) => b.legIndex === previewBreak.legIndex
    );
    if (baseLeg) {
      for (const coord of baseLeg.geometry.coordinates) {
        bounds.extend(coord);
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: { top: 120, right: 90, bottom: 110, left: 90 },
        maxZoom: 14.3,
        duration: 450,
      });
    }
  }, [previewBreak, baselineLegs, mapReady]);

  // Update GeoJSON sources for baseline, ghost, preview, added, and candidate pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getSource("baseline-legs")) return;

    const replacedLegs = new Set<LegIndex>();
    if (previewBreak?.geometry) {
      replacedLegs.add(previewBreak.legIndex);
    }
    if (addedBreak?.geometry) {
      replacedLegs.add(addedBreak.legIndex);
    }

    const isPreviewActive = Boolean(previewBreak?.geometry);

    // 1. Baseline legs (exclude legs currently replaced by preview/added; dim unchanged during preview)
    const changedSet = new Set<number>(liveRecalcLegIndices ?? []);
    const baselineFeatures = baselineLegs
      .filter((leg) => !replacedLegs.has(leg.legIndex))
      .map((leg) => ({
        type: "Feature" as const,
        properties: {
          legIndex: leg.legIndex,
          dimmed: isPreviewActive,
          recalculated: changedSet.has(leg.legIndex),
        },
        geometry: leg.geometry,
      }));

    (map.getSource("baseline-legs") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: baselineFeatures,
    });

    // 2. Ghost line for the original baseline leg being modified
    const ghostFeatures = baselineLegs
      .filter((leg) => replacedLegs.has(leg.legIndex))
      .map((leg) => ({
        type: "Feature" as const,
        properties: { legIndex: leg.legIndex },
        geometry: leg.geometry,
      }));

    (map.getSource("ghost-leg") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: ghostFeatures,
    });

    // 3. Added break solid route (emerald when Fits budget, amber when Tight, rose when Over budget)
    const addedLineColor =
      addedBreak?.fitStatus === "over_budget"
        ? "#e11d48"
        : addedBreak?.fitStatus === "tight"
          ? "#d97706"
          : "#059669";

    const addedFeatures =
      addedBreak?.geometry &&
      (!previewBreak || previewBreak.legIndex !== addedBreak.legIndex)
        ? [
            {
              type: "Feature" as const,
              properties: {
                placeId: addedBreak.placeId,
                lineColor: addedLineColor,
              },
              geometry: addedBreak.geometry,
            },
          ]
        : [];

    (map.getSource("added-detour") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: addedFeatures,
    });

    // 4. Preview break dashed violet route
    const previewFeatures = previewBreak?.geometry
      ? [
          {
            type: "Feature" as const,
            properties: { placeId: previewBreak.placeId },
            geometry: previewBreak.geometry,
          },
        ]
      : [];

    (map.getSource("preview-detour") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: previewFeatures,
    });

    // 5. Candidate Pins
    const candidateFeatures = candidates.map((c) => ({
      type: "Feature" as const,
      properties: {
        id: c.place.id,
        name: c.place.name,
        fitStatus: c.fitStatus,
        selected:
          c.place.id === selectedCandidateId ||
          c.place.id === previewBreak?.placeId ||
          c.place.id === addedBreak?.placeId,
        color: fitStatusColor(c.fitStatus),
        summary: c.selectedLeg.routeAvailable
          ? `Leg ${c.selectedLeg.legIndex} · ${formatAddedDrive(
              c.addedDriveSec
            )} drive · ${formatBreakTimeLeftCompact(
              c.timeLeftSec,
              minStopMin * 60
            )}`
          : "Route unavailable",
      },
      geometry: {
        type: "Point" as const,
        coordinates: c.place.coordinates,
      },
    }));

    (map.getSource("candidate-points") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: candidateFeatures,
    });

    // 6. Distinct Break Marker ("B" for Added, or "P" ring for Preview)
    breakMarkerRef.current?.remove();
    breakMarkerRef.current = null;

    const highlightedBreak = previewBreak ?? addedBreak;
    if (highlightedBreak) {
      const targetCandidate = candidates.find(
        (c) => c.place.id === highlightedBreak.placeId
      );
      if (targetCandidate) {
        const isCommittedMarker =
          Boolean(addedBreak) &&
          addedBreak?.placeId === highlightedBreak.placeId &&
          !previewBreak;
        const el = document.createElement("div");
        el.style.width = "30px";
        el.style.height = "30px";
        el.style.borderRadius = "9999px";
        el.style.display = "flex";
        el.style.alignItems = "center";
        el.style.justifyContent = "center";
        el.style.fontWeight = "800";
        el.style.fontSize = "12px";
        el.style.color = "#ffffff";
        el.style.backgroundColor = isCommittedMarker
          ? addedBreak?.fitStatus === "over_budget"
            ? "#e11d48"
            : addedBreak?.fitStatus === "tight"
              ? "#d97706"
              : "#059669"
          : "#7c3aed";
        el.style.border = isCommittedMarker
          ? "3px solid #ffffff"
          : "3px solid #fef3c7";
        el.style.boxShadow = "0 3px 10px rgba(15, 23, 42, 0.35)";
        el.textContent = "B";

        breakMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat(targetCandidate.place.coordinates)
          .addTo(map);
      }
    }
  }, [
    baselineLegs,
    candidates,
    previewBreak,
    addedBreak,
    liveRecalcLegIndices,
    minStopMin,
    selectedCandidateId,
    mapReady,
  ]);

  const previewTimeLeftCompact =
    previewBreak?.timeLeftSec !== null && previewBreak?.timeLeftSec !== undefined
      ? formatBreakTimeLeftCompact(previewBreak.timeLeftSec, minStopMin * 60)
      : null;
  const previewWarning = previewBreak
    ? formatBreakConstraintWarning(
        previewBreak.fitStatus,
        previewBreak.timeLeftSec,
        minStopMin * 60
      )
    : null;

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-slate-100">
      {/* Guided Walkthrough Progress & Next-Step Bar (docked above map; never covers pins or controls) */}
      {isDemoMode && guidedDemo && (
        <div
          role="status"
          data-testid="sample-guide-prompt"
          data-sample-phase={guidedDemo.stepId}
          data-demo-stage={guidedDemo.stage}
          className={`shrink-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b px-3.5 py-2 text-xs ${
            guidedDemo.stage === "complete"
              ? "border-emerald-300 bg-emerald-50 text-emerald-950"
              : guidedDemo.isRoutingError || guidedDemo.isOffScript
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-indigo-200 bg-indigo-50 text-indigo-950"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span
              data-testid="demo-progress-label"
              className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                guidedDemo.stage === "complete"
                  ? "bg-emerald-700 text-white"
                  : guidedDemo.isRoutingError || guidedDemo.isOffScript
                    ? "bg-amber-600 text-white"
                    : "bg-indigo-600 text-white"
              }`}
            >
              {guidedDemo.progressLabel} · {guidedDemo.chapterTitle}
            </span>
            {!guidedDemo.usesInlineCallout && (
              <p className="font-semibold leading-snug">{guidedDemo.message}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {onReplayDemo && (
              <button
                type="button"
                data-testid="demo-replay"
                onClick={onReplayDemo}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
              >
                Replay Demo
              </button>
            )}

            {onExitDemoToPlanner && (
              <button
                type="button"
                data-testid="demo-back-to-planner"
                onClick={onExitDemoToPlanner}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  guidedDemo.stage === "complete"
                    ? "bg-emerald-700 text-white hover:bg-emerald-800"
                    : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                Back to Planner
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative flex-1 min-h-[340px] bg-slate-100">
        <div
          ref={containerRef}
          className="h-full w-full"
          role="region"
          aria-label="Interactive delivery route and break candidate map"
        />

        {/* Non-blocking Driver.js-style spotlight scrim + beside-pin callout for Add Break -> Stop 6 -> Skip handoff */}
        {isStop6SpotlightPin && spotlightPos && guidedDemo && (
          <>
            <svg
              data-testid="demo-spotlight-scrim"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[15] h-full w-full"
            >
              <defs>
                <mask id="demo-stop6-spotlight-mask">
                  <rect width="100%" height="100%" fill="white" />
                  <circle
                    cx={spotlightPos.x}
                    cy={spotlightPos.y}
                    r={27}
                    fill="black"
                  />
                </mask>
              </defs>
              <rect
                width="100%"
                height="100%"
                fill="rgba(15, 23, 42, 0.46)"
                mask="url(#demo-stop6-spotlight-mask)"
              />
            </svg>

            {(() => {
              const cardW = 264;
              const gapFromCenter = 28;
              const placeOnLeft = spotlightPos.x >= cardW + gapFromCenter + 16;
              const left = placeOnLeft
                ? Math.max(12, spotlightPos.x - gapFromCenter - cardW)
                : Math.min(
                    Math.max(12, spotlightPos.mapW - cardW - 12),
                    spotlightPos.x + gapFromCenter
                  );
              const top = Math.min(
                Math.max(16, spotlightPos.y - 38),
                Math.max(16, spotlightPos.mapH - 124)
              );
              const arrowTop = Math.min(
                Math.max(16, spotlightPos.y - top - 5),
                56
              );

              return (
                <div
                  role="note"
                  data-testid="demo-stop-callout"
                  style={{ left: `${left}px`, top: `${top}px`, width: `${cardW}px` }}
                  className="pointer-events-none absolute z-[26] rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xl"
                >
                  <span
                    aria-hidden="true"
                    style={{ top: `${arrowTop}px` }}
                    className={`absolute h-2.5 w-2.5 rotate-45 bg-white ${
                      placeOnLeft
                        ? "-right-[6px] border-t border-r border-slate-200"
                        : "-left-[6px] border-b border-l border-slate-200"
                    }`}
                  />
                  <div className="mb-1 flex items-center gap-1.5">
                    <span className="inline-flex items-center rounded bg-amber-500 px-1.5 py-0.2 text-[10px] font-bold uppercase tracking-wider text-amber-950">
                      {guidedDemo.progressLabel}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Next step
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 leading-snug">
                    {guidedDemo.message}
                  </p>
                </div>
              );
            })()}
          </>
        )}

        {isStop6SpotlightPopup && (
          <div
            data-testid="demo-spotlight-scrim"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[15] bg-slate-900/38 transition-opacity"
          />
        )}

      {/* Top-Center Floating Route State Banner (Previewing OR Added) */}
      {previewBreak ? (
        <div className="pointer-events-auto absolute top-3 left-1/2 z-10 -translate-x-1/2 max-w-[92%]">
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-amber-300 bg-white/95 px-3.5 py-2 shadow-lg backdrop-blur-xs">
            <span className="inline-flex items-center rounded-md bg-violet-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              Previewing
            </span>
            <div className="text-xs text-slate-900">
              <div>
                <strong className="font-bold">{previewBreak.placeName}</strong>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-semibold text-violet-800 tabular-nums">
                  {formatAddedDrive(previewBreak.addedDriveSec)} drive
                </span>
                {previewTimeLeftCompact && (
                  <>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="font-semibold text-slate-700 tabular-nums">
                      {previewTimeLeftCompact}
                    </span>
                  </>
                )}
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-slate-600">
                  Leg {previewBreak.legIndex}
                </span>
              </div>
              {previewWarning && (
                <div
                  className={`mt-0.5 text-[11px] font-semibold tabular-nums ${
                    previewBreak.fitStatus === "over_budget"
                      ? "text-rose-700"
                      : "text-amber-800"
                  }`}
                >
                  {previewWarning}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                data-testid="map-preview-add-break"
                data-demo-next={
                  guidedDemo?.targetControl === "safeway_add"
                    ? "safeway_add"
                    : undefined
                }
                disabled={!previewBreak.geometry}
                onClick={onAddPreviewBreak}
                className={`inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40 ${
                  guidedDemo?.targetControl === "safeway_add"
                    ? "demo-next-ring"
                    : ""
                }`}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {guidedDemo?.targetControl === "safeway_add"
                  ? "Next: Add Break"
                  : "Add Break"}
              </button>
              <button
                type="button"
                onClick={onDismissPreview}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Dismiss
              </button>
            </div>
          </div>
        </div>
      ) : addedBreak ? (
        (() => {
          const warning = getActiveBreakWarning(
            addedBreak.fitStatus,
            addedBreak.timeLeftSec,
            minStopMin * 60
          );
          const isOver = addedBreak.fitStatus === "over_budget";
          const isTight = addedBreak.fitStatus === "tight";
          const isUnavailable = addedBreak.fitStatus === "route_unavailable";
          const addedTimeLeftCompact =
            addedBreak.timeLeftSec !== null
              ? formatBreakTimeLeftCompact(
                  addedBreak.timeLeftSec,
                  minStopMin * 60
                )
              : null;

          const containerClasses = isOver
            ? "border-rose-400 bg-rose-950/95 text-white"
            : isTight
              ? "border-amber-400 bg-amber-950/95 text-white"
              : isUnavailable
                ? "border-slate-400 bg-slate-900/95 text-white"
                : "border-emerald-400 bg-emerald-950/95 text-white";

          const badgeClasses = isOver
            ? "bg-rose-500 text-white"
            : isTight
              ? "bg-amber-400 text-amber-950"
              : isUnavailable
                ? "bg-slate-400 text-slate-950"
                : "bg-emerald-500 text-emerald-950";

          const badgeText = isOver
            ? "Break Added · Over Budget"
            : isTight
              ? "Break Added · Tight"
              : isUnavailable
                ? "Break Added · Route Unavailable"
                : "Break Added";

          return (
            <div
              className={`pointer-events-auto absolute top-3 left-1/2 z-10 -translate-x-1/2 max-w-[92%] transition-opacity duration-200 ${
                isStop6SpotlightPin || isStop6SpotlightPopup
                  ? "opacity-25 hover:opacity-90"
                  : ""
              }`}
            >
              <div
                role={warning ? "status" : undefined}
                className={`flex flex-wrap items-center gap-2.5 rounded-xl border px-3.5 py-2 shadow-lg backdrop-blur-xs ${containerClasses}`}
              >
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${badgeClasses}`}
                >
                  {warning ? (
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  )}
                  {badgeText}
                </span>
                <div className="text-xs">
                  <strong className="font-bold">{addedBreak.placeName}</strong>
                  <span className="mx-1.5 opacity-50">·</span>
                  <span className="tabular-nums">
                    Leg {addedBreak.legIndex} (
                    {formatAddedDrive(addedBreak.addedDriveSec)} drive
                    {addedTimeLeftCompact ? ` · ${addedTimeLeftCompact}` : ""})
                  </span>
                  {recheckNote && (
                    <div className="mt-0.5 text-[11px] font-semibold text-indigo-200">
                      {recheckNote}
                    </div>
                  )}
                  {warning && (
                    <div
                      className={`mt-0.5 text-[11px] font-semibold ${
                        isOver ? "text-rose-200" : "text-amber-200"
                      }`}
                    >
                      {warning}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onRemoveAddedBreak}
                  className="ml-auto inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Remove
                </button>
              </div>
            </div>
          );
        })()
      ) : null}

      {/* Top-Right Reset View Button */}
      <button
        type="button"
        onClick={() => fitRouteBounds()}
        aria-label="Reset map view to fit all fixed delivery stops"
        className={`absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition-opacity duration-200 ${
          isStop6SpotlightPin || isStop6SpotlightPopup
            ? "opacity-35 hover:opacity-95"
            : ""
        }`}
      >
        <Compass className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
        Fit Route
      </button>

      {/* Bottom-Left Compact Floating Legend (positioned cleanly above bottom-right attribution bar & clear of zoom controls) */}
      <aside
        aria-label="Map legend"
        data-testid="map-legend"
        className="absolute bottom-11 left-3 z-10 max-w-[calc(100%-72px)] rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs"
      >
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-4 rounded bg-blue-600" aria-hidden="true" />
            <span className="font-medium text-slate-700">Baseline</span>
          </div>
          {liveRecalcLegendLabel && (
            <div className="flex items-center gap-1.5">
              <span
                className="inline-block h-1.5 w-4 rounded bg-indigo-600"
                aria-hidden="true"
              />
              <span className="font-medium text-indigo-800">
                {liveRecalcLegendLabel}
              </span>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-0 w-4 border-t-2 border-dashed border-violet-600"
              aria-hidden="true"
            />
            <span className="font-medium text-slate-700">Previewed Detour</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-4 rounded bg-emerald-600" aria-hidden="true" />
            <span className="font-medium text-slate-700">Added Break</span>
          </div>
          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
            |
          </span>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1 text-slate-700">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 border border-white shadow-2xs" aria-hidden="true" />
              Fits budget
            </span>
            <span className="inline-flex items-center gap-1 text-slate-700">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500 border border-white shadow-2xs" aria-hidden="true" />
              Tight
            </span>
            <span className="inline-flex items-center gap-1 text-slate-700">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-400 border border-white shadow-2xs" aria-hidden="true" />
              Over Budget
            </span>
          </div>
        </div>
      </aside>

      {/* Persistent, Clickable Action Popup Portal Anchored to the Selected Delivery Pin */}
      {stopPopupHost &&
        selectedStopIndex !== null &&
        (() => {
          const eligibility = getStopActionEligibility({
            stops,
            stopIndex: selectedStopIndex,
            activeDispatchEdit,
          });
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

          const pillCls =
            status === "start"
              ? "bg-slate-800 text-white"
              : status === "skipped"
                ? "border border-amber-300 bg-amber-100 text-amber-900 line-through"
                : status === "replaced"
                  ? "bg-indigo-600 text-white"
                  : "bg-blue-600 text-white";

          const isConfirmingSkip =
            selectedStopMode === "skip" && canSkip && Boolean(skipConfirmState);

          const handlePopupKeyDown = (
            event: React.KeyboardEvent<HTMLDivElement>
          ) => {
            if (event.key !== "Tab") return;
            const focusables = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
              )
            );
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = document.activeElement as HTMLElement | null;
            if (event.shiftKey) {
              if (active === first || !event.currentTarget.contains(active)) {
                event.preventDefault();
                last.focus();
              }
            } else if (
              active === last ||
              !event.currentTarget.contains(active)
            ) {
              event.preventDefault();
              first.focus();
            }
          };

          return createPortal(
            <div
              role="dialog"
              aria-label={
                isConfirmingSkip
                  ? `Confirm skipping Stop ${stop.code}: ${stop.name}`
                  : `Stop ${stop.code} actions: ${stop.name}`
              }
              data-testid="stop-pin-popup"
              data-stop-index={selectedStopIndex}
              data-stop-mode={isConfirmingSkip ? "skip" : "overview"}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={handlePopupKeyDown}
              className="min-w-[272px] max-w-[324px] text-left text-slate-900 space-y-2.5"
            >
              {/* Stop Header (matches Add Break preview pill + typography) */}
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${pillCls}`}
                    >
                      {status === "start" ? "Start" : `Stop ${stop.code}`}
                    </span>
                    <span className="text-xs font-bold text-slate-900 leading-snug">
                      {stop.name}
                    </span>
                    {status === "skipped" && (
                      <span className="inline-flex shrink-0 items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                        Skipped
                      </span>
                    )}
                    {status === "replaced" && (
                      <span className="inline-flex shrink-0 items-center rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
                        Replaced
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 leading-snug">
                    {stop.address}
                  </p>
                  {status === "replaced" &&
                    activeDispatchEdit?.kind === "replace" && (
                      <p className="mt-0.5 text-[11px] font-medium text-indigo-700">
                        Original: {activeDispatchEdit.originalStop.shortName}
                      </p>
                    )}
                </div>
                <button
                  type="button"
                  disabled={Boolean(skipConfirmState?.isLoading)}
                  onClick={() => onCloseStopPopup?.(true)}
                  aria-label="Close stop popup"
                  className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 transition-colors"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {isConfirmingSkip && skipConfirmState ? (
                <div className="space-y-2" data-testid="stop-popup-skip-confirm">
                  {skipConfirmState.currentEditSummary && (
                    <p className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950 leading-snug">
                      Replaces current edit ({skipConfirmState.currentEditSummary}).
                    </p>
                  )}

                  <p className="text-[11px] leading-snug text-slate-700">
                    Bridge{" "}
                    <strong className="font-semibold text-slate-900">
                      Stop {skipConfirmState.prevStopCode} → Stop{" "}
                      {skipConfirmState.nextStopCode}
                    </strong>{" "}
                    ({skipConfirmState.liveCallCount} live{" "}
                    {skipConfirmState.liveCallCount === 1 ? "call" : "calls"}) and
                    keep your finish target
                    {skipConfirmState.affectedBreakName
                      ? `, rechecking ${skipConfirmState.affectedBreakName} on the bridged leg.`
                      : skipConfirmState.activeBreakName &&
                          skipConfirmState.activeBreakLegIndex !== null
                        ? `. ${skipConfirmState.activeBreakName} on Leg ${skipConfirmState.activeBreakLegIndex} rechecks offline.`
                        : "."}
                  </p>

                  {skipConfirmState.error && (
                    <div
                      role="alert"
                      data-testid="stop-popup-skip-error"
                      className="flex items-start gap-1.5 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] leading-snug text-rose-950"
                    >
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
                        aria-hidden="true"
                      />
                      <span>{skipConfirmState.error}</span>
                    </div>
                  )}

                  {guidedDemo?.stepId === "ch2_apply_skip" && (
                    <p
                      data-testid="demo-popup-hint"
                      className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-950 leading-snug"
                    >
                      {guidedDemo.progressLabel} · {guidedDemo.message}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="stop-popup-apply-skip"
                      data-demo-next={
                        guidedDemo?.targetControl === "stop6_apply_skip"
                          ? "stop6_apply_skip"
                          : undefined
                      }
                      disabled={skipConfirmState.isLoading}
                      onClick={() =>
                        onConfirmSkipFromStopPopup?.(selectedStopIndex)
                      }
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-amber-400 bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-950 whitespace-nowrap hover:bg-amber-200 disabled:opacity-60 transition-colors ${
                        guidedDemo?.targetControl === "stop6_apply_skip"
                          ? "demo-next-ring"
                          : ""
                      }`}
                    >
                      {skipConfirmState.isLoading ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-800"
                            aria-hidden="true"
                          />
                          Skipping…
                        </>
                      ) : (
                        <>
                          <SkipForward
                            className="h-3.5 w-3.5 shrink-0 text-amber-800"
                            aria-hidden="true"
                          />
                          {skipConfirmState.error
                            ? "Retry Skip"
                            : "Apply Skip"}
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="stop-popup-cancel-skip"
                      disabled={skipConfirmState.isLoading}
                      onClick={(e) =>
                        onCancelSkipInStopPopup?.(
                          e.detail === 0 ? "keyboard" : "pointer"
                        )
                      }
                      className={`inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:opacity-40 transition-colors ${
                        guidedDemo?.stepId === "ch2_apply_skip"
                          ? "opacity-60 hover:opacity-100 focus-visible:opacity-100"
                          : ""
                      }`}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Ineligible explanation (Start / Final / Short route) */}
                  {ineligibleReason && (
                    <p
                      data-testid="stop-popup-ineligible"
                      className="flex items-start gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] leading-snug text-slate-600"
                    >
                      <Lock
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span>{ineligibleReason}</span>
                    </p>
                  )}

                  {/* Already-skipped Undo action */}
                  {canUndoSkip && activeDispatchEdit?.kind === "skip" && (
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-600 leading-snug">
                        Bridged Stop {activeDispatchEdit.prevStop.code} → Stop{" "}
                        {activeDispatchEdit.nextStop.code} live.
                      </p>
                      <button
                        type="button"
                        data-testid="stop-popup-undo"
                        onClick={() => {
                          onUndoDispatchEdit?.();
                          onCloseStopPopup?.(false);
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-400 bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-200 transition-colors"
                      >
                        <RotateCcw
                          className="h-3.5 w-3.5 text-amber-800"
                          aria-hidden="true"
                        />
                        Undo Skip (0 OSRM calls)
                      </button>
                    </div>
                  )}

                  {/* Already-replaced Revert action */}
                  {canRevertReplace && activeDispatchEdit?.kind === "replace" && (
                    <button
                      type="button"
                      data-testid="stop-popup-revert"
                      onClick={() => {
                        onUndoDispatchEdit?.();
                        onCloseStopPopup?.(false);
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Revert to {activeDispatchEdit.originalStop.shortName}
                    </button>
                  )}

                  {/* Explicit Stop-Numbered Actions: Amber Skip / Indigo Replace */}
                  {(canSkip || canReplace) && (
                    <div className="space-y-2">
                      {guidedDemo?.stepId === "ch2_click_skip" && (
                        <p
                          data-testid="demo-popup-hint"
                          className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-950 leading-snug"
                        >
                          {guidedDemo.progressLabel} · {guidedDemo.message}
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="stop-popup-skip"
                          data-demo-next={
                            guidedDemo?.targetControl === "stop6_skip"
                              ? "stop6_skip"
                              : undefined
                          }
                          disabled={!canSkip}
                          onClick={(e) =>
                            onStartSkipFromStopPopup?.(
                              selectedStopIndex,
                              e.detail === 0 ? "keyboard" : "pointer"
                            )
                          }
                          className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-amber-400 bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-950 whitespace-nowrap hover:bg-amber-200 disabled:opacity-40 transition-colors ${
                            guidedDemo?.targetControl === "stop6_skip"
                              ? "demo-next-ring"
                              : ""
                          }`}
                        >
                          <SkipForward
                            className="h-3.5 w-3.5 shrink-0 text-amber-800"
                            aria-hidden="true"
                          />
                          Skip Stop {stop.code}
                        </button>
                        <button
                          type="button"
                          data-testid="stop-popup-replace"
                          data-demo-next={
                            guidedDemo?.targetControl === "stop5_replace"
                              ? "stop5_replace"
                              : undefined
                          }
                          disabled={!canReplace}
                          onClick={(e) =>
                            onStartReplaceFromStopPopup?.(
                              selectedStopIndex,
                              e.detail === 0 ? "keyboard" : "pointer"
                            )
                          }
                          className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-indigo-600 bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:border-indigo-700 hover:bg-indigo-700 disabled:opacity-40 transition-colors ${
                            guidedDemo?.targetControl === "stop5_replace"
                              ? "demo-next-ring"
                              : guidedDemo?.stepId === "ch2_click_skip"
                                ? "opacity-40 hover:opacity-100 focus-visible:opacity-100"
                                : ""
                          }`}
                        >
                          <ArrowRightLeft
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          Replace Stop {stop.code}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>,
            stopPopupHost
          );
        })()}
      </div>
    </div>
  );
}
