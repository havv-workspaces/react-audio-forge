import { describe, expect, it } from "vitest";
import type { Info } from "../audio/types";
import type { Split } from "./client";
import { stemsReducer, type StemsAction, type StemsState } from "./state";

const file = new File(["a"], "a.mp3");
const other = new File(["b"], "b.mp3");
const info: Info = { container: "mp3", codec: "mp3", sampleRate: 44_100, channels: 2, durationSec: 10, external: false };
const result: Split = { ok: true, id: "j", frames: 1, mode: "gpu", clipped: false, damaged: false, stems: [] };
const run = (...actions: StemsAction[]) => actions.reduce<StemsState>(stemsReducer, { step: "empty" });

const ready: StemsAction[] = [{ type: "file", file }, { type: "probed", file, info }];
const splitting: StemsAction[] = [...ready, { type: "start", file, count: 4 }];

describe("stemsReducer", () => {
  it("goes from a file to its stems", () => {
    expect(run(...splitting)).toEqual({ step: "splitting", file, info, count: 4, progress: { phase: "decoding", fraction: 0 } });
    expect(run(...splitting, { type: "progress", file, progress: { phase: "starting" } })).toMatchObject({ progress: { phase: "starting" } });
    expect(run(...splitting, { type: "finished", file, result })).toEqual({ step: "done", file, info, count: 4, result });
  });

  it("splits again, another way, from the stems it has", () => {
    expect(run(...splitting, { type: "finished", file, result }, { type: "start", file, count: 2 })).toMatchObject({ step: "splitting", count: 2 });
  });

  it("ignores what belongs to a file that was replaced", () => {
    const replaced = run(...splitting, { type: "file", file: other });
    for (const late of [
      { type: "probed", file, info },
      { type: "progress", file, progress: { phase: "starting" } },
      { type: "finished", file, result },
      { type: "failed", file, code: "corrupt" },
    ] satisfies StemsAction[]) {
      expect(stemsReducer(replaced, late)).toBe(replaced);
    }
  });

  it("goes back to ready without an error when cancelled", () => {
    expect(run(...splitting, { type: "finished", file, result: { ok: false, code: "cancelled" } })).toEqual({ step: "ready", file, info });
  });

  it("goes back to ready with the code after a failure, and can try again", () => {
    const failed = run(...splitting, { type: "finished", file, result: { ok: false, code: "no_space" } });
    expect(failed).toEqual({ step: "ready", file, info, error: "no_space" });
    expect(stemsReducer(failed, { type: "start", file, count: 4 })).toMatchObject({ step: "splitting" });
  });

  it("keeps the reason a file could not be read", () => {
    expect(run({ type: "file", file }, { type: "failed", file, code: "corrupt" })).toEqual({ step: "empty", error: "corrupt" });
  });

  it("does not start without a probed file, and clears", () => {
    expect(run({ type: "file", file }, { type: "start", file, count: 2 })).toEqual({ step: "probing", file });
    expect(run(...splitting, { type: "start", file, count: 2 })).toMatchObject({ count: 4 });
    expect(run(...splitting, { type: "clear" })).toEqual({ step: "empty" });
  });
});
