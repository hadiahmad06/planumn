"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { fetchCourses, useCourseCache } from "@/features/catalog/courseCache";
import { courseCode } from "@/domain/course";
import { cn } from "@/components/ui/cn";
import { CloseIcon, GripIcon } from "@/components/ui/icons";
import { CourseDetails, PreviewHeading } from "./CourseDetails";
import { AddToSemesterButton } from "@/features/plan-editor/AddToSemesterButton";
import { previewAnchor, trackPreviewAnchor } from "./anchor";
import { escapeClosesPreview, PANEL_ATTR, restoreOpener, takeOpener } from "./focus";
import { clampPanel, farthestCorner } from "./geometry";
import { usePreviewStore } from "./store";

/** Written by Michael's Codex; 2025-style chrome by Hadi's Claude. Nonmodal panels keep the plan usable while comparing. */
function PreviewPanel({
  id,
  index,
  temporary,
}: {
  id: number;
  index: number;
  temporary: boolean;
}) {
  const course = useCourseCache((s) => s.courses[id]);
  const missing = useCourseCache((s) => s.missing[id]);
  const open = usePreviewStore((s) => s.openPreview);
  const closeStore = usePreviewStore((s) => s.closePreview);
  const raise = usePreviewStore((s) => s.raisePreview);
  const focusRequest = usePreviewStore((s) => s.focusRequest);
  const hover = usePreviewStore((s) => s.hoverPreview);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [position, setPosition] = useState({ x: 8, y: 8 });
  // Hidden until placed, so it never flashes on top of the course it describes.
  const [placed, setPlaced] = useState(false);
  const [width, setWidth] = useState<number | null>(null);
  const anchor = useRef<ReturnType<typeof previewAnchor> | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );

  /** Close and hand focus back to the card, search result or chip that opened this preview. */
  function close() {
    const opener = takeOpener(id);
    closeStore(id);
    // After the panel unmounts, or the browser would drop focus to <body> first.
    queueMicrotask(() => restoreOpener(opener));
  }

  // A fresh `openPreview` (also re-opening an already pinned panel) moves focus to the panel itself,
  // which carries the dialog's name; the next Tab lands on "+", then Move, then Close. Waits for
  // placement because the panel is visibility:hidden until then.
  const handled = useRef(0);
  useEffect(() => {
    if (temporary && !placed) return;
    if (!placed || !focusRequest || focusRequest.id !== id || focusRequest.n === handled.current) return;
    handled.current = focusRequest.n;
    panel.current?.focus({ preventScroll: true });
  }, [focusRequest, placed, id, temporary]);

  useEffect(() => {
    if (temporary) return;
    function onKey(event: KeyboardEvent) {
      if (!escapeClosesPreview(event)) return;
      const inside = event.target instanceof Element ? event.target.closest(`[${PANEL_ATTR}]`) : null;
      const pinned = usePreviewStore.getState().pinned;
      // Focus inside a panel closes that panel; elsewhere Escape closes the newest one.
      if (inside ? inside !== panel.current : pinned[pinned.length - 1] !== id) return;
      event.preventDefault();
      close();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `close` only reads `id` and the stable store action
  }, [id, temporary]);

  useEffect(() => {
    let active = true;
    fetchCourses([id]).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [id, retry]);

  // Open in the corner farthest from the course that opened it (Hadi, 2026-10-27). Runs once per
  // panel; after that the student can drag a pinned panel anywhere.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || placed) return;
    anchor.current ??= previewAnchor();
    const box = anchor.current;
    // A hover preview that can't fit beside the course at full width narrows to the space beside it
    // (down to 360px) instead of covering it. Measured again after the width applies.
    if (temporary && width === null && !("x" in box)) {
      const beside = Math.max(box.left, window.innerWidth - box.right) - 16;
      const full = element.getBoundingClientRect().width;
      if (beside < full && beside >= 360) {
        setWidth(Math.floor(beside));
        return;
      }
    }
    const rect = element.getBoundingClientRect();
    setPosition(farthestCorner(box, rect.width, fullHeight(element), window.innerWidth, window.innerHeight, temporary ? 0 : index));
    setPlaced(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placement is decided once, when the panel opens
  }, [width]);

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const clamp = () =>
      setPosition((p) => {
        const rect = element.getBoundingClientRect();
        // Clamp with the fully open height: the course loading in can still move the panel, but the
        // description opening (same full height) never does. See fullHeight.
        const next = clampPanel(
          p.x,
          p.y,
          rect.width,
          fullHeight(element),
          window.innerWidth,
          window.innerHeight,
        );
        return p.x === next.x && p.y === next.y ? p : next;
      });
    const observer = new ResizeObserver(clamp);
    observer.observe(element);
    window.addEventListener("resize", clamp);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", clamp);
    };
  }, []);

  function move(x: number, y: number) {
    const rect = panel.current?.getBoundingClientRect();
    if (rect && panel.current)
      setPosition(
        clampPanel(
          x,
          y,
          rect.width,
          fullHeight(panel.current),
          window.innerWidth,
          window.innerHeight,
        ),
      );
  }
  function start(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    raise(id);
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      px: position.x,
      py: position.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  const status = course ? null : missing ? (
    <p className="p-5" role="status">
      This course is no longer in the catalog.
    </p>
  ) : error ? (
    <div className="p-5" role="alert">
      <p>Course details could not be loaded.</p>
      <button
        type="button"
        className="mt-3 text-accent underline"
        onClick={() => {
          setError(false);
          setRetry((r) => r + 1);
        }}
      >
        Try again
      </button>
    </div>
  ) : (
    <div className="flex animate-pulse flex-col gap-2 p-5 motion-reduce:animate-none" role="status" aria-label="Loading course details">
      <div className="h-6 w-2/5 rounded-row bg-sunken" />
      <div className="h-4 w-3/5 rounded-row bg-sunken" />
      <div className="mt-2 h-14 rounded-row bg-sunken" />
    </div>
  );

  return (
    <div
      ref={panel}
      {...{ [PANEL_ATTR]: id }}
      role="dialog"
      tabIndex={-1}
      aria-modal="false"
      aria-label={course ? `${courseCode(course)} preview` : "Course preview"}
      className={cn(
        "pointer-events-auto fixed flex outline-none flex-col overflow-hidden rounded-modal border bg-surface shadow-overlay transition-shadow",
        temporary
          ? "w-[min(560px,calc(100vw-16px))] border-border-strong"
          : "w-[min(380px,calc(100vw-16px))] border-accent ring-4 ring-accent/20",
      )}
      style={{
        left: position.x,
        top: position.y,
        zIndex: 100 + index,
        maxHeight: "calc(100dvh - 16px)",
        visibility: placed ? undefined : "hidden",
        ...(width !== null ? { width } : {}),
      }}
      onPointerDown={() => {
        if (!temporary) raise(id);
      }}
      onFocus={() => {
        if (!temporary) raise(id);
      }}
      onPointerEnter={() => {
        if (temporary) hover(id);
      }}
      onPointerLeave={() => {
        if (temporary) hover(null);
      }}
      onKeyDown={(event) => {
        // Pinned panels close from the document-level handler above, so Escape also works from the card.
        if (event.key === "Escape" && temporary) {
          hover(null);
          event.stopPropagation();
        }
      }}
    >
      {temporary ? (
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {course ? <CourseDetails course={course} variant="hover" /> : status}
          <button
            type="button"
            className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:right-2 focus:rounded-row focus:bg-surface focus:px-2 focus:py-1 focus:text-micro focus:text-accent"
            onClick={() => {
              open(id);
              hover(null);
            }}
          >
            Keep open
          </button>
        </div>
      ) : (
        <>
          {/* The heading is the drag handle (2025: the whole card dragged); the grip button moves it by keyboard. */}
          <div
            className="flex shrink-0 cursor-grab touch-none select-none items-start gap-1 px-5 pt-4 pb-2 active:cursor-grabbing"
            onPointerDown={(event) => {
              // React bubbles portaled children (the "+" menu) here; capturing the pointer for them would
              // redirect their pointerup/click to this handle and swallow the click (#171).
              if (!event.currentTarget.contains(event.target as Node)) return;
              if ((event.target as Element).closest("button")) return;
              // A leftover text selection makes the next press a native text drag, which cancels the pointer (#173).
              window.getSelection()?.removeAllRanges();
              start(event);
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onPointerMove={(event) => {
              const d = drag.current;
              if (d) move(d.px + event.clientX - d.x, d.py + event.clientY - d.y);
            }}
          >
            {course ? <PreviewHeading course={course} className="flex-1" /> : <div className="flex-1" />}
            {/* "+" adds this course to the selected semester (Hadi, 2026-10-27). */}
            {course && <AddToSemesterButton courseId={course.id} code={courseCode(course)} className="-mt-0.5 mr-1" />}
            <button
              type="button"
              className="-mt-1 shrink-0 cursor-grab rounded-row p-1.5 text-text-tertiary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent"
              aria-label="Move preview panel. Use arrow keys to reposition."
              onKeyDown={(event) => {
                const delta: Record<string, [number, number]> = {
                  ArrowLeft: [-20, 0],
                  ArrowRight: [20, 0],
                  ArrowUp: [0, -20],
                  ArrowDown: [0, 20],
                };
                const d = delta[event.key];
                if (d) {
                  event.preventDefault();
                  move(position.x + d[0], position.y + d[1]);
                }
              }}
            >
              <GripIcon />
            </button>
            <button
              type="button"
              className="-mt-1 -mr-2 shrink-0 rounded-row p-1.5 text-text-secondary hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
              aria-label="Close preview"
              onClick={close}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="relative min-h-0 overflow-y-auto overscroll-contain">{course ? <CourseDetails course={course} /> : status}</div>
        </>
      )}
    </div>
  );
}


/**
 * The panel's height with every collapsible section open (Hadi, 2026-12-14). Placement and clamping
 * use this, so opening the description never moves the panel (which would shift its buttons under
 * the pointer) and the opened text always fits on screen. Sections opt in with `data-preview-grow`.
 */
function fullHeight(element: HTMLElement) {
  let height = element.getBoundingClientRect().height;
  element.querySelectorAll<HTMLElement>("[data-preview-grow]").forEach((region) => {
    const content = region.firstElementChild as HTMLElement | null;
    if (content) height += Math.max(0, content.scrollHeight - region.getBoundingClientRect().height);
  });
  return height;
}

export function PreviewLayer() {
  useEffect(trackPreviewAnchor, []);
  const pinned = usePreviewStore((s) => s.pinned);
  const hovered = usePreviewStore((s) => s.hovered);
  const [temporary, setTemporary] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(
      () => setTemporary(hovered),
      hovered === null ? 180 : 0,
    );
    return () => clearTimeout(timer);
  }, [hovered]);
  return (
    <div
      className="pointer-events-none fixed inset-0 z-50"
    >
      {pinned.map((id, index) => (
        <PreviewPanel key={id} id={id} index={index} temporary={false} />
      ))}
      {temporary !== null && !pinned.includes(temporary) && (
        <PreviewPanel
          key={`hover-${temporary}`}
          id={temporary}
          index={pinned.length}
          temporary
        />
      )}
    </div>
  );
}
