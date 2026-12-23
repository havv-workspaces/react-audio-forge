import { readFileSync } from "node:fs";
import { composite, contrastRatio, parsePalette } from "@workspaces/shared";
import { describe, expect, it } from "vitest";
import { SKIN_COLOURS, SKINS } from "./skins";

const tokens = readFileSync("vendor/react-shared/src/styles/tokens.css", "utf8");
const REQUIRED = ["bg", "bg-soft", "card", "card-hover", "field", "border", "border-strong", "text", "muted", "accent", "accent-ink", "accent-text", "accent-soft", "ok", "warn", "danger", "danger-soft", "shadow", "focus", "ember", "glow"];

describe("skin palettes", () => {
  for (const skin of SKINS) {
    describe(skin, () => {
      const p = parsePalette(tokens, readFileSync(`src/skins/${skin}/skin.css`, "utf8"), skin);
      const ratio = (fg: string, bg: string) => contrastRatio(composite(p[fg]!, p[bg]!), p[bg]!);

      it("defines every colour token", () => {
        for (const name of REQUIRED) expect(p[name], `--${name}`).toBeTruthy();
      });
      it("has the background the browser bar is coloured with", () => {
        expect(p.bg).toBe(SKIN_COLOURS[skin]);
      });
      it("reads at WCAG AA: 4.5:1 for text, 3:1 for component edges and focus", () => {
        const text = [
          ["text", "bg"], ["text", "card"], ["text", "field"], ["muted", "bg"], ["muted", "card"],
          ["accent-ink", "accent"], ["accent-text", "card"], ["danger", "card"], ["ok", "card"], ["warn", "card"],
        ] as const;
        for (const [fg, bg] of text) expect(ratio(fg, bg), `--${fg} on --${bg}`).toBeGreaterThanOrEqual(4.5);
        // not --accent on --bg: the accent buttons carry text, and the headphones yellow is pale on its grey
        for (const [fg, bg] of [["border-strong", "card"], ["border-strong", "bg"], ["focus", "bg"], ["focus", "card"]] as const) {
          expect(ratio(fg, bg), `--${fg} on --${bg}`).toBeGreaterThanOrEqual(3);
        }
      });
    });
  }
});
