// A few workers, one file each. A worker is started when a job needs it and thrown away when it fails,
// so a broken script cannot respawn in a loop.
import type { Request, Response } from "./types";

interface Job {
  request: Request;
  resolve: (r: Response) => void;
}
interface Slot {
  worker: Worker | null;
  job: Job | null;
}

export function defaultPoolSize(): number {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined;
  return Math.max(1, Math.min((cores || 2) - 1, 3));
}

const crashed = (id: number): Response => ({ id, ok: false, code: "worker_crashed" });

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

  probe(file: File): Promise<Response> {
    const id = this.nextId++;
    if (this.closed) return Promise.resolve(crashed(id));
    return new Promise((resolve) => {
      this.queue.push({ request: { id, kind: "probe", file }, resolve });
      this.pump();
    });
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
      if (slot.worker === worker && slot.job && e.data?.id === slot.job.request.id) this.settle(slot, e.data);
    });
    worker.addEventListener("error", fail);
    worker.addEventListener("messageerror", fail);
    return worker;
  }

  private settle(slot: Slot, response: Response): void {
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
