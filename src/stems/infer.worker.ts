/// <reference lib="webworker" />
// The model, and nothing else: download and verify it, build one ONNX Runtime session on the GPU or the CPU, run
// segments. It is a worker of its own so that a broken GPU session is got rid of by terminating it, which also lets
// go of the `gpu-heavy` lock and the video memory. Only fixed codes are sent out, never text from a library.
import {
  allowOwnOriginWorkerUrls,
  browserDeps,
  chooseRuntime,
  detectRuntimeEnv,
  isHtmlResponse,
  loadModel,
  ortUrl,
  SessionCache,
  withGpuLock,
  type OrtLike,
  type Runtime,
  type SessionOptions,
} from "@workspaces/shared/ml";
import { fetched } from "./engine";
import { MODEL, SEGMENT, STEMS_ERRORS, type InferReply, type InferRequest, type Mode, type StemsError } from "./types";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (reply: InferReply, transfer: Transferable[] = []) => scope.postMessage(reply, transfer);

const codeOf = (e: unknown): StemsError | "no_gpu" => {
  const message = e instanceof Error ? e.message : "";
  if (message === "no_gpu") return "no_gpu";
  return (STEMS_ERRORS as readonly string[]).includes(message) ? (message as StemsError) : "stems_failed";
};

// The only CPU settings HTDemucs runs with: with graph optimisation or the arena on it ends in std::bad_alloc.
const CPU_OPTIONS: SessionOptions = { graphOptimizationLevel: "disabled", enableCpuMemArena: false, enableMemPattern: false };

interface GpuAdapter {
  isFallbackAdapter?: boolean;
  info?: { isFallbackAdapter?: boolean };
}
interface Ort extends OrtLike {
  env: OrtLike["env"] & { webgpu?: { device?: Promise<{ lost: Promise<unknown>; addEventListener(type: "uncapturederror", listener: () => void): void } | undefined> } };
}

let sessions: SessionCache | null = null;
/** The GPU device was lost or reported an error: whatever it answers from now on is not to be trusted. */
let broken = false;

async function runtimeFor(mode: Mode): Promise<Runtime> {
  const env = detectRuntimeEnv(scope as never);
  const { threads } = chooseRuntime(env);
  // the jspi build is the one the CPU was measured with, and switching to it loads no second runtime
  if (mode === "cpu") return { bundle: env.jspi ? "jspi" : "wasm", providers: ["wasm"], mode, threads };
  if (!env.webgpu || !env.jspi) throw new Error("no_gpu");
  const gpu = (scope.navigator as unknown as { gpu: { requestAdapter(o: object): Promise<GpuAdapter | null> } }).gpu;
  const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
  // a software adapter would be far slower than the CPU path
  if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) throw new Error("no_gpu");
  return { bundle: "jspi", providers: ["webgpu"], mode, threads };
}

async function start(mode: Mode): Promise<void> {
  // ONNX Runtime starts its threads from script URLs of this origin: allow exactly those under Trusted Types
  allowOwnOriginWorkerUrls(scope as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], scope.location.origin);
  const runtime = await runtimeFor(mode);
  if (import.meta.env.DEV) {
    // `pnpm dev` does not serve /ort (only a build does): the dev server answers with the app's HTML
    const probe = await fetch(ortUrl(runtime.bundle), { method: "HEAD" }).catch(() => null);
    if (probe && isHtmlResponse(probe.headers.get("content-type"))) throw new Error("ai_assets_missing");
  }
  let bytes: ArrayBuffer | null = await loadModel(MODEL.id, browserDeps(), { keepPartial: true, onProgress: (p) => post({ type: "model", ...p }) });
  const ort = (await fetched(() => import(/* @vite-ignore */ ortUrl(runtime.bundle)))) as unknown as Ort;

  // said only when the wait is real: the lock is usually free and granted at once
  const waiting = setTimeout(() => post({ type: "waiting" }), 300);
  await new Promise<void>((ready, failed) => {
    withGpuLock({ locks: scope.navigator.locks, gpu: mode === "gpu", onWaiting: () => undefined }, async () => {
      clearTimeout(waiting);
      post({ type: "starting" });
      const cache = new SessionCache(ort, runtime, async () => bytes!, [], mode === "cpu" ? CPU_OPTIONS : {});
      await cache.warm(MODEL.id);
      bytes = null;
      if (mode === "gpu") {
        const device = await ort.env.webgpu?.device;
        void device?.lost.then(() => (broken = true));
        device?.addEventListener("uncapturederror", () => (broken = true));
      }
      sessions = cache;
      ready();
      // the lock is held until this worker is terminated
      await new Promise<never>(() => undefined);
    }).catch(failed);
  });
}

async function infer(id: number, mix: Float32Array): Promise<void> {
  if (!sessions || broken) throw new Error("stems_failed");
  const { data } = await sessions.run(MODEL.id, mix, [1, 2, SEGMENT]);
  if (broken) throw new Error("stems_failed");
  // a copy of its own, so that it can be handed over rather than copied again
  const stems = new Float32Array(data);
  post({ type: "stems", id, data: stems }, [stems.buffer]);
}

scope.onmessage = async (e: MessageEvent<InferRequest>) => {
  try {
    if (e.data.type === "infer") await infer(e.data.id, e.data.mix);
    else {
      await start(e.data.mode);
      post({ type: "ready" });
    }
  } catch (error) {
    post({ type: "failed", code: codeOf(error) });
  }
};
