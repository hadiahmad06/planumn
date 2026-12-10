import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/* Hadi's Claude, 2026-12-10: AMO's linter flags every HTML-string write ("Unsafe assignment to innerHTML"), even of
   constants, and that can lead to rejection. The extension builds its DOM with createElement/createElementNS instead. */
const dir = path.resolve(__dirname, "../../../extension/src");
const files = readdirSync(dir).filter((f) => f.endsWith(".js") || f.endsWith(".html"));

const FORBIDDEN: [string, RegExp][] = [
  ["innerHTML", /innerHTML/],
  ["outerHTML", /outerHTML/],
  ["insertAdjacentHTML", /insertAdjacentHTML/],
  ["document.write", /document\s*\.\s*write(ln)?\b/],
  ["eval(", /(^|[^\w.$])eval\s*\(/],
  ["new Function", /new\s+Function\b/],
  ["string timer", /\bset(Timeout|Interval)\s*\(\s*["'`]/],
];

describe("extension sources and AMO's linter", () => {
  it("finds the extension files", () => {
    expect(files).toEqual(expect.arrayContaining(["apas.js", "popup.js", "inject.js", "inject-core.js", "bridge.js", "background.js"]));
  });
  for (const [name, re] of FORBIDDEN) {
    it(`no file in extension/src uses ${name}`, () => {
      const hits = files.filter((f) => re.test(readFileSync(path.join(dir, f), "utf8")));
      expect(hits).toEqual([]);
    });
  }
});
