import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mp3Encoder, mp3Rate } from "./mp3";

// the real LAME build, as `pnpm forge:fetch` put it
const lame = new WebAssembly.Module(readFileSync(new URL("../../vendor/wasm-mp3/lame.wasm", import.meta.url)));

const tone = (frames: number, channels: number) => Float32Array.from({ length: frames * channels }, (_, i) => 0.5 * Math.sin(Math.floor(i / channels) / 10));

async function encode(rate: number, channels: number, kbps: number, chunks: Float32Array[]) {
  const stage = mp3Encoder(lame, rate, channels, kbps);
  const body: Uint8Array[] = [];
  for (const chunk of chunks) body.push(await stage.push(chunk));
  const [header, tail, replaced] = await stage.finish();
  stage.free();
  const stream = Buffer.concat([...body, tail]);
  return { header, stream, replaced: replaced!, file: Buffer.concat([header, stream.subarray(replaced)]) };
}

/** Walks MPEG-1 layer III frames; fails on anything else. */
function frames(file: Buffer, rate: number, kbps: number): number {
  let at = 0;
  let count = 0;
  for (; at < file.length; count++) {
    expect(file.readUInt16BE(at) & 0xfffe).toBe(0xfffa);
    at += Math.floor((144_000 * kbps) / rate) + ((file[at + 2]! >> 1) & 1);
  }
  expect(at).toBe(file.length);
  return count;
}

describe("mp3Rate", () => {
  it("keeps an MPEG rate, and resamples the others", () => {
    for (const rate of [8000, 11025, 22050, 44100, 48000]) expect(mp3Rate(rate)).toBe(rate);
    expect([96_000, 192_000, 88_200, 176_400, 37_800, 4000, 50_000].map(mp3Rate)).toEqual([48_000, 48_000, 44_100, 44_100, 44_100, 8000, 48_000]);
  });
});

describe("mp3Encoder", () => {
  it("writes whole frames, with the tag in place of the first", async () => {
    const { header, stream, replaced, file } = await encode(48_000, 2, 96, [tone(24_000, 2)]);
    expect(replaced).toBe(header.length);
    expect(file.length).toBe(stream.length);
    expect(Buffer.from(header).includes("Info")).toBe(true);
    // 0.5 s is 20.8 frames of audio, plus the tag and what the encoder's delay adds
    expect(frames(file, 48_000, 96)).toBeGreaterThanOrEqual(22);
  });

  it("gives a playable file for a clip shorter than a frame", async () => {
    const { file } = await encode(44_100, 1, 128, [tone(100, 1)]);
    expect(frames(file, 44_100, 128)).toBeGreaterThanOrEqual(2);
  });

  it("gives the same bytes for samples pushed in pieces", async () => {
    const pcm = tone(30_000, 2);
    const whole = await encode(48_000, 2, 128, [pcm]);
    const pieces = await encode(48_000, 2, 128, [pcm.subarray(0, 2), pcm.subarray(2, 2), pcm.subarray(2, 40_000), pcm.subarray(40_000)]);
    expect(pieces.file.equals(whole.file)).toBe(true);
  });

  it("clamps a bitrate the sample rate cannot carry", async () => {
    const { file } = await encode(8000, 2, 320, [tone(8000, 2)]);
    expect(file.subarray(0, 2).toString("hex")).toBe("ffe3");
    expect(file.includes("Info")).toBe(true);
  });

  it("refuses what LAME cannot write", () => {
    expect(() => mp3Encoder(lame, 96_000, 2, 128)).toThrow("bad_options");
  });
});
