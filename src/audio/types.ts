export const ERROR_CODES = ["too_large", "too_long", "unknown_format", "unsupported", "corrupt", "no_audio", "bad_options", "encode_failed", "cancelled", "worker_crashed"] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface Info {
  container: string;
  codec: string;
  sampleRate: number;
  /** 0 when the file does not say. */
  channels: number;
  durationSec: number | null;
  /** A codec only the browser can decode. */
  external: boolean;
  /** Setup data of an external codec. */
  codecPrivate?: number[] | null;
}

export type Format = "wav" | "flac" | "opus" | "mp3";

export interface ConvertOptions {
  format: Format;
  /** WAV and FLAC only. 32 is float, WAV only. */
  bits: 16 | 24 | 32;
  /** Opus and MP3, in kbit/s. */
  bitrate: number;
  /** null keeps the source's. */
  sampleRate: number | null;
  channels: 1 | 2 | null;
  /** Seconds of the source. */
  trimStart: number;
  trimEnd: number | null;
  fadeIn: number;
  fadeOut: number;
  /** Target in LUFS, or null to leave the level alone. */
  loudness: number | null;
}

/** What the wasm `Processor` takes. */
export interface ProcessorOptions {
  trimStart: number;
  trimEnd: number | null;
  sampleRate: number | null;
  channels: number | null;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
  totalOutFrames: number | null;
}

export interface Converted {
  ok: true;
  blob: Blob;
  extension: string;
  /** The loudness target was not reached, so as not to clip. */
  gainCapped: boolean;
  /** Parts of the source could not be read and are missing from the output. */
  damaged: boolean;
}
export type Failed = { ok: false; code: ErrorCode };
export type ConvertResult = Converted | Failed;
export type ProbeResult = { ok: true; info: Info } | Failed;

/** Main thread -> worker. */
export type Request = { id: number; kind: "probe"; file: File } | { id: number; kind: "convert"; file: File; options: ConvertOptions };
/** Worker -> main thread. */
export type Response =
  | { id: number; kind: "probe"; ok: true; info: Info }
  | { id: number; kind: "progress"; fraction: number }
  | (Converted & { id: number; kind: "convert" })
  | (Failed & { id: number });

/**
 * The code behind a thrown value. Anything that is not one of the converter's codes is a crash: a Rust panic
 * reaches JavaScript as a RuntimeError and leaves that wasm instance unusable.
 */
export function toCode(error: unknown): ErrorCode {
  const message = error instanceof Error ? error.message : "";
  return (ERROR_CODES as readonly string[]).includes(message) ? (message as ErrorCode) : "worker_crashed";
}
