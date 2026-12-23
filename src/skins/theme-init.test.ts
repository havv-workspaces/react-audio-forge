import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SKIN_COLOURS, SKINS } from "./skins";

const source = readFileSync("public/theme-init.js", "utf8");

/** Runs the pre-paint script against a fake page. */
function run({ stored, dark, throws, readOnly }: { stored?: string | null; dark: boolean; throws?: boolean; readOnly?: boolean }) {
  const dataset: Record<string, string> = {};
  const meta: Record<string, string> = {};
  const written: Record<string, string> = {};
  const document = {
    documentElement: { dataset },
    querySelector: () => ({ setAttribute: (k: string, v: string) => (meta[k] = v) }),
  };
  const localStorage = {
    getItem: () => {
      if (throws) throw new Error("blocked");
      return stored ?? null;
    },
    setItem: (k: string, v: string) => {
      if (throws || readOnly) throw new Error("blocked");
      written[k] = v;
    },
  };
  const matchMedia = () => ({ matches: dark });
  new Function("document", "localStorage", "matchMedia", source)(document, localStorage, matchMedia);
  return { theme: dataset.theme, meta: meta.content, written };
}

describe("theme-init.js (runs before the first paint)", () => {
  it("applies each stored skin and colours the browser bar, in step with skins.ts", () => {
    for (const skin of SKINS) expect(run({ stored: skin, dark: false })).toMatchObject({ theme: skin, meta: SKIN_COLOURS[skin], written: {} });
  });
  it("opens the old light/dark choice as its skin and stores the new name", () => {
    expect(run({ stored: "dark", dark: false })).toMatchObject({ theme: "vinyl", written: { theme: "vinyl" } });
    expect(run({ stored: "light", dark: true })).toMatchObject({ theme: "notebook", written: { theme: "notebook" } });
    expect(run({ stored: "light", dark: true, readOnly: true }).theme).toBe("notebook");
  });
  it("follows the system when nothing valid is stored", () => {
    for (const stored of [null, "banana", "", "__proto__", "constructor"]) {
      expect(run({ stored, dark: true }).theme).toBe("vinyl");
      expect(run({ stored, dark: false }).theme).toBe("notebook");
    }
  });
  it("still sets a skin when storage is blocked", () => {
    expect(run({ dark: true, throws: true }).theme).toBe("vinyl");
    expect(run({ dark: false, throws: true }).theme).toBe("notebook");
  });
});
