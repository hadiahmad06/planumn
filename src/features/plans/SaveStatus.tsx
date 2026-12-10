"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useSaveState } from "./saveState";

/** Written by Michael's Codex; restyled by Hadi's Claude. Just the save status: it sits in the muted line under the plan title. */
export function SaveStatus() {
  const { status, savedAt, local, error, retry } = useSaveState();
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
      {status === "error" ? (
        <>
          {error || "Saving failed."}
          <Button variant="secondary" size="sm" onClick={retry}>
            Retry save
          </Button>
        </>
      ) : status === "pending" || status === "saving" ? (
        "Saving…"
      ) : status === "saved" ? (
        `${local ? "Saved in this browser" : "Saved"}${minutes ? ` ${minutes} min ago` : " just now"}`
      ) : local ? (
        "Browser autosave"
      ) : (
        "Cloud autosave"
      )}
    </span>
  );
}
