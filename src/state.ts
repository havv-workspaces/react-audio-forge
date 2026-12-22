import type { ErrorCode, Info } from "./audio/types";

export const MAX_FILE_BYTES = 1024 ** 3;

export interface Row {
  id: string;
  file: File;
  status: "probing" | "ready" | "error";
  info?: Info;
  code?: ErrorCode;
}

export type RowAction =
  | { type: "add"; rows: readonly { id: string; file: File }[] }
  | { type: "probed"; id: string; info: Info }
  | { type: "failed"; id: string; code: ErrorCode }
  | { type: "remove"; id: string };

export function rowsReducer(rows: Row[], action: RowAction): Row[] {
  // only a row still waiting takes an answer
  const update = (id: string, change: Partial<Row>) => rows.map((r) => (r.id === id && r.status === "probing" ? { ...r, ...change } : r));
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
  }
}
