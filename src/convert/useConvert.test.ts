import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { DEFAULT_FORM, toOptions, type Form } from "../options";
import type { Row } from "../state";
import { advancedSummary, waitingRows } from "./useConvert";

const settings = (form: Form = DEFAULT_FORM) => {
  const parsed = toOptions(form);
  if (!parsed.ok) throw new Error("bad form");
  return JSON.stringify(parsed.options);
};
const row = (id: string, more: Partial<Row> = {}): Row => ({ id, file: new File(["x"], `${id}.wav`), status: "ready", ...more });
const done = (id: string, with_: string) =>
  row(id, { job: { state: "done", settings: with_, name: `${id}.flac`, result: { ok: true, blob: new Blob(), extension: "flac", gainCapped: false, damaged: false } } });

describe("waitingRows", () => {
  it("leaves out rows being converted and rows not ready", () => {
    const rows = [row("a", { job: { state: "converting", fraction: 0.5, settings: settings() } }), row("b"), row("c", { status: "probing" })];
    expect(waitingRows(rows, settings()).waiting.map((r) => r.id)).toEqual(["b"]);
  });
  it("leaves out rows done with these options and takes those done with others", () => {
    const rows = [done("a", settings()), done("b", settings({ ...DEFAULT_FORM, format: "wav" }))];
    const { waiting, count } = waitingRows(rows, settings());
    expect(waiting.map((r) => r.id)).toEqual(["b"]);
    expect(count).toBe(1);
  });
  it("counts the ready rows when none is waiting", () => {
    const { waiting, count } = waitingRows([done("a", settings()), done("b", settings())], settings());
    expect(waiting).toEqual([]);
    expect(count).toBe(2);
  });
});

describe("advancedSummary", () => {
  const t = makeT("en");
  const of = (change: Partial<Form>) => advancedSummary(t, { ...DEFAULT_FORM, ...change });

  it("says what the defaults do", () => {
    expect(of({})).toBe("16-bit, source rate and channels");
    expect(advancedSummary(makeT("vi"), DEFAULT_FORM)).toBe("16-bit, giữ tần số và kênh gốc");
  });
  it("names a WAV's float depth, and keeps FLAC at 24", () => {
    expect(of({ format: "wav", bits: 32 })).toBe("32-bit float, source rate and channels");
    expect(of({ format: "flac", bits: 32 })).toBe("24-bit, source rate and channels");
  });
  it("gives the bitrate of a lossy format", () => {
    expect(of({ format: "mp3" })).toBe("192 kbps, source rate and channels");
    expect(of({ format: "opus" })).toBe("128 kbps, 48 kHz, source channels");
  });
  it("names a chosen rate and channel count, and ignores a rate MP3 cannot carry", () => {
    expect(of({ sampleRate: 48_000, channels: 1 })).toBe("16-bit, 48 kHz, mono");
    expect(of({ channels: 2 })).toBe("16-bit, source rate, stereo");
    expect(of({ format: "mp3", sampleRate: 96_000 })).toBe("192 kbps, source rate and channels");
  });
  it("does not hide what is folded away", () => {
    expect(of({ trimStart: "1", fadeOut: "2", normalise: true })).toBe("16-bit, source rate and channels, trim, fades, -14 LUFS");
  });
});
