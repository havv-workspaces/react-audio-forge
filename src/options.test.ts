import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, DEFAULT_OPTIONS, parseTime, toOptions } from "./options";

describe("parseTime", () => {
  it("reads seconds, m:ss and h:mm:ss", () => {
    expect([parseTime("90"), parseTime("1:30"), parseTime("1:02:03.5"), parseTime(" 0.25 "), parseTime("90:00")]).toEqual([90, 90, 3723.5, 0.25, 5400]);
  });
  it("takes a decimal comma, as Vietnamese keyboards type it", () => {
    expect([parseTime("1,5"), parseTime("1:02,25")]).toEqual([1.5, 62.25]);
  });
  it("refuses anything else", () => {
    for (const text of ["", "a", "-1", "1:99", "1:60:00", "1:2:3:4", "1:", ":30", "1.5:00", "1e3", "Infinity"]) expect(parseTime(text), text).toBeNull();
  });
});

describe("options", () => {
  it("defaults to 16-bit FLAC with nothing changed", () => {
    expect(DEFAULT_OPTIONS).toEqual({ format: "flac", bits: 16, bitrate: 128, sampleRate: null, channels: null, trimStart: 0, trimEnd: null, fadeIn: 0, fadeOut: 0, loudness: null });
    expect(toOptions(DEFAULT_FORM)).toEqual({ ok: true, options: DEFAULT_OPTIONS });
  });

  it("starts loudness at -14 LUFS when turned on", () => {
    expect(toOptions({ ...DEFAULT_FORM, normalise: true })).toMatchObject({ ok: true, options: { loudness: -14 } });
  });

  it("reads the times", () => {
    expect(toOptions({ ...DEFAULT_FORM, trimStart: "0:01", trimEnd: "1:00", fadeIn: "2", fadeOut: "0.5" })).toMatchObject({ ok: true, options: { trimStart: 1, trimEnd: 60, fadeIn: 2, fadeOut: 0.5 } });
  });

  it("names the fields it cannot read", () => {
    expect(toOptions({ ...DEFAULT_FORM, trimStart: "x", fadeOut: "-2" })).toEqual({ ok: false, invalid: ["trimStart", "fadeOut"] });
    expect(toOptions({ ...DEFAULT_FORM, trimStart: "5", trimEnd: "5" })).toEqual({ ok: false, invalid: ["trimEnd"] });
  });

  it("leaves out of the options what the format does not use", () => {
    const flac = toOptions({ ...DEFAULT_FORM, bitrate: 96 });
    expect(flac).toEqual(toOptions(DEFAULT_FORM));
    const opus = (change: object) => toOptions({ ...DEFAULT_FORM, format: "opus", ...change });
    expect(opus({ bits: 24, sampleRate: 8000 })).toEqual(opus({}));
    expect(opus({ bitrate: 96 })).toMatchObject({ options: { bitrate: 96 } });
  });

  it("uses 24 bits where FLAC cannot hold 32", () => {
    expect(toOptions({ ...DEFAULT_FORM, bits: 32 })).toMatchObject({ options: { bits: 24 } });
    expect(toOptions({ ...DEFAULT_FORM, format: "wav", bits: 32 })).toMatchObject({ options: { bits: 32 } });
  });
});

describe("options: MP3", () => {
  const mp3 = (form: Partial<typeof DEFAULT_FORM>) => toOptions({ ...DEFAULT_FORM, format: "mp3", ...form });

  it("defaults to 192 kbit/s, with a bitrate of its own", () => {
    expect(mp3({})).toEqual({ ok: true, options: { ...DEFAULT_OPTIONS, format: "mp3", bitrate: 192 } });
    expect(mp3({ mp3Bitrate: 320, bitrate: 64, bits: 32 })).toMatchObject({ options: { bitrate: 320, bits: 16 } });
  });
  it("keeps a rate MP3 can carry and drops one it cannot", () => {
    expect(mp3({ sampleRate: 22_050 })).toMatchObject({ options: { sampleRate: 22_050 } });
    expect(mp3({ sampleRate: 96_000 })).toMatchObject({ options: { sampleRate: null } });
  });
});
