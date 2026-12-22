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

describe("rowsReducer: conversion", () => {
  const ready = () => rowsReducer(add(), { type: "probed", id: "a", info: INFO });
  const converting = () => rowsReducer(ready(), { type: "converting", id: "a", settings: "s" });
  const done = { ok: true, blob: new Blob(), extension: "flac", gainCapped: false, damaged: false } as const;

  it("goes from converting through progress to done", () => {
    expect(converting()[0]!.job).toEqual({ state: "converting", fraction: 0, settings: "s" });
    expect(rowsReducer(converting(), { type: "progress", id: "a", fraction: 0.4 })[0]!.job).toEqual({ state: "converting", fraction: 0.4, settings: "s" });
    expect(rowsReducer(converting(), { type: "converted", id: "a", result: done })[0]!.job).toEqual({ state: "done", result: done, settings: "s", name: "a.flac" });
  });
  it("records a failure, and drops the job on cancel", () => {
    expect(rowsReducer(converting(), { type: "converted", id: "a", result: { ok: false, code: "corrupt" } })[0]!.job).toEqual({ state: "error", code: "corrupt" });
    expect(rowsReducer(converting(), { type: "converted", id: "a", result: { ok: false, code: "cancelled" } })[0]!.job).toBeUndefined();
  });
  it("converts only a ready row, and takes answers only while converting", () => {
    expect(rowsReducer(add(), { type: "converting", id: "a", settings: "s" })[0]!.job).toBeUndefined();
    expect(rowsReducer(ready(), { type: "progress", id: "a", fraction: 0.4 })[0]!.job).toBeUndefined();
    expect(rowsReducer(ready(), { type: "converted", id: "a", result: done })[0]!.job).toBeUndefined();
  });
});

describe("rowsReducer: download names", () => {
  const done = { ok: true, blob: new Blob(), extension: "flac", gainCapped: false, damaged: false } as const;
  const two = () => {
    let rows = rowsReducer([], { type: "add", rows: [{ id: "a", file: sized("name.wav", 1) }, { id: "b", file: sized("name.mp3", 1) }] });
    for (const id of ["a", "b"]) rows = rowsReducer(rowsReducer(rows, { type: "probed", id, info: INFO }), { type: "converting", id, settings: "s" });
    return rows;
  };
  const names = (rows: Row[]) => rows.map((r) => (r.job?.state === "done" ? r.job.name : null));

  it("gives a name once, when the file finishes, and never changes it", () => {
    let rows = rowsReducer(two(), { type: "converted", id: "b", result: done });
    expect(names(rows)).toEqual([null, "name.flac"]);
    rows = rowsReducer(rows, { type: "converted", id: "a", result: done });
    expect(names(rows)).toEqual(["name (2).flac", "name.flac"]);
    expect(names(rowsReducer(rows, { type: "remove", id: "b" }))).toEqual(["name (2).flac"]);
  });
});

describe("rowsReducer: converting again", () => {
  const first = { ok: true, blob: new Blob(), extension: "flac", gainCapped: false, damaged: false } as const;
  const again = () => {
    let rows = rowsReducer(add(), { type: "probed", id: "a", info: INFO });
    rows = rowsReducer(rows, { type: "converting", id: "a", settings: "s" });
    rows = rowsReducer(rows, { type: "converted", id: "a", result: first });
    return rowsReducer(rows, { type: "converting", id: "a", settings: "t" });
  };
  const kept = { state: "done", result: first, settings: "s", name: "a.flac" };
  const fail = (rows: Row[], code: "cancelled" | "bad_options") => rowsReducer(rows, { type: "converted", id: "a", result: { ok: false, code } });

  it("brings the earlier result back on cancel", () => {
    const rows = rowsReducer(again(), { type: "progress", id: "a", fraction: 0.5 });
    expect(fail(rows, "cancelled")[0]!.job).toEqual(kept);
  });
  it("keeps the earlier result next to a failure, and through another attempt", () => {
    const failed = fail(again(), "bad_options");
    expect(failed[0]!.job).toEqual({ state: "error", code: "bad_options", kept });
    const retried = rowsReducer(failed, { type: "converting", id: "a", settings: "u" });
    expect(fail(retried, "cancelled")[0]!.job).toEqual(kept);
  });
  it("replaces it with the new result, under the same name", () => {
    const rows = rowsReducer(again(), { type: "converted", id: "a", result: first });
    expect(rows[0]!.job).toEqual({ ...kept, settings: "t" });
  });
});
