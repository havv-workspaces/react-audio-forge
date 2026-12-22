import { describe, expect, it } from "vitest";
import { convert, type EncoderStage, type PipelineDeps } from "./pipeline";
import type { ConvertOptions, ProcessorOptions } from "./types";

const OPTIONS: ConvertOptions = { format: "flac", bits: 16, bitrate: 128, sampleRate: null, channels: null, trimStart: 0, trimEnd: null, fadeIn: 0, fadeOut: 0, loudness: null };
const bytes = (s: string) => new TextEncoder().encode(s);

/** Fake stages over two chunks of input, recording what the pipeline asked for. */
function fakes({ failAt }: { failAt?: "open" | "read" } = {}) {
  const log = { opened: 0, live: 0, processors: [] as ProcessorOptions[], encoders: [] as unknown[][] };
  const stage = <T extends object>(s: T) => {
    log.live++;
    return { ...s, free: () => void log.live-- };
  };
  const deps: PipelineDeps = {
    openSource() {
      if (failAt === "open") throw new Error("unknown_format");
      log.opened++;
      let read = 0;
      return stage({
        sampleRate: 48_000,
        channels: 2,
        nextPcm() {
          if (failAt === "read" && read === 1) throw new Error("corrupt");
          return read < 2 ? new Float32Array(4).fill(++read) : undefined;
        },
        damaged: () => true,
        position: () => read / 2,
      });
    },
    processor(_rate, _channels, options) {
      log.processors.push(options);
      return stage({ outRate: 44_100, outChannels: 1, push: (pcm: Float32Array) => pcm, finish: () => new Float32Array(2).fill(9) });
    },
    meter: () => stage({ push() {}, finish: (target: number | null) => ({ frames: 1234, gainDb: target === null ? 0 : -3, capped: target !== null }) }),
    encoder(...args) {
      log.encoders.push(args);
      return stage({ push: (pcm: Float32Array) => bytes(`[${pcm[0]}]`), finish: (): [Uint8Array, Uint8Array] => [bytes("HEAD"), bytes("TAIL")] });
    },
  };
  return { deps, log };
}

async function run(options: Partial<ConvertOptions> = {}, opts?: Parameters<typeof fakes>[0], file = new File(["x"], "a.wav")) {
  const { deps, log } = fakes(opts);
  const progress: number[] = [];
  const result = await convert(file, { ...OPTIONS, ...options }, deps, (f) => progress.push(f));
  return { result, log, progress };
}

describe("convert", () => {
  it("reads the file once, and puts the header first", async () => {
    const { result, log } = await run();
    expect(result).toMatchObject({ ok: true, extension: "flac", gainCapped: false, damaged: true });
    expect(result.ok && (await result.blob.text())).toBe("HEAD[1][2][9]TAIL");
    expect(log.opened).toBe(1);
    expect(log.encoders).toEqual([["flac", 44_100, 1, 16, 128]]);
    expect(log.live).toBe(0);
  });

  it("measures first when loudness is wanted, then applies the gain", async () => {
    const { result, log } = await run({ loudness: -14, fadeIn: 1 });
    expect(result).toMatchObject({ ok: true, gainCapped: true });
    expect(log.opened).toBe(2);
    expect(log.processors[0]).toMatchObject({ gainDb: 0, fadeIn: 0, fadeOut: 0 });
    expect(log.processors[1]).toMatchObject({ gainDb: -3, fadeIn: 1, totalOutFrames: 1234 });
    expect(log.live).toBe(0);
  });

  it("measures first for a fade-out, to know where the end is", async () => {
    const { result, log } = await run({ fadeOut: 2, trimStart: 1, trimEnd: 5 });
    expect(result).toMatchObject({ ok: true, gainCapped: false });
    expect(log.opened).toBe(2);
    expect(log.processors[0]).toMatchObject({ trimStart: 1, trimEnd: 5, fadeOut: 0 });
    expect(log.processors[1]).toMatchObject({ trimStart: 1, trimEnd: 5, fadeOut: 2, gainDb: 0, totalOutFrames: 1234 });
  });

  it("reports progress that only grows and ends at 1", async () => {
    for (const loudness of [null, -14]) {
      const { progress } = await run({ loudness });
      expect(progress.length).toBeGreaterThan(1);
      expect([...progress].sort((a, b) => a - b)).toEqual(progress);
      expect(progress.at(-1)).toBe(1);
      expect(progress[0]).toBeLessThan(1);
    }
  });

  it("turns a thrown code into a result and frees every stage", async () => {
    const mid = await run({}, { failAt: "read" });
    expect(mid.result).toEqual({ ok: false, code: "corrupt" });
    expect(mid.log.live).toBe(0);
    expect((await run({}, { failAt: "open" })).result).toEqual({ ok: false, code: "unknown_format" });
  });

  it("encodes Opus at 48 kHz, waiting for the browser's encoder", async () => {
    const { deps, log } = fakes();
    const sync = deps.encoder;
    deps.encoder = (...args) => {
      const stage = sync(...args) as EncoderStage;
      return { ...stage, push: async (pcm) => stage.push(pcm), finish: async () => stage.finish() };
    };
    const result = await convert(new File(["x"], "a.wav"), { ...OPTIONS, format: "opus", bitrate: 96, sampleRate: 22_050 }, deps, () => {});
    expect(result).toMatchObject({ ok: true, extension: "opus" });
    expect(result.ok && (await result.blob.text())).toBe("HEAD[1][2][9]TAIL");
    expect(log.processors[0]).toMatchObject({ sampleRate: 48_000 });
    expect(log.encoders).toEqual([["opus", 44_100, 1, 16, 96]]);
    expect(log.live).toBe(0);
  });

  it("asks for a rate MP3 can carry, and takes an encoder that answers later", async () => {
    for (const [sampleRate, wanted] of [[null, 48_000], [96_000, 48_000], [22_050, 22_050]] as const) {
      const { deps, log } = fakes();
      const sync = deps.encoder;
      deps.encoder = async (...args) => sync(...args) as EncoderStage;
      const result = await convert(new File(["x"], "a.wav"), { ...OPTIONS, format: "mp3", bitrate: 192, sampleRate }, deps, () => {});
      expect(result).toMatchObject({ ok: true, extension: "mp3" });
      expect(log.processors[0]).toMatchObject({ sampleRate: wanted });
      expect(log.live).toBe(0);
    }
  });

  it("writes the header over the bytes it replaces", async () => {
    const { deps } = fakes();
    const whole = deps.encoder;
    deps.encoder = (...args) => ({ ...(whole(...args) as EncoderStage), finish: () => [bytes("HEAD"), bytes("TAIL"), 3] });
    const result = await convert(new File(["x"], "a.wav"), OPTIONS, deps, () => {});
    expect(result.ok && (await result.blob.text())).toBe("HEAD[2][9]TAIL");
  });

  it("refuses a file over 1 GB without opening it", async () => {
    const big = { name: "big.wav", size: 1024 ** 3 + 1 } as File;
    const { result, log } = await run({}, undefined, big);
    expect(result).toEqual({ ok: false, code: "too_large" });
    expect(log.opened).toBe(0);
  });
});
