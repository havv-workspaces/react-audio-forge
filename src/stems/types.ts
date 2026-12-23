// Constants and types shared by the stem separation modules.

/** The model pinned in models.lock; `bytes` is what the first split downloads. */
export const MODEL = { id: "htdemucs", bytes: 160_042_068 } as const;

/** The model works on 44.1 kHz stereo, 7.8 s at a time, and demucs advances three quarters of a segment. */
export const RATE = 44_100;
export const SEGMENT = 343_980;
export const HOP = 257_985;
/** Points of the waveform drawn for each stem. */
export const PEAK_BUCKETS = 1000;

export type StemCount = 2 | 4;
export type StemName = "vocals" | "instrumental" | "drums" | "bass" | "other";

export const stemNames = (count: StemCount): StemName[] => (count === 2 ? ["vocals", "instrumental"] : ["vocals", "drums", "bass", "other"]);

export const STEMS_ERRORS = ["too_long", "no_space", "no_storage", "needs_gpu", "model_unavailable", "model_corrupt", "ai_assets_missing", "stems_failed", "cancelled"] as const;
export type StemsError = (typeof STEMS_ERRORS)[number];

export type Mode = "gpu" | "cpu";

/** stems.worker -> infer.worker. */
export type InferRequest = { type: "start"; mode: Mode } | { type: "infer"; id: number; mix: Float32Array };
/** infer.worker -> stems.worker. Only fixed codes leave the worker. */
export type InferReply =
  | { type: "model"; loaded: number; total: number; cached: boolean }
  | { type: "waiting" }
  | { type: "starting" }
  | { type: "ready" }
  | { type: "stems"; id: number; data: Float32Array }
  | { type: "failed"; code: StemsError | "no_gpu" };

export type StemsProgress =
  | { phase: "decoding"; fraction: number }
  | { phase: "model"; loaded: number; total: number; cached: boolean }
  | { phase: "waiting" }
  | { phase: "starting" }
  | { phase: "running"; done: number; total: number; mode: Mode; fellBack: boolean; etaSec: number | null };

export interface StemFile {
  name: StemName;
  file: File;
  peaks: Float32Array;
}

/** Page -> stems.worker. `id` names the job's folder; `mix` is the decoded track as floatHeader describes it. */
export interface SplitRequest {
  type: "split";
  id: string;
  mix: Blob;
  count: StemCount;
  prefer: "auto" | "cpu";
  allowCpu: boolean;
}
/** stems.worker -> page. */
export type SplitReply =
  | { type: "progress"; progress: StemsProgress }
  | { type: "done"; mode: Mode; frames: number; clipped: boolean; stems: StemFile[] }
  | { type: "failed"; code: StemsError };
