"use client";
import { ButtonLink } from "@/components/ui/Button";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthForm } from "./AuthForm";
import { safeReturnPath } from "./validation";
/** Written by Michael's Codex. */
export function SignInPage() {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <ButtonLink href="/" variant="ghost" size="sm" icon={<ArrowLeftIcon />} className="-ml-3.5">
        Back to planu.mn
      </ButtonLink>
      <h1 className="mb-2 mt-6 text-title font-semibold">
        Keep your plans close.
      </h1>
      <p className="mb-6 text-text-secondary">
        Sign in to continue planning on any device.
      </p>
      {params.get("error") && (
        <p role="alert" className="mb-4 text-danger">
          That confirmation link could not be used. Sign in or request a new
          link.
        </p>
      )}
      <AuthForm
        onSuccess={() => router.replace(safeReturnPath(params.get("next")))}
      />
    </main>
  );
}
