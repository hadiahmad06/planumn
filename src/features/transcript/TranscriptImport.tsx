"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/Button";
import { ArrowLeftIcon, ArrowRightIcon, HistoryIcon, UploadIcon } from "@/components/ui/icons";
import { useRouter } from "next/navigation";
import { focusPlanHeading, startLocalPlan } from "@/features/plans/startLocalPlan";
import { LocalPlanRepository } from "@/features/plans/localRepository";
import { PlanEditor } from "@/features/plan-editor/PlanEditor";
import { CATALOG_DATA_THROUGH } from "@/domain/dataSources";
import { ApasImportLink } from "@/features/apas/ApasImportLink";
import { apasImportEnabled } from "@/features/apas/flag";
import type { TranscriptResult } from "./parse";
/** Written by Michael's Codex. Review matches before any autosave replacement. */
export function TranscriptImport() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<TranscriptResult | null>(null);
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState(false);
  const [existing, setExisting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  // The page stays mounted but hidden after the replace to /plan/autosave (Activity); Back shows it again.
  useEffect(() => () => setSaving(false), []);
  // Keyboard focus (#218): the submit button is disabled while the PDF is read, which drops focus to <body>.
  // Move it to the status line, then to the result heading or the error, and into the plan once opened.
  // Hadi's Claude, 2026-12-10.
  const statusRef = useRef<HTMLParagraphElement>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // A file picked before hydration never fired React's onChange, which would leave "Find my courses"
  // disabled with a file visibly chosen. Pick it up from the input on mount.
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const picked = inputRef.current?.files?.[0];
    if (picked) setFile(picked);
  }, []);
  useEffect(() => {
    if (pending) statusRef.current?.focus();
    else if (result) resultRef.current?.focus();
    else if (error) errorRef.current?.focus();
  }, [pending, result, error]);
  useEffect(() => {
    if (!opened) return;
    const id = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>("main h1");
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [opened]);
  useEffect(() => {
    void Promise.resolve()
      .then(() => new LocalPlanRepository(window.localStorage).get("autosave"))
      .then((plan) => setExisting(Boolean(plan)))
      .catch(() => setExisting(true));
  }, []);
  // Signed out: write the imported plan over the autosave and move to /plan/autosave, so a reload resumes it
  // (Hadi's Claude, 2026-12-11). Signed in: open it in place; the first cloud insert moves to /plan/<id>.
  async function open() {
    if (!result) return;
    setSaving(true);
    try {
      if (await startLocalPlan(result.plan, router.replace)) focusPlanHeading();
      else setOpened(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The imported plan could not be saved.");
      setSaving(false);
    }
  }
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setError("");
    setResult(null);
    setPending(true);
    setConfirmed(false);
    try {
      if (file.size > 5 * 1024 * 1024)
        throw new Error("Choose a PDF smaller than 5 MB.");
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/transcript", { method: "POST", body });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Transcript import failed.");
      setResult(data as TranscriptResult);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The transcript could not be imported.",
      );
    } finally {
      setPending(false);
    }
  }
  if (opened && result) return <PlanEditor initialPlan={result.plan} />;
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <ButtonLink href="/plans" variant="ghost" size="sm" icon={<ArrowLeftIcon />} className="-ml-3.5">
        My Plans
      </ButtonLink>
      <h1 className="mt-6 text-title font-semibold">
        Start with the courses you’ve taken.
      </h1>
      <p className="mt-4 leading-relaxed text-text-secondary">
        Upload your UMN unofficial transcript PDF. We’ll match courses to the
        Twin Cities catalog and lock the imported courses in place.
      </p>
      {/* Ishaan's Claude (#36 follow-up): full navigation so the APAS extension's bridge loads.
          A2 (#100), Hadi's Claude: the whole line is hidden while the APAS import flag is off. */}
      {apasImportEnabled() && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-text-secondary">
          <span>Using the planu.mn browser extension?</span>
          <ApasImportLink className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <UploadIcon />
            Import from APAS instead
          </ApasImportLink>
        </div>
      )}
      <p className="mt-3 text-sm text-text-secondary">
        The PDF is processed on our server in memory and discarded. Names,
        student IDs, grades and GPA are not included in the plan. Use a PDF with
        selectable text, up to 5 MB.
      </p>
      <form
        onSubmit={upload}
        className="my-8 space-y-4 rounded-card border border-border-strong bg-surface p-6"
      >
        <label className="block font-medium" htmlFor="transcript">
          Unofficial transcript PDF
        </label>
        <input
          id="transcript"
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          required
          disabled={pending}
          className="block w-full text-sm file:mr-4 file:rounded-row file:border-0 file:bg-accent-soft file:px-4 file:py-2 file:text-accent"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
          }}
        />
        <Button type="submit" disabled={!file || pending} icon={<UploadIcon />}>
          {pending ? "Reading transcript…" : "Find my courses"}
        </Button>
      </form>
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="text-danger focus:outline-none">
          {error}
        </p>
      )}
      {pending && (
        <p ref={statusRef} tabIndex={-1} role="status" className="focus:outline-none">Reading the PDF and matching course codes…</p>
      )}
      {result && (
        <section aria-label="Import review" className="space-y-4">
          <h2 ref={resultRef} tabIndex={-1} className="text-xl font-semibold focus:outline-none">
            {result.matched} course entries matched
          </h2>
          <p>
            Review your imported courses in the plan before relying on it. The
            catalog covers courses through {CATALOG_DATA_THROUGH}; transfer
            credit and
            unmatched courses require manual review.
          </p>
          {result.unmatched.length > 0 && (
            <div>
              <h3 className="font-semibold">Unmatched course codes</h3>
              <p className="mt-2 text-text-secondary">
                {result.unmatched.join(", ")}
              </p>
            </div>
          )}
          {existing && (
            <label className="flex items-start gap-3 rounded-row bg-warning-soft p-4">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>
                Replace the existing browser autosave with this imported plan.
                Cloud plans are kept.
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={(existing && !confirmed) || saving}
              onClick={() => void open()}
              icon={<ArrowRightIcon />}
            >
              Open imported plan
            </Button>
            {existing && (
              <ButtonLink href="/plan/autosave" variant="secondary" icon={<HistoryIcon />}>
                Keep existing autosave
              </ButtonLink>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
