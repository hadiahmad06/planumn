import { describe, expect, it } from "vitest";
import { plural } from "./plural";

describe("plural", () => {
  it("uses the singular for exactly one", () => {
    expect(plural(1, "course")).toBe("1 course");
  });
  it("uses the plural for zero and for many", () => {
    expect(plural(0, "course")).toBe("0 courses");
    expect(plural(2, "course")).toBe("2 courses");
  });
  it("takes an irregular plural", () => {
    expect(plural(1, "entry", "entries")).toBe("1 entry");
    expect(plural(3, "entry", "entries")).toBe("3 entries");
  });
});
