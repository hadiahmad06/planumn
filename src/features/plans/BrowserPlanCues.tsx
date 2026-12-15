"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Plan } from "@/domain/plan";
import { CloseIcon } from "@/components/ui/icons";
import { useAuth } from "@/features/auth/useAuth";
import { bannerHidden, closeBannerForVisit, takeToastPending, turnBannerOff } from "./cues";
import { useRouter } from "next/navigation";
import { usePlanStore } from "@/features/plan-editor/store";
import { CloudPlanRepository } from "./clientRepository";
import { BACKUP_FAILED, backUpPlan, backupProblemMessage } from "./backup";
import { announceBackup } from "./backupAnnouncer";
import { LocalPlanRepository, isLocalPlanId } from "./localRepository";
import { downloadPlanFile } from "./planFile";
import { focusPlanHeading } from "./startLocalPlan";

/**
 * Hadi's Claude, 2026-12-11. The two timed/dismissable cues for a plan saved in the browser, from
 * docs/agent/local-plans-design.md: a toast once per new plan and a thin banner. Neither blocks anything.
 * The toast appears only signed out. The banner appears signed in too, where "Sign in to back up" becomes
 * one-click "Back up to your account" (PR 3).
 */

const signInHref = () => `/auth?next=${encodeURIComponent(window.location.pathname)}`;
/*
 * Touch (UI audit #275 review): on a phone the links row sits under a text row, so the controls grow a 44px tap area up and down (right
 * only for Close, which has Don't show this again beside it). From `sm` the banner wraps into rows 26px apart and a taller tap area would
 * cover its neighbours, so there the controls keep 24px, and the banner keeps its height.
 */
const linkClass =
  "max-sm:hit-area inline-block min-h-6 rounded-sm px-1 leading-6 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-current";
const iconButton =
  "relative inline-flex size-6 shrink-0 cursor-pointer max-sm:pointer-coarse:after:absolute max-sm:pointer-coarse:after:-inset-y-2.5 max-sm:pointer-coarse:after:left-0 max-sm:pointer-coarse:after:-right-5 max-sm:pointer-coarse:after:content-['']  items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-current";

/** Bottom-corner toast, shown the first time a new browser plan opens; it leaves by itself after about 6 seconds. */
export function BrowserPlanToast({ planId }: { planId: string | null | undefined }) {
  const { user, loading } = useAuth();
  const [shownFor, setShownFor] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [tapped, setTapped] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const eligible = !loading && !user && isLocalPlanId(planId);
  useEffect(() => {
    if (!eligible || !planId) return;
    // Taking the flag is what keeps it from coming back on reload or on later edits.
    const timer = setTimeout(() => {
      if (takeToastPending(planId, window.localStorage)) setShownFor(planId);
    }, 0);
    return () => clearTimeout(timer);
  }, [eligible, planId]);
  const visible = eligible && shownFor === planId;
  function close() {
    const hadFocus = ref.current?.contains(document.activeElement) ?? false;
    setShownFor(null);
    setHover(false);
    setFocused(false);
    setTapped(false);
    if (hadFocus) focusPlanHeading();
  }
  const paused = hover || focused || tapped;
  return (
    // The live region stays mounted so the toast's text is announced politely when it appears.
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex justify-end sm:inset-x-auto sm:right-4 sm:bottom-4"
    >
      {visible && (
        <div
          ref={ref}
          data-testid="browser-plan-toast"
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => setHover(false)}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
          }}
          // Touch can't hover: a tap on the toast pauses the timer until the × is tapped.
          onPointerDown={(e) => {
            if (e.pointerType !== "mouse") setTapped(true);
          }}
          className="pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-card border border-border bg-surface pb-1 text-body text-text-primary shadow-overlay"
        >
          <div className="flex items-center gap-2 py-2 pr-2 pl-3">
            <p className="min-w-0 flex-1">
              Saved in your browser.{" "}
              <Link href={signInHref()} className="rounded-sm font-medium text-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
                Sign in
              </Link>{" "}
              to back it up.
            </p>
            <button
              type="button"
              aria-label="Close"
              onClick={close}
              className={`${iconButton} text-text-secondary hover:bg-sunken focus-visible:outline-accent`}
            >
              <CloseIcon size={14} />
            </button>
          </div>
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-sunken">
            <div
              data-testid="browser-plan-toast-bar"
              className="cue-toast-bar h-full w-full bg-accent"
              style={{ animationPlayState: paused ? "paused" : "running" }}
              onAnimationEnd={close}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** One-line banner under the plan header: this plan isn't backed up. Dismissable for the visit or for good. */
export function BrowserPlanBanner({ plan }: { plan: Plan }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const id = plan.id;
  // Lazy: the editor only renders after the client loaded the plan, so storage is readable here.
  const [hidden, setHidden] = useState(() =>
    id ? bannerHidden(id, window.localStorage, window.sessionStorage) : true,
  );
  const [state, setState] = useState<{ working: boolean; message: string; error: boolean }>({
    working: false,
    message: "",
    error: false,
  });
  if (!id || !isLocalPlanId(id) || loading || hidden) return null;
  function dismiss(forGood: boolean) {
    if (forGood) turnBannerOff(window.localStorage);
    else closeBannerForVisit(id!, window.sessionStorage);
    setHidden(true);
    focusPlanHeading();
  }
  async function backUp() {
    const snapshot = usePlanStore.getState().plan;
    if (!snapshot || snapshot.id !== id || state.working) return;
    setState({ working: true, message: "Backing up…", error: false });
    announceBackup("Backing up…");
    try {
      const outcome = await backUpPlan(
        id!,
        { browser: new LocalPlanRepository(window.localStorage), cloud: new CloudPlanRepository(), locks: window.localStorage },
        snapshot,
        () => usePlanStore.getState().plan,
      );
      if (outcome.kind === "skipped") {
        const message =
          outcome.reason === "in-progress"
            ? "This plan is already being backed up."
            : "This plan is no longer in your browser.";
        const error = outcome.reason === "gone";
        setState({ working: false, error, message });
        // An error is spoken once, by its visible role="alert"; only calm messages go to the live region.
        if (!error) announceBackup(message);
      } else if (!outcome.removed) {
        const message = backupProblemMessage(outcome.problem);
        setState({ working: false, error: true, message });
      } else {
        // Keep editing in the account copy: swap the store over before leaving, so autosave never rewrites the browser copy
        // (the moved plan is also marked retired, so a stale snapshot is dropped).
        usePlanStore.getState().loadPlan(outcome.cloud);
        announceBackup("Backed up to your account");
        const path = `/plan/${encodeURIComponent(outcome.cloud.id!)}`;
        router.replace(path);
        focusPlanHeading(path);
      }
    } catch {
      setState({ working: false, error: true, message: BACKUP_FAILED });
    }
  }
  return (
    <section
      aria-label="Plan backup"
      data-testid="browser-plan-banner"
      className="cue-banner flex min-h-9 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-row px-3 py-1 text-body"
    >
      <p>This plan is only saved in your browser.</p>
      <span className="flex flex-wrap items-center gap-x-1">
        {user ? (
          <button
            type="button"
            disabled={state.working}
            onClick={() => void backUp()}
            className={`${linkClass} cursor-pointer disabled:cursor-default disabled:opacity-70`}
          >
            {state.working ? "Backing up…" : "Back up to your account"}
          </button>
        ) : (
          <Link href={signInHref()} className={linkClass}>
            Sign in<span className="max-sm:hidden"> to back up</span>
          </Link>
        )}
        <button type="button" onClick={() => downloadPlanFile(plan)} className={`${linkClass} cursor-pointer`}>
          Download<span className="max-sm:hidden"> plan file</span>
        </button>
      </span>
      {state.message && !state.working && (
        <p role={state.error ? "alert" : undefined} data-testid="browser-plan-backup-message" className="font-medium">
          {state.message}
        </p>
      )}
      <span className="ml-auto flex items-center gap-x-1">
        <button type="button" onClick={() => dismiss(true)} className={`${linkClass} cursor-pointer`}>
          Don&apos;t show this again
        </button>
        <button type="button" aria-label="Close" onClick={() => dismiss(false)} className={`${iconButton} cursor-pointer hover:bg-white/15`}>
          <CloseIcon size={14} />
        </button>
      </span>
    </section>
  );
}
