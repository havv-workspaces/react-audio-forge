import { describe, expect, it } from "vitest";
import { dictionaries, makeT } from "../i18n";
import { bars, etaText, progressFraction, progressText, stemsErrorText } from "./view";
import { STEMS_ERRORS } from "./types";

const t = makeT("en");

describe("what the stems tab says", () => {
  it("has a text for every stems error, in the stems' own words", () => {
    for (const code of STEMS_ERRORS.filter((c) => c !== "cancelled")) {
      expect(dictionaries.en).toHaveProperty([`stems.error.${code}`]);
    }
    // not the converter's three hours
    expect(stemsErrorText(t, "too_long")).toBe("Stems work on tracks up to 20 minutes.");
  });

  it("borrows the converter's text for the converter's codes", () => {
    for (const code of ["too_large", "unknown_format", "unsupported", "corrupt", "no_audio", "bad_options", "encode_failed", "worker_crashed"] as const) {
      expect(stemsErrorText(t, code)).toBe(t(`error.${code}`));
    }
  });

  it("names the phase, with numbers where there are any", () => {
    expect(progressText(t, { phase: "decoding", fraction: 0.426 })).toBe("Reading the song… 42%");
    expect(progressText(t, { phase: "model", loaded: 50, total: 200, cached: false })).toBe("Downloading the model… 25%");
    expect(progressText(t, { phase: "model", loaded: 50, total: 200, cached: true })).toBe("Loading the model… 25%");
    expect(progressText(t, { phase: "waiting" })).toBe(t("stems.waiting"));
    expect(progressText(t, { phase: "starting" })).toBe("Starting the model…");
    expect(progressText(t, { phase: "running", done: 7, total: 18, mode: "gpu", fellBack: false, etaSec: null })).toBe("Splitting · segment 7/18");
  });

  it("fills the bar only where the end is known", () => {
    expect(progressFraction({ phase: "decoding", fraction: 0.5 })).toBe(0.5);
    expect(progressFraction({ phase: "model", loaded: 1, total: 4, cached: false })).toBe(0.25);
    expect(progressFraction({ phase: "running", done: 9, total: 18, mode: "cpu", fellBack: true, etaSec: 3 })).toBe(0.5);
    expect(progressFraction({ phase: "waiting" })).toBeUndefined();
    expect(progressFraction({ phase: "starting" })).toBeUndefined();
  });

  it("rounds the time left to what is worth saying", () => {
    expect(etaText(t, 0.2)).toBe("about 1 s left");
    expect(etaText(t, 39.6)).toBe("about 40 s left");
    expect(etaText(t, 89)).toBe("about 89 s left");
    expect(etaText(t, 150)).toBe("about 3 min left");
  });

  it("draws the loudest of each group against the loudest of all stems", () => {
    expect(bars(Float32Array.from([0, 0.2, 0.4, 0.1]), 2, 0.8)).toEqual([0.25, 0.5]);
    // silence everywhere: flat, not a division by zero
    expect(bars(new Float32Array(4), 2, 0)).toEqual([0, 0]);
  });
});
