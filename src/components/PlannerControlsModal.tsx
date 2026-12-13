"use client";

import React, { useEffect, useId, useRef } from "react";
import {
  ArrowRightLeft,
  Compass,
  Eye,
  Plus,
  RotateCcw,
  SkipForward,
  Trash2,
  X,
} from "lucide-react";

interface PlannerControlsModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusToRef: React.RefObject<HTMLButtonElement | null>;
}

interface ControlReferenceItem {
  label: string;
  description: string;
  icon: React.ReactNode;
  badgeClassName: string;
}

const BREAK_CONTROLS: readonly ControlReferenceItem[] = [
  {
    label: "Preview",
    description:
      "See the detour and time left without changing your route. Choose Compare legs on the preview to check other legs and Overture details.",
    icon: <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    badgeClassName:
      "border border-slate-300 bg-white text-slate-800 shadow-2xs",
  },
  {
    label: "Add Break",
    description:
      "Add the break on this leg. Tight is up to 1 minute below Minimum break. Too short means a larger shortfall.",
    icon: <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    badgeClassName: "border border-slate-900 bg-slate-900 text-white shadow-xs",
  },
  {
    label: "Remove",
    description:
      "Remove only the break. Skipped or replaced deliveries stay changed.",
    icon: <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    badgeClassName:
      "border border-rose-300 bg-white text-rose-700 shadow-2xs",
  },
];

const DELIVERY_CONTROLS: readonly ControlReferenceItem[] = [
  {
    label: "Skip",
    description:
      "Skip a stop if the new road route and any affected break detour are cached.",
    icon: (
      <SkipForward
        className="h-3.5 w-3.5 shrink-0 text-amber-800"
        aria-hidden="true"
      />
    ),
    badgeClassName:
      "border border-amber-500 bg-amber-50 text-amber-950 shadow-2xs",
  },
  {
    label: "Undo",
    description:
      "Restore a skipped stop and its original cached legs instantly.",
    icon: <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />,
    badgeClassName:
      "border border-slate-300 bg-white text-slate-900 shadow-2xs",
  },
  {
    label: "Replace",
    description:
      "Move a stop if both new legs and any affected break detour are cached.",
    icon: (
      <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    ),
    badgeClassName:
      "border border-indigo-600 bg-indigo-600 text-white shadow-xs",
  },
  {
    label: "Revert",
    description:
      "Restore a replaced delivery back to its original stop instantly.",
    icon: <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />,
    badgeClassName:
      "border border-slate-300 bg-white text-slate-900 shadow-2xs",
  },
];

const MAP_CONTROLS: readonly ControlReferenceItem[] = [
  {
    label: "Fit Route",
    description:
      "Bring the full delivery route (and any active break detour) back into view.",
    icon: (
      <Compass
        className="h-3.5 w-3.5 shrink-0 text-slate-500"
        aria-hidden="true"
      />
    ),
    badgeClassName:
      "border border-slate-300 bg-white text-slate-800 shadow-2xs",
  },
];

function ControlRow({ item }: { item: ControlReferenceItem }) {
  return (
    <li className="flex items-start gap-3 py-1.5">
      <div className="w-[108px] shrink-0 pt-0.5">
        <span
          aria-hidden="true"
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold leading-none whitespace-nowrap select-none cursor-default pointer-events-none ${item.badgeClassName}`}
        >
          {item.icon}
          <span>{item.label}</span>
        </span>
      </div>
      <p className="min-w-0 flex-1 text-xs leading-snug text-slate-700 pt-0.5">
        <span className="sr-only">{item.label}: </span>
        {item.description}
      </p>
    </li>
  );
}

export function PlannerControlsModal({
  isOpen,
  onClose,
  returnFocusToRef,
}: PlannerControlsModalProps) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Sync open/closed state with native modal <dialog> (top layer, inert background, Tab containment)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Ensure Escape closes ONLY Help (never leaking to background map popups or Replace panel),
  // and provide Safari light-dismiss fallback when `closedBy` is unsupported.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const handleCaptureKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!dialog.open) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      dialog.close();
    };

    window.addEventListener("keydown", handleCaptureKeyDown, { capture: true });

    let cleanupBackdropFallback: (() => void) | undefined;
    if (
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype)
    ) {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupBackdropFallback = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      window.removeEventListener("keydown", handleCaptureKeyDown, {
        capture: true,
      });
      cleanupBackdropFallback?.();
    };
  }, [isOpen]);

  const handleDialogClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    onClose();
    requestAnimationFrame(() => {
      returnFocusToRef.current?.focus();
    });
  };

  return (
    <dialog
      ref={dialogRef}
      id="planner-controls-modal"
      data-testid="quick-help-modal"
      aria-labelledby={headingId}
      onClose={handleDialogClose}
      {...({ closedby: "any" } as Record<string, string>)}
      className="planner-controls-dialog m-auto w-[calc(100vw-32px)] max-w-[540px] max-h-[calc(100dvh-48px)] rounded-2xl border border-slate-200 bg-white p-0 text-left text-slate-900 shadow-2xl open:flex flex-col overflow-hidden"
    >
      {/* Modal Header */}
      <div className="shrink-0 flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
        <div>
          <h1
            id={headingId}
            className="text-sm font-bold tracking-tight text-slate-900"
          >
            Planner controls
          </h1>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Quick reference for buttons and icons in the planner (examples below
            are not clickable).
          </p>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          data-testid="quick-help-close"
          onClick={() => dialogRef.current?.close()}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-slate-100 hover:border-slate-400 transition-colors"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Close
        </button>
      </div>

      {/* Scrollable Body (fits cleanly at 1280x720; scrolls inside modal on shorter screens) */}
      <div
        data-testid="quick-help-modal-body"
        className="rail-scroll flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4"
      >
        {/* Section 1: Breaks */}
        <section aria-labelledby="help-section-breaks">
          <div className="mb-1.5">
            <h2
              id="help-section-breaks"
              className="text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Breaks
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              The route holds one break. Replace break switches from the named
              break to your new selection, even if filters hide the original.
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {BREAK_CONTROLS.map((item) => (
              <ControlRow key={item.label} item={item} />
            ))}
          </ul>
        </section>

        {/* Section 2: Deliveries */}
        <section
          aria-labelledby="help-section-deliveries"
          className="border-t border-slate-100 pt-3.5"
        >
          <div className="mb-1.5">
            <h2
              id="help-section-deliveries"
              className="text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Deliveries
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Start by selecting a numbered map pin or its row in{" "}
              <strong className="font-semibold text-slate-800">
                Fixed Itinerary
              </strong>
              . Remaining deliveries stay in order.
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {DELIVERY_CONTROLS.map((item) => (
              <ControlRow key={item.label} item={item} />
            ))}
          </ul>
        </section>

        {/* Section 3: Map */}
        <section
          aria-labelledby="help-section-map"
          className="border-t border-slate-100 pt-3.5"
        >
          <div className="mb-1.5">
            <h2
              id="help-section-map"
              className="text-[11px] font-bold uppercase tracking-wider text-slate-500"
            >
              Map
            </h2>
          </div>
          <ul className="divide-y divide-slate-100">
            {MAP_CONTROLS.map((item) => (
              <ControlRow key={item.label} item={item} />
            ))}
          </ul>
        </section>
      </div>
    </dialog>
  );
}
