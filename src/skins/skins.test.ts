import { describe, expect, it } from "vitest";
import { migrateSkin, SKINS, systemSkin } from "./skins";

describe("skins", () => {
  it("keeps the current names and maps the old light/dark choice", () => {
    for (const skin of SKINS) expect(migrateSkin(skin)).toBe(skin);
    expect(migrateSkin("dark")).toBe("vinyl");
    expect(migrateSkin("light")).toBe("notebook");
  });
  it("takes nothing else", () => {
    for (const stored of [null, "", "banana", "Vinyl", "__proto__", "constructor"]) expect(migrateSkin(stored)).toBeNull();
  });
  it("opens a dark system on the record and a light one on the notebook", () => {
    expect(systemSkin(true)).toBe("vinyl");
    expect(systemSkin(false)).toBe("notebook");
  });
});
