import { createClient } from "@supabase/supabase-js";
import { authConfig } from "@/features/auth/config";
import { serverSupabase } from "@/server/supabase/server";
import { ALL_PLANS_TABLES, LEGACY_PLANS_TABLE } from "@/features/plans/tables";
import { logServerError } from "@/server/errors/errorLog";
/** A fresh or dev Supabase may not have the 2025 table: nothing to delete there. */
function isMissingTable(error: { code?: string; status?: number }) {
  return (
    error.code === "PGRST205" || error.code === "42P01" || error.status === 404
  );
}
/** Written by Michael's Codex. Deletes the user's rows from every plans table (L19, Hadi's Claude); admin credentials stay server-only. */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const config = authConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !serviceKey)
    return Response.json(
      {
        error:
          "Account deletion is unavailable. Contact ahmad287@umn.edu for help.",
      },
      { status: 503 },
    );
  try {
    const client = await serverSupabase();
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (error || !user?.email)
      return Response.json({ error: "Please sign in again." }, { status: 401 });
    const body = await request.json();
    if (
      body.confirmation !== "Delete all my data" ||
      typeof body.password !== "string" ||
      !body.password
    )
      return Response.json(
        { error: "Enter your current password and confirmation text." },
        { status: 400 },
      );
    const verifier = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const verified = await verifier.auth.signInWithPassword({
      email: user.email,
      password: body.password,
    });
    if (verified.error || verified.data.user?.id !== user.id)
      return Response.json(
        { error: "Your password could not be verified." },
        { status: 401 },
      );
    const admin = createClient(config.url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    for (const table of ALL_PLANS_TABLES) {
      const plans = await admin.from(table).delete().eq("user_id", user.id);
      if (
        plans.error &&
        !(table === LEGACY_PLANS_TABLE && isMissingTable(plans.error))
      ) {
        logServerError("/auth/delete", plans.error);
        return Response.json(
          {
            error:
              "Plans could not be removed. Your account has not been deleted.",
          },
          { status: 500 },
        );
      }
    }
    const deleted = await admin.auth.admin.deleteUser(user.id);
    if (deleted.error) {
      logServerError("/auth/delete", deleted.error);
      return Response.json(
        {
          error:
            "Your plans were removed, but account deletion failed. Contact support before retrying.",
        },
        { status: 500 },
      );
    }
    await client.auth.signOut({ scope: "global" });
    return Response.json({ success: true });
  } catch (error) {
    logServerError("/auth/delete", error);
    return Response.json(
      { error: "Account deletion failed. Please try again." },
      { status: 500 },
    );
  }
}
