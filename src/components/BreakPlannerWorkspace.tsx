"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Filter, Info, Search, X } from "lucide-react";
import type {
  BreakInsertionSelection,
  BreakNeed,
  CandidateLegRoute,
  EvaluatedCandidate,
  LegFilter,
  LegIndex,
  PresetId,
  RouteCachePayload,
} from "@/types/planner";
import { ROUTE_PRESETS } from "@/data/itinerary";
import { RoutePicker, type StarterChoice } from "@/components/RoutePicker";
import { evaluateAllCandidates } from "@/lib/evaluator";
import { formatBreakTimeLeftValue } from "@/lib/timeFormatting";
import { NEED_SHORT_LABELS } from "@/lib/categories";
import { validateAndMatchImportedRoute } from "@/lib/routeImport";
import {
  DEFAULT_REPLACEMENT_STOP_INDEX,
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  computeEffectiveSlackSec,
  makeBreakLegKey,
  type ActiveDeliveryReplacement,
} from "@/lib/replaceDelivery";
import {
  DEFAULT_SKIP_STOP_INDEX,
  buildEffectiveRouteWithSkip,
  type ActiveDeliverySkip,
  type ActiveDispatchEdit,
} from "@/lib/skipDelivery";
import {
  PLANNER_DEFAULT_BUDGET,
  ROUTE_LOAD_FILTER_RESET,
  SAMPLE_SCENARIO_CONFIG,
  capturePreDemoSnapshot,
  deriveGuidedDemoState,
  deriveProposedReplacementPreview,
  deriveProposedSkipPreview,
  findSampleSafewayCandidate,
  formatCurrentEditSummary,
  getDefaultBreakdownExpanded,
  getDefaultItineraryCompact,
  type GuidedDemoStage,
  type PreDemoPlannerSnapshot,
} from "@/lib/workspaceUi";
import {
  INITIAL_STOP_SELECTION,
  cancelSkipInStopPopup,
  closeSelectedStop,
  resolveReplacePanelFocusTarget,
  startActionFromStopPopup,
  toggleSelectedStop,
  type StopActivationSource,
  type StopSelectionState,
} from "@/lib/stopSelection";
import {
  HeaderBar,
  type ImportedRouteBannerState,
} from "@/components/HeaderBar";
import { DemoSpotlightOverlay } from "@/components/DemoSpotlightOverlay";
import { ItineraryStrip } from "@/components/ItineraryStrip";
import { ReplaceDeliveryPanel } from "@/components/ReplaceDeliveryPanel";
import { CandidateCard } from "@/components/CandidateCard";
import { CandidateInspector } from "@/components/CandidateInspector";
import {
  RouteMap,
  type StopPopupSkipConfirmState,
} from "@/components/RouteMap";

const NEED_OPTIONS: readonly BreakNeed[] = [
  "all",
  "coffee",
  "quick_food",
  "grocery_restroom",
];

interface BreakPlannerWorkspaceProps {
  presets: Record<PresetId, RouteCachePayload>;
  defaultPresetId?: PresetId;
}

function buildSelection(
  candidate: EvaluatedCandidate,
  legIndex: LegIndex
): BreakInsertionSelection {
  const legOpt =
    candidate.allLegs.find((l) => l.legIndex === legIndex) ??
    candidate.selectedLeg;
  return {
    placeId: candidate.place.id,
    placeName: candidate.place.name,
    primaryCategory: candidate.place.primaryCategory,
    legIndex: legOpt.legIndex,
    addedDriveSec: legOpt.addedDriveSec,
    timeLeftSec: legOpt.timeLeftSec,
    fitStatus: legOpt.status,
    geometry: legOpt.geometry,
  };
}

export function BreakPlannerWorkspace({
  presets,
  defaultPresetId = "campbell-4-deliveries",
}: BreakPlannerWorkspaceProps) {
  const [showRoutePicker, setShowRoutePicker] = useState(true);
  const [lastChoice, setLastChoice] = useState<StarterChoice | null>(null);

  // Active route preset / offline imported route
  const [activePresetId, setActivePresetId] =
    useState<PresetId>(defaultPresetId);
  const [routeSessionVersion, setRouteSessionVersion] = useState<number>(0);
  const [routeFitRequestId, setRouteFitRequestId] = useState<number>(0);
  const [importStatus, setImportStatus] =
    useState<ImportedRouteBannerState | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const activeCache = presets[activePresetId];

  // User controls (Original Slack stays anchored to the original finish target)
  const [slackMin, setSlackMin] = useState<number>(
    PLANNER_DEFAULT_BUDGET.slackMin
  );
  const [minStopMin, setMinStopMin] = useState<number>(
    PLANNER_DEFAULT_BUDGET.minStopMin
  );
  const [needFilter, setNeedFilter] = useState<BreakNeed>("all");
  const [legFilter, setLegFilter] = useState<LegFilter>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Unified live dispatch-change state (Replace Delivery OR Skip Delivery)
  const [activeDispatchEdit, setActiveDispatchEdit] =
    useState<ActiveDispatchEdit | null>(null);
  const [activeDispatchPanel, setActiveDispatchPanel] = useState<
    "none" | "replace"
  >("none");
  // Single shared stop-selection state (opened identically from numbered map pin or itinerary row)
  const [stopSelection, setStopSelection] = useState<StopSelectionState>(
    INITIAL_STOP_SELECTION
  );
  const [stopPopupFocusRequestId, setStopPopupFocusRequestId] =
    useState<number>(0);
  const [replacePanelFocusRequestId, setReplacePanelFocusRequestId] =
    useState<number>(0);
  const [replaceErrorFocusRequestId, setReplaceErrorFocusRequestId] =
    useState<number>(0);
  const [revertFocusRequestId, setRevertFocusRequestId] = useState<number>(0);
  const stopRowButtonRefs = useRef<Record<number, HTMLButtonElement | null>>(
    {}
  );
  const undoDispatchButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastHandledRevertFocusIdRef = useRef<number>(0);
  const replaceOriginRef = useRef<{
    stopIndex: number;
    source: StopActivationSource;
  } | null>(null);
  const [replaceStopIndex, setReplaceStopIndex] = useState<number>(
    DEFAULT_REPLACEMENT_STOP_INDEX[defaultPresetId]
  );
  const [skipStopIndex, setSkipStopIndex] = useState<number>(
    DEFAULT_SKIP_STOP_INDEX[defaultPresetId]
  );
  const [selectedLandmarkId, setSelectedLandmarkId] = useState<string>(
    UNCACHED_REPLACEMENT_LANDMARKS[0].id
  );
  const [isApplyingDispatchEdit, setIsApplyingDispatchEdit] =
    useState<boolean>(false);
  const [dispatchEditError, setDispatchEditError] = useState<string | null>(
    null
  );
  const [preEditBreakTimeLeftSec, setPreEditBreakTimeLeftSec] = useState<
    number | null
  >(null);
  // Remember original added/preview targets if Skip re-anchors them from legK+1 to bridged legK,
  // so 0-network Undo restores the exact original break & preview legs cleanly.
  const [preEditAddedTarget, setPreEditAddedTarget] = useState<{
    placeId: string;
    legIndex: LegIndex;
  } | null>(null);
  const [preEditPreviewTarget, setPreEditPreviewTarget] = useState<{
    placeId: string;
    overrideLegIndex: LegIndex | null;
  } | null>(null);

  // Viewport-locked layout toggles:
  const [isItineraryCompact, setIsItineraryCompact] = useState<boolean>(() =>
    getDefaultItineraryCompact(presets[defaultPresetId].legs.length)
  );
  const [isBreakdownExpanded, setIsBreakdownExpanded] = useState<boolean>(
    getDefaultBreakdownExpanded
  );

  // Optional single-candidate live check on modified / bridged legs
  const [checkingLiveLegKey, setCheckingLiveLegKey] = useState<string | null>(
    null
  );
  const [candidateCheckError, setCandidateCheckError] = useState<string | null>(
    null
  );

  // Route state: Baseline vs Previewed vs Added
  const [previewTarget, setPreviewTarget] = useState<{
    placeId: string;
    overrideLegIndex: LegIndex | null;
  } | null>(null);
  const [addedTarget, setAddedTarget] = useState<{
    placeId: string;
    legIndex: LegIndex;
  } | null>(null);

  // Screen-reader polite status announcement
  const [announcement, setAnnouncement] = useState<string>("");

  // Optional 3-chapter guided demo state + pre-demo planner snapshot (never auto-launched; 0-call exit/replay)
  const [isSampleActive, setIsSampleActive] = useState<boolean>(false);
  const [demoStage, setDemoStage] = useState<GuidedDemoStage>("ch1_add_break");
  const [sampleSafewayPlaceId, setSampleSafewayPlaceId] = useState<
    string | null
  >(null);
  const [preDemoSnapshot, setPreDemoSnapshot] =
    useState<PreDemoPlannerSnapshot | null>(null);
  const [demoScrollSafewaySeq, setDemoScrollSafewaySeq] = useState<number>(0);
  const safewayCardRef = useRef<HTMLElement | null>(null);

  // Effective route (baseline cached preset, OR spliced with live Replace, OR bridged with live Skip)
  const effectiveRoute = useMemo(() => {
    if (activeDispatchEdit?.kind === "skip") {
      return buildEffectiveRouteWithSkip({
        baseStops: activeCache.stops,
        baseLegs: activeCache.legs,
        baseBaselineLegs: activeCache.baselineLegs,
        baseCandidates: activeCache.candidates,
        skip: activeDispatchEdit,
      });
    }
    return buildEffectiveRouteWithReplacement({
      baseStops: activeCache.stops,
      baseLegs: activeCache.legs,
      baseBaselineLegs: activeCache.baselineLegs,
      baseCandidates: activeCache.candidates,
      replacement:
        activeDispatchEdit?.kind === "replace" ? activeDispatchEdit : null,
    });
  }, [activeCache, activeDispatchEdit]);

  // Finish-target slack invariant: original slack minus dispatch driving delta
  // (Replace delta > 0 reduces slack; Skip delta < 0 increases slack)
  const dispatchDeltaSec =
    activeDispatchEdit?.kind === "replace"
      ? activeDispatchEdit.replacementDeltaSec
      : activeDispatchEdit?.kind === "skip"
        ? activeDispatchEdit.skipDeltaSec
        : 0;

  const effectiveSlackSec = useMemo(
    () => computeEffectiveSlackSec(slackMin * 60, dispatchDeltaSec),
    [slackMin, dispatchDeltaSec]
  );

  // Pre-Apply map preview states (0 route changes, 0 OSRM calls until Apply)
  const proposedReplacement = useMemo(
    () =>
      deriveProposedReplacementPreview({
        isReplacePanelOpen: activeDispatchPanel === "replace",
        activeReplacement: activeDispatchEdit,
        stops: activeCache.stops,
        selectedStopIndex: replaceStopIndex,
        selectedLandmarkId,
      }),
    [
      activeDispatchPanel,
      activeDispatchEdit,
      activeCache.stops,
      replaceStopIndex,
      selectedLandmarkId,
    ]
  );

  const proposedSkip = useMemo(
    () =>
      deriveProposedSkipPreview({
        isSkipPanelOpen:
          stopSelection.selectedStopIndex !== null &&
          stopSelection.mode === "skip",
        activeDispatchEdit,
        stops: activeCache.stops,
        selectedStopIndex:
          stopSelection.selectedStopIndex !== null &&
          stopSelection.mode === "skip"
            ? stopSelection.selectedStopIndex
            : skipStopIndex,
      }),
    [stopSelection, activeDispatchEdit, activeCache.stops, skipStopIndex]
  );

  const resetRouteInteractionState = (nextPresetId: PresetId) => {
    setNeedFilter(ROUTE_LOAD_FILTER_RESET.needFilter);
    setLegFilter(ROUTE_LOAD_FILTER_RESET.legFilter);
    setSearchQuery(ROUTE_LOAD_FILTER_RESET.searchQuery);
    setPreviewTarget(null);
    setAddedTarget(null);
    setActiveDispatchEdit(null);
    setActiveDispatchPanel("none");
    setStopSelection(closeSelectedStop());
    setReplaceStopIndex(DEFAULT_REPLACEMENT_STOP_INDEX[nextPresetId]);
    setSkipStopIndex(DEFAULT_SKIP_STOP_INDEX[nextPresetId]);
    setDispatchEditError(null);
    setPreEditBreakTimeLeftSec(null);
    setPreEditAddedTarget(null);
    setPreEditPreviewTarget(null);
    setCandidateCheckError(null);
    setIsItineraryCompact(
      getDefaultItineraryCompact(presets[nextPresetId].legs.length)
    );
    setIsBreakdownExpanded(getDefaultBreakdownExpanded());
  };

  // Loads the 3-chapter guided demo cleanly from the offline cache (0 OSRM calls),
  // with NO break added and NO delivery edits, preserving the original pre-demo snapshot across replays.
  const launchOrReplayDemo = (isReplay: boolean) => {
    const preservedSnapshot = capturePreDemoSnapshot(
      {
        activePresetId,
        importStatus,
        slackMin,
        minStopMin,
        needFilter,
        legFilter,
        searchQuery,
        previewTarget,
        addedTarget,
        activeDispatchEdit,
        preEditBreakTimeLeftSec,
        preEditAddedTarget,
        isItineraryCompact,
        isBreakdownExpanded,
        replaceStopIndex,
        skipStopIndex,
      },
      isSampleActive ? preDemoSnapshot : null
    );

    const samplePresetId = SAMPLE_SCENARIO_CONFIG.presetId;
    const sampleCache = presets[samplePresetId];
    const safeway = findSampleSafewayCandidate(sampleCache);

    setActivePresetId(samplePresetId);
    setRouteSessionVersion((v) => v + 1);
    setImportStatus(null);
    setImportError(null);
    resetRouteInteractionState(samplePresetId);

    setPreDemoSnapshot(preservedSnapshot);
    setSlackMin(SAMPLE_SCENARIO_CONFIG.slackMin);
    setMinStopMin(SAMPLE_SCENARIO_CONFIG.minStopMin);
    setSkipStopIndex(SAMPLE_SCENARIO_CONFIG.skipStopIndex);
    setReplaceStopIndex(SAMPLE_SCENARIO_CONFIG.replaceStopIndex);
    setSelectedLandmarkId(UNCACHED_REPLACEMENT_LANDMARKS[0].id);
    setSampleSafewayPlaceId(safeway?.place.id ?? null);
    setDemoStage("ch1_add_break");
    setIsSampleActive(true);
    setDemoScrollSafewaySeq((n) => n + 1);
    setAnnouncement(
      isReplay
        ? "Replayed guided demo from Chapter 1 (0 OSRM calls): 10-stop route at 12 min slack and 10 min minimum with no break added. Preview Safeway (1305 S Winchester Blvd, Leg 9) to begin."
        : "Started guided demo (0 OSRM calls): 10-stop route at 12 min slack and 10 min minimum with no break added. Chapter 1 of 3: Preview Safeway (1305 S Winchester Blvd, Leg 9)."
    );
  };

  const handleTrySample = () => launchOrReplayDemo(false);
  const handleReplayDemo = () => launchOrReplayDemo(true);

  // Scroll Safeway (1305 S Winchester Blvd, Leg 9) into view at the start of Chapter 1 without previewing or adding it
  useEffect(() => {
    if (!isSampleActive || demoScrollSafewaySeq === 0) return;
    const raf = requestAnimationFrame(() => {
      safewayCardRef.current?.scrollIntoView({
        behavior: "instant",
        block: "center",
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [isSampleActive, demoScrollSafewaySeq]);

  // Instant 0-OSRM exit from demo mode back to the exact pre-demo planner snapshot
  const handleExitDemoToPlanner = () => {
    const snap = preDemoSnapshot;
    setActiveDispatchPanel("none");
    setStopSelection(closeSelectedStop());
    setPreEditPreviewTarget(null);
    setDispatchEditError(null);
    setImportError(null);
    setCandidateCheckError(null);
    setIsSampleActive(false);
    setDemoStage("ch1_add_break");
    setSampleSafewayPlaceId(null);
    setPreDemoSnapshot(null);

    if (snap) {
      setActivePresetId(snap.activePresetId);
      setImportStatus(snap.importStatus ? { ...snap.importStatus } : null);
      setSlackMin(snap.slackMin);
      setMinStopMin(snap.minStopMin);
      setNeedFilter(snap.needFilter);
      setLegFilter(snap.legFilter);
      setSearchQuery(snap.searchQuery);
      setPreviewTarget(snap.previewTarget ? { ...snap.previewTarget } : null);
      setAddedTarget(snap.addedTarget ? { ...snap.addedTarget } : null);
      setActiveDispatchEdit(snap.activeDispatchEdit);
      setPreEditBreakTimeLeftSec(snap.preEditBreakTimeLeftSec);
      setPreEditAddedTarget(
        snap.preEditAddedTarget ? { ...snap.preEditAddedTarget } : null
      );
      setIsItineraryCompact(snap.isItineraryCompact);
      setIsBreakdownExpanded(snap.isBreakdownExpanded);
      setReplaceStopIndex(snap.replaceStopIndex);
      setSkipStopIndex(snap.skipStopIndex);
      setRouteSessionVersion((v) => v + 1);
      setAnnouncement(
        "Exited guided demo and restored your previous planner route, settings, and break (0 OSRM calls)."
      );
      return;
    }

    setActivePresetId(defaultPresetId);
    setImportStatus(null);
    setSlackMin(PLANNER_DEFAULT_BUDGET.slackMin);
    setMinStopMin(PLANNER_DEFAULT_BUDGET.minStopMin);
    resetRouteInteractionState(defaultPresetId);
    setRouteSessionVersion((v) => v + 1);
    setAnnouncement("Exited guided demo and returned to planner.");
  };

  const loadPreset = (presetId: PresetId) => {
    setActivePresetId(presetId);
    setRouteSessionVersion((v) => v + 1);
    setImportStatus(null);
    setImportError(null);
    resetRouteInteractionState(presetId);
    const target = presets[presetId];
    setAnnouncement(
      `Loaded ${target.presetName ?? presetId} (${target.legs.length} fixed legs) from precomputed offline OSRM cache.`
    );
  };

  const handleSelectPreset = (presetId: PresetId) => {
    if (presetId === activePresetId && !importStatus && !activeDispatchEdit) {
      return;
    }
    loadPreset(presetId);
  };

  const handleOpenRoutePicker = () => {
    if (isSampleActive) handleExitDemoToPlanner();
    setShowRoutePicker(true);
  };

  const handleChooseRoute = (choice: StarterChoice) => {
    setLastChoice(choice);
    setShowRoutePicker(false);
    if (choice === "demo") {
      handleTrySample();
      return;
    }

    // Even reselecting the same tile starts a fresh plan with the fixture defaults.
    loadPreset(choice);
    const { defaults } = ROUTE_PRESETS[choice];
    setSlackMin(defaults.slackMinutes);
    setMinStopMin(defaults.minStopMinutes);
  };

  const handleImportRouteFile = async (file: File) => {
    setImportError(null);
    try {
      const text = await file.text();
      // Strict offline validation + canonical fingerprint match — ZERO network / OSRM calls.
      const result = validateAndMatchImportedRoute(text, presets);
      if (!result.ok) {
        setImportError(result.error);
        setAnnouncement(`Route import rejected: ${result.error}`);
        return;
      }

      setActivePresetId(result.matchedPresetId);
      setRouteSessionVersion((v) => v + 1);
      setSlackMin(result.route.defaults.slackMinutes);
      setMinStopMin(result.route.defaults.minStopMinutes);
      resetRouteInteractionState(result.matchedPresetId);
      setImportStatus({
        fileName: file.name,
        routeName: result.route.name,
        statusMessage: result.statusMessage,
      });
      setAnnouncement(
        `Imported ${result.route.name} (${result.route.stops.length} stops) offline from precomputed cache with zero OSRM calls.`
      );
    } catch {
      setImportError(
        "Could not read the selected file. Please choose a valid Campbell / West San Jose example JSON file."
      );
    }
  };

  // Re-evaluate all candidates against effectiveSlackSec and effectiveRoute (0 OSRM calls on unchanged legs)
  const allEvaluatedUnfiltered = useMemo(
    () =>
      evaluateAllCandidates(
        effectiveRoute.candidates,
        effectiveRoute.baselineLegs,
        effectiveRoute.legs,
        {
          slackBudgetSec: effectiveSlackSec,
          minStopSec: minStopMin * 60,
          needFilter: "all",
          legFilter,
          searchQuery: "",
        }
      ),
    [effectiveRoute, effectiveSlackSec, minStopMin, legFilter]
  );

  const candidates = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = allEvaluatedUnfiltered.filter((c) => {
      if (needFilter !== "all" && c.place.breakNeed !== needFilter) {
        return false;
      }
      if (query) {
        const hay = [
          c.place.name,
          c.place.primaryCategory,
          c.place.addressFreeform ?? "",
          c.place.locality ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const rank: Record<string, number> = {
      fits: 0,
      tight: 1,
      over_budget: 2,
      route_unavailable: 3,
    };

    return [...filtered].sort((a, b) => {
      const rDiff = rank[a.fitStatus] - rank[b.fitStatus];
      if (rDiff !== 0) return rDiff;
      const aD = a.addedDriveSec ?? Infinity;
      const bD = b.addedDriveSec ?? Infinity;
      if (aD !== bD) return aD - bD;
      if (b.place.confidence !== a.place.confidence) {
        return b.place.confidence - a.place.confidence;
      }
      return a.place.name.localeCompare(b.place.name);
    });
  }, [allEvaluatedUnfiltered, needFilter, searchQuery]);

  const fitCounts = useMemo(() => {
    let fits = 0;
    let tight = 0;
    let overBudget = 0;
    let unavailable = 0;
    for (const c of candidates) {
      if (c.fitStatus === "fits") fits++;
      else if (c.fitStatus === "tight") tight++;
      else if (c.fitStatus === "over_budget") overBudget++;
      else unavailable++;
    }
    return { fits, tight, overBudget, unavailable };
  }, [candidates]);

  const previewCandidate = useMemo(() => {
    if (!previewTarget) return null;
    return (
      allEvaluatedUnfiltered.find(
        (c) => c.place.id === previewTarget.placeId
      ) ?? null
    );
  }, [previewTarget, allEvaluatedUnfiltered]);

  const previewBreak = useMemo<BreakInsertionSelection | null>(() => {
    if (!previewCandidate) return null;
    const legIndex =
      previewTarget?.overrideLegIndex ?? previewCandidate.selectedLeg.legIndex;
    return buildSelection(previewCandidate, legIndex);
  }, [previewCandidate, previewTarget]);

  const addedBreak = useMemo<BreakInsertionSelection | null>(() => {
    if (!addedTarget) return null;
    const candidate = allEvaluatedUnfiltered.find(
      (c) => c.place.id === addedTarget.placeId
    );
    if (!candidate) return null;
    return buildSelection(candidate, addedTarget.legIndex);
  }, [addedTarget, allEvaluatedUnfiltered]);

  const addedBreakCoordinates = useMemo(() => {
    if (!addedTarget) return null;
    const candidate = allEvaluatedUnfiltered.find(
      (c) => c.place.id === addedTarget.placeId
    );
    return candidate?.place.coordinates ?? null;
  }, [addedTarget, allEvaluatedUnfiltered]);

  // Contextual recheck note shown on the added break banner after Replace or Skip updates slack
  const activeBreakRecheckNote = useMemo(() => {
    if (
      !activeDispatchEdit ||
      !addedBreak ||
      preEditBreakTimeLeftSec === null ||
      addedBreak.timeLeftSec === null
    ) {
      return null;
    }
    const minStopSec = minStopMin * 60;
    const beforeLabel = formatBreakTimeLeftValue(
      preEditBreakTimeLeftSec,
      minStopSec
    );
    const afterLabel = formatBreakTimeLeftValue(
      addedBreak.timeLeftSec,
      minStopSec
    );
    const verdict =
      addedBreak.fitStatus === "fits"
        ? "Now Fits budget"
        : addedBreak.fitStatus === "tight"
          ? "Now Tight"
          : "Now Over Budget";
    return `Break rechecked vs. original finish target: ${beforeLabel} → ${afterLabel} (${verdict})`;
  }, [activeDispatchEdit, addedBreak, preEditBreakTimeLeftSec, minStopMin]);

  const handleSelectDeliveryStop = useCallback(
    (stopIndex: number, source: StopActivationSource = "pointer") => {
      setDispatchEditError(null);
      setActiveDispatchPanel("none");
      const next = toggleSelectedStop(
        stopSelection,
        stopIndex,
        effectiveRoute.stops.length
      );
      setStopSelection(next);
      if (source === "keyboard" && next.selectedStopIndex !== null) {
        setStopPopupFocusRequestId((n) => n + 1);
      }
    },
    [stopSelection, effectiveRoute.stops.length]
  );

  const handleCloseStopPopup = useCallback(
    (restoreFocus = false) => {
      if (isApplyingDispatchEdit) return;
      const idxToFocus = stopSelection.selectedStopIndex;
      setStopSelection(closeSelectedStop());
      setDispatchEditError(null);
      if (restoreFocus && idxToFocus !== null) {
        const btn = stopRowButtonRefs.current[idxToFocus];
        if (btn) {
          requestAnimationFrame(() => btn.focus());
        }
      }
    },
    [stopSelection.selectedStopIndex, isApplyingDispatchEdit]
  );

  const handleStartSkipFromStopPopup = useCallback(
    (stopIndex: number, source: StopActivationSource = "pointer") => {
      setDispatchEditError(null);
      const next = startActionFromStopPopup(stopIndex, "skip");
      setStopSelection(next.stopSelection);
      setSkipStopIndex(next.targetStopIndex);
      setActiveDispatchPanel(next.activeDispatchPanel);
      if (source === "keyboard") {
        setStopPopupFocusRequestId((n) => n + 1);
      }
    },
    []
  );

  const handleCancelSkipInStopPopup = useCallback(
    (source: StopActivationSource = "pointer") => {
      if (isApplyingDispatchEdit) return;
      setDispatchEditError(null);
      setStopSelection((prev) => cancelSkipInStopPopup(prev));
      if (source === "keyboard") {
        setStopPopupFocusRequestId((n) => n + 1);
      }
    },
    [isApplyingDispatchEdit]
  );

  const focusOriginStopControl = useCallback((stopIndex: number) => {
    requestAnimationFrame(() => {
      const rowBtn = stopRowButtonRefs.current[stopIndex];
      if (rowBtn && rowBtn.isConnected) {
        rowBtn.scrollIntoView({ block: "nearest" });
        rowBtn.focus();
        return;
      }
      const pinBtn = document.querySelector<HTMLButtonElement>(
        `button.fixed-stop-marker[data-stop-index="${stopIndex}"]`
      );
      pinBtn?.focus();
    });
  }, []);

  // Move focus directly to the Revert button after a keyboard-driven Replace succeeds
  useEffect(() => {
    if (
      !activeDispatchEdit ||
      revertFocusRequestId === 0 ||
      lastHandledRevertFocusIdRef.current === revertFocusRequestId
    ) {
      return;
    }
    lastHandledRevertFocusIdRef.current = revertFocusRequestId;
    undoDispatchButtonRef.current?.focus();
  }, [activeDispatchEdit, revertFocusRequestId]);

  const handleStartReplaceFromStopPopup = useCallback(
    (stopIndex: number, source: StopActivationSource = "pointer") => {
      setDispatchEditError(null);
      const next = startActionFromStopPopup(stopIndex, "replace");
      setStopSelection(next.stopSelection);
      setReplaceStopIndex(next.targetStopIndex);
      setActiveDispatchPanel(next.activeDispatchPanel);
      replaceOriginRef.current = { stopIndex, source };
      if (resolveReplacePanelFocusTarget("open", source) === "landmark_radio") {
        setReplacePanelFocusRequestId((n) => n + 1);
      } else {
        setReplacePanelFocusRequestId(0);
      }
      setReplaceErrorFocusRequestId(0);
    },
    []
  );

  const handleCloseReplacePanel = useCallback(
    (source: StopActivationSource = "pointer") => {
      if (isApplyingDispatchEdit) return;
      const origin = replaceOriginRef.current;
      const effectiveSource: StopActivationSource =
        source === "keyboard" || origin?.source === "keyboard"
          ? "keyboard"
          : "pointer";
      const originStopIndex = origin?.stopIndex ?? replaceStopIndex;
      setActiveDispatchPanel("none");
      setDispatchEditError(null);
      setReplacePanelFocusRequestId(0);
      setReplaceErrorFocusRequestId(0);
      replaceOriginRef.current = null;
      if (
        resolveReplacePanelFocusTarget("cancel", effectiveSource) ===
        "origin_stop"
      ) {
        focusOriginStopControl(originStopIndex);
      }
    },
    [isApplyingDispatchEdit, replaceStopIndex, focusOriginStopControl]
  );

  const handleApplyReplacement = async (
    source: StopActivationSource = "pointer"
  ) => {
    const effectiveSource: StopActivationSource =
      source === "keyboard" || replaceOriginRef.current?.source === "keyboard"
        ? "keyboard"
        : "pointer";
    setIsApplyingDispatchEdit(true);
    setDispatchEditError(null);
    setCandidateCheckError(null);

    const currentBreakSecBefore = addedBreak?.timeLeftSec ?? null;
    // Resolve break against baseline leg when switching from an existing skip that re-anchored it
    const baselineAddedTarget =
      activeDispatchEdit?.kind === "skip" &&
      preEditAddedTarget &&
      addedTarget &&
      addedTarget.placeId === preEditAddedTarget.placeId
        ? preEditAddedTarget
        : addedTarget;

    const affectedBreaks: Array<{ placeId: string; legIndex: number }> = [];
    const legK = replaceStopIndex;
    const legKPlus1 = replaceStopIndex + 1;
    if (
      baselineAddedTarget &&
      (baselineAddedTarget.legIndex === legK ||
        baselineAddedTarget.legIndex === legKPlus1)
    ) {
      affectedBreaks.push({
        placeId: baselineAddedTarget.placeId,
        legIndex: baselineAddedTarget.legIndex,
      });
    }
    if (
      previewBreak &&
      (previewBreak.legIndex === legK || previewBreak.legIndex === legKPlus1)
    ) {
      affectedBreaks.push({
        placeId: previewBreak.placeId,
        legIndex: previewBreak.legIndex,
      });
    }

    try {
      const res = await fetch("/api/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          action: "replace_delivery",
          presetId: activePresetId,
          stopIndex: replaceStopIndex,
          replacementLandmarkId: selectedLandmarkId,
          affectedBreaks,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        replacement?: ActiveDeliveryReplacement;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.replacement) {
        const message =
          data.error ||
          "Replacement not applied — live OSRM routing failed (service unavailable). Your original route and break plan were kept unchanged.";
        setDispatchEditError(message);
        setAnnouncement(message);
        if (
          resolveReplacePanelFocusTarget("apply_error", effectiveSource) ===
          "retry_button"
        ) {
          setReplaceErrorFocusRequestId((n) => n + 1);
        }
        return;
      }

      if (baselineAddedTarget && baselineAddedTarget !== addedTarget) {
        setAddedTarget(baselineAddedTarget);
      }
      setActiveDispatchEdit({ kind: "replace", ...data.replacement });
      setPreEditBreakTimeLeftSec(currentBreakSecBefore);
      setPreEditAddedTarget(baselineAddedTarget);
      setActiveDispatchPanel("none");
      setStopSelection(closeSelectedStop());
      setIsBreakdownExpanded(getDefaultBreakdownExpanded());
      setDispatchEditError(null);
      setReplacePanelFocusRequestId(0);
      setReplaceErrorFocusRequestId(0);
      replaceOriginRef.current = null;
      setRouteSessionVersion((v) => v + 1);
      if (
        resolveReplacePanelFocusTarget("apply_success", effectiveSource) ===
        "revert_button"
      ) {
        setRevertFocusRequestId((n) => n + 1);
      }
      setAnnouncement(
        `Replaced ${data.replacement.originalStop.shortName} with ${data.replacement.replacementStop.shortName} via live OSRM (${data.replacement.liveCallsMade} live calls for Leg ${data.replacement.changedLegIndices[0]} and Leg ${data.replacement.changedLegIndices[1]}).`
      );
    } catch (err) {
      const reason =
        err instanceof Error && err.message ? err.message : "network error";
      const message = `Replacement not applied — live OSRM routing failed (${reason}). Your original route and break plan were kept unchanged.`;
      setDispatchEditError(message);
      setAnnouncement(message);
      if (
        resolveReplacePanelFocusTarget("apply_error", effectiveSource) ===
        "retry_button"
      ) {
        setReplaceErrorFocusRequestId((n) => n + 1);
      }
    } finally {
      setIsApplyingDispatchEdit(false);
    }
  };

  const handleApplySkip = async (stopIndexOverride?: number) => {
    const targetStopIndex =
      typeof stopIndexOverride === "number" ? stopIndexOverride : skipStopIndex;
    setIsApplyingDispatchEdit(true);
    setDispatchEditError(null);
    setCandidateCheckError(null);

    const currentBreakSecBefore = addedBreak?.timeLeftSec ?? null;
    // Resolve breaks against baseline leg when switching from an existing skip that re-anchored them
    const baselineAddedTarget =
      activeDispatchEdit?.kind === "skip" &&
      preEditAddedTarget &&
      addedTarget &&
      addedTarget.placeId === preEditAddedTarget.placeId
        ? preEditAddedTarget
        : addedTarget;
    const baselinePreviewTarget =
      activeDispatchEdit?.kind === "skip" &&
      preEditPreviewTarget &&
      previewTarget &&
      previewTarget.placeId === preEditPreviewTarget.placeId
        ? preEditPreviewTarget
        : previewTarget;

    const affectedBreaks: Array<{ placeId: string; legIndex: number }> = [];
    const legK = targetStopIndex;
    const legKPlus1 = targetStopIndex + 1;
    if (
      baselineAddedTarget &&
      (baselineAddedTarget.legIndex === legK ||
        baselineAddedTarget.legIndex === legKPlus1)
    ) {
      affectedBreaks.push({
        placeId: baselineAddedTarget.placeId,
        legIndex: baselineAddedTarget.legIndex,
      });
    }
    const previewLegForCheck =
      baselinePreviewTarget?.overrideLegIndex ?? previewBreak?.legIndex ?? null;
    if (
      previewBreak &&
      previewLegForCheck !== null &&
      (previewLegForCheck === legK || previewLegForCheck === legKPlus1)
    ) {
      affectedBreaks.push({
        placeId: previewBreak.placeId,
        legIndex: previewLegForCheck,
      });
    }

    try {
      const res = await fetch("/api/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          action: "skip_delivery",
          presetId: activePresetId,
          stopIndex: targetStopIndex,
          affectedBreaks,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        skip?: ActiveDeliverySkip;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.skip) {
        const message =
          data.error ||
          "Skip not applied — live OSRM routing failed (service unavailable). Your original route and break plan were kept unchanged.";
        setDispatchEditError(message);
        setAnnouncement(message);
        return;
      }

      const skipResult = data.skip;
      setPreEditBreakTimeLeftSec(currentBreakSecBefore);
      setPreEditAddedTarget(baselineAddedTarget);
      setPreEditPreviewTarget(baselinePreviewTarget);

      // Anchor active break cleanly onto bridgedLegIndex if it sat on removed legK+1,
      // or restore its baseline leg if switching from a previous skip.
      if (baselineAddedTarget) {
        if (baselineAddedTarget.legIndex === legKPlus1) {
          setAddedTarget({
            placeId: baselineAddedTarget.placeId,
            legIndex: skipResult.bridgedLegIndex,
          });
        } else if (baselineAddedTarget !== addedTarget) {
          setAddedTarget(baselineAddedTarget);
        }
      }
      if (baselinePreviewTarget) {
        if (baselinePreviewTarget.overrideLegIndex === legKPlus1) {
          setPreviewTarget({
            placeId: baselinePreviewTarget.placeId,
            overrideLegIndex: skipResult.bridgedLegIndex,
          });
        } else if (baselinePreviewTarget !== previewTarget) {
          setPreviewTarget(baselinePreviewTarget);
        }
      }
      if (legFilter === legKPlus1) {
        setLegFilter(skipResult.bridgedLegIndex);
      }

      setActiveDispatchEdit(skipResult);
      setActiveDispatchPanel("none");
      setStopSelection(closeSelectedStop());
      setIsBreakdownExpanded(getDefaultBreakdownExpanded());
      setDispatchEditError(null);
      setRouteSessionVersion((v) => v + 1);
      setAnnouncement(
        `Skipped Stop ${skipResult.skippedStop.code} (${skipResult.skippedStop.shortName}) and bridged Stop ${skipResult.prevStop.code} to Stop ${skipResult.nextStop.code} via live OSRM (${skipResult.liveCallsMade} live ${skipResult.liveCallsMade === 1 ? "call" : "calls"}).`
      );
    } catch (err) {
      const reason =
        err instanceof Error && err.message ? err.message : "network error";
      const message = `Skip not applied — live OSRM routing failed (${reason}). Your original route and break plan were kept unchanged.`;
      setDispatchEditError(message);
      setAnnouncement(message);
    } finally {
      setIsApplyingDispatchEdit(false);
    }
  };

  // Instant 0-network Undo/Revert back to verified cached baseline
  const handleUndoDispatchEdit = (source: StopActivationSource = "pointer") => {
    if (!activeDispatchEdit) return;
    const isSkip = activeDispatchEdit.kind === "skip";
    const originStopIndex = isSkip
      ? activeDispatchEdit.skippedStopIndex
      : activeDispatchEdit.replacedStopIndex;
    const summaryLabel = isSkip
      ? `Stop ${activeDispatchEdit.skippedStop.code} (${activeDispatchEdit.skippedStop.shortName})`
      : activeDispatchEdit.originalStop.shortName;

    // If Skip re-anchored an existing break or preview from legK+1 -> legK, restore its original leg on Undo
    if (
      isSkip &&
      preEditAddedTarget &&
      addedTarget &&
      addedTarget.placeId === preEditAddedTarget.placeId
    ) {
      setAddedTarget(preEditAddedTarget);
    }
    if (
      isSkip &&
      preEditPreviewTarget &&
      previewTarget &&
      previewTarget.placeId === preEditPreviewTarget.placeId
    ) {
      setPreviewTarget(preEditPreviewTarget);
    }

    setActiveDispatchEdit(null);
    setPreEditBreakTimeLeftSec(null);
    setPreEditAddedTarget(null);
    setPreEditPreviewTarget(null);
    setIsBreakdownExpanded(getDefaultBreakdownExpanded());
    setDispatchEditError(null);
    setCandidateCheckError(null);
    setRouteSessionVersion((v) => v + 1);

    // Advance guided walkthrough strictly when the user completes Chapter 2 Undo or Chapter 3 Revert
    const hasSafewayOnLeg9 =
      sampleSafewayPlaceId !== null &&
      addedTarget?.placeId === sampleSafewayPlaceId &&
      addedTarget?.legIndex === SAMPLE_SCENARIO_CONFIG.safewayLegIndex;
    if (isSampleActive && hasSafewayOnLeg9) {
      if (
        demoStage === "ch2_skip_and_undo" &&
        activeDispatchEdit.kind === "skip" &&
        activeDispatchEdit.skippedStopIndex ===
          SAMPLE_SCENARIO_CONFIG.skipStopIndex
      ) {
        setDemoStage("ch3_replace_and_revert");
        setSelectedLandmarkId(UNCACHED_REPLACEMENT_LANDMARKS[0].id);
      } else if (
        demoStage === "ch3_replace_and_revert" &&
        activeDispatchEdit.kind === "replace" &&
        activeDispatchEdit.replacedStopIndex ===
          SAMPLE_SCENARIO_CONFIG.replaceStopIndex &&
        activeDispatchEdit.replacementStop.name ===
          SAMPLE_SCENARIO_CONFIG.replaceLandmarkName
      ) {
        setDemoStage("complete");
      }
    }

    if (source === "keyboard") {
      focusOriginStopControl(originStopIndex);
    }
    setAnnouncement(
      `${isSkip ? "Undid skip and restored" : "Reverted replacement back to"} ${summaryLabel} using the offline cached route (0 OSRM calls).`
    );
  };

  // Optional explicit on-demand live check for ONE candidate on a modified/bridged leg
  const handleCheckCandidateLiveLeg = async (
    placeId: string,
    legIndex: LegIndex
  ) => {
    if (!activeDispatchEdit) return;
    const key = makeBreakLegKey(placeId, legIndex);
    setCheckingLiveLegKey(key);
    setCandidateCheckError(null);

    const legDef = effectiveRoute.legs.find((l) => l.legIndex === legIndex);
    const baseLeg = effectiveRoute.baselineLegs.find(
      (b) => b.legIndex === legIndex
    );
    if (!legDef || !baseLeg) {
      setCheckingLiveLegKey(null);
      return;
    }

    const fromStop = effectiveRoute.stops.find(
      (s) => s.id === legDef.fromStopId
    );
    const toStop = effectiveRoute.stops.find((s) => s.id === legDef.toStopId);
    if (!fromStop || !toStop) {
      setCheckingLiveLegKey(null);
      return;
    }

    try {
      const res = await fetch("/api/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          action: "check_candidate_leg",
          presetId: activePresetId,
          placeId,
          legIndex,
          fromCoordinates: fromStop.coordinates,
          toCoordinates: toStop.coordinates,
          baselineDurationSec: baseLeg.durationSec,
          baselineDistanceMeters: baseLeg.distanceMeters,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        legRoute?: CandidateLegRoute;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.legRoute) {
        setCandidateCheckError(
          data.error ||
            `Live OSRM check failed for Leg ${legIndex}. Straight-line distance is never substituted.`
        );
        return;
      }

      setActiveDispatchEdit((prev) =>
        prev
          ? {
              ...prev,
              liveCallsMade: prev.liveCallsMade + 1,
              recalculatedBreakRoutes: {
                ...prev.recalculatedBreakRoutes,
                [key]: data.legRoute!,
              },
            }
          : prev
      );
    } catch (err) {
      setCandidateCheckError(
        `Live OSRM check failed (${
          err instanceof Error ? err.message : "network error"
        }). Straight-line distance is never substituted.`
      );
    } finally {
      setCheckingLiveLegKey(null);
    }
  };

  const handlePreviewCandidate = (candidate: EvaluatedCandidate) => {
    setPreEditPreviewTarget(null);
    setPreviewTarget({
      placeId: candidate.place.id,
      overrideLegIndex: null,
    });
    setAnnouncement(
      `Previewing ${candidate.place.name} on ${candidate.selectedLeg.legLabel}.`
    );
  };

  const handleSelectCandidateFromMap = (candidateId: string) => {
    const found = allEvaluatedUnfiltered.find(
      (c) => c.place.id === candidateId
    );
    if (found) {
      handlePreviewCandidate(found);
    }
  };

  const handleDismissPreview = () => {
    setPreviewTarget(null);
    setPreEditPreviewTarget(null);
    setRouteFitRequestId((n) => n + 1);
  };

  const handleAddBreakOnLeg = (
    candidate: EvaluatedCandidate,
    legIndex: LegIndex
  ) => {
    const legOpt = candidate.allLegs.find((l) => l.legIndex === legIndex);
    if (!legOpt || !legOpt.routeAvailable) return;
    setAddedTarget({ placeId: candidate.place.id, legIndex });
    setPreEditBreakTimeLeftSec(null);
    setPreEditAddedTarget(null);
    setPreviewTarget(null);
    setPreEditPreviewTarget(null);
    setRouteFitRequestId((n) => n + 1);
    if (
      isSampleActive &&
      demoStage === "ch1_add_break" &&
      sampleSafewayPlaceId !== null &&
      candidate.place.id === sampleSafewayPlaceId &&
      legIndex === SAMPLE_SCENARIO_CONFIG.safewayLegIndex &&
      !activeDispatchEdit
    ) {
      setDemoStage("ch2_skip_and_undo");
    }
    setAnnouncement(
      `Added ${candidate.place.name} as a break on ${legOpt.legLabel}. Fixed delivery stop order unchanged.`
    );
  };

  const handleRemoveAddedBreak = () => {
    if (addedBreak) {
      setAnnouncement(
        `Removed break ${addedBreak.placeName}. Route restored to baseline.`
      );
    }
    setAddedTarget(null);
    setPreEditBreakTimeLeftSec(null);
    setPreEditAddedTarget(null);
    // Keep guided demo active and preserve preDemoSnapshot so clicking Remove never strands the user
  };

  const guidedDemo = useMemo(
    () =>
      deriveGuidedDemoState({
        isDemoActive: isSampleActive,
        stage: demoStage,
        activePresetId,
        slackMin,
        minStopMin,
        sampleSafewayPlaceId,
        previewBreak,
        addedBreak,
        activeDispatchEdit,
        activeDispatchPanel,
        selectedStopIndex: stopSelection.selectedStopIndex,
        selectedStopMode: stopSelection.mode,
        replaceStopIndex,
        selectedLandmarkId,
        dispatchEditError,
        preEditBreakTimeLeftSec,
      }),
    [
      isSampleActive,
      demoStage,
      activePresetId,
      slackMin,
      minStopMin,
      sampleSafewayPlaceId,
      previewBreak,
      addedBreak,
      activeDispatchEdit,
      activeDispatchPanel,
      stopSelection.selectedStopIndex,
      stopSelection.mode,
      replaceStopIndex,
      selectedLandmarkId,
      dispatchEditError,
      preEditBreakTimeLeftSec,
    ]
  );

  const isInlineSpotlight = Boolean(guidedDemo?.usesInlineCallout);

  const demoHighlightStopIndex =
    guidedDemo?.targetControl === "stop6_select"
      ? SAMPLE_SCENARIO_CONFIG.skipStopIndex
      : guidedDemo?.targetControl === "stop5_select"
        ? SAMPLE_SCENARIO_CONFIG.replaceStopIndex
        : null;
  // Never highlight the itinerary simultaneously while a map pin spotlight is active (itinerary stays keyboard-usable)
  const itineraryDemoHighlightStopIndex = isInlineSpotlight
    ? null
    : demoHighlightStopIndex;
  const demoHighlightStopTone: "amber" | "indigo" =
    guidedDemo?.targetControl === "stop5_select" ? "indigo" : "amber";
  const demoHighlightStopBadge =
    guidedDemo?.targetControl === "stop6_select"
      ? "Next: Select Stop 6"
      : guidedDemo?.targetControl === "stop5_select"
        ? "Next: Select Stop 5"
        : null;
  const demoHighlightUndoRevert =
    guidedDemo?.targetControl === "dispatch_undo" ||
    guidedDemo?.targetControl === "dispatch_revert";

  // Compact in-popup Skip confirmation state (anchored directly on the selected map pin)
  const skipConfirmState = useMemo<StopPopupSkipConfirmState | null>(() => {
    if (
      stopSelection.selectedStopIndex === null ||
      stopSelection.mode !== "skip"
    ) {
      return null;
    }
    const idx = stopSelection.selectedStopIndex;
    const prevStop = activeCache.stops[idx - 1];
    const nextStop = activeCache.stops[idx + 1];
    if (!prevStop || !nextStop) return null;

    const legK = idx;
    const legKPlus1 = idx + 1;
    const affectedPlaceIds = new Set<string>();
    let affectedBreakName: string | null = null;

    if (
      addedBreak &&
      (addedBreak.legIndex === legK || addedBreak.legIndex === legKPlus1)
    ) {
      affectedPlaceIds.add(addedBreak.placeId);
      affectedBreakName = addedBreak.placeName;
    }
    if (
      previewBreak &&
      (previewBreak.legIndex === legK || previewBreak.legIndex === legKPlus1)
    ) {
      affectedPlaceIds.add(previewBreak.placeId);
      if (!affectedBreakName) {
        affectedBreakName = previewBreak.placeName;
      }
    }

    return {
      prevStopCode: prevStop.code,
      nextStopCode: nextStop.code,
      prevShortName: prevStop.shortName,
      nextShortName: nextStop.shortName,
      liveCallCount: 1 + affectedPlaceIds.size,
      affectedBreakName,
      activeBreakName: addedBreak?.placeName ?? null,
      activeBreakLegIndex: addedBreak?.legIndex ?? null,
      currentEditSummary: formatCurrentEditSummary(activeDispatchEdit),
      isLoading: isApplyingDispatchEdit,
      error: dispatchEditError,
    };
  }, [
    stopSelection,
    activeCache.stops,
    addedBreak,
    previewBreak,
    activeDispatchEdit,
    isApplyingDispatchEdit,
    dispatchEditError,
  ]);

  const activeDeliveryStopCount = effectiveRoute.stops.filter(
    (s) =>
      s.role === "delivery" &&
      (activeDispatchEdit?.kind !== "skip" ||
        s.id !== activeDispatchEdit.skippedStopId)
  ).length;

  const liveRecalcLegIndices =
    activeDispatchEdit?.kind === "replace"
      ? activeDispatchEdit.changedLegIndices
      : activeDispatchEdit?.kind === "skip"
        ? ([activeDispatchEdit.bridgedLegIndex] as const)
        : null;

  const liveRecalcLegendLabel =
    activeDispatchEdit?.kind === "replace"
      ? `Live Recalc (Leg ${activeDispatchEdit.changedLegIndices[0]} & ${activeDispatchEdit.changedLegIndices[1]})`
      : activeDispatchEdit?.kind === "skip"
        ? `Live Bridged (${activeDispatchEdit.prevStop.code} → ${activeDispatchEdit.nextStop.code})`
        : null;

  if (showRoutePicker) {
    return (
      <RoutePicker
        presets={presets}
        lastChoice={lastChoice}
        onChoose={handleChooseRoute}
      />
    );
  }

  return (
    <div className="flex h-dvh lg:h-screen flex-col overflow-hidden bg-slate-50">
      {/* Live region for screen-reader state updates */}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <HeaderBar
        overtureRelease={activeCache.metadata.overtureRelease}
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        onOpenRoutePicker={handleOpenRoutePicker}
        onTrySample={handleTrySample}
        onImportRouteFile={handleImportRouteFile}
        importStatus={importStatus}
        deliveryStopCount={activeDeliveryStopCount}
        baselineTotalDurationSec={effectiveRoute.baselineTotalDurationSec}
        slackMin={slackMin}
        effectiveSlackSec={effectiveSlackSec}
        onSlackMinChange={setSlackMin}
        minStopMin={minStopMin}
        onMinStopMinChange={setMinStopMin}
        addedBreak={addedBreak}
        onRemoveAddedBreak={handleRemoveAddedBreak}
        activeDispatchEdit={activeDispatchEdit}
        isDemoMode={isSampleActive}
      />

      {importError && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-2 border-b border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
              aria-hidden="true"
            />
            <span>
              <strong className="font-semibold">Import rejected:</strong>{" "}
              {importError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setImportError(null)}
            aria-label="Dismiss import error"
            className="rounded p-0.5 hover:bg-rose-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {candidateCheckError && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-xs text-amber-950"
        >
          <span>{candidateCheckError}</span>
          <button
            type="button"
            onClick={() => setCandidateCheckError(null)}
            aria-label="Dismiss live check notice"
            className="rounded p-0.5 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Split Workspace — viewport-locked on desktop (no outer page scrolling) */}
      <main className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        {/* Left Decision Rail (~436px on desktop) */}
        <aside
          aria-label="Break decision rail"
          className="flex w-full lg:w-[436px] shrink-0 flex-col h-full min-h-0 overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-200 bg-white max-h-[55vh] lg:max-h-none"
        >
          {/* Fixed-Order Itinerary Strip */}
          <ItineraryStrip
            stops={effectiveRoute.stops}
            legs={effectiveRoute.legs}
            baselineLegs={effectiveRoute.baselineLegs}
            previewBreak={previewBreak}
            addedBreak={addedBreak}
            originalSlackMin={slackMin}
            effectiveSlackSec={effectiveSlackSec}
            minStopMin={minStopMin}
            activeLegFilter={legFilter}
            activeDispatchEdit={activeDispatchEdit}
            activeDispatchPanel={activeDispatchPanel}
            selectedStopIndex={stopSelection.selectedStopIndex}
            onSelectDeliveryStop={handleSelectDeliveryStop}
            stopRowButtonRefs={stopRowButtonRefs}
            isCompact={isItineraryCompact}
            onToggleCompact={() => setIsItineraryCompact((v) => !v)}
            isBreakdownExpanded={isBreakdownExpanded}
            onToggleBreakdownExpanded={() =>
              setIsBreakdownExpanded((v) => !v)
            }
            onUndoDispatchEdit={handleUndoDispatchEdit}
            undoDispatchButtonRef={undoDispatchButtonRef}
            onSelectLegFilter={setLegFilter}
            onRemoveAddedBreak={handleRemoveAddedBreak}
            onDismissPreview={handleDismissPreview}
            demoHighlightStopIndex={itineraryDemoHighlightStopIndex}
            demoHighlightStopTone={demoHighlightStopTone}
            demoHighlightStopBadge={
              itineraryDemoHighlightStopIndex !== null &&
              guidedDemo?.targetControl === "stop5_select"
                ? "Next: Replace"
                : null
            }
            demoHighlightUndoRevert={demoHighlightUndoRevert}
          />

          {/* Replacement Landmark Panel in the sidebar (Skip confirms inline on the map pin popup) */}
          {activeDispatchPanel === "replace" && (
            <ReplaceDeliveryPanel
              stops={activeCache.stops}
              selectedStopIndex={replaceStopIndex}
              onSelectStopIndex={(idx) => {
                setReplaceStopIndex(idx);
                setDispatchEditError(null);
              }}
              selectedLandmarkId={selectedLandmarkId}
              onSelectLandmarkId={(id) => {
                setSelectedLandmarkId(id);
                setDispatchEditError(null);
              }}
              activeBreakLegIndex={addedBreak?.legIndex ?? null}
              activeBreakName={addedBreak?.placeName ?? null}
              currentEditSummary={formatCurrentEditSummary(activeDispatchEdit)}
              isLoading={isApplyingDispatchEdit}
              error={dispatchEditError}
              focusRequestId={replacePanelFocusRequestId}
              errorFocusRequestId={replaceErrorFocusRequestId}
              demoHighlightLandmarkId={
                guidedDemo?.targetControl === "landmark_campbell_park"
                  ? SAMPLE_SCENARIO_CONFIG.replaceLandmarkId
                  : null
              }
              demoHighlightApply={
                guidedDemo?.targetControl === "replace_apply"
              }
              onApply={handleApplyReplacement}
              onRetry={handleApplyReplacement}
              onClose={handleCloseReplacePanel}
            />
          )}

          {/* Filter Row — pinned directly above the single candidate list scroll container */}
          <search
            aria-label="Filter break candidates"
            className="shrink-0 border-b border-slate-200 bg-white px-3.5 py-2 space-y-1.5"
          >
            {/* Break Need Chips */}
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Break need filter"
            >
              {NEED_OPTIONS.map((need) => {
                const active = needFilter === need;
                return (
                  <button
                    key={need}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setNeedFilter(need)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-slate-900 text-white shadow-2xs"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {NEED_SHORT_LABELS[need]}
                  </button>
                );
              })}
            </div>

            {/* Leg Selector + Name Search */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <label htmlFor="leg-filter-select" className="visually-hidden">
                  Filter by delivery leg
                </label>
                <Filter
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <select
                  id="leg-filter-select"
                  value={legFilter === "all" ? "all" : String(legFilter)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLegFilter(
                      val === "all" ? "all" : (Number(val) as LegIndex)
                    );
                  }}
                  className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs font-medium text-slate-800 hover:bg-white"
                >
                  <option value="all">
                    Best Leg (All {effectiveRoute.legs.length})
                  </option>
                  {effectiveRoute.legs.map((leg) => {
                    const isLiveLeg =
                      liveRecalcLegIndices?.includes(leg.legIndex) ?? false;
                    return (
                      <option key={leg.id} value={String(leg.legIndex)}>
                        {leg.label}
                        {isLiveLeg ? " (Live)" : ""}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="relative w-40 sm:w-44 shrink-0">
                <label htmlFor="candidate-search" className="visually-hidden">
                  Search break stops by name
                </label>
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="candidate-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search place…"
                  className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white"
                />
              </div>
            </div>

            {/* Upfront disclaimer when filtering for Grocery / Fuel (Restroom?) */}
            {needFilter === "grocery_restroom" && (
              <div
                role="note"
                className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-950"
              >
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-semibold">
                    Restroom access is not confirmed
                  </strong>{" "}
                  in Overture Places. Grocery, convenience, and gas stations are
                  shown as likely candidates only—verify on site, especially{" "}
                  <span className="font-semibold">Unverified</span> records.
                </span>
              </div>
            )}

            {/* Compact Fit Summary Strip + Overall-Budget Scope Clarification */}
            <div className="space-y-1 pt-0.5">
              <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                <span className="font-medium">
                  {candidates.length} Overture{" "}
                  {candidates.length === 1 ? "place" : "places"}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-700">
                    {fitCounts.fits} Fits budget
                  </span>
                  <span className="font-semibold text-amber-700">
                    {fitCounts.tight} Tight
                  </span>
                  <span className="font-semibold text-rose-700">
                    {fitCounts.overBudget} Over
                  </span>
                  {fitCounts.unavailable > 0 && (
                    <span className="font-semibold text-slate-600">
                      {fitCounts.unavailable} N/A
                    </span>
                  )}
                </div>
              </div>
              <p className="flex items-start gap-1 text-[10px] leading-snug text-slate-500">
                <Info
                  className="mt-0.5 h-3 w-3 shrink-0 text-slate-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-semibold text-slate-600">
                    Fits budget
                  </strong>{" "}
                  checks your extra time budget only—per-stop delivery
                  appointment windows are not modeled.
                </span>
              </p>
            </div>
          </search>

          {/* Single Dedicated Candidate List Scroll Container */}
          <div
            data-testid="candidate-list-scroll"
            className="rail-scroll flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 pb-6 space-y-2.5 bg-slate-50/40"
          >
            {candidates.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  No break stops match your filters
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Try clearing the search box or switching back to All
                  categories.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setNeedFilter("all");
                    setLegFilter("all");
                    setSearchQuery("");
                  }}
                  className="mt-3 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <>
                {/* Honest No-Good-Fit notice when ZERO candidates meet the minimum stop time */}
                {fitCounts.fits === 0 && (
                  <div
                    role="status"
                    data-testid="no-good-fit-banner"
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950 space-y-1"
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-amber-600"
                        aria-hidden="true"
                      />
                      <span>No break fits your current time budget</span>
                    </div>
                    <p className="text-[11px] leading-snug text-amber-900">
                      None of the {candidates.length} displayed options leave at
                      least{" "}
                      <strong className="font-semibold">
                        {minStopMin} min
                      </strong>{" "}
                      on-site within your{" "}
                      <strong className="font-semibold">
                        {Math.max(0, Math.round(effectiveSlackSec / 60))} min
                      </strong>{" "}
                      extra time budget. Rather than recommending a least-bad
                      stop, adjust your extra time budget or minimum break—or
                      skip a cancelled delivery to free up time.
                    </p>
                  </div>
                )}

                {candidates.map((candidate) => {
                  const isPreviewed =
                    previewCandidate?.place.id === candidate.place.id;
                  const isAdded = addedBreak?.placeId === candidate.place.id;
                  const isDemoSafeway =
                    sampleSafewayPlaceId !== null &&
                    candidate.place.id === sampleSafewayPlaceId;
                  const demoHighlightAction =
                    isDemoSafeway &&
                    guidedDemo?.targetControl === "safeway_preview"
                      ? ("preview" as const)
                      : null;
                  const isDimmedForDemo = false;
                  return (
                    <CandidateCard
                      key={candidate.place.id}
                      candidate={candidate}
                      legFilter={legFilter}
                      minStopSec={minStopMin * 60}
                      isPreviewed={isPreviewed}
                      isAdded={isAdded}
                      demoHighlightAction={demoHighlightAction}
                      isDimmedForDemo={isDimmedForDemo}
                      cardRef={isDemoSafeway ? safewayCardRef : undefined}
                      checkingLiveLegKey={checkingLiveLegKey}
                      onCheckLiveLeg={
                        activeDispatchEdit
                          ? handleCheckCandidateLiveLeg
                          : undefined
                      }
                      onPreview={handlePreviewCandidate}
                      onAddBreak={(c) =>
                        handleAddBreakOnLeg(c, c.selectedLeg.legIndex)
                      }
                      onRemoveBreak={handleRemoveAddedBreak}
                    />
                  );
                })}
              </>
            )}
          </div>

          {/* Selected Candidate Inspector (Overture Data & Honesty Panel) */}
          {previewCandidate && previewBreak && (
            <CandidateInspector
              candidate={previewCandidate}
              activePreviewLegIndex={previewBreak.legIndex}
              minStopSec={minStopMin * 60}
              isAdded={addedBreak?.placeId === previewCandidate.place.id}
              checkingLiveLegKey={checkingLiveLegKey}
              onCheckLiveLeg={
                activeDispatchEdit ? handleCheckCandidateLiveLeg : undefined
              }
              onSelectLegToPreview={(legIndex) =>
                setPreviewTarget({
                  placeId: previewCandidate.place.id,
                  overrideLegIndex: legIndex,
                })
              }
              onAddBreakOnLeg={handleAddBreakOnLeg}
              onRemoveBreak={handleRemoveAddedBreak}
              onClose={handleDismissPreview}
            />
          )}
        </aside>

        {/* Right MapLibre Canvas */}
        <RouteMap
          routeKey={`${activePresetId}-${routeSessionVersion}`}
          routeFitRequestId={routeFitRequestId}
          stops={effectiveRoute.stops}
          baselineLegs={effectiveRoute.baselineLegs}
          candidates={candidates}
          previewBreak={previewBreak}
          addedBreak={addedBreak}
          addedBreakCoordinates={addedBreakCoordinates}
          recheckNote={activeBreakRecheckNote}
          replacedStopIndex={
            activeDispatchEdit?.kind === "replace"
              ? activeDispatchEdit.replacedStopIndex
              : null
          }
          skippedStopIndex={
            activeDispatchEdit?.kind === "skip"
              ? activeDispatchEdit.skippedStopIndex
              : null
          }
          liveRecalcLegIndices={liveRecalcLegIndices}
          liveRecalcLegendLabel={liveRecalcLegendLabel}
          proposedReplacement={proposedReplacement}
          proposedSkip={proposedSkip}
          minStopMin={minStopMin}
          selectedStopIndex={stopSelection.selectedStopIndex}
          selectedStopMode={stopSelection.mode}
          stopPopupFocusRequestId={stopPopupFocusRequestId}
          skipConfirmState={skipConfirmState}
          activeDispatchEdit={activeDispatchEdit}
          guidedDemo={guidedDemo}
          isDemoMode={isSampleActive}
          demoHighlightStopIndex={demoHighlightStopIndex}
          demoHighlightStopTone={demoHighlightStopTone}
          demoHighlightStopBadge={demoHighlightStopBadge}
          onExitDemoToPlanner={handleExitDemoToPlanner}
          onReplayDemo={handleReplayDemo}
          onSelectDeliveryStop={handleSelectDeliveryStop}
          onCloseStopPopup={handleCloseStopPopup}
          onStartSkipFromStopPopup={handleStartSkipFromStopPopup}
          onConfirmSkipFromStopPopup={handleApplySkip}
          onCancelSkipInStopPopup={handleCancelSkipInStopPopup}
          onStartReplaceFromStopPopup={handleStartReplaceFromStopPopup}
          onUndoDispatchEdit={handleUndoDispatchEdit}
          selectedCandidateId={previewCandidate?.place.id ?? null}
          onSelectCandidateFromMap={handleSelectCandidateFromMap}
          onAddPreviewBreak={() => {
            if (previewCandidate && previewBreak) {
              handleAddBreakOnLeg(previewCandidate, previewBreak.legIndex);
            }
          }}
          onDismissPreview={handleDismissPreview}
          onRemoveAddedBreak={handleRemoveAddedBreak}
        />
      </main>

      {/* Unified Driver.js-style spotlight + single short callout across all real demo actions (Preview -> Revert) */}
      {isSampleActive && <DemoSpotlightOverlay guidedDemo={guidedDemo} />}
    </div>
  );
}
