import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { aggregate, OUT } from "./aggregate";
import { buildCells } from "./cells";
import { startSupabaseStub, STUB_URL } from "./supabaseStub";

/**
 * Starts the fake Supabase server for the `signed-in` project (only when `E2E_UI_AUDIT=1`, the same switch that
 * adds the ui-audit projects). Returns its teardown. Fails clearly if the port is taken.
 * Also (Hadi's Claude, 2026-12-14): prints the audit's cell and pair counts, and after the run merges the cell results
 * the runner wrote (`out/cells`, changed since this run began) into `out/findings.json` and `out/summary.md`.
 */
export default async function globalSetup() {
  if (process.env.E2E_UI_AUDIT !== "1") return;
  const began = Date.now();
  const plan = buildCells();
  console.log(`UI audit: seed ${plan.seed}, ${plan.cells.length} cells (${plan.edge} edge + ${plan.pairwise} pairwise), ${plan.pairsCovered}/${plan.pairsRequired} axis-value pairs covered`);
  const stub = await startSupabaseStub().catch((error) => {
    throw new Error(`Could not start the Supabase stub at ${STUB_URL}: ${String(error)}. Set E2E_SUPABASE_STUB_PORT to a free port (and rebuild: the port is inlined in the build).`);
  });
  return async () => {
    await stub.close();
    const dir = join(OUT, "cells");
    if (existsSync(dir) && readdirSync(dir).some((f) => statSync(join(dir, f)).mtimeMs >= began)) {
      const done = aggregate();
      if (done) console.log(`UI audit: ${done.cells} cells ran, ${done.findings} findings. Written to ${join(OUT, "summary.md")} and findings.json`);
    }
  };
}
