export const ERROR_CODES = ["too_large", "too_long", "unknown_format", "unsupported", "corrupt", "no_audio", "bad_options", "encode_failed", "worker_crashed"] as const;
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
}

/** Main thread -> worker. */
export type Request = { id: number; kind: "probe"; file: File };
/** Worker -> main thread. */
export type Response = { id: number; kind: "probe"; ok: true; info: Info } | { id: number; ok: false; code: ErrorCode };

/**
 * The code behind a thrown value. Anything that is not one of the converter's codes is a crash: a Rust panic
 * reaches JavaScript as a RuntimeError and leaves that wasm instance unusable.
 */
export function toCode(error: unknown): ErrorCode {
  const message = error instanceof Error ? error.message : "";
  return (ERROR_CODES as readonly string[]).includes(message) ? (message as ErrorCode) : "worker_crashed";
}
