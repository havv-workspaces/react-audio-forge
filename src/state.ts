import type { Converted, ConvertResult, ErrorCode, Info } from "./audio/types";

export const MAX_FILE_BYTES = 1024 ** 3;

export type Job = { state: "converting"; fraction: number } | { state: "done"; result: Converted } | { state: "error"; code: ErrorCode };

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
  | { type: "converting"; id: string }
  | { type: "progress"; id: string; fraction: number }
  | { type: "converted"; id: string; result: ConvertResult };

export function rowsReducer(rows: Row[], action: RowAction): Row[] {
  // only a row still waiting takes an answer
  const update = (id: string, change: Partial<Row>) => rows.map((r) => (r.id === id && r.status === "probing" ? { ...r, ...change } : r));
  const job = (id: string, job: Job | undefined) => rows.map((r) => (r.id === id && r.job?.state === "converting" ? { ...r, job } : r));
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
      return rows.map((r) => (r.id === action.id && r.status === "ready" ? { ...r, job: { state: "converting", fraction: 0 } } : r));
    case "progress":
      return job(action.id, { state: "converting", fraction: action.fraction });
    case "converted": {
      const { result } = action;
      if (result.ok) return job(action.id, { state: "done", result });
      return job(action.id, result.code === "cancelled" ? undefined : { state: "error", code: result.code });
    }
  }
}
