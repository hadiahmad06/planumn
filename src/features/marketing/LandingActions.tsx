"use client";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ArrowRightIcon, HistoryIcon, PlusIcon, UploadIcon, UserIcon } from "@/components/ui/icons";
import { AuthForm } from "@/features/auth/AuthForm";
import { useAuth } from "@/features/auth/useAuth";
import { DemoVideo } from "./DemoVideo";
/**
 * Home page calls to action. Michael's Codex wrote the first version; Hadi's Claude rebuilt it on `Button`.
 * Guest planning stays available while auth loads, so signed-out is the default until the account resolves.
 */
export function LandingActions() {
  const { user } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink
          href={user ? "/plans" : "/plan/new"}
          size="lg"
          icon={user ? undefined : <PlusIcon size={18} />}
          className="max-sm:w-full"
        >
          {user ? "Open my plans" : "Start planning"}
          {user && <ArrowRightIcon size={18} />}
        </ButtonLink>
        <ButtonLink href="/plan/import" variant="secondary" size="lg" icon={<UploadIcon size={18} />} className="max-sm:w-full">
          Import a transcript
        </ButtonLink>
      </div>
      <div className="-ml-2 flex flex-wrap items-center gap-x-0.5 gap-y-1">
        {user ? (
          <ButtonLink href="/plan/new" variant="ghost" size="sm" icon={<PlusIcon />}>
            New plan
          </ButtonLink>
        ) : (
          <Button variant="ghost" size="sm" icon={<UserIcon />} onClick={() => setSigningIn(true)}>
            Sign in
          </Button>
        )}
        {/* Signed out, My Plans lists the plans saved in this browser (the old single autosave is one of them). */}
        {!user && (
          <ButtonLink href="/plans" variant="ghost" size="sm" icon={<HistoryIcon />}>
            Plans in your browser
          </ButtonLink>
        )}
        <DemoVideo />
      </div>
      <Modal
        open={signingIn}
        onOpenChange={setSigningIn}
        title="Your plans, wherever you study"
        description="Sign in to save plans to your account."
      >
        <AuthForm onSuccess={() => setSigningIn(false)} />
      </Modal>
    </div>
  );
}
