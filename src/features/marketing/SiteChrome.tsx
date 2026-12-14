import Link from "next/link";
import { UserMenu } from "@/features/auth/UserMenu";
import { DataCredit } from "./DataCredit";
import { HeaderActions } from "./HeaderActions";
/** Written by Michael's Codex. */
export function SiteHeader() {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-6 sm:gap-6 sm:px-6">
      <Link
        href="/"
        className="hit-area rounded-row text-xl font-semibold sm:text-2xl tracking-tight text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        planu.mn
      </Link>
      <nav aria-label="Main navigation" className="flex items-center gap-2 sm:gap-4">
        <Link
          className="hit-area hidden rounded-row px-2 py-1 text-sm text-text-secondary hover:text-accent sm:block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          href="/info/contact"
        >
          Contact
        </Link>
        <HeaderActions />
        <UserMenu plansButton="sm" extraLinks={[{ href: "/info/contact", label: "Contact", mobileOnly: true }]} />
      </nav>
    </header>
  );
}
/** Data credit line: Hadi's Claude (D2, #98). */
export function SiteFooter() {
  return (
    <footer className="mx-auto mt-20 max-w-6xl border-t border-border px-6 py-8 text-sm text-text-secondary">
      <div className="flex flex-wrap justify-between gap-5">
        <p>Built by UMN students. Independently run.</p>
        <nav aria-label="Footer navigation" className="flex gap-6">
          <Link href="/info/contact" className="hit-area focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent rounded-row hover:text-accent">
            Contact
          </Link>
          <Link href="/info/privacy" className="hit-area focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent rounded-row hover:text-accent">
            Privacy
          </Link>
          <a
            href="https://github.com/hadiahmad06/planumn"
            className="hit-area focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent rounded-row hover:text-accent"
          >
            GitHub
          </a>
        </nav>
      </div>
      <p className="mt-4 text-xs leading-relaxed">
        <DataCredit linkClassName="rounded-row underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
      </p>
    </footer>
  );
}
