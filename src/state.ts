import type { Converted, ConvertResult, ErrorCode, Info } from "./audio/types";
import { outputName } from "./lib/names.ts";

export const MAX_FILE_BYTES = 1024 ** 3;
/** As in the Rust core: 3 hours. */
export const MAX_DURATION_SEC = 10_800;

/** `settings` names the options a job was started with: a result stands until they change. */
export type Job = { state: "converting"; fraction: number; settings: string } | { state: "done"; result: Converted; settings: string; name: string } | { state: "error"; code: ErrorCode };

export interface Row {
  id: string;
  file: File;
  status: "probing" | "ready" | "error";
  info?: Info;
  code?: ErrorCode;
  /** The latest conversion of a ready row. */
  job?: Job;
}

export type RowAction =
  | { type: "add"; rows: readonly { id: string; file: File }[] }
  | { type: "probed"; id: string; info: Info }
  | { type: "failed"; id: string; code: ErrorCode }
  | { type: "remove"; id: string }
  | { type: "converting"; id: string; settings: string }
  | { type: "progress"; id: string; fraction: number }
  | { type: "converted"; id: string; result: ConvertResult };

export function rowsReducer(rows: Row[], action: RowAction): Row[] {
  // only a row still waiting takes an answer
  const update = (id: string, change: Partial<Row>) => rows.map((r) => (r.id === id && r.status === "probing" ? { ...r, ...change } : r));
  // only a row still converting takes news of its job
  const job = (id: string, next: (settings: string) => Job | undefined) => rows.map((r) => (r.id === id && r.job?.state === "converting" ? { ...r, job: next(r.job.settings) } : r));
  switch (action.type) {
    case "add":
      return [
        ...rows,
        ...action.rows.map(({ id, file }): Row => (file.size > MAX_FILE_BYTES ? { id, file, status: "error", code: "too_large" } : { id, file, status: "probing" })),
      ];
    case "probed":
      return update(action.id, { status: "ready", info: action.info });
    case "failed":
      return update(action.id, { status: "error", code: action.code });
    case "remove":
      return rows.filter((r) => r.id !== action.id);
    case "converting":
      return rows.map((r) => (r.id === action.id && r.status === "ready" ? { ...r, job: { state: "converting", fraction: 0, settings: action.settings } } : r));
    case "progress":
      return job(action.id, (settings) => ({ state: "converting", fraction: action.fraction, settings }));
    case "converted": {
      const { result } = action;
      if (result.ok) {
        const row = rows.find((r) => r.id === action.id);
        if (!row) return rows;
        // claimed once, so a name already downloaded never changes
        const taken = new Set(rows.flatMap((r) => (r.job?.state === "done" ? [r.job.name.toLowerCase()] : [])));
        const name = outputName(row.file.name, result.extension, taken);
        return job(action.id, (settings) => ({ state: "done", result, settings, name }));
      }
      return job(action.id, () => (result.code === "cancelled" ? undefined : { state: "error", code: result.code }));
    }
  }
}
