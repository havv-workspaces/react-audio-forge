import { describe, expect, it } from "vitest";
import { AudioPool } from "./pool";
import { toCode, type ConvertOptions, type Info, type Request } from "./types";

class FakeWorker extends EventTarget {
  sent: Request[] = [];
  terminated = false;
  postMessage(m: Request) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: unknown) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
}

const INFO: Info = { container: "wav", codec: "pcm", sampleRate: 44100, channels: 2, durationSec: 1, external: false };
const file = (name = "a.wav") => new File(["x"], name);

function make(size = 1) {
  const workers: FakeWorker[] = [];
  const pool = new AudioPool(size, () => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  return { pool, workers, answer: (w: FakeWorker) => w.reply({ id: w.sent.at(-1)!.id, kind: "probe", ok: true, info: INFO }) };
}

describe("AudioPool", () => {
  it("resolves each job by id and queues beyond its size", async () => {
    const { pool, workers, answer } = make(2);
    const jobs = [pool.probe(file("1")), pool.probe(file("2")), pool.probe(file("3"))];
    expect(workers.map((w) => w.sent.length)).toEqual([1, 1]);
    answer(workers[1]!);
    expect(workers[1]!.sent.at(-1)!.file.name).toBe("3");
    answer(workers[0]!);
    answer(workers[1]!);
    expect((await Promise.all(jobs)).map((r) => r.ok)).toEqual([true, true, true]);
  });

  it("ignores a reply for another job", async () => {
    const { pool, workers, answer } = make();
    const job = pool.probe(file());
    workers[0]!.reply({ id: 999, kind: "probe", ok: false, code: "corrupt" });
    answer(workers[0]!);
    expect((await job).ok).toBe(true);
  });

  it("replaces a worker that errors, and the queue carries on", async () => {
    const { pool, workers, answer } = make();
    const first = pool.probe(file("1"));
    const second = pool.probe(file("2"));
    workers[0]!.dispatchEvent(new Event("error"));
    expect(await first).toMatchObject({ ok: false, code: "worker_crashed" });
    expect(workers[0]!.terminated).toBe(true);
    answer(workers[1]!);
    expect((await second).ok).toBe(true);
  });

  it("replaces a worker that reports a crash (a panic leaves wasm unusable)", async () => {
    const { pool, workers, answer } = make();
    const first = pool.probe(file("1"));
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, ok: false, code: "worker_crashed" });
    await first;
    expect(workers[0]!.terminated).toBe(true);
    const second = pool.probe(file("2"));
    answer(workers[1]!);
    expect((await second).ok).toBe(true);
  });

  it("does not respawn by itself when an idle worker dies", async () => {
    const { pool, workers, answer } = make();
    const first = pool.probe(file());
    answer(workers[0]!);
    await first;
    workers[0]!.dispatchEvent(new Event("error"));
    expect(workers).toHaveLength(1);
  });

  it("resolves worker_crashed when a worker cannot be started, and after terminate", async () => {
    const broken = new AudioPool(1, () => {
      throw new Error("blocked");
    });
    expect(await broken.probe(file())).toMatchObject({ code: "worker_crashed" });
    const { pool, workers } = make();
    const running = pool.probe(file("1"));
    const queued = pool.probe(file("2"));
    pool.terminate();
    expect(await running).toMatchObject({ code: "worker_crashed" });
    expect(await queued).toMatchObject({ code: "worker_crashed" });
    expect(await pool.probe(file())).toMatchObject({ code: "worker_crashed" });
    expect(workers[0]!.terminated).toBe(true);
  });
});

describe("AudioPool.convert", () => {
  const options = { format: "wav" } as ConvertOptions;
  const done = (w: FakeWorker) => w.reply({ id: w.sent.at(-1)!.id, kind: "convert", ok: true, blob: new Blob(), extension: "wav", gainCapped: false, damaged: false });

  it("passes progress on and resolves with the result", async () => {
    const { pool, workers } = make();
    const seen: number[] = [];
    const job = pool.convert("row1", file(), options, (f) => seen.push(f));
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, kind: "progress", fraction: 0.5 });
    done(workers[0]!);
    expect(await job).toMatchObject({ ok: true, extension: "wav" });
    expect(seen).toEqual([0.5]);
  });

  it("cancels a running job by ending its worker, and serves the next one", async () => {
    const { pool, workers } = make();
    const first = pool.convert("row1", file("1"), options, () => {});
    const second = pool.convert("row2", file("2"), options, () => {});
    pool.cancel("row1");
    expect(await first).toEqual({ ok: false, code: "cancelled" });
    expect(workers[0]!.terminated).toBe(true);
    expect(workers[1]!.sent.at(-1)!.file.name).toBe("2");
    done(workers[1]!);
    expect((await second).ok).toBe(true);
  });

  it("cancels a queued job without touching the running one", async () => {
    const { pool, workers } = make();
    const first = pool.convert("row1", file("1"), options, () => {});
    const second = pool.convert("row2", file("2"), options, () => {});
    pool.cancel("row2");
    pool.cancel("unknown");
    expect(await second).toEqual({ ok: false, code: "cancelled" });
    done(workers[0]!);
    expect((await first).ok).toBe(true);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sent).toHaveLength(1);
  });

  it("answers a probe while every worker is converting, ahead of queued conversions", async () => {
    const { pool, workers, answer } = make();
    void pool.convert("row1", file("1"), options, () => {});
    void pool.convert("row2", file("2"), options, () => {});
    const probes = [pool.probe(file("p1")), pool.probe(file("p2"))];
    expect(workers).toHaveLength(2);
    expect(workers[1]!.sent.map((m) => m.file.name)).toEqual(["p1"]);
    answer(workers[1]!);
    expect(workers[1]!.sent.at(-1)!.file.name).toBe("p2");
    answer(workers[1]!);
    expect((await Promise.all(probes)).map((r) => r.ok)).toEqual([true, true]);
    // the spare worker never takes a conversion
    expect(workers[1]!.sent).toHaveLength(2);
    done(workers[0]!);
    expect(workers[0]!.sent.at(-1)!.file.name).toBe("2");
  });

  it("cancels every job under a key", async () => {
    const { pool, workers } = make();
    const jobs = [pool.convert("row1", file("1"), options, () => {}), pool.convert("row1", file("1"), options, () => {})];
    pool.cancel("row1");
    expect(await Promise.all(jobs)).toEqual([
      { ok: false, code: "cancelled" },
      { ok: false, code: "cancelled" },
    ]);
    expect(workers[0]!.terminated).toBe(true);
  });
});

describe("toCode", () => {
  it("passes the converter's codes through and calls anything else a crash", () => {
    expect(toCode(new Error("no_audio"))).toBe("no_audio");
    expect(toCode(new Error("unreachable"))).toBe("worker_crashed");
    expect(toCode("corrupt")).toBe("worker_crashed");
  });
});
