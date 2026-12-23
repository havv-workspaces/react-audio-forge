// The separation loop, with no browser in it: the caller reads the mix, runs the model and stores the stems.
import { planSegments, weightAt } from "./overlap";
import { HOP, PEAK_BUCKETS, SEGMENT, stemNames, type StemCount } from "./types";

export interface SeparateDeps {
  /** Interleaved stereo, frames [from, to). */
  read(from: number, to: number): Promise<Float32Array>;
  /** Planar [2][SEGMENT] in, planar [4][2][SEGMENT] out, stems in the model's order. */
  infer(mix: Float32Array): Promise<Float32Array>;
  /** The next frames of one stem, interleaved; `stem` indexes stemNames(count). */
  write(stem: number, pcm: Float32Array): void;
  onSegment(done: number, total: number): void;
}

/** The model's order. */
const DRUMS = 0;
const BASS = 1;
const OTHER = 2;
const VOCALS = 3;
const MODEL_STEMS = 4;

/** Which of the model's stems add up to each file, in the order of stemNames(count). */
const SOURCES: Record<StemCount, readonly (readonly number[])[]> = {
  2: [[VOCALS], [DRUMS, BASS, OTHER]],
  4: [[VOCALS], [DRUMS], [BASS], [OTHER]],
};

/** demucs normalises by the mean and the (n - 1) deviation of the whole track's mono mix. */
async function loudness(frames: number, read: SeparateDeps["read"]): Promise<{ mean: number; std: number }> {
  let n = 0;
  let mean = 0;
  let m2 = 0;
  for (let from = 0; from < frames; from += SEGMENT) {
    const pcm = await read(from, Math.min(frames, from + SEGMENT));
    for (let i = 0; i + 1 < pcm.length; i += 2) {
      const mono = (pcm[i]! + pcm[i + 1]!) / 2;
      const delta = mono - mean;
      mean += delta / ++n;
      m2 += delta * (mono - mean);
    }
  }
  const std = n > 1 ? Math.sqrt(m2 / (n - 1)) : 0;
  return { mean, std: std < 1e-8 ? 1 : std };
}

export async function separate(frames: number, count: StemCount, deps: SeparateDeps): Promise<{ clipped: boolean; peaks: Float32Array[] }> {
  const segments = planSegments(frames);
  const { mean, std } = await loudness(frames, deps.read);
  const sources = SOURCES[count];
  const peaks = stemNames(count).map(() => new Float32Array(PEAK_BUCKETS));
  let clipped = false;

  // One segment of running sums, from the current offset on: the whole track is never held.
  const sum = Array.from({ length: MODEL_STEMS * 2 }, () => new Float32Array(SEGMENT));
  const weight = new Float32Array(SEGMENT);

  for (const [index, { offset, length, start }] of segments.entries()) {
    const from = Math.max(0, start);
    const pcm = await deps.read(from, Math.min(frames, start + SEGMENT));
    const mix = new Float32Array(2 * SEGMENT);
    for (let i = 0; i < pcm.length / 2; i++) {
      mix[from - start + i] = (pcm[2 * i]! - mean) / std;
      mix[SEGMENT + from - start + i] = (pcm[2 * i + 1]! - mean) / std;
    }
    const stems = await deps.infer(mix);

    const trim = offset - start;
    for (let k = 0; k < length; k++) weight[k]! += weightAt(k);
    for (let c = 0; c < sum.length; c++) {
      const into = sum[c]!;
      const base = c * SEGMENT + trim;
      for (let k = 0; k < length; k++) into[k]! += weightAt(k) * stems[base + k]!;
    }

    // nothing after this segment reaches the frames before the next offset
    const done = index === segments.length - 1 ? length : HOP;
    sources.forEach((parts, s) => {
      const out = new Float32Array(2 * done);
      const peak = peaks[s]!;
      for (let k = 0; k < done; k++) {
        // a track shorter than the waveform gives each frame several points of it
        const first = Math.floor(((offset + k) * PEAK_BUCKETS) / frames);
        const next = Math.max(first + 1, Math.floor(((offset + k + 1) * PEAK_BUCKETS) / frames));
        for (let ch = 0; ch < 2; ch++) {
          let v = 0;
          for (const m of parts) v += sum[m * 2 + ch]![k]!;
          // every model stem carries the mean once, as in demucs
          out[2 * k + ch] = (v / weight[k]!) * std + parts.length * mean;
          const level = Math.abs(out[2 * k + ch]!);
          if (level > 1) clipped = true;
          for (let b = first; b < next; b++) if (level > peak[b]!) peak[b] = level;
        }
      }
      deps.write(s, out);
    });
    for (const a of [...sum, weight]) {
      a.copyWithin(0, done);
      a.fill(0, SEGMENT - done);
    }
    deps.onSegment(index + 1, segments.length);
  }
  return { clipped, peaks };
}
