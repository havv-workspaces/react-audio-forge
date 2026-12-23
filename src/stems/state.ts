// The Split stems tab: one track at a time. Every answer names its file, so one that belongs to a track that was
// replaced changes nothing. The files of a result that leaves the state (another file, clear) are the caller's to
// delete with StemsClient.release; a new split releases the one before it itself. Start a split only from a state
// that takes `start`.
import type { ErrorCode, Info } from "../audio/types";
import type { Split, SplitResult, StemsProgress } from "./client";
import type { StemCount, StemsError } from "./types.ts";

export type StemsState =
  | { step: "empty"; error?: ErrorCode }
  | { step: "probing"; file: File }
  | { step: "ready"; file: File; info: Info; error?: StemsError | ErrorCode }
  | { step: "splitting"; file: File; info: Info; count: StemCount; progress: StemsProgress }
  | { step: "done"; file: File; info: Info; count: StemCount; result: Split };

export type StemsAction =
  | { type: "file"; file: File }
  | { type: "probed"; file: File; info: Info }
  | { type: "failed"; file: File; code: ErrorCode }
  | { type: "start"; file: File; count: StemCount }
  | { type: "progress"; file: File; progress: StemsProgress }
  | { type: "finished"; file: File; result: SplitResult }
  | { type: "clear" };

export function stemsReducer(state: StemsState, action: StemsAction): StemsState {
  if (action.type === "clear") return { step: "empty" };
  if (action.type === "file") return { step: "probing", file: action.file };
  if (state.step === "empty" || state.file !== action.file) return state;
  const { file } = state;
  switch (action.type) {
    case "probed":
      return state.step === "probing" ? { step: "ready", file, info: action.info } : state;
    case "failed":
      return state.step === "probing" ? { step: "empty", error: action.code } : state;
    case "start":
      return state.step === "ready" || state.step === "done" ? { step: "splitting", file, info: state.info, count: action.count, progress: { phase: "decoding", fraction: 0 } } : state;
    case "progress":
      return state.step === "splitting" ? { ...state, progress: action.progress } : state;
    case "finished": {
      if (state.step !== "splitting") return state;
      const { info, count } = state;
      const { result } = action;
      if (result.ok) return { step: "done", file, info, count, result };
      return result.code === "cancelled" ? { step: "ready", file, info } : { step: "ready", file, info, error: result.code };
    }
  }
}
