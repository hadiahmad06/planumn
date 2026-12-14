"use client";

import { plural } from "@/domain/plural";
import { useEffect, useState } from "react";
import type { Plan } from "@/domain/plan";
import { plannedCourseIds } from "@/domain/plan";
import { fetchCourses, useCourseCache } from "@/features/catalog/courseCache";
import { apasImportEnabled } from "./flag";
import { APAS_PROTOCOL, pageMessage, readExtensionMessage } from "./protocol";
import { buildSentPlan, readPlanResult, sendPlanMessage } from "./sendPlan";

/**
 * L21 (Hadi's Claude): "Send plan to APAS overlay". Shown only when the APAS flag is on and the extension
 * answered (so it never appears for people without it). The student chooses to send; the plan's course codes
 * and terms go to the extension only, and the extension shows them on APAS pages only if they turn that on.
 */
export function SendPlanButton({ plan }: { plan: Plan }) {
  const [installed, setInstalled] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const enabled = apasImportEnabled();

  useEffect(() => {
    if (!enabled) return;
    const self = { origin: window.location.origin, window };
    const onMessage = (event: MessageEvent) => {
      if (readExtensionMessage(event, self, null)?.type === APAS_PROTOCOL.READY) setInstalled(true);
      const result = readPlanResult(event, self);
      if (!result) return;
      setBusy(false);
      setNote(result.ok ? `Sent ${plural(result.count, "course")}. Turn on the overlay in the extension's toolbar popup.` : "The extension didn't accept the plan.");
    };
    window.addEventListener("message", onMessage);
    window.postMessage(pageMessage(APAS_PROTOCOL.HELLO), window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, [enabled]);

  if (!enabled || !installed) return null;

  const send = async () => {
    setBusy(true);
    setNote(null);
    await fetchCourses(plannedCourseIds(plan));
    const { courses, summaries } = useCourseCache.getState();
    const sent = buildSentPlan(plan, (id) => courses[id] ?? summaries[id]);
    window.postMessage(sendPlanMessage(sent), window.location.origin);
  };

  return (
    <span className="flex items-center gap-2">
      <button type="button" onClick={send} disabled={busy} className="underline decoration-dotted underline-offset-2 hover:text-text-primary" title="Shows your planned terms next to course lists on your APAS audit, labelled &quot;from planu.mn&quot;. Only course codes and terms are sent, to the extension in this browser.">
        Send plan to APAS overlay
      </button>
      {note && <span role="status" className="text-micro text-text-secondary">{note}</span>}
    </span>
  );
}
