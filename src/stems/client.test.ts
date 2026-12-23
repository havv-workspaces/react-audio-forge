import { describe, expect, it, vi } from "vitest";
import type { ConvertOptions, ConvertResult, Info } from "../audio/types";
import { MAX_STEMS_SEC, StemsClient, type StemsProgress } from "./client";
import { jobDir } from "./store";
import { Dir, Locks } from "./test-fakes";
import { RATE, type SplitReply, type SplitRequest } from "./types";
import { floatHeader } from "./wav";

/** A decoded mix of `seconds`, without holding its samples. */
const mix = (seconds: number) => ({ size: 44 + Math.round(seconds * RATE) * 8, slice: (a: number, b: number) => new Blob([floatHeader(0).slice(a, b) as BlobPart]) }) as unknown as Blob;
const decoded = (seconds: number, damaged = false): ConvertResult => ({ ok: true, blob: mix(seconds), extension: "wav", gainCapped: false, damaged });

const info = (durationSec: number | null): Info => ({ container: "mp3", codec: "mp3", sampleRate: 44_100, channels: 2, durationSec, external: false });
const file = new File(["x"], "song.mp3");

class FakeWorker {
  sent: SplitRequest[] = [];
  terminated = false;
  onmessage: ((e: { data: SplitReply }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(private readonly onPost: (w: FakeWorker, m: SplitRequest) => void) {}
  postMessage(m: SplitRequest) {
    this.sent.push(m);
    this.onPost(this, m);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: SplitReply) {
    this.onmessage?.({ data });
  }
}

const done: SplitReply = { type: "done", mode: "gpu", frames: 441, clipped: false, stems: [] };

function setup(opts: { decode?: ConvertResult | "pending"; free?: number } = {}) {
  const root = new Dir();
  const locks = new Locks();
  const workers: FakeWorker[] = [];
  let endDecode: (r: ConvertResult) => void = () => undefined;
  const convert = vi.fn((_key: string, _file: File, _options: ConvertOptions, onProgress: (f: number) => void) => {
    onProgress(0.5);
    if (opts.decode === "pending") return new Promise<ConvertResult>((resolve) => (endDecode = resolve));
    return Promise.resolve(opts.decode ?? decoded(10));
  });
  const cancel = vi.fn(() => endDecode({ ok: false, code: "cancelled" }));
  const storage = { estimate: async () => ({ quota: opts.free ?? 1e12, usage: 0 }), getDirectory: async () => root } as unknown as StorageManager;
  const client = new StemsClient({
    pool: { convert, cancel },
    makeWorker: () => {
      // the real worker creates the job's folder before anything else
      const worker = new FakeWorker((_, m) => void jobDir(root as unknown as FileSystemDirectoryHandle, m.id, true));
      workers.push(worker);
      return worker as unknown as Worker;
    },
    storage,
    locks: locks as unknown as LockManager,
    allowCpu: true,
  });
  const progress: StemsProgress[] = [];
  const split = (durationSec: number | null = 10) => client.split(file, info(durationSec), { count: 4, prefer: "auto" }, (p) => void progress.push(p));
  const folders = async () => [...((await root.getDirectoryHandle("stems", { create: true })).entries.keys())];
  /** The worker of the running split, once it has its job. */
  const worker = () => vi.waitFor(() => (expect(workers.at(-1)?.sent).toHaveLength(1), workers.at(-1)!));
  return { client, convert, cancel, workers, progress, split, folders, worker, locks };
}

describe("StemsClient", () => {
  it("decodes to the model's format and hands the mix to a worker", async () => {
    const s = setup();
    const result = s.split();
    const worker = await s.worker();
    expect(s.convert.mock.calls[0]![2]).toMatchObject({ format: "wav", bits: 32, sampleRate: 44_100, channels: 2, trimStart: 0, trimEnd: MAX_STEMS_SEC + 1, loudness: null });
    expect(worker.sent[0]).toMatchObject({ type: "split", count: 4, prefer: "auto", allowCpu: true });
    worker.reply({ type: "progress", progress: { phase: "starting" } });
    worker.reply(done);
    await expect(result).resolves.toEqual({ ok: true, id: worker.sent[0]!.id, frames: 441, mode: "gpu", clipped: false, damaged: false, stems: [] });
    expect(s.progress).toEqual([{ phase: "decoding", fraction: 0.5 }, { phase: "starting" }]);
    expect(worker.terminated).toBe(true);
  });

  it("keeps the files and the lock of a finished job until it is released", async () => {
    const s = setup();
    const result = s.split();
    (await s.worker()).reply(done);
    const split = await result;
    const id = split.ok ? split.id : "";
    expect(await s.folders()).toEqual([id]);
    expect(s.locks.held.size).toBe(1);
    await s.client.release(id);
    expect(await s.folders()).toEqual([]);
    await vi.waitFor(() => expect(s.locks.held.size).toBe(0));
  });

  it("a new split lets go of the files of the finished one before it", async () => {
    const s = setup();
    const first = s.split();
    (await s.worker()).reply(done);
    const old = await first;
    const second = s.split();
    await vi.waitFor(() => expect(s.workers).toHaveLength(2));
    const worker = await s.worker();
    await vi.waitFor(async () => expect(await s.folders()).toEqual([worker.sent[0]!.id]));
    expect(s.locks.held.size).toBe(1);
    expect(old.ok && old.id).not.toBe(worker.sent[0]!.id);
    worker.reply(done);
    await second;
  });

  it("cancel while the old files are being deleted starts nothing", async () => {
    const s = setup();
    const first = s.split();
    (await s.worker()).reply(done);
    await first;
    const second = s.split();
    s.client.cancel();
    await expect(second).resolves.toEqual({ ok: false, code: "cancelled" });
    expect(s.workers).toHaveLength(1);
    expect(s.convert).toHaveBeenCalledTimes(1);
  });

  it("refuses a track known to be longer than 20 minutes before decoding", async () => {
    const s = setup();
    await expect(s.split(1201)).resolves.toEqual({ ok: false, code: "too_long" });
    expect(s.convert).not.toHaveBeenCalled();
  });

  it("stops decoding an unknown length just past the limit", async () => {
    const s = setup({ decode: decoded(1201) });
    await expect(s.split(null)).resolves.toEqual({ ok: false, code: "too_long" });
    expect(s.convert.mock.calls[0]![2].trimEnd).toBe(1201);
    expect(s.workers).toHaveLength(0);
  });

  it("says there is no audio when the decoder gets nothing out of the file", async () => {
    const s = setup({ decode: decoded(0) });
    await expect(s.split()).resolves.toEqual({ ok: false, code: "no_audio" });
    expect(s.workers).toHaveLength(0);
  });

  it("refuses when the disk has no room", async () => {
    const s = setup({ free: 1000 });
    await expect(s.split()).resolves.toEqual({ ok: false, code: "no_space" });
    expect(s.workers).toHaveLength(0);
    await vi.waitFor(() => expect(s.locks.held.size).toBe(0));
  });

  it("cancel while decoding ends the pool job", async () => {
    const s = setup({ decode: "pending" });
    const result = s.split();
    await vi.waitFor(() => expect(s.convert).toHaveBeenCalled());
    s.client.cancel();
    await expect(result).resolves.toEqual({ ok: false, code: "cancelled" });
    expect(s.cancel).toHaveBeenCalledWith("stems");
    expect(s.workers).toHaveLength(0);
  });

  it("cancel while splitting ends the worker and deletes the files", async () => {
    const s = setup();
    const result = s.split();
    const worker = await s.worker();
    expect(await s.folders()).toHaveLength(1);
    s.client.cancel();
    await expect(result).resolves.toEqual({ ok: false, code: "cancelled" });
    expect(worker.terminated).toBe(true);
    expect(await s.folders()).toEqual([]);
    await vi.waitFor(() => expect(s.locks.held.size).toBe(0));
  });

  it("a late message of a cancelled job changes nothing, and the next split works", async () => {
    const s = setup();
    const first = s.split();
    const old = await s.worker();
    s.client.cancel();
    await first;
    const second = s.split();
    await vi.waitFor(() => expect(s.workers).toHaveLength(2));
    const next = await s.worker();
    s.progress.length = 0;
    old.reply({ type: "progress", progress: { phase: "starting" } });
    old.reply({ type: "failed", code: "stems_failed" });
    expect(s.progress).toEqual([]);
    next.reply(done);
    await expect(second).resolves.toMatchObject({ ok: true, id: next.sent[0]!.id });
  });

  it("a new split ends the one that was running", async () => {
    const s = setup();
    const first = s.split();
    await s.worker();
    const second = s.split();
    await expect(first).resolves.toEqual({ ok: false, code: "cancelled" });
    await vi.waitFor(() => expect(s.workers).toHaveLength(2));
    (await s.worker()).reply(done);
    await expect(second).resolves.toMatchObject({ ok: true });
  });

  it("passes a decoding error on with its own code", async () => {
    const s = setup({ decode: { ok: false, code: "corrupt" } });
    await expect(s.split()).resolves.toEqual({ ok: false, code: "corrupt" });
  });

  it("carries damaged from the decoder", async () => {
    const s = setup({ decode: decoded(10, true) });
    const result = s.split();
    (await s.worker()).reply(done);
    await expect(result).resolves.toMatchObject({ damaged: true });
  });

  it.each([
    ["the worker's code", (w: FakeWorker) => w.reply({ type: "failed", code: "needs_gpu" }), "needs_gpu"],
    ["a worker that dies", (w: FakeWorker) => w.onerror!(), "stems_failed"],
  ])("fails with %s and cleans up", async (_, end, code) => {
    const s = setup();
    const result = s.split();
    end(await s.worker());
    await expect(result).resolves.toEqual({ ok: false, code });
    expect(await s.folders()).toEqual([]);
    await vi.waitFor(() => expect(s.locks.held.size).toBe(0));
  });
});
