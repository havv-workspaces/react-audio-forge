// Which inference worker does the work: the GPU one while it behaves, then the CPU one for the rest of the track.
// WebGPU does not say how much video memory there is, so nothing is predicted: the GPU is tried and watched.
import type { Mode } from "./types.ts";

export interface Backend {
  /** Must not detach `mix`: the same segment is given to the CPU when the GPU fails on it. */
  infer(mix: Float32Array): Promise<Float32Array>;
  close(): void;
}

/** For the GPU only: far longer than the CPU takes for a segment, so a card that is merely swapping is given up on. */
export const INFER_TIMEOUT_MS = 60_000;

/** Failures of getting the model or the runtime: the CPU would meet them too. */
const NOT_THE_GPU = new Set(["model_unavailable", "model_corrupt", "ai_assets_missing"]);
const codeOf = (e: unknown): string => (e instanceof Error ? e.message : "");

/** False for output no working device gives: non-finite numbers, or nothing at all for an audible input. */
export function usableOutput(mix: Float32Array, stems: Float32Array): boolean {
  let silent = true;
  for (const v of stems) {
    if (!Number.isFinite(v)) return false;
    if (v !== 0) silent = false;
  }
  if (!silent) return true;
  let squares = 0;
  for (const v of mix) squares += v * v;
  return Math.sqrt(squares / mix.length) <= 1e-3;
}

/** A download the job needs: failing it says nothing about the device, so it must not start the fallback. */
export function fetched<T>(load: () => Promise<T>): Promise<T> {
  return load().catch(() => {
    throw new Error("model_unavailable");
  });
}

function within(ms: number, work: Promise<Float32Array>): Promise<Float32Array> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("stems_failed")), ms)));
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export class Engine {
  private backend: Backend | null = null;
  private mode: Mode;
  private closed = false;

  constructor(
    private readonly deps: { start(mode: Mode): Promise<Backend>; onMode(mode: Mode, fellBack: boolean): void },
    private readonly opts: { prefer: "auto" | "cpu"; allowCpu: boolean },
  ) {
    this.mode = opts.prefer === "cpu" ? "cpu" : "gpu";
  }

  async infer(mix: Float32Array): Promise<Float32Array> {
    if (this.closed) throw new Error("cancelled");
    const backend = this.backend ?? (await this.open(false));
    try {
      const work = backend.infer(mix);
      const stems = await (this.mode === "gpu" ? within(INFER_TIMEOUT_MS, work) : work);
      if (!usableOutput(mix, stems)) throw new Error("stems_failed");
      return stems;
    } catch (e) {
      if (this.closed) throw new Error("cancelled");
      if (NOT_THE_GPU.has(codeOf(e))) throw e;
      if (this.mode === "cpu") throw new Error("stems_failed");
      this.drop();
      this.mode = "cpu";
      await this.open(true);
      return this.infer(mix);
    }
  }

  close(): void {
    this.closed = true;
    this.drop();
  }

  private drop(): void {
    this.backend?.close();
    this.backend = null;
  }

  private async open(fellBack: boolean): Promise<Backend> {
    if (this.mode === "cpu" && !this.opts.allowCpu) throw new Error("needs_gpu");
    let backend: Backend;
    try {
      backend = await this.deps.start(this.mode);
    } catch (e) {
      if (this.closed) throw new Error("cancelled");
      const code = codeOf(e);
      if (NOT_THE_GPU.has(code)) throw e;
      if (this.mode === "cpu") throw new Error("stems_failed");
      this.mode = "cpu";
      // a machine with no usable GPU did not fall back from anything
      return this.open(code !== "no_gpu");
    }
    if (this.closed) {
      backend.close();
      throw new Error("cancelled");
    }
    this.backend = backend;
    this.deps.onMode(this.mode, fellBack);
    return backend;
  }
}
