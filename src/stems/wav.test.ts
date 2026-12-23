import { describe, expect, it } from "vitest";
import { floatHeader, mixFrames } from "./wav";

// RIFF/WAVE, fmt: IEEE float, 2 channels, 44100 Hz, 352800 bytes/s, block 8, 32 bit; data of 2 frames
const TWO_FRAMES = [
  0x52, 0x49, 0x46, 0x46, 52, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20, 16, 0, 0, 0, 3, 0, 2, 0,
  0x44, 0xac, 0, 0, 0x20, 0x62, 0x05, 0, 8, 0, 32, 0, 0x64, 0x61, 0x74, 0x61, 16, 0, 0, 0,
];

describe("floatHeader", () => {
  it("is the 44 bytes of a float stereo file", () => {
    expect([...floatHeader(2)]).toEqual(TWO_FRAMES);
  });
});

describe("mixFrames", () => {
  it("counts the frames behind the header", async () => {
    expect(await mixFrames(new Blob([floatHeader(10) as BlobPart, new Uint8Array(80)]))).toBe(10);
  });
  it("refuses a file whose data does not start at byte 44", async () => {
    const odd = floatHeader(10);
    odd[36] = 0x66;
    await expect(mixFrames(new Blob([odd as BlobPart, new Uint8Array(80)]))).rejects.toThrow("stems_failed");
    await expect(mixFrames(new Blob([new Uint8Array(10)]))).rejects.toThrow("stems_failed");
    // the same 44-byte layout with 16-bit samples: its bytes are not floats
    const short = floatHeader(10);
    short[20] = 1;
    short[34] = 16;
    await expect(mixFrames(new Blob([short as BlobPart, new Uint8Array(80)]))).rejects.toThrow("stems_failed");
  });
});
