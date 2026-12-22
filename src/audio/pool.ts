// A few workers, one file each. A worker is started when a job needs it and thrown away when it fails,
// so a broken script cannot respawn in a loop.
import type { ConvertOptions, ConvertResult, Failed, ProbeResult, Request, Response } from "./types";

/** The reply that ends a job: everything but progress. */
type Reply = Exclude<Response, { kind: "progress" }>;

interface Job {
  request: Request;
  resolve: (r: Reply) => void;
  onProgress?: (fraction: number) => void;
  /** The caller's name for a job it may cancel. */
  key?: string;
}
interface Slot {
  worker: Worker | null;
  job: Job | null;
}

export function defaultPoolSize(): number {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined;
  return Math.max(1, Math.min((cores || 2) - 1, 3));
}

const crashed = (id: number): Reply => ({ id, ok: false, code: "worker_crashed" });
const cancelled = (id: number): Reply => ({ id, ok: false, code: "cancelled" });

const failed = (reply: { ok: false; code: Failed["code"] }): Failed => ({ ok: false, code: reply.code });

export class AudioPool {
  private readonly slots: Slot[];
  /** Takes probes only, while every other worker is busy converting: a conversion can take minutes. */
  private readonly spare: Slot = { worker: null, job: null };
  private readonly queue: Job[] = [];
  private nextId = 1;
  private closed = false;

  constructor(
    size = defaultPoolSize(),
    private readonly makeWorker: () => Worker = () => new Worker(new URL("./audio.worker.ts", import.meta.url), { type: "module" }),
  ) {
    this.slots = Array.from({ length: Math.max(1, size) }, () => ({ worker: null, job: null }));
  }

  async probe(file: File): Promise<ProbeResult> {
    const reply = await this.run({ id: this.nextId++, kind: "probe", file });
    if (!reply.ok) return failed(reply);
    return reply.kind === "probe" ? { ok: true, info: reply.info } : { ok: false, code: "worker_crashed" };
  }

  async convert(key: string, file: File, options: ConvertOptions, onProgress: (fraction: number) => void): Promise<ConvertResult> {
    const reply = await this.run({ id: this.nextId++, kind: "convert", file, options }, { key, onProgress });
    if (!reply.ok) return failed(reply);
    if (reply.kind !== "convert") return { ok: false, code: "worker_crashed" };
    const { id: _, kind: __, ...result } = reply;
    return result;
  }

  /** Ends the job under `key`, if there is one: a running job takes its worker with it. */
  cancel(key: string): void {
    const ended = this.queue.filter((j) => j.key === key);
    for (const job of ended) this.queue.splice(this.queue.indexOf(job), 1);
    for (const slot of this.slots) {
      if (slot.job?.key !== key) continue;
      ended.push(slot.job);
      slot.job = null;
      this.discard(slot);
    }
    for (const job of ended) job.resolve(cancelled(job.request.id));
    this.pump();
  }

  /** Stops all workers; running and queued jobs resolve `worker_crashed`. */
  terminate(): void {
    this.closed = true;
    const left = this.queue.splice(0);
    for (const slot of [...this.slots, this.spare]) {
      if (slot.job) left.push(slot.job);
      slot.job = null;
      this.discard(slot);
    }
    for (const job of left) job.resolve(crashed(job.request.id));
  }

  private run(request: Request, extra: Pick<Job, "key" | "onProgress"> = {}): Promise<Reply> {
    if (this.closed) return Promise.resolve(crashed(request.id));
    return new Promise((resolve) => {
      const job: Job = { request, resolve, ...extra };
      // a probe is quick, and its row is waiting: it goes before queued conversions
      const at = request.kind === "probe" ? this.queue.findIndex((j) => j.request.kind === "convert") : -1;
      if (at < 0) this.queue.push(job);
      else this.queue.splice(at, 0, job);
      this.pump();
    });
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.queue.shift();
      if (!job) break;
      this.give(slot, job);
    }
    const busy = this.slots.every((s) => s.job?.request.kind === "convert");
    if (busy && !this.spare.job && this.queue[0]?.request.kind === "probe") this.give(this.spare, this.queue.shift()!);
  }

  private give(slot: Slot, job: Job): void {
    slot.job = job;
    try {
      slot.worker ??= this.start(slot);
      slot.worker.postMessage(job.request);
    } catch {
      this.settle(slot, crashed(job.request.id));
    }
  }

  private start(slot: Slot): Worker {
    const worker = this.makeWorker();
    const fail = () => {
      if (slot.worker !== worker) return;
      if (slot.job) this.settle(slot, crashed(slot.job.request.id));
      else this.discard(slot);
    };
    worker.addEventListener("message", (e: MessageEvent<Response>) => {
      const reply = e.data;
      if (slot.worker !== worker || !slot.job || reply?.id !== slot.job.request.id) return;
      if ("kind" in reply && reply.kind === "progress") slot.job.onProgress?.(reply.fraction);
      else this.settle(slot, reply as Reply);
    });
    worker.addEventListener("error", fail);
    worker.addEventListener("messageerror", fail);
    return worker;
  }

  private settle(slot: Slot, response: Reply): void {
    const job = slot.job!;
    slot.job = null;
    if (!response.ok && response.code === "worker_crashed") this.discard(slot);
    job.resolve(response);
    if (!this.closed) this.pump();
  }

  private discard(slot: Slot): void {
    slot.worker?.terminate();
    slot.worker = null;
  }
}
