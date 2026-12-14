"use client";

import Link from "next/link";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { UserIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import { AuthForm } from "./AuthForm";
import { Settings } from "./Settings";
import { useAuth } from "./useAuth";
import { browserPlanCount } from "@/features/plans/cues";
import { PLANS_INDEX_KEY } from "@/features/plans/localRepository";
import { browserSupabase } from "./client";
import { useRouter } from "next/navigation";

/** Hadi's Claude: whether this browser holds plans (read after mount; refreshed when another tab changes them). */
function useHasBrowserPlans() {
  const [has, setHas] = useState(false);
  useEffect(() => {
    const read = () => setHas(browserPlanCount(window.localStorage) > 0);
    read();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === PLANS_INDEX_KEY) read();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return has;
}

/**
 * Written by Michael's Codex. Mounted by the editor and site navigation.
 * Hadi's Claude: `showSignIn` puts a visible "Sign in" button beside the menu while signed out (the menu's
 * first item used to be the only way in). Leave it off where the page already has its own sign-in button.
 */
export function UserMenu({
  showSignIn = false,
  plansButton,
  extraLinks = [],
}: {
  showSignIn?: boolean;
  /** Breakpoint from which a visible "My Plans" button sits next to the menu (so the menu item is dropped there). Not on "/". */
  plansButton?: "sm" | "md";
  /** Extra menu links; `mobileOnly` ones show below the `sm` breakpoint (their header link is hidden there). */
  extraLinks?: { href: string; label: string; mobileOnly?: boolean }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const [modal, setModal] = useState<"auth" | "settings" | null>(null);
  const [error, setError] = useState("");
  const hasBrowserPlans = useHasBrowserPlans();
  const item =
    "flex min-h-9 cursor-pointer items-center rounded-row px-3 py-2 outline-none focus:bg-accent-soft";
  async function signOut() {
    try {
      const { error } = await browserSupabase().auth.signOut();
      if (error) throw error;
      router.replace("/");
      router.refresh();
    } catch {
      setError("Sign-out failed. Please try again.");
    }
  }
  return (
    <div className="flex items-center gap-2">
      {showSignIn && !loading && !user && (
        <div className="max-[419px]:hidden">
          <Button size="sm" icon={<UserIcon />} onClick={() => setModal("auth")}>
            <span>
              Sign in
              {hasBrowserPlans && <span className="max-sm:hidden"> to back up</span>}
            </span>
          </Button>
        </div>
      )}
      <Dropdown.Root>
        <Dropdown.Trigger
          className="hit-area inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface text-sm font-medium text-text-secondary transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none disabled:opacity-50"
          disabled={loading}
          aria-label={loading ? "Checking account" : user ? "Open account menu" : "Sign in or open account menu"}
          title={user?.email || "Account"}
        >
          {loading ? "…" : user?.email?.slice(0, 1).toUpperCase() || <UserIcon size={18} />}
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content
            align="end"
            sideOffset={8}
            className="z-[190] min-w-48 rounded-card border border-border bg-surface p-1 shadow-overlay"
          >
            {user?.email && (
              <Dropdown.Label className="max-w-64 break-all px-3 py-2 text-xs text-text-secondary">
                {user.email}
              </Dropdown.Label>
            )}
            {!user && (
              <Dropdown.Item className={item} onSelect={() => setModal("auth")}>
                Sign in / Create account
              </Dropdown.Item>
            )}
            <Dropdown.Item
              asChild
              className={`${item}${plansButton && pathname !== "/" ? (plansButton === "md" ? " md:hidden" : " sm:hidden") : ""}`}
            >
              <Link href="/plans">My Plans</Link>
            </Dropdown.Item>
            <Dropdown.Item asChild className={item}>
              <Link href="/plans/compare">Compare / duplicate plans</Link>
            </Dropdown.Item>
            {extraLinks.map((link) => (
              <Dropdown.Item key={link.href} asChild className={`${item}${link.mobileOnly ? " sm:hidden" : ""}`}>
                <Link href={link.href}>{link.label}</Link>
              </Dropdown.Item>
            ))}
            <Dropdown.Item
              className={item}
              onSelect={() => setModal("settings")}
            >
              Settings
            </Dropdown.Item>
            {user && (
              <Dropdown.Item className={item} onSelect={() => void signOut()}>
                Sign out
              </Dropdown.Item>
            )}
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
      {error && (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
      <Modal
        open={modal !== null}
        onOpenChange={(open) => {
          if (!open) setModal(null);
        }}
        title={modal === "auth" ? "Your plans, wherever you study" : "Settings"}
        description={
          modal === "auth"
            ? "Sign in to save plans to your account."
            : user
              ? "Choose how your plan looks and manage your account."
              : "Choose how your plan looks."
        }
      >
        {modal === "auth" ? (
          <AuthForm onSuccess={() => setModal(null)} />
        ) : (
          <Settings email={user?.email} />
        )}
      </Modal>
    </div>
  );
}
