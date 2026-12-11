// @vitest-environment happy-dom
/** Hadi's Claude: the signed-out /plans page shows Sign in unless sign-in is unavailable, and lists plans in the browser. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MyPlans } from "./MyPlans";

vi.mock("@/features/auth/UserMenu", () => ({ UserMenu: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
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
    expect(out).toContain("In your browser");
    expect(out).not.toContain("Resume browser autosave");
  });
  it("hides Sign in when sign-in is unavailable", () => {
    const out = render({ error: "Sign-in is unavailable.", unavailable: true });
    expect(out).not.toContain("/auth?next");
    expect(out).toContain("In your browser");
    expect(out).toContain("Plans here aren&#x27;t backed up. Download a plan file, or sign in to keep them in your account.");
    expect(out).toContain("Open a plan file");
  });
});
