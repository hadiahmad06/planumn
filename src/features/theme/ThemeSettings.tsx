"use client";
import { useId } from "react";
import { type ThemePreference } from "./preferences";
import { useThemePreference } from "./useThemePreference";
/** Written by Michael's Codex. Native radios remain usable with keyboard/assistive technology. */
export function ThemeSettings() {
  const { selected, choose, error } = useThemePreference();
  const group = useId();
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">Appearance</legend>
      <div className="flex flex-wrap gap-4">
        {(["system", "light", "dark"] as const satisfies readonly ThemePreference[]).map((value) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2 text-sm"
          >
            <input
              type="radio"
              name={group}
              value={value}
              checked={selected === value}
              onChange={() => choose(value)}
            />
            {value[0].toUpperCase() + value.slice(1)}
          </label>
        ))}
      </div>
      <p className="text-xs text-text-secondary">
        System follows your device’s appearance. This choice is saved only in
        this browser.
      </p>
      {error && (
        <p role="status" className="text-xs text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
