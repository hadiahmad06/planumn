"use client";
import { useEffect, useRef, useState } from "react";
import type { Plan } from "@/domain/plan";
import { Button } from "@/components/ui/Button";
import { ShareIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import { encodeSnapshot } from "./snapshot";

/** Written by Michael's Codex. Share a detached snapshot only after an explicit action. */
export function SharePlanButton({
  plan,
  disabled = false,
  compact = false,
  hideTrigger = false,
  openRequest = 0,
}: {
  plan: Plan;
  disabled?: boolean;
  /** Ishaan's Claude (B15 editor action): small variant for the plan header, next to Export PDF. */
  compact?: boolean;
  /** The compact plan header's "More" menu opens the dialog from outside while the button is hidden (Hadi's Claude). */
  hideTrigger?: boolean;
  /** Each new value opens the dialog. */
  openRequest?: number;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  function prepare() {
    setError("");
    setCopied(false);
    setUrl("");
    try {
      setUrl(`${window.location.origin}/share#${encodeSnapshot(plan)}`);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The sharing link could not be prepared.",
      );
    }
    setOpen(true);
  }
  const lastRequest = useRef(openRequest);
  useEffect(() => {
    if (openRequest !== lastRequest.current) {
      lastRequest.current = openRequest;
      prepare();
    }
    // `prepare` only uses state setters and the plan it is rendered with; run it for a new request only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setError("");
    } catch {
      setError("Copy was unavailable. Select and copy the link above.");
    }
  }
  return (
    <>
      {!hideTrigger && (
        <Button
          variant="secondary"
          size="sm"
          icon={<ShareIcon />}
          disabled={disabled}
          onClick={prepare}
          aria-label={compact ? "Share snapshot" : undefined}
        >
          {compact ? "Share" : "Share snapshot"}
        </Button>
      )}
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Share a plan snapshot"
        description="Anyone with this link can view and forward this snapshot. Existing links cannot be revoked. Later edits to your plan will not appear here."
      >
        <p className="mb-4 text-sm text-text-secondary">
          The link includes the plan title, programs, scheduled courses,
          placeholders and special-semester labels. It
          leaves out your account details and cloud plan ID. Check the title
          before sending.
        </p>
        {url && (
          <>
            <label className="text-sm font-medium" htmlFor="snapshot-link">
              Read-only snapshot link
            </label>
            <textarea
              id="snapshot-link"
              readOnly
              value={url}
              rows={3}
              onFocus={(e) => e.currentTarget.select()}
              className="my-2 w-full break-all rounded-row border border-border-strong p-2 text-xs"
            />
            <Button onClick={() => void copy()}>Copy link</Button>
            {copied && (
              <p role="status" className="mt-3 text-sm">
                Link copied.
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
      </Modal>
    </>
  );
}
