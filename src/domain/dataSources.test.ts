import { describe, expect, it } from "vitest";
import { gopherGradesClassUrl } from "./dataSources";

describe("gopherGradesClassUrl", () => {
  it("joins department and number without a space", () => {
    expect(gopherGradesClassUrl("CSCI", "1933")).toBe(
      "https://umn.lol/class/CSCI1933",
    );
  });
  it("keeps suffix letters and uppercases", () => {
    expect(gopherGradesClassUrl("csci", "3081w")).toBe(
      "https://umn.lol/class/CSCI3081W",
    );
    expect(gopherGradesClassUrl("PHYS", "1301W")).toBe(
      "https://umn.lol/class/PHYS1301W",
    );
  });
});
