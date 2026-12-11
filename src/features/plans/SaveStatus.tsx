"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { usePlanStore } from "@/features/plan-editor/store";
import { useSaveState } from "./saveState";
import { isLocalPlanId } from "./localRepository";

/** Written by Michael's Codex; restyled by Hadi's Claude. Just the save status: it sits in the muted line under the plan title. */
export function SaveStatus() {
  const state = useSaveState();
  const { status, savedAt, error, retry } = state;
  const planIsLocal = usePlanStore((s) => isLocalPlanId(s.plan?.id));
  const local = state.local || planIsLocal;
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const minutes =
    savedAt && now
      ? Math.max(0, Math.floor((now - Date.parse(savedAt)) / 60000))
      : 0;
  return (
    <span
      role="status"
      className={`inline-flex flex-wrap items-center gap-x-2 ${status === "error" ? "text-danger" : "text-text-secondary"}`}
    >
      {status === "conflict" ? (
        <>
          <strong className="font-semibold text-warning">
            Not saved: changed in another tab
          </strong>
          <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
            Reload
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              useSaveState.setState({ status: "pending", error: null });
              retry();
            }}
          >
            Keep this version
          </Button>
        </>
      ) : status === "error" ? (
        <>
          {error || "Saving failed."}
          <Button variant="secondary" size="sm" onClick={retry}>
            Retry save
          </Button>
        </>
      ) : status === "pending" || status === "saving" ? (
        "Saving…"
      ) : status === "saved" ? (
        state.updatedElsewhere
          ? "Updated from another tab"
          : `${local ? "Saved in your browser" : "Saved"}${minutes ? ` ${minutes} min ago` : " just now"}`
      ) : local ? (
        "Saves in your browser"
      ) : (
        "Cloud autosave"
      )}
    </span>
  );
}
