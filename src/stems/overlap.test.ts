import { describe, expect, it } from "vitest";
import { planSegments, weightAt } from "./overlap";
import { HOP, SEGMENT } from "./types";

describe("planSegments", () => {
  it("plans the same segments as demucs", () => {
    expect(planSegments(10_584_000)).toHaveLength(42); // 240 s, as in the spike
    expect(planSegments(HOP + 1000)[1]).toEqual({ offset: 257_985, length: 1000, start: 86_495 });
    expect(planSegments(1000)).toEqual([{ offset: 0, length: 1000, start: -171_490 }]);
  });

  it("starts a full segment where it is", () => {
    expect(planSegments(2 * SEGMENT)[0]).toEqual({ offset: 0, length: SEGMENT, start: 0 });
    expect(planSegments(0)).toEqual([]);
  });
});

describe("weightAt", () => {
  it("is demucs' triangle: from almost nothing to one in the middle and back", () => {
    expect(weightAt(0)).toBeCloseTo(1 / 171_990, 12);
    expect(weightAt(171_989)).toBe(1);
    expect(weightAt(171_990)).toBe(1);
    expect(weightAt(SEGMENT - 1)).toBeCloseTo(1 / 171_990, 12);
  });
});
