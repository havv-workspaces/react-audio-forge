// MP3 output: LAME, its own wasm file (LGPL, built in the Rust repo's wasm-mp3), used through this stage only.
import type { EncoderStage } from "./pipeline";

/** The sample rates MPEG audio can carry. */
export const MP3_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000] as const;

/** The rate to write for a source at `rate`: itself if MP3 can carry it. */
export function mp3Rate(rate: number): number {
  if (rate > 48_000) return rate % 11_025 === 0 ? 44_100 : 48_000;
  return MP3_RATES.find((r) => r >= rate) ?? 48_000;
}

/** Frames given to LAME at once, and room for its worst case (1.25 bytes a frame + 7200). */
const SLICE = 8192;
const OUT_BYTES = 32 * 1024;

interface Lame {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(bytes: number): number;
  free(at: number): void;
  enc_new(rate: number, channels: number, kbps: number): number;
  enc_encode(encoder: number, pcm: number, frames: number, out: number, cap: number): number;
  enc_flush(encoder: number, out: number, cap: number): number;
  enc_tag(encoder: number, out: number, cap: number): number;
  enc_free(encoder: number): void;
}

/** What the C library asks of a system: nothing here has files, and its messages are switched off. */
function system(memory: () => WebAssembly.Memory) {
  return {
    fd_seek: () => 70,
    fd_write(_fd: number, iovs: number, count: number, written: number) {
      const view = new DataView(memory().buffer);
      let total = 0;
      for (let i = 0; i < count; i++) total += view.getUint32(iovs + i * 8 + 4, true);
      view.setUint32(written, total, true);
      return 0;
    },
    proc_exit(): never {
      throw new Error("encode_failed");
    },
    random_get(at: number, length: number) {
      crypto.getRandomValues(new Uint8Array(memory().buffer, at, length));
      return 0;
    },
  };
}

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/** A constant-bitrate MP3 of interleaved samples. Each job has its own instance: freeing it frees everything. */
export function mp3Encoder(module: WebAssembly.Module, rate: number, channels: number, kbps: number): EncoderStage {
  const instance: WebAssembly.Instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: system(() => (instance.exports as unknown as Lame).memory) });
  const lame = instance.exports as unknown as Lame;
  lame._initialize();
  const encoder = lame.enc_new(rate, channels, kbps);
  if (!encoder) throw new Error("bad_options");
  const input = lame.malloc(SLICE * channels * 4);
  const output = lame.malloc(OUT_BYTES);
  if (!input || !output) throw new Error("encode_failed");

  // a copy: the memory may move when it grows
  const take = (length: number) => {
    if (length < 0 || length > OUT_BYTES) throw new Error("encode_failed");
    return new Uint8Array(lame.memory.buffer, output, length).slice();
  };

  return {
    push(pcm) {
      const parts: Uint8Array[] = [];
      for (let from = 0; from < pcm.length; from += SLICE * channels) {
        const slice = pcm.subarray(from, from + SLICE * channels);
        new Float32Array(lame.memory.buffer, input, slice.length).set(slice);
        parts.push(take(lame.enc_encode(encoder, input, slice.length / channels, output, OUT_BYTES)));
      }
      return concat(parts);
    },
    finish() {
      const tail = take(lame.enc_flush(encoder, output, OUT_BYTES));
      // the first frame LAME wrote is a blank of the same size, kept for this one
      const tag = take(lame.enc_tag(encoder, output, OUT_BYTES));
      return [tag, tail, tag.length];
    },
    free: () => lame.enc_free(encoder),
  };
}
