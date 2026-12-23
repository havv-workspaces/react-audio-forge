import { describe, expect, it } from "vitest";
import { Eta } from "./eta";

describe("Eta", () => {
  it("skips the first GPU segment and starts over when the mode changes", () => {
    const eta = new Eta();
    expect(eta.remaining(10)).toBeNull();
    eta.add("gpu", 2000);
    expect(eta.remaining(10)).toBeNull(); // the first one compiles the shaders
    for (const ms of [800, 760, 780]) eta.add("gpu", ms);
    expect(eta.remaining(10)).toBeCloseTo(7.8, 10);
    eta.add("cpu", 7000);
    expect(eta.remaining(10)).toBeCloseTo(70, 10);
  });

  it("says nothing about a device it has not measured yet", () => {
    const eta = new Eta();
    for (const ms of [2000, 800, 800]) eta.add("gpu", ms);
    eta.use("gpu");
    expect(eta.remaining(10)).toBe(8);
    eta.use("cpu");
    expect(eta.remaining(10)).toBeNull();
    eta.add("cpu", 7000);
    expect(eta.remaining(10)).toBe(70);
  });

  it("goes by the median of the last five", () => {
    const eta = new Eta();
    for (const ms of [9000, 1000, 1000, 1000, 5000, 5000]) eta.add("cpu", ms);
    expect(eta.remaining(1)).toBe(1); // 9000 has dropped out
    eta.add("cpu", 5000);
    expect(eta.remaining(1)).toBe(5);
  });
});
