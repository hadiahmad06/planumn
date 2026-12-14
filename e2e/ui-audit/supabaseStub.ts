import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { Plan } from "../../src/domain/plan";

/**
 * A fake Supabase HTTP server for the signed-in UI audit project (Hadi's Claude, 2026-12-14; docs/agent/ui-audit-plan.md §4).
 *
 * What the app sends it, read from `src/features/plans/serverRepository.ts`, `src/features/plans/api.ts`,
 * `src/proxy.ts` and `src/features/auth/useAuth.ts`:
 * - auth: `GET /auth/v1/user` (server `auth.getUser()` from /api/plans, the proxy's `getClaims()` fallback, and the
 *   browser's `useAuth`), `POST /auth/v1/token` (refresh), `POST /auth/v1/logout`, `GET /auth/v1/.well-known/jwks.json`;
 * - `plans_v2` through PostgREST: select with `user_id=eq.`, `id=eq.`, `order=last_updated.desc`, `offset`/`limit`;
 *   insert and update with `Prefer: return=representation`; update with `deletion_scheduled_at=is.null` / `gt.<iso>`;
 *   delete with `deletion_scheduled_at=not.is.null`; `POST /rest/v1/rpc/now_plus_30_days`.
 * Responses are always arrays (supabase-js `maybeSingle` reads an array and takes row 0).
 *
 * The app server talks to this over `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:<port>` (inlined at build time, so the
 * port is fixed; default 3811), and the browser reaches it too (CORS is open). The session is the cookie from
 * `sessionCookie()`: Supabase names it `sb-<first label of the host>-auth-token`, here `sb-127-auth-token`, and the app
 * must be opened on `localhost` so the cookie (set for localhost) is not mistaken for the stub's own host.
 *
 * Tests change what the stub holds over HTTP (`stubAdmin`), so the stub can run in Playwright's global setup while
 * tests run in worker processes. No secrets are involved: the keys and tokens below are made up.
 */

export const STUB_PORT = Number(process.env.E2E_SUPABASE_STUB_PORT ?? 3811);
export const STUB_URL = `http://127.0.0.1:${STUB_PORT}`;
/** The anon key the signed-in build is built with (any non-empty string; this stub does not check it). */
export const STUB_ANON_KEY = "e2e-stub-anon-key";
export const STUB_USER = { id: "11111111-2222-4333-8444-555555555555", email: "student@example.test" } as const;

const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
/** An HS256-shaped JWT with no real signature; supabase-js then asks `/auth/v1/user` instead of verifying it. */
const EXPIRES = 4_102_444_800; // 2100-01-01
const ACCESS_TOKEN = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: STUB_USER.id, aud: "authenticated", role: "authenticated", email: STUB_USER.email, iat: 1_700_000_000, exp: EXPIRES, session_id: "e2e-session" })}.e2e-signature`;

function user() {
  return { id: STUB_USER.id, aud: "authenticated", role: "authenticated", email: STUB_USER.email, email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
}
function session() {
  return { access_token: ACCESS_TOKEN, token_type: "bearer", expires_in: 3600 * 24 * 365 * 10, expires_at: EXPIRES, refresh_token: "e2e-refresh-token", user: user() };
}

/** The signed-in session as the cookie `@supabase/ssr` reads (`base64-` + base64url JSON; short enough not to be chunked). */
export function sessionCookie() {
  return { name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(session())).toString("base64url")}`, domain: "localhost", path: "/" };
}

type Row = Plan & { id: string };
type Filter = (row: Record<string, unknown>) => boolean;

/** PostgREST filters from the query string: `col=eq.x`, `col=is.null`, `col=not.is.null`, `col=gt.x`. */
function filtersOf(params: URLSearchParams): Filter[] {
  const out: Filter[] = [];
  for (const [col, expr] of params) {
    if (["select", "order", "limit", "offset", "columns", "on_conflict"].includes(col)) continue;
    const not = expr.startsWith("not.");
    const [op, ...rest] = (not ? expr.slice(4) : expr).split(".");
    const value = rest.join(".");
    const test: Filter =
      op === "eq" ? (r) => String(r[col]) === value
      : op === "is" ? (r) => (value === "null" ? r[col] === null || r[col] === undefined : String(r[col]) === value)
      : op === "gt" ? (r) => r[col] != null && String(r[col]) > value
      : () => {
          throw new Error(`supabase stub: unsupported filter ${col}=${expr}`);
        };
    out.push(not ? (r) => !test(r) : test);
  }
  return out;
}

export interface StubState {
  plans: Row[];
  /** Every request seen, "METHOD path?query", for tests that assert on what the app sent. */
  log: string[];
}

export function startSupabaseStub(port = STUB_PORT): Promise<{ server: Server; state: StubState; close: () => Promise<void> }> {
  const state: StubState = { plans: [], log: [] };
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "access-control-expose-headers": "content-range",
  };
  const send = (res: ServerResponse, status: number, body?: unknown, extra: Record<string, string> = {}) => {
    res.writeHead(status, { ...cors, ...(body === undefined ? {} : { "content-type": "application/json" }), ...extra });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data));
    });
  const authorized = (req: IncomingMessage) => req.headers.authorization === `Bearer ${ACCESS_TOKEN}`;

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", STUB_URL);
    const method = req.method ?? "GET";
    if (method === "OPTIONS") return send(res, 204);
    if (url.pathname.startsWith("/__admin/")) {
      if (url.pathname === "/__admin/reset" && method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}") as { plans?: Row[] };
        state.plans = (body.plans ?? []).map((p) => ({ ...p }));
        state.log = [];
        return send(res, 200, { plans: state.plans.length });
      }
      if (url.pathname === "/__admin/state" && method === "GET") return send(res, 200, state);
      return send(res, 404, { error: "unknown admin route" });
    }
    state.log.push(`${method} ${url.pathname}${url.search}`);

    if (url.pathname === "/auth/v1/user" && method === "GET") return authorized(req) ? send(res, 200, user()) : send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    if (url.pathname === "/auth/v1/token" && method === "POST") return send(res, 200, session());
    if (url.pathname === "/auth/v1/logout" && method === "POST") return send(res, 204);
    if (url.pathname === "/auth/v1/.well-known/jwks.json") return send(res, 200, { keys: [] });

    if (url.pathname === "/rest/v1/rpc/now_plus_30_days" && method === "POST") return send(res, 200, new Date(Date.now() + 30 * 86_400_000).toISOString());

    if (url.pathname === "/rest/v1/plans_v2") {
      if (!authorized(req)) return send(res, 401, { code: "PGRST301", message: "JWT invalid" });
      const filters = filtersOf(url.searchParams);
      const matches = (r: Row) => filters.every((f) => f(r as unknown as Record<string, unknown>));
      if (method === "GET") {
        let rows = state.plans.filter(matches);
        const order = url.searchParams.get("order");
        if (order) {
          const [col, dir] = order.split(".");
          rows = [...rows].sort((a, b) => String((a as never)[col]).localeCompare(String((b as never)[col])) * (dir === "desc" ? -1 : 1));
        }
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = url.searchParams.get("limit");
        return send(res, 200, rows.slice(offset, limit == null ? undefined : offset + Number(limit)));
      }
      if (method === "POST") {
        const body = JSON.parse(await readBody(req)) as Partial<Row>;
        const now = new Date().toISOString();
        const row = { can_view: [], deletion_scheduled_at: null, created_at: now, last_updated: now, ...body, id: randomUUID() } as Row;
        state.plans.push(row);
        return send(res, 201, [row]);
      }
      if (method === "PATCH") {
        const patch = JSON.parse(await readBody(req)) as Partial<Row>;
        const rows = state.plans.filter(matches);
        for (const r of rows) Object.assign(r, patch);
        return send(res, 200, rows);
      }
      if (method === "DELETE") {
        const rows = state.plans.filter(matches);
        state.plans = state.plans.filter((r) => !rows.includes(r));
        return send(res, 200, rows);
      }
    }
    return send(res, 404, { code: "PGRST205", message: `supabase stub: no route for ${method} ${url.pathname}` });
  };

  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      handler(req, res).catch((error) => send(res, 500, { message: String(error) }));
    });
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ server, state, close: () => new Promise((done) => server.close(() => done())) }));
  });
}

/** Test-side handle to a running stub (over HTTP, since tests run in other processes). */
export const stubAdmin = {
  /** Replace the stub's plans. Each is stored as given; give it an `id` and `user_id: STUB_USER.id`. */
  async reset(plans: Plan[] = []) {
    const res = await fetch(`${STUB_URL}/__admin/reset`, { method: "POST", body: JSON.stringify({ plans }) });
    if (!res.ok) throw new Error(`supabase stub reset failed: ${res.status}`);
  },
  async state(): Promise<StubState> {
    return (await fetch(`${STUB_URL}/__admin/state`)).json() as Promise<StubState>;
  },
};

/** `plan` as a stored account row: an id, this stub's user, and nothing scheduled for deletion. */
export function accountPlan(plan: Plan, id: string): Plan {
  return { ...plan, id, user_id: STUB_USER.id, deletion_scheduled_at: null };
}
