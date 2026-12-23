// The page's way to split a track: decode it with the converter's pool, hand the mix to stems.worker, and look after
// the job's files. One track at a time. Cancelling terminates the worker (its inference worker, the GPU lock and the
// file handles go with it) and removes the job's folder.
import type { ConvertOptions, ErrorCode, Info } from "../audio/types";
import type { AudioPool } from "../audio/pool";
import { DEFAULT_OPTIONS } from "../options.ts";
import { hasSpace, holdJob, newJobId, removeJob, spaceNeeded } from "./store.ts";
import { RATE, type SplitReply, type SplitRequest, type StemCount, type StemsError, type StemsProgress } from "./types.ts";
import { mixFrames } from "./wav.ts";

export type { StemFile, StemsProgress } from "./types.ts";

export const MAX_STEMS_SEC = 1200;

export type Split = { ok: true; id: string } & Omit<Extract<SplitReply, { type: "done" }>, "type"> & { damaged: boolean };
export type SplitResult = Split | { ok: false; code: StemsError | ErrorCode };

const DECODE_KEY = "stems";
// what the model takes; one second more than the limit, so that a longer track is seen to be longer
const DECODE: ConvertOptions = { ...DEFAULT_OPTIONS, format: "wav", bits: 32, sampleRate: RATE, channels: 2, trimEnd: MAX_STEMS_SEC + 1 };

interface Job {
  id: string;
  cancelled: boolean;
  worker: Worker | null;
  /** Ends the wait for the worker. */
  abort: () => void;
}

const failed = (code: StemsError | ErrorCode): SplitResult => ({ ok: false, code });

export class StemsClient {
  private job: Job | null = null;
  /** Releases the lock of every job whose files are in use. */
  private readonly held = new Map<string, () => void>();

  constructor(
    private readonly deps: {
      pool: Pick<AudioPool, "convert" | "cancel">;
      makeWorker: () => Worker;
      storage: StorageManager;
      locks: LockManager;
      allowCpu: boolean;
    },
  ) {}

  async split(file: File, info: Info, opts: { count: StemCount; prefer: "auto" | "cpu" }, onProgress: (p: StemsProgress) => void): Promise<SplitResult> {
    this.cancel();
    const job: Job = { id: newJobId(), cancelled: false, worker: null, abort: () => undefined };
    this.job = job;
    this.held.set(job.id, holdJob(this.deps.locks, job.id));
    let result: SplitResult;
    try {
      // one track at a time: the stems of the one before make room for these
      await Promise.all([...this.held.keys()].filter((id) => id !== job.id).map((id) => this.release(id)));
      result = await this.run(job, file, info, opts, (p) => void (job.cancelled || onProgress(p)));
    } catch (e) {
      result = failed(e instanceof Error && e.message === "too_long" ? "too_long" : "stems_failed");
    }
    job.worker?.terminate();
    if (job.cancelled) result = failed("cancelled");
    if (this.job === job) this.job = null;
    if (!result.ok) await this.release(job.id);
    return result;
  }

  cancel(): void {
    const job = this.job;
    if (!job) return;
    this.job = null;
    job.cancelled = true;
    this.deps.pool.cancel(DECODE_KEY);
    job.worker?.terminate();
    job.abort();
  }

  /** Deletes a job's files and lets go of its lock. */
  async release(id: string): Promise<void> {
    const unlock = this.held.get(id);
    if (!unlock) return;
    this.held.delete(id);
    try {
      await removeJob(await this.deps.storage.getDirectory(), id);
    } catch {
      // no file system here, so no files either
    }
    unlock();
  }

  private async run(job: Job, file: File, info: Info, opts: { count: StemCount; prefer: "auto" | "cpu" }, onProgress: (p: StemsProgress) => void): Promise<SplitResult> {
    if (job.cancelled) return failed("cancelled");
    if (info.durationSec !== null && info.durationSec > MAX_STEMS_SEC) return failed("too_long");
    const mix = await this.deps.pool.convert(DECODE_KEY, file, DECODE, (fraction) => onProgress({ phase: "decoding", fraction }));
    if (job.cancelled) return failed("cancelled");
    if (!mix.ok) return failed(mix.code);
    const frames = await mixFrames(mix.blob);
    if (frames === 0) return failed("no_audio");
    if (frames > MAX_STEMS_SEC * RATE) return failed("too_long");
    if (!(await hasSpace(this.deps.storage, spaceNeeded(frames, opts.count)))) return failed("no_space");
    if (job.cancelled) return failed("cancelled");

    const worker = (job.worker = this.deps.makeWorker());
    return new Promise((resolve) => {
      job.abort = () => resolve(failed("cancelled"));
      worker.onmessage = (e: MessageEvent<SplitReply>) => {
        const reply = e.data;
        if (job.cancelled) return;
        if (reply.type === "progress") onProgress(reply.progress);
        else if (reply.type === "failed") resolve(failed(reply.code));
        else {
          const { type: _, ...done } = reply;
          resolve({ ok: true, id: job.id, ...done, damaged: mix.damaged });
        }
      };
      worker.onerror = worker.onmessageerror = () => resolve(failed("stems_failed"));
      worker.postMessage({ type: "split", id: job.id, mix: mix.blob, count: opts.count, prefer: opts.prefer, allowCpu: this.deps.allowCpu } satisfies SplitRequest);
    });
  }
}
