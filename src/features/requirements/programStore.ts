"use client";

import { useEffect } from "react";
import { create } from "zustand";
import type { CourseSummary } from "@/domain/course";
import type { Program, Rule } from "@/domain/requirements";
import { useCourseCache } from "@/features/catalog/courseCache";

type Entry = { status: "loading" } | { status: "ready"; program: Program } | { status: "error"; message: string; /** HTTP status when the server answered; absent when it could not be reached. */ http?: number };

/** Retry can only help when the server may answer differently: no answer at all, a 5xx, a timeout or rate limit. A 404 or 400 will repeat. */
export function canRetryProgram(entry: { http?: number }): boolean {
  const s = entry.http;
  return s == null || s >= 500 || s === 408 || s === 429;
}

interface ProgramStore {
  entries: Record<string, Entry>;
}

export const useProgramStore = create<ProgramStore>()(() => ({ entries: {} }));

export async function loadProgram(id: string, force = false) {
  const current = useProgramStore.getState().entries[id];
  if (current && !force && current.status !== "error") return;
  useProgramStore.setState((s) => ({ entries: { ...s.entries, [id]: { status: "loading" } } }));
  try {
    const res = await fetch(`/api/programs/${encodeURIComponent(id)}`);
    // Platform error pages (e.g. a gateway timeout) aren't JSON; keep the route's own message when it is.
    const body = await res.json().catch(() => ({ error: "Couldn't load this program. Try again." }));
    if (!res.ok) console.warn(`GET /api/programs/${id} failed: ${res.status}`);
    if (res.ok) useCourseCache.getState().putSummaries(listedSummaries(body as Program));
    const entry: Entry = res.ok ? { status: "ready", program: body as Program } : { status: "error", message: body.error ?? "Couldn't load this program. Try again.", http: res.status };
    useProgramStore.setState((s) => ({ entries: { ...s.entries, [id]: entry } }));
  } catch {
    useProgramStore.setState((s) => ({ entries: { ...s.entries, [id]: { status: "error", message: "Couldn't reach planu.mn. Check your connection." } } }));
  }
}

/** Load (once) and return the requirement entries for the given program ids. */
export function usePrograms(ids: string[]): Record<string, Entry> {
  const key = ids.join(",");
  useEffect(() => {
    if (key) key.split(",").forEach((id) => void loadProgram(id));
  }, [key]);
  return useProgramStore((s) => s.entries);
}

/** Catalog courses a program lists, as summaries, so drag previews and cards render instantly. */
function listedSummaries(program: Program): CourseSummary[] {
  const out: CourseSummary[] = [];
  const visit = (r: Rule) => {
    if (r.kind === "courses")
      for (const ch of r.choices)
        for (const o of ch.options)
          // L11: every catalog row of the option's group, so a planned older code renders instantly too.
          for (const row of o.rows) {
            const [dept, number] = row.code.split(" ");
            out.push({ id: row.courseId, dept, number, title: row.title, credits: row.credits });
          }
    if (r.kind === "anyOf" || r.kind === "allOf" || r.kind === "numberOf") r.children.forEach(visit);
  };
  program.requirements.forEach((q) => q.rules.forEach(visit));
  return out;
}
