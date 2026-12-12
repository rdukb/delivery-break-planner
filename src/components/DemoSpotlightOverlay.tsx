"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import type {
  GuidedDemoControlTarget,
  GuidedDemoState,
} from "@/lib/workspaceUi";

interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

type CalloutSide = "left" | "right" | "top" | "bottom";
type SpotlightTone = "indigo" | "amber" | "emerald";

interface SpotlightTargetSpec {
  selector: string;
  anchorSelector?: string;
  itinerarySelector?: string;
  shape: "circle" | "rect";
  pad: number;
  radius: number;
  preferredSide: CalloutSide;
  tone: SpotlightTone;
}

const TARGET_SPECS: Record<
  Exclude<GuidedDemoControlTarget, null>,
  SpotlightTargetSpec
> = {
  safeway_preview: {
    selector: '[data-demo-next="safeway_preview"]',
    anchorSelector: "article",
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "right",
    tone: "indigo",
  },
  safeway_add: {
    selector: '[data-testid="map-preview-add-break"]',
    anchorSelector: '[data-testid="map-preview-banner"]',
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "bottom",
    tone: "emerald",
  },
  stop6_select: {
    selector: '.fixed-stop-marker[data-stop-index="6"]',
    itinerarySelector: '[data-testid="itinerary-stop-row"][data-stop-index="6"]',
    shape: "circle",
    pad: 12,
    radius: 9999,
    preferredSide: "left",
    tone: "amber",
  },
  stop6_skip: {
    selector: '[data-testid="stop-popup-skip"]',
    anchorSelector: '[data-testid="stop-pin-popup"]',
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "left",
    tone: "amber",
  },
  stop6_apply_skip: {
    selector: '[data-testid="stop-popup-apply-skip"]',
    anchorSelector: '[data-testid="stop-pin-popup"]',
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "left",
    tone: "amber",
  },
  dispatch_undo: {
    selector: '[data-testid="dispatch-undo-revert-button"]',
    shape: "rect",
    pad: 5,
    radius: 8,
    preferredSide: "right",
    tone: "indigo",
  },
  stop5_select: {
    selector: '.fixed-stop-marker[data-stop-index="5"]',
    itinerarySelector: '[data-testid="itinerary-stop-row"][data-stop-index="5"]',
    shape: "circle",
    pad: 12,
    radius: 9999,
    preferredSide: "left",
    tone: "indigo",
  },
  stop5_replace: {
    selector: '[data-testid="stop-popup-replace"]',
    anchorSelector: '[data-testid="stop-pin-popup"]',
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "right",
    tone: "indigo",
  },
  landmark_campbell_park: {
    selector: '[data-testid="replace-landmark-uncached-campbell-park"]',
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "right",
    tone: "indigo",
  },
  replace_apply: {
    selector: '[data-testid="replace-apply-button"]',
    shape: "rect",
    pad: 5,
    radius: 9,
    preferredSide: "bottom",
    tone: "indigo",
  },
  dispatch_revert: {
    selector: '[data-testid="dispatch-undo-revert-button"]',
    shape: "rect",
    pad: 5,
    radius: 8,
    preferredSide: "right",
    tone: "indigo",
  },
};

function readRect(el: Element | null): BoxRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function rectsEqual(a: BoxRect | null, b: BoxRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.left - b.left) < 0.6 &&
    Math.abs(a.top - b.top) < 0.6 &&
    Math.abs(a.width - b.width) < 0.6 &&
    Math.abs(a.height - b.height) < 0.6
  );
}

interface MeasuredOverlay {
  target: BoxRect;
  anchor: BoxRect;
  escapeBar: BoxRect | null;
  itineraryRow: BoxRect | null;
  isPin: boolean;
  vw: number;
  vh: number;
}

interface DemoSpotlightOverlayProps {
  guidedDemo: GuidedDemoState | null;
}

export function DemoSpotlightOverlay({
  guidedDemo,
}: DemoSpotlightOverlayProps) {
  const maskId = useId();
  const calloutRef = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<MeasuredOverlay | null>(null);
  const [calloutHeight, setCalloutHeight] = useState<number>(84);

  const activeTarget =
    guidedDemo && guidedDemo.usesInlineCallout
      ? guidedDemo.targetControl
      : null;

  useEffect(() => {
    if (!activeTarget) {
      setMeasured(null);
      return;
    }

    const spec = TARGET_SPECS[activeTarget];
    if (!spec) {
      setMeasured(null);
      return;
    }

    let rafId = 0;
    let cancelled = false;
    let focused = false;

    const measure = () => {
      if (cancelled) return;
      const row = spec.itinerarySelector
        ? document.querySelector<HTMLElement>(spec.itinerarySelector)
        : null;
      const primary = document.querySelector<HTMLElement>(spec.selector);
      const targetEl = primary ?? row;
      const isPin = Boolean(primary && spec.shape === "circle");

      // Focus each step once, including actions mounted later in a popup.
      // The itinerary works with or without a map and stays in tab order.
      if (!focused && targetEl) {
        const control = row ?? targetEl.querySelector("input") ?? targetEl;
        if (control.closest("aside")) {
          control.scrollIntoView({ block: row ? "center" : "nearest" });
        }
        control.focus({ preventScroll: true });
        focused = true;
      }
      const target = readRect(targetEl);
      if (target) {
        const anchorEl = spec.anchorSelector
          ? targetEl?.closest(spec.anchorSelector) ?? null
          : null;
        const anchor = readRect(anchorEl) ?? target;
        const escapeBar = readRect(
          document.querySelector('[data-testid="sample-guide-prompt"]')
        );

        const itineraryRow = isPin ? readRect(row) : null;
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        setMeasured((prev) => {
          if (
            prev &&
            prev.isPin === isPin &&
            prev.vw === vw &&
            prev.vh === vh &&
            rectsEqual(prev.target, target) &&
            rectsEqual(prev.anchor, anchor) &&
            rectsEqual(prev.escapeBar, escapeBar) &&
            rectsEqual(prev.itineraryRow, itineraryRow)
          ) {
            return prev;
          }
          return { target, anchor, escapeBar, itineraryRow, isPin, vw, vh };
        });

        const ch = calloutRef.current?.getBoundingClientRect().height;
        if (ch && ch > 0) {
          setCalloutHeight((prev) => (Math.abs(prev - ch) < 1 ? prev : ch));
        }
      } else {
        setMeasured((prev) => (prev === null ? prev : null));
      }

      rafId = requestAnimationFrame(measure);
    };

    measure();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [activeTarget]);

  if (!guidedDemo || !activeTarget || !measured) {
    return null;
  }

  const spec = TARGET_SPECS[activeTarget];
  const { target, anchor, escapeBar, itineraryRow, isPin, vw, vh } = measured;

  const targetCx = target.left + target.width / 2;
  const targetCy = target.top + target.height / 2;
  const circleRadius =
    Math.max(target.width, target.height) / 2 + spec.pad;

  const cutoutLeft =
    isPin ? targetCx - circleRadius : target.left - spec.pad;
  const cutoutTop =
    isPin ? targetCy - circleRadius : target.top - spec.pad;
  const cutoutWidth =
    isPin ? circleRadius * 2 : target.width + spec.pad * 2;
  const cutoutHeight =
    isPin ? circleRadius * 2 : target.height + spec.pad * 2;

  const ringStroke =
    spec.tone === "amber"
      ? "#f59e0b"
      : spec.tone === "emerald"
        ? "#10b981"
        : "#6366f1";
  const badgeClasses =
    spec.tone === "amber"
      ? "bg-amber-500 text-amber-950"
      : spec.tone === "emerald"
        ? "bg-emerald-600 text-white"
        : "bg-indigo-600 text-white";

  // Position the single callout card cleanly beside the target (or its enclosing popup/banner)
  const cardW = 268;
  const gap = 14;
  const margin = 12;

  const anchorLeft = Math.min(anchor.left, cutoutLeft);
  const anchorRight = Math.max(anchor.left + anchor.width, cutoutLeft + cutoutWidth);
  const anchorTop = Math.min(anchor.top, cutoutTop);
  const anchorBottom = Math.max(
    anchor.top + anchor.height,
    cutoutTop + cutoutHeight
  );

  const canFitSide = (side: CalloutSide): boolean => {
    switch (side) {
      case "right":
        return anchorRight + gap + cardW <= vw - margin;
      case "left":
        return anchorLeft - gap - cardW >= margin;
      case "bottom":
        return anchorBottom + gap + calloutHeight <= vh - margin;
      case "top":
        return anchorTop - gap - calloutHeight >= (escapeBar ? escapeBar.top + escapeBar.height + 8 : margin);
    }
  };

  const fallbackOrder: Record<CalloutSide, CalloutSide[]> = {
    right: ["right", "left", "bottom", "top"],
    left: ["left", "right", "top", "bottom"],
    bottom: ["bottom", "top", "right", "left"],
    top: ["top", "bottom", "left", "right"],
  };
  // Keep the callout clear of the alternate stop action in the left rail.
  // In list view, leave the map notice and break summary readable.
  const preferredSide = spec.itinerarySelector && !isPin ? "bottom" : spec.preferredSide;
  const chosenSide =
    fallbackOrder[preferredSide].find((side) => {
      if (side === "left" && itineraryRow) {
        return anchorLeft - gap - cardW >= itineraryRow.left + itineraryRow.width;
      }
      return canFitSide(side);
    }) ?? preferredSide;

  let calloutLeft = margin;
  let calloutTop = margin;
  let arrowStyle: React.CSSProperties = {};
  let arrowBorderClass = "";

  const minTop = escapeBar
    ? Math.max(margin, escapeBar.top + escapeBar.height + 8)
    : margin;
  const maxTop = Math.max(minTop, vh - calloutHeight - margin);
  const maxLeft = Math.max(margin, vw - cardW - margin);

  if (chosenSide === "right") {
    calloutLeft = Math.min(maxLeft, Math.max(margin, anchorRight + gap));
    calloutTop = Math.min(
      maxTop,
      Math.max(minTop, targetCy - calloutHeight / 2)
    );
    const arrowTop = Math.min(
      Math.max(14, targetCy - calloutTop - 5),
      Math.max(14, calloutHeight - 24)
    );
    arrowStyle = { top: `${arrowTop}px` };
    arrowBorderClass = "-left-[6px] border-b border-l border-slate-200";
  } else if (chosenSide === "left") {
    calloutLeft = Math.min(maxLeft, Math.max(margin, anchorLeft - gap - cardW));
    calloutTop = Math.min(
      maxTop,
      Math.max(minTop, targetCy - calloutHeight / 2)
    );
    const arrowTop = Math.min(
      Math.max(14, targetCy - calloutTop - 5),
      Math.max(14, calloutHeight - 24)
    );
    arrowStyle = { top: `${arrowTop}px` };
    arrowBorderClass = "-right-[6px] border-t border-r border-slate-200";
  } else if (chosenSide === "bottom") {
    calloutLeft = Math.min(maxLeft, Math.max(margin, targetCx - cardW / 2));
    calloutTop = Math.min(maxTop, Math.max(minTop, anchorBottom + gap));
    const arrowLeft = Math.min(
      Math.max(16, targetCx - calloutLeft - 5),
      cardW - 26
    );
    arrowStyle = { left: `${arrowLeft}px` };
    arrowBorderClass = "-top-[6px] border-t border-l border-slate-200";
  } else {
    calloutLeft = Math.min(maxLeft, Math.max(margin, targetCx - cardW / 2));
    calloutTop = Math.min(
      maxTop,
      Math.max(minTop, anchorTop - gap - calloutHeight)
    );
    const arrowLeft = Math.min(
      Math.max(16, targetCx - calloutLeft - 5),
      cardW - 26
    );
    arrowStyle = { left: `${arrowLeft}px` };
    arrowBorderClass = "-bottom-[6px] border-b border-r border-slate-200";
  }

  return (
    <>
      <svg
        data-testid="demo-spotlight-scrim"
        data-spotlight-step={guidedDemo.stepId}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-40 h-full w-full"
      >
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {escapeBar && (
              <rect
                x={escapeBar.left}
                y={escapeBar.top}
                width={escapeBar.width}
                height={escapeBar.height}
                rx={0}
                fill="black"
              />
            )}
            {itineraryRow && (
              <rect
                x={itineraryRow.left - 3}
                y={itineraryRow.top - 2}
                width={itineraryRow.width + 6}
                height={itineraryRow.height + 4}
                rx={6}
                fill="black"
              />
            )}
            {isPin ? (
              <circle
                cx={targetCx}
                cy={targetCy}
                r={circleRadius}
                fill="black"
              />
            ) : (
              <rect
                x={cutoutLeft}
                y={cutoutTop}
                width={cutoutWidth}
                height={cutoutHeight}
                rx={spec.itinerarySelector ? 6 : spec.radius}
                fill="black"
              />
            )}
          </mask>
        </defs>

        <rect
          width="100%"
          height="100%"
          fill="rgba(15, 23, 42, 0.45)"
          mask={`url(#${maskId})`}
        />

        {isPin ? (
          <circle
            cx={targetCx}
            cy={targetCy}
            r={circleRadius}
            fill="none"
            stroke={ringStroke}
            strokeWidth={2.5}
          />
        ) : (
          <rect
            x={cutoutLeft}
            y={cutoutTop}
            width={cutoutWidth}
            height={cutoutHeight}
            rx={spec.itinerarySelector ? 6 : spec.radius}
            fill="none"
            stroke={ringStroke}
            strokeWidth={2.5}
          />
        )}
      </svg>

      <div
        ref={calloutRef}
        role="note"
        data-testid="demo-spotlight-callout"
        data-spotlight-step={guidedDemo.stepId}
        data-spotlight-target={activeTarget}
        style={{
          left: `${calloutLeft}px`,
          top: `${calloutTop}px`,
          width: `${cardW}px`,
        }}
        className="pointer-events-none fixed z-50 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xl"
      >
        <span
          aria-hidden="true"
          style={arrowStyle}
          className={`absolute h-2.5 w-2.5 rotate-45 bg-white ${arrowBorderClass}`}
        />
        <div className="mb-1 flex items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-bold uppercase tracking-wider ${badgeClasses}`}
          >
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
    </>
  );
}
