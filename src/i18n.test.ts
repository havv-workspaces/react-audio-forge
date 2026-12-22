import { describe, expect, it } from "vitest";
import { dictionaries, makeT } from "./i18n";

describe("i18n", () => {
  it("has the same keys in every language", () => {
    expect(Object.keys(dictionaries.vi).sort()).toEqual(Object.keys(dictionaries.en).sort());
  });
  it("leaves no string empty", () => {
    for (const d of Object.values(dictionaries)) for (const [k, v] of Object.entries(d)) expect(v, k).not.toBe("");
  });
  it("fills placeholders", () => {
    expect(makeT("en")("row.remove", { name: "a.wav" })).toBe("Remove a.wav");
  });
});
