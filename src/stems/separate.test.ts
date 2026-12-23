import { describe, expect, it } from "vitest";
import { weightAt } from "./overlap";
import { separate, type SeparateDeps } from "./separate";
import { HOP, PEAK_BUCKETS, SEGMENT, stemNames, type StemCount } from "./types";

/** The fake model: stem k (drums, bass, other, vocals) is the mix times GAIN[k]. */
const GAIN = [0.1, 0.2, 0.3, 0.4];
const fakeModel = (scale = 1) => async (mix: Float32Array) => {
  const out = new Float32Array(4 * 2 * SEGMENT);
  for (let k = 0; k < 4; k++) for (let i = 0; i < 2 * SEGMENT; i++) out[k * 2 * SEGMENT + i] = mix[i]! * GAIN[k]! * scale;
  return out;
};

/** Seeded noise with a DC offset, interleaved stereo. */
function noise(frames: number): Float32Array {
  let seed = 7;
  return Float32Array.from({ length: frames * 2 }, () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return (seed / 2_147_483_647) * 0.6 - 0.2;
  });
}

function meanOf(source: Float32Array): number {
  let sum = 0;
  for (const v of source) sum += v;
  return source.length ? sum / source.length : 0;
}

async function run(source: Float32Array, count: StemCount, extra: Partial<SeparateDeps> = {}) {
  const frames = source.length / 2;
  const chunks: Float32Array[][] = stemNames(count).map(() => []);
  const mixes: Float32Array[] = [];
  const infer = extra.infer ?? fakeModel();
  const result = await separate(frames, count, {
    read: async (from, to) => source.slice(from * 2, to * 2),
    write: (stem, pcm) => void chunks[stem]!.push(pcm),
    onSegment: () => undefined,
    ...extra,
    infer: (mix) => (mixes.push(mix.slice()), infer(mix)),
  });
  const stems = chunks.map((list) => {
    const out = new Float32Array(list.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of list) (out.set(c, at), (at += c.length));
    return out;
  });
  return { ...result, stems, mixes };
}

/** Largest distance between `out` and gain * (x - mean) + offset. */
function worst(out: Float32Array, source: Float32Array, gain: number, mean: number, offset: number): number {
  let max = 0;
  for (let i = 0; i < source.length; i++) max = Math.max(max, Math.abs(out[i]! - (gain * (source[i]! - mean) + offset)));
  return max;
}

describe("separate", () => {
  it.each([1, 1000, SEGMENT, HOP + 1, 2 * HOP + 12_345])("adds up to the source, %i frames", async (frames) => {
    const source = noise(frames);
    const mean = meanOf(source);
    const { stems, clipped } = await run(source, 4);
    const gains = [0.4, 0.1, 0.2, 0.3]; // vocals, drums, bass, other
    stems.forEach((out, k) => {
      expect(out.length).toBe(frames * 2);
      expect(worst(out, source, gains[k]!, mean, mean)).toBeLessThan(1e-5);
    });
    expect(clipped).toBe(false);
  });

  it("gives two stems as vocals and the sum of the rest", async () => {
    const source = noise(HOP + 5000);
    const mean = meanOf(source);
    const { stems } = await run(source, 2);
    expect(stems).toHaveLength(2);
    expect(worst(stems[0]!, source, 0.4, mean, mean)).toBeLessThan(1e-5);
    expect(worst(stems[1]!, source, 0.6, mean, 3 * mean)).toBeLessThan(1e-5);
  });

  it("fills a short last segment with the audio before it", async () => {
    const source = noise(HOP + 1000);
    const { mixes } = await run(source, 2);
    expect(mixes).toHaveLength(2);
    const second = mixes[1]!;
    // normalised the way demucs does it: the whole track's mean and std of (L + R) / 2
    const mono = Array.from({ length: HOP + 1000 }, (_, i) => (source[2 * i]! + source[2 * i + 1]!) / 2);
    const mean = mono.reduce((a, b) => a + b, 0) / mono.length;
    const std = Math.sqrt(mono.reduce((a, b) => a + (b - mean) ** 2, 0) / (mono.length - 1));
    for (const i of [0, 1234, HOP + 1000 - 86_495 - 1]) {
      expect(second[i]).toBeCloseTo((source[2 * (86_495 + i)]! - mean) / std, 4);
      expect(second[SEGMENT + i]).toBeCloseTo((source[2 * (86_495 + i) + 1]! - mean) / std, 4);
    }
    // past the end of the track there is nothing to fill with
    expect(second[HOP + 1000 - 86_495]).toBe(0);
    expect(second[SEGMENT - 1]).toBe(0);
  });

  it("blends overlapping segments by demucs' weights, and trims the padding of the short one", async () => {
    // a model whose answer depends on the call and on the place in its window, over silence (mean 0, std 1)
    const frames = HOP + 100_000;
    let call = 0;
    const infer = async () => {
      const second = call++;
      return Float32Array.from({ length: 4 * 2 * SEGMENT }, (_, i) => (second ? (i % SEGMENT) / SEGMENT : 0));
    };
    const { stems } = await run(new Float32Array(2 * frames), 4, { infer });
    const trim = Math.floor((SEGMENT - 100_000) / 2);
    for (const k of [0, 1000, SEGMENT - HOP - 1, SEGMENT - HOP, 99_999]) {
      const value = (trim + k) / SEGMENT;
      const before = HOP + k < SEGMENT ? weightAt(HOP + k) : 0;
      expect(stems[0]![2 * (HOP + k)]).toBeCloseTo((weightAt(k) * value) / (before + weightAt(k)), 6);
    }
  });

  it("keeps silence silent and finite", async () => {
    const { stems, clipped, peaks } = await run(new Float32Array(2 * 5000), 4);
    for (const out of stems) expect(out.every((v) => v === 0)).toBe(true);
    for (const p of peaks) expect(p.every((v) => v === 0)).toBe(true);
    expect(clipped).toBe(false);
  });

  it("says when a stem goes over full scale", async () => {
    const source = noise(5000).map((v) => v * 2);
    const mean = meanOf(source);
    const { stems, clipped } = await run(source, 2, { infer: fakeModel(5) });
    expect(clipped).toBe(true);
    // the samples are written as they are: it is the export that limits them
    expect(worst(stems[1]!, source, 3, mean, 3 * mean)).toBeLessThan(1e-4);
    expect(stems[1]!.some((v) => Math.abs(v) > 1)).toBe(true);
  });

  it("writes as it goes", async () => {
    const written: number[] = [0, 0];
    const seen: [number, number, number[]][] = [];
    await run(noise(2 * HOP + 100), 2, {
      write: (stem, pcm) => void (written[stem]! += pcm.length / 2),
      onSegment: (done, total) => void seen.push([done, total, [...written]]),
    });
    expect(seen).toEqual([
      [1, 3, [HOP, HOP]],
      [2, 3, [2 * HOP, 2 * HOP]],
      [3, 3, [2 * HOP + 100, 2 * HOP + 100]],
    ]);
  });

  it("leaves no hole in the peaks of a track shorter than the waveform", async () => {
    const { peaks } = await run(new Float32Array(2 * 100).fill(0.5).map((v, i) => (i % 4 < 2 ? v : -v)), 2);
    expect(peaks[0]!.every((v) => v > 0)).toBe(true);
  });

  it("puts the loudest sample of each bucket in the peaks", async () => {
    const source = noise(10_000);
    const { stems, peaks } = await run(source, 2);
    expect(peaks).toHaveLength(2);
    for (let s = 0; s < 2; s++) {
      expect(peaks[s]).toHaveLength(PEAK_BUCKETS);
      for (const b of [0, 500, 999]) {
        const slice = stems[s]!.subarray(b * 10 * 2, (b + 1) * 10 * 2);
        expect(peaks[s]![b]).toBe(Math.max(...slice.map(Math.abs)));
      }
    }
  });
});
