// @vitest-environment happy-dom
/** Hadi's Claude: the signed-out /plans card shows Sign in unless sign-in is unavailable. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MyPlans } from "./MyPlans";

vi.mock("@/features/auth/UserMenu", () => ({ UserMenu: () => null }));
// Server rendering reads the store's initial state, so feed the hook directly.
let auth = { user: null, loading: false, error: null as string | null, unavailable: false };
vi.mock("@/features/auth/useAuth", async (original) => ({
  ...(await original<typeof import("@/features/auth/useAuth")>()),
  useAuth: () => auth,
}));

const render = (state: { error: string | null; unavailable: boolean }) => {
  auth = { user: null, loading: false, ...state };
  return renderToStaticMarkup(createElement(MyPlans));
};

describe("My Plans signed-out card", () => {
  it("keeps Sign in when the session check failed (sign-in still works)", () => {
    const out = render({ error: "Your session could not be checked. Please sign in again.", unavailable: false });
    expect(out).toContain('href="/auth?next=%2Fplans"');
    expect(out).toContain("Resume browser autosave");
  });
  it("hides Sign in when sign-in is unavailable", () => {
    const out = render({ error: "Sign-in is unavailable.", unavailable: true });
    expect(out).not.toContain("/auth?next");
    expect(out).toContain("Resume browser autosave");
  });
});
