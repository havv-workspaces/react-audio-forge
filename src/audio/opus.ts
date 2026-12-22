// Opus output: the browser encodes, the wasm muxer wraps the packets in Ogg.
import type { EncoderStage } from "./pipeline";

const RATE = 48_000;
const PACKET = 960;
/** libopus's usual look-ahead, for encoders that do not say theirs. */
const DEFAULT_PRE_SKIP = 312;
/** Frames given to the encoder at once, and how many may wait in its queue. */
const SLICE = 4800;
const MAX_QUEUE = 8;

export interface Muxer {
  push(packet: Uint8Array, frames: number): Uint8Array;
  finish(inputFrames: number): Uint8Array;
  free(): void;
}
export interface OpusPlatform {
  AudioEncoder: typeof AudioEncoder;
  AudioData: typeof AudioData;
  muxer(channels: number, preSkip: number): Muxer;
}

export async function opusSupported(Encoder: typeof AudioEncoder | undefined = globalThis.AudioEncoder): Promise<boolean> {
  if (!Encoder) return false;
  try {
    return (await Encoder.isConfigSupported({ codec: "opus", sampleRate: RATE, numberOfChannels: 2, bitrate: 128_000 })).supported === true;
  } catch {
    return false;
  }
}

/** The pre-skip written in the encoder's OpusHead, if it gave one. */
function preSkipOf(meta: EncodedAudioChunkMetadata | undefined): number | null {
  const d = meta?.decoderConfig?.description;
  if (!d) return null;
  const view = ArrayBuffer.isView(d) ? new DataView(d.buffer, d.byteOffset, d.byteLength) : new DataView(d);
  return view.byteLength >= 12 ? view.getUint16(10, true) : null;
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

/** Takes 48 kHz interleaved samples. */
export function opusEncoder(channels: number, kbps: number, platform: OpusPlatform): EncoderStage {
  let muxer: Muxer | undefined;
  let preSkip = DEFAULT_PRE_SKIP;
  let pages: Uint8Array[] = [];
  let failed = false;
  let given = 0;

  const encoder = new platform.AudioEncoder({
    output(chunk, meta) {
      try {
        if (!muxer) {
          preSkip = preSkipOf(meta) ?? DEFAULT_PRE_SKIP;
          muxer = platform.muxer(channels, preSkip);
        }
        const packet = new Uint8Array(chunk.byteLength);
        chunk.copyTo(packet);
        pages.push(muxer.push(packet, chunk.duration ? Math.round((chunk.duration * RATE) / 1e6) : PACKET));
      } catch {
        failed = true;
      }
    },
    error: () => void (failed = true),
  });
  encoder.configure({ codec: "opus", sampleRate: RATE, numberOfChannels: channels, bitrate: kbps * 1000 });

  const check = () => {
    if (failed) throw new Error("encode_failed");
  };
  const drain = () => concat(pages.splice(0));

  const dequeued = () => new Promise((r) => encoder.addEventListener("dequeue", r, { once: true }));

  async function feed(pcm: Float32Array): Promise<void> {
    for (let from = 0; from < pcm.length; from += SLICE * channels) {
      // an encoder that errors closes itself and stops draining its queue
      while (!failed && encoder.encodeQueueSize > MAX_QUEUE) await dequeued();
      // it closes before it reports: a closed encoder has failed already
      if (encoder.state === "closed") failed = true;
      check();
      const data = pcm.slice(from, from + SLICE * channels);
      const frames = data.length / channels;
      const audio = new platform.AudioData({ format: "f32", sampleRate: RATE, numberOfChannels: channels, numberOfFrames: frames, timestamp: Math.round((given / RATE) * 1e6), data });
      encoder.encode(audio);
      audio.close();
      given += frames;
    }
  }

  return {
    async push(pcm) {
      await feed(pcm);
      return drain();
    },
    async finish() {
      const input = given;
      // the first packet names the encoder's pre-skip
      while (!muxer && !failed && encoder.encodeQueueSize > 0) await dequeued();
      // silence for the decoder's look-ahead, or the last samples would never come out
      await feed(new Float32Array(preSkip * channels));
      try {
        await encoder.flush();
      } catch {
        failed = true;
      }
      check();
      if (!muxer) throw new Error("encode_failed");
      pages.push(muxer.finish(input));
      return [new Uint8Array(), drain()];
    },
    free() {
      if (encoder.state !== "closed") encoder.close();
      muxer?.free();
    },
  };
}
