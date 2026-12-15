import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { FolderIcon } from "@/components/ui/icons";
import { UserMenu } from "@/features/auth/UserMenu";
import { SearchBox } from "@/features/search/SearchBox";

export function TopBar() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-canvas/95 px-3 backdrop-blur md:gap-4 md:px-4">
      <Link href="/" className="hit-area shrink-0 rounded-row text-label font-semibold text-accent">
        planu.mn
      </Link>
      <div className="flex min-w-0 flex-1 justify-center">
        <SearchBox />
      </div>
      {/* Hadi's Claude: My Plans and Sign in sit in the bar instead of two clicks deep in the account menu. */}
      <nav aria-label="Account" className="flex shrink-0 items-center gap-1 whitespace-nowrap md:gap-2">
        <div className="hidden md:block">
          <ButtonLink href="/plans" variant="ghost" size="sm" icon={<FolderIcon />}>
            My Plans
          </ButtonLink>
        </div>
        <UserMenu showSignIn plansButton="md" />
      </nav>
    </header>
  );
}
