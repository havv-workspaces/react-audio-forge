import { describe, expect, it } from "vitest";
import { position } from "./reads";

describe("position", () => {
  it("follows the latest read, not the furthest: opening may look at the end first", () => {
    const at = position(1000);
    at.read(900, 100);
    at.read(0, 250);
    expect(at.fraction()).toBe(0.25);
    at.read(990, 100);
    expect(at.fraction()).toBe(1);
  });

  it("calls an empty file done", () => {
    expect(position(0).fraction()).toBe(1);
  });
});
