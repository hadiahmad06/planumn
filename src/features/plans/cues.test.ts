import { describe, expect, it } from "vitest";
import {
  BANNER_OFF_KEY,
  bannerHidden,
  browserPlanCount,
  closeBannerForVisit,
  markToastPending,
  takeToastPending,
  turnBannerOff,
} from "./cues";
import { PLANS_INDEX_KEY } from "./localRepository";

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, v),
    removeItem: (k: string) => void values.delete(k),
  } as unknown as Storage & { values: Map<string, string> };
}
const broken = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("denied");
  },
  removeItem: () => {
    throw new Error("denied");
  },
} as unknown as Storage;

describe("banner dismissal", () => {
  it("shows by default", () => {
    expect(bannerHidden("local-a", storage(), storage())).toBe(false);
  });
  it("× hides it for that plan in this visit only (sessionStorage)", () => {
    const local = storage();
    const session = storage();
    closeBannerForVisit("local-a", session);
    expect(bannerHidden("local-a", local, session)).toBe(true);
    expect(bannerHidden("local-b", local, session)).toBe(false);
    // A later visit (new session) shows it again; nothing was written to localStorage.
    expect(bannerHidden("local-a", local, storage())).toBe(false);
    expect(local.values.size).toBe(0);
  });
  it("Don't show this again hides it on every plan, across visits (localStorage)", () => {
    const local = storage();
    turnBannerOff(local);
    expect(local.getItem(BANNER_OFF_KEY)).toBe("1");
    expect(bannerHidden("local-a", local, storage())).toBe(true);
    expect(bannerHidden("local-b", local, storage())).toBe(true);
  });
  it("never throws when storage is blocked", () => {
    expect(() => closeBannerForVisit("local-a", broken)).not.toThrow();
    expect(() => turnBannerOff(broken)).not.toThrow();
    expect(bannerHidden("local-a", broken, broken)).toBe(false);
  });
});

describe("toast once per new plan", () => {
  it("is due only for plans marked new, and only once", () => {
    const local = storage();
    expect(takeToastPending("local-a", local)).toBe(false);
    markToastPending("local-a", local);
    markToastPending("local-b", local);
    expect(takeToastPending("local-a", local)).toBe(true);
    expect(takeToastPending("local-a", local)).toBe(false); // a reload does not repeat it
    expect(takeToastPending("local-b", local)).toBe(true);
    expect(local.values.size).toBe(0);
  });
  it("ignores a damaged list", () => {
    const local = storage();
    local.setItem("planumn:toast-pending:v1", "{not json");
    expect(takeToastPending("local-a", local)).toBe(false);
    markToastPending("local-a", local);
    expect(takeToastPending("local-a", local)).toBe(true);
  });
});

describe("browserPlanCount", () => {
  it("counts plans outside the recycle bin", () => {
    const local = storage();
    expect(browserPlanCount(local)).toBe(0);
    local.setItem(
      PLANS_INDEX_KEY,
      JSON.stringify([
        { id: "local-a", title: "", last_updated: "", deletion_scheduled_at: null },
        { id: "local-b", title: "", last_updated: "", deletion_scheduled_at: "2027-01-01T00:00:00Z" },
      ]),
    );
    expect(browserPlanCount(local)).toBe(1);
    expect(browserPlanCount(broken)).toBe(0);
  });
});
