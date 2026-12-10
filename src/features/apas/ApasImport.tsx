"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { programName } from "@/features/requirements/programOptions";
import { AlertIcon, CheckIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/Spinner";
import { ApasPlanStep } from "./ApasPlanStep";
import { captureChecks, downloadReport } from "./capture";
import {
  importedAuditKey,
  removeImportedAudit,
  useImportedAudit,
  type ImportedAudit,
} from "./importedAudit";
import type { ApasReport, ReportBatch } from "./protocol";
import { useApasImport } from "./useApasImport";
import { ParsedAudit } from "./ParsedAudit";
import { parseApasHtml } from "./parseReport";

const kb = (s: string) =>
  `${Math.max(1, Math.round(new Blob([s]).size / 1024))} KB`;

/**
 * /plan/apas: import from APAS through the browser extension (B1 step 1). Written by Ishaan's Claude.
 * B1 multi-audit (Hadi's Claude): several reports, one per program, merge into one plan.
 */
export function ApasImport() {
  const { state, start, cancel, discard } = useApasImport();
  const held = useImportedAudit((s) => s.audits);
  const audits = useMemo(() => held.map((h) => h.audit), [held]);
  // L17: removing the report just received also hides its parsed panel (it would otherwise re-show a removed report).
  const [hidden, setHidden] = useState<ApasReport | null>(null); // by report object, so a re-sent identical report shows again
  const moreComing =
    state.phase === "received" &&
    state.batch !== null &&
    state.batch.index < state.batch.total;
  const remove = (key: string) => {
    if (state.phase === "received") {
      const parsed = parseApasHtml(state.report.html);
      if (parsed && importedAuditKey(parsed).key === key)
        setHidden(state.report);
    }
    removeImportedAudit(key);
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Link href="/plans" className="text-accent underline">
        My Plans
      </Link>
      <h1 className="mt-8 text-title font-semibold">Import from APAS</h1>
      <p className="mt-4 leading-relaxed text-text-secondary">
        The planu.mn extension opens APAS in a new tab. You sign in to UMN there
        yourself, so planu.mn never sees your password or Duo. Open the report
        you want and click <strong>Send this report</strong>.
      </p>
      <p className="mt-3 text-sm text-text-secondary">
        The report stays in this browser tab only. It isn&apos;t saved or
        uploaded, and it&apos;s gone when you close the tab.
      </p>

      <section
        className="my-8 space-y-4 rounded-card border border-border-strong bg-surface p-6 shadow-card"
        aria-live="polite"
      >
        {state.phase === "checking" && (
          <div className="flex items-center gap-3 text-text-secondary">
            <Spinner />
            <p>Looking for the planu.mn extension…</p>
          </div>
        )}

        {state.phase === "missing" && (
          <StatusRow
            tone="warning"
            icon={<AlertIcon size={18} />}
            title="Extension not found"
          >
            <p className="text-text-secondary">
              The planu.mn APAS extension isn&apos;t installed or doesn&apos;t
              have access yet. Install it, allow access from its toolbar button,
              then reload this page.
            </p>
            <Steps
              items={[
                "Install the planu.mn APAS extension.",
                "Click its toolbar button and choose Allow access.",
                "Reload this page.",
              ]}
            />
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-row border border-border-strong px-4 py-2"
            >
              Reload this page
            </button>
          </StatusRow>
        )}

        {state.phase === "ready" &&
          (held.length === 0 ? (
            <button
              type="button"
              onClick={start}
              className="rounded-row bg-accent px-4 py-2 font-medium text-surface hover:bg-accent-hover"
            >
              Import from APAS
            </button>
          ) : (
            <MoreReports
              onAdd={start}
              onDiscard={discard}
              count={held.length}
            />
          ))}

        {state.phase === "waiting" && (
          <div className="flex gap-4">
            <Spinner size={28} className="mt-0.5" />
            <div className="min-w-0 space-y-3">
              <div>
                <p className="font-semibold">Waiting for APAS</p>
                <p className="text-text-secondary">
                  APAS is open in another tab. Do these there; this page updates
                  when your report arrives.
                </p>
              </div>
              <Steps
                items={[
                  "Sign in to UMN (with Duo). planu.mn never sees your password.",
                  <>
                    In the planu.mn bar at the bottom of the page, choose{" "}
                    <strong>Run my audit automatically</strong>, or{" "}
                    <strong>I&apos;ll pick a report</strong> and open the one
                    you want.
                  </>,
                  <>
                    Click <strong>Send</strong> in the bar. The report comes
                    straight back to this tab.
                  </>,
                ]}
              />
              <p className="text-sm text-text-secondary">
                Closed the APAS tab by mistake? This page will say so, and you
                can start again.
              </p>
              <button
                type="button"
                onClick={cancel}
                className="rounded-row border border-border-strong px-4 py-2"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {state.phase === "received" && (
          <div className="space-y-3">
            <StatusRow
              tone="success"
              icon={<CheckIcon size={18} />}
              title={receivedTitle(state.batch, kb(state.report.html))}
            >
              <p className="text-sm text-text-secondary">
                From {state.report.title || "APAS"}
                {state.report.capturedAt &&
                  ` · ${new Date(state.report.capturedAt).toLocaleString()}`}
                . Nothing has been saved or uploaded.
              </p>
            </StatusRow>
            <CaptureSummary html={state.report.html} />
            {moreComing && (
              <p className="text-sm text-text-secondary">
                APAS is sending the rest of your reports. Stay on this page; it
                updates as each one arrives.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadReport(state.report)}
                className="rounded-row bg-accent px-4 py-2 font-medium text-surface hover:bg-accent-hover"
              >
                Save a copy (.html)
              </button>
              {moreComing && (
                <button
                  type="button"
                  onClick={cancel}
                  className="rounded-row border border-border-strong px-4 py-2"
                >
                  Stop waiting
                </button>
              )}
              {!moreComing && held.length > 0 && (
                <button
                  type="button"
                  onClick={start}
                  className="rounded-row border border-border-strong px-4 py-2"
                >
                  Add another report
                </button>
              )}
              {!moreComing && (
                <button
                  type="button"
                  onClick={discard}
                  className="rounded-row border border-border-strong px-4 py-2"
                >
                  {held.length > 1 ? "Discard reports" : "Discard report"}
                </button>
              )}
            </div>
            <p className="text-sm text-text-secondary">
              The copy goes to your Downloads folder only. It contains your
              academic record, so keep it private.
            </p>
          </div>
        )}

        {state.phase === "error" && (
          <div className="space-y-3">
            <StatusRow
              tone="danger"
              icon={<AlertIcon size={18} />}
              title="The import didn't finish"
            >
              <p className="text-danger">{state.message}</p>
            </StatusRow>
            <button
              type="button"
              onClick={start}
              className="rounded-row bg-accent px-4 py-2 font-medium text-surface hover:bg-accent-hover"
            >
              Try again
            </button>
          </div>
        )}
      </section>
      {state.phase === "received" && state.report !== hidden && (
        <ParsedAudit html={state.report.html} />
      )}
      {held.length > 0 && state.phase !== "waiting" && (
        <>
          <HeldReports held={held} onRemove={remove} />
          <ApasPlanStep audits={audits} />
        </>
      )}
    </main>
  );
}

/** The heading of the received state: one report, or n of an all-audits import (B1, Hadi's Claude). */
function receivedTitle(batch: ReportBatch | null, size: string) {
  if (!batch || batch.total === 1) return `Report received (${size})`;
  if (batch.index < batch.total)
    return `Report ${batch.index} of ${batch.total} received (${size})`;
  return `All ${batch.total} reports received`;
}

type Tone = "success" | "warning" | "danger";
const TONES: Record<Tone, string> = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger/15 text-danger",
};

/** An icon badge, a heading and some content: the done / not-found / error states of the import card. */
function StatusRow({
  tone,
  icon,
  title,
  children,
}: {
  tone: Tone;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <span
        aria-hidden
        className={`mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full ${TONES[tone]}`}
      >
        {icon}
      </span>
      <div className="min-w-0 space-y-2">
        <p className="font-semibold">{title}</p>
        {children}
      </div>
    </div>
  );
}

/** Numbered steps. */
function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-2 text-sm">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span
            aria-hidden
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-micro font-semibold text-accent"
          >
            {i + 1}
          </span>
          <span className="min-w-0 text-text-secondary">{item}</span>
        </li>
      ))}
    </ol>
  );
}

const ADD_HINT =
  "Choose “Run my audit automatically” in the planu.mn bar on APAS to bring in every program on your record at once (a minor, a second major or honors too). To add a single report instead, choose “I'll pick a report”, open it and send it. A report for a program already here replaces the older one. A report is only compared for a program that is in your plan; others (honors, for example) are still merged into the plan you build.";

/** "Add another report" / "Discard reports", when reports are already held (B1 multi-audit). */
function MoreReports({
  onAdd,
  onDiscard,
  count,
}: {
  onAdd: () => void;
  onDiscard: () => void;
  count: number;
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAdd}
          className="rounded-row bg-accent px-4 py-2 font-medium text-surface hover:bg-accent-hover"
        >
          Add another report
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="rounded-row border border-border-strong px-4 py-2"
        >
          {count > 1 ? "Discard reports" : "Discard report"}
        </button>
      </div>
    </div>
  );
}

/** The reports held in this tab, one per program (B1 multi-audit). */
export function HeldReports({
  held,
  onRemove = removeImportedAudit,
}: {
  held: readonly ImportedAudit[];
  onRemove?: (key: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // After Remove, keep focus in the list: the next row's Remove button, else the heading (not <body>).
  const remove = (key: string, at: number) => {
    onRemove(key);
    requestAnimationFrame(() => {
      const next =
        list.current?.querySelectorAll<HTMLButtonElement>("button")[at];
      (next ?? heading.current)?.focus();
    });
  };
  return (
    <section
      className="my-8 space-y-3 rounded-card border border-border-strong bg-surface p-6"
      aria-label="Reports in this tab"
    >
      <h2
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {held.length === 1 ? "1 report" : `${held.length} reports`} in this tab
      </h2>
      <ul ref={list} className="space-y-1 text-sm">
        {held.map(({ key, programId, audit }, at) => (
          <li key={key}>
            {audit.program.title} ({audit.program.code})
            {audit.preparedOn && (
              <span className="text-text-secondary">
                {" "}
                · prepared {audit.preparedOn}
              </span>
            )}
            <span className="text-text-secondary">
              {" "}
              ·{" "}
              {programId
                ? `planu.mn program: ${programName(programId)}`
                : "not compared: not a program planu.mn has"}
            </span>{" "}
            <button
              type="button"
              onClick={() => remove(key, at)}
              aria-label={`Remove ${audit.program.title} report`}
              className="inline-flex min-h-6 items-center text-accent underline"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-text-secondary">{ADD_HINT}</p>
    </section>
  );
}

/** Quick signals that the capture holds the report (B1, Hadi's Claude). Not a parse. */
function CaptureSummary({ html }: { html: string }) {
  const c = captureChecks(html);
  return (
    <ul className="space-y-1 text-sm">
      <li className={c.courseCodes > 0 ? "text-text-secondary" : "text-danger"}>
        {c.courseCodes > 0
          ? `${c.courseCodes} course codes found (e.g. "CSCI 2041" counted once).`
          : "No course codes found. This may not be an audit report: open the report itself and send again."}
      </li>
      {c.frames > 0 && (
        <li className="text-danger">
          This page has {c.frames} embedded frame{c.frames === 1 ? "" : "s"},
          whose content isn&apos;t captured. Part of the report may be missing.
        </li>
      )}
    </ul>
  );
}
