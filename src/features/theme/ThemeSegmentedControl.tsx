"use client";
import { useId } from "react";
import { cn } from "@/components/ui/cn";
import type { ThemePreference } from "./preferences";
import { useThemePreference } from "./useThemePreference";

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

/** Theme picker in the editor's View popover (Hadi's Claude, 2026-12-14). Same look as the other View options; shares state with Settings via useThemePreference. */
export function ThemeSegmentedControl() {
  const { selected, choose, error } = useThemePreference();
  const group = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 text-micro font-semibold tracking-wide text-text-secondary uppercase">Theme</legend>
      <div className="flex gap-1 rounded-full bg-sunken p-0.5">
        {OPTIONS.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex-1 cursor-pointer rounded-full px-3 py-1 text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
              selected === o.value ? "bg-surface font-medium shadow-card" : "text-text-secondary",
            )}
          >
            <input type="radio" name={group} value={o.value} checked={selected === o.value} onChange={() => choose(o.value)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
      {error && (
        <p role="status" className="mt-1.5 text-micro text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
