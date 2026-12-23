// The engine's view of one infer.worker.
import type { Backend } from "./engine.ts";
import type { InferReply, InferRequest, Mode } from "./types.ts";

/**
 * The ONNX Runtime build for the CPU. Firefox logs `uncaught exception: undefined` from the jspi build on every split
 * and is no slower without it (docs/models.md).
 */
export const cpuBundle = (env: { jspi: boolean }, userAgent: string) => (env.jspi && !/Firefox\//.test(userAgent) ? "jspi" : "wasm");

type Progress = Extract<InferReply, { type: "model" | "waiting" | "starting" }>;

/** Starts the worker in `mode`; resolves once its session is built. Every failure carries a fixed code. */
export function startBackend(worker: Worker, mode: Mode, onProgress: (p: Progress) => void): Promise<Backend> {
  const send = (m: InferRequest) => worker.postMessage(m);
  return new Promise((resolve, reject) => {
    let dead: Error | null = null;
    let pending: { id: number; resolve: (stems: Float32Array) => void; reject: (e: Error) => void } | null = null;
    let nextId = 0;
    const end = (code: string) => {
      dead = new Error(code);
      worker.terminate();
      pending?.reject(dead);
      pending = null;
      reject(dead); // no effect once the start has resolved
    };
    const backend: Backend = {
      infer: (mix) =>
        new Promise((done, failed) => {
          if (dead) return failed(dead);
          pending = { id: ++nextId, resolve: done, reject: failed };
          // no transfer: the engine still needs the segment if this device fails on it
          send({ type: "infer", id: nextId, mix });
        }),
      close: () => end("stems_failed"),
    };
    worker.onmessage = (e: MessageEvent<InferReply>) => {
      const reply = e.data;
      if (reply.type === "ready") resolve(backend);
      else if (reply.type === "failed") end(reply.code);
      else if (reply.type === "stems") {
        if (pending?.id !== reply.id) return;
        pending.resolve(reply.data);
        pending = null;
      } else onProgress(reply);
    };
    worker.onerror = worker.onmessageerror = (e: Event) => {
      // unhandled, a worker's error climbs to the page, which would end the split the CPU could still finish
      e?.preventDefault();
      end("stems_failed");
    };
    send({ type: "start", mode });
  });
}
