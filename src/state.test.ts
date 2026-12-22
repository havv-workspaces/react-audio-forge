import { describe, expect, it } from "vitest";
import type { Info } from "./audio/types";
import { MAX_FILE_BYTES, rowsReducer, type Row } from "./state";

const INFO: Info = { container: "wav", codec: "pcm", sampleRate: 44100, channels: 2, durationSec: 1, external: false };
const sized = (name: string, size: number) => ({ name, size }) as File;
const add = (size = 10): Row[] => rowsReducer([], { type: "add", rows: [{ id: "a", file: sized("a", size) }] });

describe("rowsReducer", () => {
  it("adds a file as probing", () => {
    expect(add()[0]).toMatchObject({ id: "a", status: "probing" });
  });
  it("refuses a file over 1 GB without reading it", () => {
    expect(add(MAX_FILE_BYTES)[0]!.status).toBe("probing");
    expect(add(MAX_FILE_BYTES + 1)[0]).toMatchObject({ status: "error", code: "too_large" });
  });
  it("records the probe result or the failure", () => {
    expect(rowsReducer(add(), { type: "probed", id: "a", info: INFO })[0]).toMatchObject({ status: "ready", info: INFO });
    expect(rowsReducer(add(), { type: "failed", id: "a", code: "corrupt" })[0]).toMatchObject({ status: "error", code: "corrupt" });
  });
  it("keeps a refusal when an answer arrives anyway", () => {
    const refused = add(MAX_FILE_BYTES + 1);
    expect(rowsReducer(refused, { type: "probed", id: "a", info: INFO })[0]!.status).toBe("error");
  });
  it("removes, and ignores a late answer for a removed row", () => {
    const gone = rowsReducer(add(), { type: "remove", id: "a" });
    expect(gone).toEqual([]);
    expect(rowsReducer(gone, { type: "probed", id: "a", info: INFO })).toEqual([]);
  });
});
