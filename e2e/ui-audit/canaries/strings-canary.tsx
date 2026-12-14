/**
 * Canary for the UI audit string scan (kind F). Test-only: never imported, never rendered, never shipped.
 * Hadi's Claude (Claude Code, Sonnet 5.5), 2026-12-14. `e2e/ui-audit/static/strings.test.ts` asserts the scan
 * extracts these and the reader rules flag them, so a scan that silently stops matching fails `npm run check`.
 * Three seeded defects, one per kind of finding:
 *   1. developer output (the shape #242 fixed): an internal count with an "e.g." example;
 *   2. true in one state, false in another: "taken" under a future-term guard;
 *   3. a plan semester named with termLabel() (the shape #243 fixed: prior credit showed "Summer 2022").
 * And three strings the scan must NOT extract: className, data-testid, and a console message.
 */
declare function termLabel(term: string): string;

export function StringCanary({ n, isFuture, semester }: { n: number; isFuture: boolean; semester: { index: string } }) {
  const label = termLabel(semester.index);
  console.log("canary debug message that must not be scanned");
  return (
    <section className="canary-class-that-must-not-be-scanned" data-testid="canary-test-id-not-scanned">
      <p>{`${n} course codes found (e.g. "CSCI 2041" counted once).`}</p>
      {isFuture && <p>Locked (taken)</p>}
      <button type="button" aria-label={`Add to ${termLabel(semester.index)}`}>
        {label}
      </button>
    </section>
  );
}
