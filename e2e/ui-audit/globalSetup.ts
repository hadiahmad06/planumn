import { startSupabaseStub, STUB_URL } from "./supabaseStub";

/**
 * Starts the fake Supabase server for the `signed-in` project (only when `E2E_UI_AUDIT=1`, the same switch that
 * adds the ui-audit projects). Returns its teardown. Fails clearly if the port is taken.
 */
export default async function globalSetup() {
  if (process.env.E2E_UI_AUDIT !== "1") return;
  const stub = await startSupabaseStub().catch((error) => {
    throw new Error(`Could not start the Supabase stub at ${STUB_URL}: ${String(error)}. Set E2E_SUPABASE_STUB_PORT to a free port (and rebuild: the port is inlined in the build).`);
  });
  return stub.close;
}
