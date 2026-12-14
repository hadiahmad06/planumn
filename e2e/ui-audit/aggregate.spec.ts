import { test } from "@playwright/test";
import { aggregate } from "./aggregate";

/** `E2E_AUDIT_AGGREGATE_ONLY=1`: rebuild out/findings.json and out/summary.md from out/cells without running cells. */
test("aggregate the cell results", () => {
  test.skip(process.env.E2E_AUDIT_AGGREGATE_ONLY !== "1", "set E2E_AUDIT_AGGREGATE_ONLY=1");
  const done = aggregate();
  console.log(done ? `${done.cells} cells, ${done.findings} findings` : "no cell results in out/cells");
});
