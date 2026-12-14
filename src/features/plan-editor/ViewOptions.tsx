"use client";

import * as Popover from "@radix-ui/react-popover";
import { SettingsIcon } from "@/components/ui/icons";
import { ThemeSegmentedControl } from "@/features/theme/ThemeSegmentedControl";
import { DisplaySettingsForm } from "./DisplaySettingsForm";

export function ViewOptions() {
  return (
    <Popover.Root>
      <Popover.Trigger className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 text-[13px] whitespace-nowrap text-text-secondary transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">
        <SettingsIcon /> View
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={8} className="z-50 max-h-(--radix-popover-content-available-height) w-[min(18rem,calc(100vw-16px))] overflow-y-auto rounded-card border border-border bg-surface p-4 shadow-overlay">
          <div className="flex flex-col gap-4">
            <DisplaySettingsForm />
            <ThemeSegmentedControl />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
