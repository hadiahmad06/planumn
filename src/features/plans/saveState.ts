"use client";
import { create } from "zustand";
/** Written by Michael's Codex. */
export const useSaveState = create<{
  status: "idle" | "pending" | "saving" | "saved" | "error" | "conflict";
  savedAt: string | null;
  local: boolean;
  /** The plan was just reloaded from storage because another tab changed it. */
  updatedElsewhere: boolean;
  error: string | null;
  retry: () => void;
}>(() => ({
  status: "idle",
  savedAt: null,
  local: true,
  updatedElsewhere: false,
  error: null,
  retry: () => {},
}));
