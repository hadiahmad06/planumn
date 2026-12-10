"use client";
import { usePathname } from "next/navigation";
import { ButtonLink } from "@/components/ui/Button";
import { FolderIcon, PlusIcon } from "@/components/ui/icons";

/**
 * Hadi's Claude: the visible "My Plans" and "Start a plan" buttons in the site header. The home page has its
 * own calls to action (LandingActions), so it shows neither.
 */
export function HeaderActions() {
  if (usePathname() === "/") return null;
  return (
    <>
      <div className="hidden sm:block">
        <ButtonLink href="/plans" variant="ghost" size="sm" icon={<FolderIcon />}>
          My Plans
        </ButtonLink>
      </div>
      <ButtonLink href="/plan/new" size="sm" icon={<PlusIcon />}>
        <span className="max-[359px]:sr-only">Start a plan</span>
      </ButtonLink>
    </>
  );
}
