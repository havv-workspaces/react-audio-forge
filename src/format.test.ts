import { describe, expect, it } from "vitest";
import type { Info } from "./audio/types";
import { bytes, describeInfo, duration, outputName } from "./format";
import { makeT } from "./i18n";

const info: Info = { container: "wav", codec: "pcm", sampleRate: 44100, channels: 2, durationSec: 1, external: false };
const t = makeT("en");

describe("describeInfo", () => {
  it("names container, rate, channels and length", () => {
    expect(describeInfo(t, info)).toBe("WAV · 44.1 kHz · stereo · 0:01");
  });
  it("adds a codec that the container does not imply", () => {
    expect(describeInfo(t, { ...info, container: "m4a", codec: "aac", sampleRate: 48000, channels: 6 })).toBe("M4A · AAC · 48 kHz · 6 ch · 0:01");
    expect(describeInfo(t, { ...info, container: "flac", codec: "flac" })).not.toContain("FLAC · FLAC");
  });
  it("leaves out what is not known", () => {
    expect(describeInfo(t, { ...info, channels: 0, durationSec: null })).toBe("WAV · 44.1 kHz");
  });
  it("writes hours when there are some", () => {
    expect(duration(3723.6)).toBe("1:02:04");
    expect(duration(59.4)).toBe("0:59");
  });
});

describe("bytes and names", () => {
  it("writes sizes in KB, MB and GB", () => {
    expect([bytes(900), bytes(88_244), bytes(5_242_880), bytes(1.5 * 1024 ** 3)]).toEqual(["1 KB", "86 KB", "5.0 MB", "1.5 GB"]);
  });
  it("swaps the extension", () => {
    expect([outputName("a.wav", "flac"), outputName("my.song.final.mp4", "wav"), outputName("noext", "flac"), outputName(".hidden", "wav")]).toEqual(["a.flac", "my.song.final.wav", "noext.flac", ".hidden.wav"]);
  });
});
