/**
 * L14 (Hadi's Claude): GopherGrades' `srt_vals` is written by Python's `json.dumps`, which prints a missing
 * mean as a bare `NaN` (17 Twin Cities rows, e.g. PUBH 7200) — not valid JSON, so `JSON.parse` throws. A bare
 * `NaN` / `Infinity` / `-Infinity` **value** becomes `null`; keys are always quoted, so they are never touched.
 */
export function sanitizeSrtJson(raw: string): string {
  return raw.replace(/(?<=[:\[,]\s*)-?(?:NaN|Infinity)(?=\s*[,}\]])/g, "null");
}
