// Decodes what the wasm cannot (Opus, HE-AAC): it hands out the packets, the browser decodes them.
import { MAX_DURATION_SEC } from "../state";
import type { SourceStage } from "./pipeline";

/** Packets the decoder may have waiting. */
const MAX_QUEUE = 8;

export interface PacketSource {
  nextPacket(): Uint8Array | undefined;
  free(): void;
}
export interface ExternalInfo {
  container: string;
  codec: string;
  sampleRate: number;
  channels: number;
  durationSec: number | null;
  /** An OpusHead, or an AudioSpecificConfig. */
  codecPrivate: ArrayLike<number> | null;
}
export interface DecoderPlatform {
  AudioDecoder: typeof AudioDecoder;
  EncodedAudioChunk: typeof EncodedAudioChunk;
}

/** TEMPORARY: says where a decode failed, for the WebKit failure CI cannot explain. */
const diag = (...parts: unknown[]) => new BroadcastChannel("diag").postMessage(parts.map(String).join(" "));

interface Decoded {
  pcm: Float32Array;
  rate: number;
  channels: number;
}

function configFor(info: ExternalInfo): AudioDecoderConfig {
  const numberOfChannels = info.channels || 2;
  // no description for Opus: whether the decoder then drops the pre-skip itself is not left to chance
  if (info.codec === "opus") return { codec: "opus", sampleRate: 48_000, numberOfChannels };
  const description = Uint8Array.from(info.codecPrivate ?? []);
  return { codec: `mp4a.40.${(description[0] ?? 0) >> 3}`, sampleRate: info.sampleRate, numberOfChannels, description };
}

/** The OpusHead's output gain (signed, in 1/256 dB) as a factor; players apply it, so we must. */
function headGain(head: ArrayLike<number>): number {
  if (head.length < 18) return 1;
  const q8 = ((head[16]! | (head[17]! << 8)) << 16) >> 16;
  return 10 ** (q8 / (20 * 256));
}

function interleave(data: AudioData): Decoded {
  const { numberOfFrames: frames, numberOfChannels: channels, sampleRate: rate } = data;
  const pcm = new Float32Array(frames * channels);
  const plane = new Float32Array(frames);
  for (let c = 0; c < channels; c++) {
    data.copyTo(plane, { planeIndex: c, format: "f32-planar" });
    for (let i = 0; i < frames; i++) pcm[i * channels + c] = plane[i]!;
  }
  data.close();
  return { pcm, rate, channels };
}

export async function externalSource(packets: PacketSource, info: ExternalInfo, platform: DecoderPlatform, position: () => number): Promise<SourceStage> {
  let decoder: AudioDecoder | undefined;
  const free = () => {
    if (decoder && decoder.state !== "closed") decoder.close();
    packets.free();
  };

  try {
    const config = configFor(info);
    const supported = await platform.AudioDecoder?.isConfigSupported(config).then(
      (s) => s.supported,
      () => false,
    );
    if (!supported) throw new Error("unsupported");

    let queued: Decoded[] = [];
    let failed = false;
    decoder = new platform.AudioDecoder({ output: (data) => void queued.push(interleave(data)), error: (e) => void (diag("error callback:", e?.name, e?.message), (failed = true)) });
    decoder.configure(config);
    const check = () => {
      if (failed) throw new Error("corrupt");
    };

    let sent = 0;
    let ended = false;
    /** The next decoded chunk, or undefined at the end. */
    const decoded = async (): Promise<Decoded | undefined> => {
      while (!queued.length && !ended) {
        check();
        if (decoder!.decodeQueueSize > MAX_QUEUE) {
          await new Promise((r) => decoder!.addEventListener("dequeue", r, { once: true }));
          continue;
        }
        // it closes before it reports
        if (decoder!.state === "closed") {
          diag("closed after packets:", sent);
          throw new Error("corrupt");
        }
        const data = packets.nextPacket();
        if (data) {
          // the timestamps only have to grow
          decoder!.decode(new platform.EncodedAudioChunk({ type: "key", timestamp: sent++ * 20_000, data: data as BufferSource }));
        } else {
          await decoder!.flush().catch((e) => void (diag("flush rejected:", e?.name, e?.message, "after packets:", sent), (failed = true)));
          ended = true;
        }
      }
      check();
      return queued.shift();
    };

    const first = await decoded();
    if (!first) throw new Error("no_audio");
    const { rate, channels } = first;
    const isOpus = info.codec === "opus";
    const head = info.codecPrivate;
    /** Frames still to drop from the start. */
    let skip = isOpus && head && head.length >= 12 ? head[10]! | (head[11]! << 8) : 0;
    // only an Ogg file says exactly where its audio ends
    let left = info.container === "ogg" && info.durationSec !== null ? Math.round(info.durationSec * rate) : Infinity;
    let frames = 0;
    let pending: Decoded | undefined = first;
    const gain = isOpus && head ? headGain(head) : 1;

    return {
      sampleRate: rate,
      channels,
      position,
      damaged: () => false,
      free,
      async nextPcm() {
        while (left > 0) {
          const chunk = pending ?? (await decoded());
          pending = undefined;
          if (!chunk) return undefined;
          if (chunk.rate !== rate || chunk.channels !== channels) throw new Error("unsupported");
          const length = chunk.pcm.length / channels;
          const from = Math.min(skip, length);
          skip -= from;
          const take = Math.min(length - from, left);
          if (!take) continue;
          left -= take;
          frames += take;
          if (frames > MAX_DURATION_SEC * rate) throw new Error("too_long");
          const out = chunk.pcm.subarray(from * channels, (from + take) * channels);
          if (gain !== 1) for (let i = 0; i < out.length; i++) out[i]! *= gain;
          return out;
        }
        return undefined;
      },
    };
  } catch (error) {
    free();
    throw error;
  }
}
