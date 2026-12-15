/**
 * Canary for UI audit kind F (Hadi's Claude, Sonnet 5.5, 2026-12-14): the scanner must extract the seeded strings
 * from e2e/ui-audit/canaries/strings-canary.tsx and the reader rules must flag them; it must not extract
 * className, test ids or console text. If a change to strings.ts or strings-review.ts stops matching, this fails.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { review } from "./strings-review.ts";
import { scanRepo, scanSource } from "./strings.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const canaryPath = "e2e/ui-audit/canaries/strings-canary.tsx";
const canaryRows = scanSource("src/features/canary/strings-canary.tsx", readFileSync(path.join(root, canaryPath), "utf8"));
const texts = canaryRows.map((r) => r.text);

describe("string scan canary", () => {
  it("extracts the developer-output string", () => {
    expect(texts).toContain('${n} course codes found (e.g. "CSCI 2041" counted once).');
  });
  it("extracts the state-false string with its guard", () => {
    const row = canaryRows.find((r) => r.text === "Locked (taken)");
    expect(row?.guard).toContain("isFuture");
  });
  it("extracts the term label, and where the placeholder comes from", () => {
    const row = canaryRows.find((r) => r.text === "${label}");
    expect(row?.src).toContain("termLabel(semester.index)");
    expect(texts).toContain("Add to ${termLabel(semester.index)}");
  });
  it("ignores className, test ids and console messages", () => {
    const all = texts.join("\n");
    expect(all).not.toContain("canary-class");
    expect(all).not.toContain("canary-test-id");
    expect(all).not.toContain("canary debug message");
  });
  it("the reader rules flag all three seeded defects", () => {
    const reviewed = review(canaryRows, []);
    const flagged = (text: string) => reviewed.find((x) => x.row.text === text)?.flags ?? [];
    expect(flagged('${n} course codes found (e.g. "CSCI 2041" counted once).')).toContain("dev-count-example");
    expect(flagged("Locked (taken)")).toContain("state-word-vs-guard");
    expect(flagged("Add to ${termLabel(semester.index)}")).toContain("term-label-prior");
  });
  it("scans the real tree: hundreds of strings from the three roots", () => {
    const { rows, files } = scanRepo(root);
    expect(files.length).toBeGreaterThan(150);
    expect(rows.length).toBeGreaterThan(800);
    expect(new Set(rows.map((r) => r.file.split("/")[0])).size).toBeGreaterThanOrEqual(2);
    // Hadi's Claude, 2026-12-15: reads and parses the whole source tree (~2.6s alone), which timed out at vitest's 5s default under heavy machine load; 30s is headroom, not a change to what it checks.
  }, 30_000);
});
