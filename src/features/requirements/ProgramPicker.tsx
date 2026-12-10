"use client";

import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import { PlusIcon } from "@/components/ui/icons";
import { planActions } from "@/features/plan-editor/store";
import { searchPrograms } from "./programOptions";

/** "Add program" popover with a searchable list of UMN majors and minors (A22). */
export function ProgramPicker({ selected }: { selected: string[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const results = searchPrograms(query);

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
      {/* No programs yet: this is the first thing to do, so it is the one primary button. Afterwards it steps back. */}
      <Popover.Trigger className={selected.length ? buttonClasses({ variant: "secondary", size: "sm" }) : buttonClasses({ variant: "primary", size: "md", className: "self-start" })}>
        <PlusIcon /> {selected.length ? "Add program" : "Add your major"}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-50 w-80 rounded-card border border-border bg-surface p-2 shadow-overlay">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search majors and minors…"
            aria-label="Search programs"
            className="mb-1 w-full rounded-row border border-border px-2 py-1.5 outline-none focus:border-accent"
          />
          <ul className="max-h-72 overflow-auto">
            {results.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={selected.includes(p.id)}
                  onClick={() => {
                    planActions.addProgram(p.id);
                    setOpen(false);
                    setQuery("");
                  }}
                  className="flex w-full items-baseline gap-2 rounded-row px-2 py-1.5 text-left hover:bg-sunken disabled:cursor-default disabled:text-text-tertiary disabled:hover:bg-transparent"
                >
                  <span className="min-w-0 flex-1">{p.name}</span>
                  {selected.includes(p.id) && <span className="shrink-0 text-micro">added</span>}
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-2 py-1.5 text-text-tertiary">No matching programs</li>}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
