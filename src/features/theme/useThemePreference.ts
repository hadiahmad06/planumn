"use client";
import { useState, useSyncExternalStore } from "react";
import { THEME_EVENT, THEME_KEY, themePreference, type ThemePreference } from "./preferences";

const subscribe = (notify: () => void) => {
  window.addEventListener(THEME_EVENT, notify);
  return () => window.removeEventListener(THEME_EVENT, notify);
};
const snapshot = () => themePreference(document.documentElement.dataset.theme);
const serverSnapshot = (): ThemePreference => "system";

/**
 * The one reader/writer of the theme preference (Hadi's Claude, 2026-12-14; logic moved out of
 * Michael's Codex's ThemeSettings). `<html data-theme>` is the live value, THEME_KEY in localStorage
 * the saved one, THEME_EVENT keeps every control on the page in sync.
 */
export function useThemePreference() {
  const selected = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [error, setError] = useState("");
  function choose(value: ThemePreference) {
    document.documentElement.setAttribute("data-theme", value);
    window.dispatchEvent(new Event(THEME_EVENT));
    try {
      localStorage.setItem(THEME_KEY, value);
      setError("");
    } catch {
      setError("Theme changed for this tab. This browser could not remember the preference.");
    }
  }
  return { selected, choose, error };
}
