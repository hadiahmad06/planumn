import { describe, expect, it } from "vitest";
import { shouldLoadBeacon } from "./beaconRoutes";

/** Written by Hadi's Claude. */
describe("shouldLoadBeacon", () => {
  it.each(["/", "/plans", "/plan/new", "/plan/0b9c1f2e-1111-4222-8333-444455556666", "/info/privacy", "/authors", "/sharing"])(
    "loads on %s",
    (p) => expect(shouldLoadBeacon(p)).toBe(true),
  );
  it.each(["/auth", "/auth/callback", "/auth/delete", "/share", "/share/"])("skips %s", (p) =>
    expect(shouldLoadBeacon(p)).toBe(false),
  );
  it("skips when the path is unknown", () => expect(shouldLoadBeacon(null)).toBe(false));
});
