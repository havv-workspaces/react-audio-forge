import { describe, expect, it } from "vitest";
import { score } from "../e2e/score";

// reference: planar (both left samples, then both right); ours: interleaved
const reference = Float32Array.from([0.5, -0.5, 0.25, -0.25]);
const same = Float32Array.from([0.5, 0.25, -0.5, -0.25]);

describe("score", () => {
  it("is perfect only for the same samples", () => {
    expect(score(reference, same).snrDb).toBe(999);
    expect(score(reference, same).levelDbfs).toBeCloseTo(-8.1, 1);
    expect(score(reference, same.map((v) => v * 0.9)).snrDb).toBeCloseTo(20, 1);
  });

  it("fails a stem with a sample that is not a number, instead of calling it perfect", () => {
    for (const bad of [NaN, Infinity]) {
      const ours = Float32Array.from(same);
      ours[1] = bad;
      expect(() => score(reference, ours)).toThrow("not finite");
    }
  });

  it("refuses stems of another length", () => {
    expect(() => score(reference, same.subarray(0, 2))).toThrow("length");
  });
});
