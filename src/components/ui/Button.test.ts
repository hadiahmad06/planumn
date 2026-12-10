import { describe, expect, it } from "vitest";
import { buttonClasses } from "./Button";

describe("buttonClasses (Hadi's Claude)", () => {
  it("defaults to a medium primary button", () => {
    const c = buttonClasses();
    expect(c).toContain("bg-accent");
    expect(c).toContain("min-h-10");
  });
  it("keeps every size at least 24px and large at least 44px (WCAG 2.5.8)", () => {
    expect(buttonClasses({ size: "sm" })).toContain("min-h-8");
    expect(buttonClasses({ size: "lg" })).toContain("min-h-12");
  });
  it("styles variants and merges a custom class", () => {
    expect(buttonClasses({ variant: "secondary" })).toContain("border-accent");
    expect(buttonClasses({ variant: "ghost", className: "w-full" })).toMatch(/text-text-secondary.*w-full/);
  });
  it("always has a keyboard focus ring and a reduced-motion opt-out", () => {
    const c = buttonClasses();
    expect(c).toContain("focus-visible:outline-2");
    expect(c).toContain("motion-reduce:transition-none");
  });
});
