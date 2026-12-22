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
    const at = this.queue.findIndex((j) => j.key === key);
    if (at >= 0) {
      const [job] = this.queue.splice(at, 1);
      job!.resolve(cancelled(job!.request.id));
      return;
    }
    const slot = this.slots.find((s) => s.job?.key === key);
    if (!slot) return;
    const job = slot.job!;
    slot.job = null;
    this.discard(slot);
    job.resolve(cancelled(job.request.id));
    this.pump();
  }

  /** Stops all workers; running and queued jobs resolve `worker_crashed`. */
  terminate(): void {
    this.closed = true;
    const left = this.queue.splice(0);
    for (const slot of this.slots) {
      if (slot.job) left.push(slot.job);
      slot.job = null;
      this.discard(slot);
    }
    for (const job of left) job.resolve(crashed(job.request.id));
  }

  private run(request: Request, extra: Pick<Job, "key" | "onProgress"> = {}): Promise<Reply> {
    if (this.closed) return Promise.resolve(crashed(request.id));
    return new Promise((resolve) => {
      this.queue.push({ request, resolve, ...extra });
      this.pump();
    });
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.queue.shift();
      if (!job) return;
      slot.job = job;
      try {
        slot.worker ??= this.start(slot);
        slot.worker.postMessage(job.request);
      } catch {
        this.settle(slot, crashed(job.request.id));
      }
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
