import { describe, expect, it } from "vitest";
import { canRetryProgram } from "./programStore";

/** Hadi's Claude, 2026-12-14 (UI audit #267 R4): Retry is only offered where asking again can change the answer. */
describe("canRetryProgram", () => {
  it("retries when the server could not be reached", () => {
    expect(canRetryProgram({})).toBe(true);
  });
  it("retries 5xx, timeouts and rate limits", () => {
    for (const http of [500, 502, 503, 504, 408, 429]) expect(canRetryProgram({ http }), String(http)).toBe(true);
  });
  it("does not retry a 404 or other client errors", () => {
    for (const http of [400, 401, 403, 404, 410]) expect(canRetryProgram({ http }), String(http)).toBe(false);
  });
});
