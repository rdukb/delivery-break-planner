"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Filter, Info, Search, X } from "lucide-react";
import type {
  BreakInsertionSelection,
  BreakNeed,
  EvaluatedCandidate,
  LegFilter,
  LegIndex,
  PresetId,
  RouteCachePayload,
} from "@/types/planner";
import { ROUTE_PRESETS } from "@/data/itinerary";
import { RoutePicker, type StarterChoice } from "@/components/RoutePicker";
import {
  CACHE_MISS,
  cachedCandidateLeg,
  cachedEditProposal,
} from "@/lib/cachedRouting";
import { evaluateAllCandidates } from "@/lib/evaluator";
import { belowMinimumLabel } from "@/lib/timeFormatting";
import { NEED_SHORT_LABELS } from "@/lib/categories";
import {
  DEFAULT_REPLACEMENT_STOP_INDEX,
  UNCACHED_REPLACEMENT_LANDMARKS,
  buildEffectiveRouteWithReplacement,
  computeEffectiveSlackSec,
  makeBreakLegKey,
  executeReplaceDelivery,
} from "@/lib/replaceDelivery";
import {
  DEFAULT_SKIP_STOP_INDEX,
  buildEffectiveRouteWithSkip,
  executeSkipDelivery,
  legReference,
  type ActiveDispatchEdit,
} from "@/lib/skipDelivery";
import {
  ROUTE_LOAD_FILTER_RESET,
  SAMPLE_SCENARIO_CONFIG,
  deriveGuidedDemoState,
  deriveProposedReplacementPreview,
  deriveProposedSkipPreview,
  findSampleSafewayCandidate,
  formatCurrentEditSummary,
  breakRecheck,
  budgetSummary,
  removalAnnouncement,
  getDefaultBreakdownExpanded,
  getDefaultItineraryCompact,
  type GuidedDemoStage,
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
import { HeaderBar } from "@/components/HeaderBar";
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

export function BreakPlannerWorkspace({ presets }: BreakPlannerWorkspaceProps) {
  const [choice, setChoice] = useState<StarterChoice | null>(null);
  const [lastChoice, setLastChoice] = useState<StarterChoice | null>(null);
  const [replayCount, setReplayCount] = useState(0);

  if (!choice) {
    return (
      <RoutePicker presets={presets} lastChoice={lastChoice} onChoose={setChoice} />
    );
  }

  // A fresh session also isolates late routing responses from earlier plans or replays.
  return (
    <PlannerSession
      key={replayCount}
      presets={presets}
      choice={choice}
      onBackToRoutes={() => {
        setLastChoice(choice);
        setChoice(null);
      }}
      onReplayDemo={() => setReplayCount((count) => count + 1)}
    />
  );
}

interface PlannerSessionProps extends BreakPlannerWorkspaceProps {
  choice: StarterChoice;
  onBackToRoutes: () => void;
  onReplayDemo: () => void;
}

function PlannerSession({
  presets,
  choice,
  onBackToRoutes,
  onReplayDemo,
}: PlannerSessionProps) {
  const isSampleActive = choice === "demo";
  const activePresetId = isSampleActive ? SAMPLE_SCENARIO_CONFIG.presetId : choice;
  const activeCache = presets[activePresetId];
  const { defaults } = ROUTE_PRESETS[activePresetId];
  const [routeSessionVersion, setRouteSessionVersion] = useState<number>(0);
  const [routeFitRequestId, setRouteFitRequestId] = useState<number>(0);

  // User controls (Original Slack stays anchored to the original finish target)
  const [slackMin, setSlackMin] = useState<number>(
    isSampleActive ? SAMPLE_SCENARIO_CONFIG.slackMin : defaults.slackMinutes
  );
  const [minStopMin, setMinStopMin] = useState<number>(
    isSampleActive ? SAMPLE_SCENARIO_CONFIG.minStopMin : defaults.minStopMinutes
  );
  const [needFilter, setNeedFilter] = useState<BreakNeed>(
    ROUTE_LOAD_FILTER_RESET.needFilter
  );
  const [selectedLegFilter, setLegFilter] = useState<LegFilter>(
    ROUTE_LOAD_FILTER_RESET.legFilter
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    ROUTE_LOAD_FILTER_RESET.searchQuery
  );

  // Dispatch changes (Replace Delivery OR Skip Delivery)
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
    isSampleActive
      ? SAMPLE_SCENARIO_CONFIG.replaceStopIndex
      : DEFAULT_REPLACEMENT_STOP_INDEX[activePresetId]
  );
  const [skipStopIndex, setSkipStopIndex] = useState<number>(
    isSampleActive
      ? SAMPLE_SCENARIO_CONFIG.skipStopIndex
      : DEFAULT_SKIP_STOP_INDEX[activePresetId]
  );
  const [selectedLandmarkId, setSelectedLandmarkId] = useState<string>(
    UNCACHED_REPLACEMENT_LANDMARKS[0].id
  );
  const [isApplyingDispatchEdit, setIsApplyingDispatchEdit] =
    useState<boolean>(false);
  const [dispatchEditError, setDispatchEditError] = useState<string | null>(
    null
  );
  const [preEditBreak, setPreEditBreak] = useState<{
    placeId: string;
    timeLeftSec: number;
    slackMin: number;
    minStopMin: number;
  } | null>(null);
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
    getDefaultItineraryCompact(activeCache.legs.length)
  );
  const [isBreakdownExpanded, setIsBreakdownExpanded] = useState<boolean>(
    getDefaultBreakdownExpanded
  );

  const [candidateCheckError, setCandidateCheckError] = useState<string | null>(
    null
  );

  const [comparisonOpen, setComparisonOpen] = useState(false);
  const previewActionsRef = useRef<HTMLDivElement>(null);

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

  const [demoStage, setDemoStage] = useState<GuidedDemoStage>("ch1_add_break");
  const sampleSafewayPlaceId = isSampleActive
    ? findSampleSafewayCandidate(activeCache)?.place.id ?? null
    : null;

  // Effective route (baseline cached preset, OR updated with cached Replace or Skip legs)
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

  // Pre-Apply map preview states (no route changes before Apply)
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

  // Announce each new plan.
  useEffect(() => {
    if (!isSampleActive) {
      setAnnouncement(
        `Loaded ${activeCache.presetName ?? activePresetId} from the offline cache.`
      );
      return;
    }
    setAnnouncement(
      "Guided Demo, step 1 of 3. Preview Safeway at 1305 S Winchester Blvd on Leg 9."
    );
  }, [isSampleActive, activeCache, activePresetId]);

  // Show the bridge while the selected leg is removed. Undo restores the
  // user's original filter unless they explicitly picked a different leg.
  const legFilter =
    activeDispatchEdit?.kind === "skip" &&
    selectedLegFilter === activeDispatchEdit.removedLegIndices[1]
      ? activeDispatchEdit.bridgedLegIndex
      : selectedLegFilter;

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
    let tooShort = 0;
    let overBudget = 0;
    let unavailable = 0;
    for (const c of candidates) {
      if (c.fitStatus === "fits") fits++;
      else if (c.fitStatus === "tight") {
        if (belowMinimumLabel(c.timeLeftSec, minStopMin * 60) === "Tight") tight++;
        else tooShort++;
      } else if (c.fitStatus === "over_budget") overBudget++;
      else unavailable++;
    }
    return { fits, tight, tooShort, overBudget, unavailable };
  }, [candidates, minStopMin]);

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

  // Compare only the same break under the same settings, even if a skip
  // moves it to a bridge. A new budget or minimum is a different comparison.
  const currentBreak = addedBreak && addedBreak.timeLeftSec !== null
    ? { placeId: addedBreak.placeId, timeLeftSec: addedBreak.timeLeftSec, slackMin, minStopMin }
    : null;
  const preEditBreakTimeLeftSec =
    preEditBreak && preEditBreak.placeId === addedBreak?.placeId &&
    preEditBreak.slackMin === slackMin && preEditBreak.minStopMin === minStopMin
      ? preEditBreak.timeLeftSec
      : null;
  const activeBreakRecheckNote =
    activeDispatchEdit && currentBreak && preEditBreakTimeLeftSec !== null
      ? breakRecheck(preEditBreakTimeLeftSec, currentBreak.timeLeftSec, minStopMin * 60)
      : null;
  const activeBreakLabel = addedBreak
    ? `${addedBreak.placeName} on ${legReference(addedBreak.legIndex, activeDispatchEdit)}`
    : null;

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

  // Keep Undo or Revert reachable after applying an edit with the keyboard.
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

  // Each edit supersedes the previous one, so resolve any re-anchored
  // breaks against the original stops for both availability and Apply.
  const baselineAddedTarget =
    activeDispatchEdit?.kind === "skip" &&
    preEditAddedTarget?.placeId === addedTarget?.placeId
      ? preEditAddedTarget
      : addedTarget;
  const baselinePreviewTarget =
    activeDispatchEdit?.kind === "skip" &&
    preEditPreviewTarget?.placeId === previewTarget?.placeId
      ? preEditPreviewTarget
      : previewTarget;
  const editStopIndex = proposedSkip?.skippedStopIndex ?? proposedReplacement?.targetStopIndex;
  const previewForEdit = baselinePreviewTarget && previewBreak
    ? {
        placeId: baselinePreviewTarget.placeId,
        legIndex: baselinePreviewTarget.overrideLegIndex ?? previewBreak.legIndex,
      }
    : null;
  const { inputs: editInputs, issue: editIssue, canDismissPreview } = cachedEditProposal(
    presets,
    activePresetId,
    editStopIndex,
    baselineAddedTarget,
    previewForEdit,
    proposedReplacement?.landmark.coordinates
  );

  const handleApplyReplacement = async (
    source: StopActivationSource = "pointer"
  ) => {
    if (!proposedReplacement || !editInputs || editIssue || isApplyingDispatchEdit) return;
    const effectiveSource: StopActivationSource =
      source === "keyboard" || replaceOriginRef.current?.source === "keyboard"
        ? "keyboard"
        : "pointer";
    setIsApplyingDispatchEdit(true);
    setDispatchEditError(null);
    setCandidateCheckError(null);

    try {
      const data = await executeReplaceDelivery({
        ...editInputs,
        stopIndex: proposedReplacement.targetStopIndex,
        replacementLandmark: proposedReplacement.landmark,
      });

      if (!data.ok) {
        const message = CACHE_MISS;
        setDispatchEditError(message);
        setAnnouncement(message);
        if (
          resolveReplacePanelFocusTarget("apply_error", effectiveSource) ===
          "cancel_button"
        ) {
          setReplaceErrorFocusRequestId((n) => n + 1);
        }
        return;
      }

      if (baselineAddedTarget && baselineAddedTarget !== addedTarget) {
        setAddedTarget(baselineAddedTarget);
      }
      if (baselinePreviewTarget !== previewTarget) {
        setPreviewTarget(baselinePreviewTarget);
      }
      setActiveDispatchEdit({ kind: "replace", ...data.replacement });
      setPreEditBreak(currentBreak);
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
        `Replaced ${data.replacement.originalStop.shortName} with ${data.replacement.replacementStop.shortName} using cached road estimates.`
      );
    } catch {
      const message = CACHE_MISS;
      setDispatchEditError(message);
      setAnnouncement(message);
      if (
        resolveReplacePanelFocusTarget("apply_error", effectiveSource) ===
        "cancel_button"
      ) {
        setReplaceErrorFocusRequestId((n) => n + 1);
      }
    } finally {
      setIsApplyingDispatchEdit(false);
    }
  };

  const handleApplySkip = async (source: StopActivationSource) => {
    if (!proposedSkip || !editInputs || editIssue || isApplyingDispatchEdit) return;
    const targetStopIndex = proposedSkip.skippedStopIndex;
    setIsApplyingDispatchEdit(true);
    setDispatchEditError(null);
    setCandidateCheckError(null);

    const legKPlus1 = targetStopIndex + 1;
    try {
      const data = await executeSkipDelivery({ ...editInputs, stopIndex: targetStopIndex });
      if (!data.ok) {
        setDispatchEditError(CACHE_MISS);
        setAnnouncement(CACHE_MISS);
        return;
      }

      const skipResult = data.skip;
      setPreEditBreak(currentBreak);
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

      setActiveDispatchEdit(skipResult);
      if (source === "keyboard") {
        setRevertFocusRequestId((n) => n + 1);
      }
      setActiveDispatchPanel("none");
      setStopSelection(closeSelectedStop());
      setIsBreakdownExpanded(getDefaultBreakdownExpanded());
      setDispatchEditError(null);
      setRouteSessionVersion((v) => v + 1);
      setAnnouncement(
        `Skipped Stop ${skipResult.skippedStop.code} (${skipResult.skippedStop.shortName}) using the cached route from Stop ${skipResult.prevStop.code} to Stop ${skipResult.nextStop.code}.`
      );
    } catch {
      setDispatchEditError(CACHE_MISS);
      setAnnouncement(CACHE_MISS);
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
    setPreEditBreak(null);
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
    let advancedTour = false;
    if (isSampleActive && hasSafewayOnLeg9) {
      if (
        demoStage === "ch2_skip_and_undo" &&
        activeDispatchEdit.kind === "skip" &&
        activeDispatchEdit.skippedStopIndex ===
          SAMPLE_SCENARIO_CONFIG.skipStopIndex
      ) {
        advancedTour = true;
        setIsItineraryCompact(false);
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
        advancedTour = true;
        setDemoStage("complete");
      }
    }

    if (source === "keyboard" && !advancedTour) {
      focusOriginStopControl(originStopIndex);
    }
    setAnnouncement(
      `${isSkip ? "Undid skip and restored" : "Reverted replacement back to"} ${summaryLabel} using the offline cached route (0 OSRM calls).`
    );
  };

  // Report a miss where the check originated, including inside the modal.
  const handleCheckCandidateLeg = (placeId: string, legIndex: LegIndex): string | undefined => {
    if (!activeDispatchEdit) return;
    const leg = effectiveRoute.legs.find((l) => l.legIndex === legIndex);
    const from = effectiveRoute.stops.find((s) => s.id === leg?.fromStopId);
    const to = effectiveRoute.stops.find((s) => s.id === leg?.toStopId);
    const route = from && to && cachedCandidateLeg(
      presets, activePresetId, placeId, legIndex, from.coordinates, to.coordinates
    );
    if (!route) {
      return `No cached detour for this break on Leg ${legIndex}. ${CACHE_MISS}`;
    }

    setActiveDispatchEdit({
      ...activeDispatchEdit,
      recalculatedBreakRoutes: {
        ...activeDispatchEdit.recalculatedBreakRoutes,
        [makeBreakLegKey(placeId, legIndex)]: route,
      },
    });
  };

  const handlePreviewCandidate = (candidate: EvaluatedCandidate, keyboard = false) => {
    // Skip the rest of the result cards when previewing by keyboard.
    // The guided tour manages its own focus through the spotlight.
    if (keyboard && !isSampleActive) {
      requestAnimationFrame(() => {
        previewActionsRef.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
      });
    }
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
    if (proposedSkip && canDismissPreview && previewBreak) {
      // Keep the proposal and map position in place while Apply becomes available.
      setStopPopupFocusRequestId((n) => n + 1);
      setAnnouncement(`Dismissed the ${previewBreak.placeName} preview. Apply Skip is available.`);
      return;
    }
    setRouteFitRequestId((n) => n + 1);
  };

  const handleAddBreakOnLeg = (
    candidate: EvaluatedCandidate,
    legIndex: LegIndex
  ) => {
    const legOpt = candidate.allLegs.find((l) => l.legIndex === legIndex);
    if (!legOpt || !legOpt.routeAvailable) return;
    setComparisonOpen(false);
    setAddedTarget({ placeId: candidate.place.id, legIndex });
    setPreEditBreak(null);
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
      setIsItineraryCompact(false);
      setDemoStage("ch2_skip_and_undo");
    }
    setAnnouncement(
      activeBreakLabel
        ? `Replaced the break at ${activeBreakLabel} with ${candidate.place.name} on ${legOpt.legLabel}.`
        : `Added ${candidate.place.name} as a break on ${legOpt.legLabel}. Fixed delivery stop order unchanged.`
    );
  };

  const handleRemoveAddedBreak = () => {
    if (addedBreak) {
      setAnnouncement(
        removalAnnouncement(addedBreak.placeName, activeDispatchEdit, activeDeliveryStopCount)
      );
    }
    setAddedTarget(null);
    setPreEditBreak(null);
    setPreEditAddedTarget(null);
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

  const demoHighlightStopIndex =
    guidedDemo?.targetControl === "stop6_select"
      ? SAMPLE_SCENARIO_CONFIG.skipStopIndex
      : guidedDemo?.targetControl === "stop5_select"
        ? SAMPLE_SCENARIO_CONFIG.replaceStopIndex
        : null;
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
    let affectedBreakName: string | null = null;

    if (
      addedBreak &&
      (addedBreak.legIndex === legK || addedBreak.legIndex === legKPlus1)
    ) {
      affectedBreakName = addedBreak.placeName;
    }
    if (
      previewBreak &&
      (previewBreak.legIndex === legK || previewBreak.legIndex === legKPlus1)
    ) {
      if (!affectedBreakName) {
        affectedBreakName = previewBreak.placeName;
      }
    }

    return {
      prevStopCode: prevStop.code,
      nextStopCode: nextStop.code,
      prevShortName: prevStop.shortName,
      nextShortName: nextStop.shortName,
      affectedBreakName,
      dismissiblePreviewName: canDismissPreview && previewBreak ? previewBreak.placeName : null,
      activeBreakName: addedBreak?.placeName ?? null,
      activeBreakLegIndex: addedBreak?.legIndex ?? null,
      currentEditSummary: formatCurrentEditSummary(activeDispatchEdit),
      isLoading: isApplyingDispatchEdit,
      error: editIssue ?? dispatchEditError,
    };
  }, [
    stopSelection,
    activeCache.stops,
    addedBreak,
    previewBreak,
    activeDispatchEdit,
    isApplyingDispatchEdit,
    editIssue,
    canDismissPreview,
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
      ? `Cached (Leg ${activeDispatchEdit.changedLegIndices[0]} & ${activeDispatchEdit.changedLegIndices[1]})`
      : activeDispatchEdit?.kind === "skip"
        ? `Cached bridge (${activeDispatchEdit.prevStop.code} → ${activeDispatchEdit.nextStop.code})`
        : null;

  return (
    <div className="flex h-dvh lg:h-screen flex-col overflow-hidden bg-slate-50">
      {/* Live region for screen-reader state updates */}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <HeaderBar
        overtureRelease={activeCache.metadata.overtureRelease}
        onOpenRoutePicker={onBackToRoutes}
        deliveryStopCount={activeDeliveryStopCount}
        baselineTotalDurationSec={effectiveRoute.baselineTotalDurationSec}
        slackMin={slackMin}
        effectiveSlackSec={effectiveSlackSec}
        onSlackMinChange={setSlackMin}
        minStopMin={minStopMin}
        onMinStopMinChange={setMinStopMin}
        activeDispatchEdit={activeDispatchEdit}
        isDemoMode={isSampleActive}
      />

      {candidateCheckError && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-xs text-amber-950"
        >
          <span>{candidateCheckError}</span>
          <button
            type="button"
            onClick={() => setCandidateCheckError(null)}
            aria-label="Dismiss cache notice"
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
          className="rail-scroll flex w-full lg:w-[436px] shrink-0 flex-col h-full min-h-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-200 bg-white max-h-[55vh] lg:max-h-none"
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
            demoHighlightStopIndex={demoHighlightStopIndex}
            demoHighlightStopTone={demoHighlightStopTone}
            demoHighlightStopBadge={
              demoHighlightStopIndex !== null &&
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
              error={editIssue ?? dispatchEditError}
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
              onClose={handleCloseReplacePanel}
            />
          )}

          <section
            aria-labelledby="find-break-title"
            className={`m-2 flex flex-1 flex-col rounded-lg border border-slate-300 bg-white ${
              isBreakdownExpanded ? "break-search-with-details rail-scroll" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 px-2.5 py-2">
              <h2 id="find-break-title" className="text-sm font-bold text-slate-900">
                Find a break
              </h2>
              <p className="text-[11px] text-slate-600">
                Filter places here. Set <strong>Minimum break</strong> above.
              </p>
            </div>
            <search
              aria-label="Filter break candidates"
              className="shrink-0 border-b border-slate-200 px-2.5 pb-2 space-y-1.5"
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
                      const isEditedLeg =
                        liveRecalcLegIndices?.includes(leg.legIndex) ?? false;
                      return (
                        <option key={leg.id} value={String(leg.legIndex)}>
                          {leg.label}
                          {isEditedLeg ? " (Cached)" : ""}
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
                <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600 tabular-nums">
                  <span role="status" className="font-medium">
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
                    <span className="font-semibold text-amber-800">
                      {fitCounts.tooShort} Too short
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
                    means at least {minStopMin} min after the detour. Tight is up to
                    1 min short. Only the overall finish target is checked.
                  </span>
                </p>
              </div>
            </search>

            {/* On short screens with Details open, the whole search group scrolls. */}
            <div
              data-testid="candidate-list-scroll"
              role="region"
              aria-label="Break results"
              tabIndex={0}
              className="break-results rail-scroll h-0 min-h-24 flex-auto overflow-y-auto rounded-b-lg bg-slate-50/60 px-2.5 py-2.5 pb-6 space-y-2.5 focus-visible:-outline-offset-2"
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
                        <span>
                          {fitCounts.unavailable === candidates.length
                            ? "No cached detours match these filters"
                            : `No matching break meets your ${minStopMin} min minimum`}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-amber-900">
                        {activeDispatchEdit
                          ? budgetSummary(slackMin, effectiveSlackSec)
                          : `${slackMin} min extra time budget for the detour and break`}.
                        {fitCounts.unavailable === candidates.length
                          ? " Try another leg or change your filters."
                          : " Adjust the budget, minimum break or filters."}
                      </p>
                    </div>
                  )}

                  {candidates.map((candidate) => {
                    const isPreviewed =
                      previewCandidate?.place.id === candidate.place.id;
                    const isAdded = addedBreak?.placeId === candidate.place.id &&
                      addedBreak.legIndex === candidate.selectedLeg.legIndex;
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
                        activeBreakLabel={activeBreakLabel}
                        demoHighlightAction={demoHighlightAction}
                        isDimmedForDemo={isDimmedForDemo}
                        onCheckLiveLeg={
                          activeDispatchEdit
                            ? (placeId, legIndex) => setCandidateCheckError(
                                handleCheckCandidateLeg(placeId, legIndex) ?? null
                              )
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
          </section>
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
          activeBreakLabel={activeBreakLabel}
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
          onBackToRoutes={onBackToRoutes}
          onReplayDemo={onReplayDemo}
          onSelectDeliveryStop={handleSelectDeliveryStop}
          onCloseStopPopup={handleCloseStopPopup}
          onStartSkipFromStopPopup={handleStartSkipFromStopPopup}
          onConfirmSkipFromStopPopup={handleApplySkip}
          onCancelSkipInStopPopup={handleCancelSkipInStopPopup}
          onStartReplaceFromStopPopup={handleStartReplaceFromStopPopup}
          onUndoDispatchEdit={handleUndoDispatchEdit}
          selectedCandidateId={previewCandidate?.place.id ?? null}
          onSelectCandidateFromMap={handleSelectCandidateFromMap}
          previewActionsRef={previewActionsRef}
          onCompareLegs={(event) => {
            // Native dialog close restores the previously focused element.
            event.currentTarget.focus({ preventScroll: true });
            setComparisonOpen(true);
          }}
          onAddPreviewBreak={() => {
            if (previewCandidate && previewBreak) {
              handleAddBreakOnLeg(previewCandidate, previewBreak.legIndex);
            }
          }}
          onDismissPreview={handleDismissPreview}
          onRemoveAddedBreak={handleRemoveAddedBreak}
        />

        {comparisonOpen && previewCandidate && previewBreak && (
          <CandidateInspector
            candidate={previewCandidate}
            activePreviewLegIndex={previewBreak.legIndex}
            minStopSec={minStopMin * 60}
            isAdded={
              addedBreak?.placeId === previewCandidate.place.id &&
              addedBreak.legIndex === previewBreak.legIndex
            }
            activeBreakLabel={activeBreakLabel}
            onCheckLiveLeg={
              activeDispatchEdit ? handleCheckCandidateLeg : undefined
            }
            onSelectLegToPreview={(legIndex) =>
              setPreviewTarget({
                placeId: previewCandidate.place.id,
                overrideLegIndex: legIndex,
              })
            }
            onAddBreakOnLeg={handleAddBreakOnLeg}
            onRemoveBreak={handleRemoveAddedBreak}
            onClose={() => setComparisonOpen(false)}
          />
        )}
      </main>

      {/* Unified Driver.js-style spotlight + single short callout across all real demo actions (Preview -> Revert) */}
      {isSampleActive && <DemoSpotlightOverlay key={guidedDemo?.targetControl} guidedDemo={guidedDemo} />}
    </div>
  );
}
