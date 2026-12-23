/// <reference lib="webworker" />
// One split: read the decoded mix segment by segment, have the inference worker separate it, and append each stem to
// its file in the job's folder. The pieces are tested on their own (separate, engine, backend, store, eta); this file
// only wires them to the browser. Cancelling is the page terminating this worker.
import { allowOwnOriginWorkerUrls } from "@workspaces/shared/ml";
import { startBackend } from "./backend";
import { Engine, type Backend } from "./engine";
import { Eta } from "./eta";
import { planSegments } from "./overlap";
import { separate } from "./separate";
import { jobDir } from "./store";
import { STEMS_ERRORS, stemNames, type Mode, type SplitReply, type SplitRequest, type StemFile, type StemName, type StemsError } from "./types";
import { floatHeader, mixFrames } from "./wav";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (reply: SplitReply) => scope.postMessage(reply);
const HEADER = 44;

const codeOf = (e: unknown): StemsError => {
  if (e instanceof Error && e.name === "QuotaExceededError") return "no_space";
  const message = e instanceof Error ? e.message : "";
  return (STEMS_ERRORS as readonly string[]).includes(message) ? (message as StemsError) : "stems_failed";
};

/** A failure of the file system itself (a private window, say), unless it is the disk being full. */
function storage<T>(work: Promise<T>): Promise<T> {
  return work.catch((e: unknown) => {
    throw e instanceof Error && e.name === "QuotaExceededError" ? e : new Error("no_storage");
  });
}

function write(access: FileSystemSyncAccessHandle, data: Uint8Array, at: number): void {
  // a short write is how a full disk shows itself in some browsers
  if (access.write(data as BufferSource, { at }) !== data.byteLength) throw new Error("no_space");
}

async function split({ id, mix, count, prefer, allowCpu }: SplitRequest): Promise<void> {
  // this worker starts the inference worker: allow script URLs of this origin under Trusted Types
  allowOwnOriginWorkerUrls(scope as unknown as Parameters<typeof allowOwnOriginWorkerUrls>[0], scope.location.origin);
  const frames = await mixFrames(mix);
  const root = await storage(scope.navigator.storage.getDirectory());
  const dir = await storage(jobDir(root, id, true));
  const files: { name: StemName; handle: FileSystemFileHandle; access: FileSystemSyncAccessHandle; at: number }[] = [];
  for (const name of stemNames(count)) {
    const handle = await storage(dir.getFileHandle(`${name}.wav`, { create: true }));
    const access = await storage(handle.createSyncAccessHandle());
    write(access, floatHeader(0), 0);
    files.push({ name, handle, access, at: HEADER });
  }

  const total = planSegments(frames).length;
  const eta = new Eta();
  let done = 0;
  let mode: Mode = "gpu";
  let fellBack = false;
  const running = () => post({ type: "progress", progress: { phase: "running", done, total, mode, fellBack, etaSec: eta.remaining(total - done) } });

  const engine = new Engine(
    {
      start: async (wanted): Promise<Backend> => {
        const worker = new Worker(new URL("./infer.worker.ts", import.meta.url), { type: "module" });
        const backend = await startBackend(worker, wanted, (p) => {
          const { type, ...rest } = p;
          post({ type: "progress", progress: { phase: type, ...rest } as Extract<SplitReply, { type: "progress" }>["progress"] });
        });
        return {
          infer: async (segment) => {
            const from = performance.now();
            const stems = await backend.infer(segment);
            eta.add(wanted, performance.now() - from);
            return stems;
          },
          close: () => backend.close(),
        };
      },
      onMode: (now, fell) => {
        mode = now;
        eta.use(now);
        fellBack ||= fell;
        running();
      },
    },
    { prefer, allowCpu },
  );

  try {
    const { clipped, peaks } = await separate(frames, count, {
      read: async (from, to) => new Float32Array(await mix.slice(HEADER + from * 8, HEADER + to * 8).arrayBuffer()),
      infer: (segment) => engine.infer(segment),
      write: (stem, pcm) => {
        const file = files[stem]!;
        write(file.access, new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), file.at);
        file.at += pcm.byteLength;
      },
      onSegment: (finished) => {
        done = finished;
        running();
      },
    });
    const stems: StemFile[] = [];
    for (const [i, file] of files.entries()) {
      write(file.access, floatHeader((file.at - HEADER) / 8), 0);
      file.access.flush();
      file.access.close();
      stems.push({ name: file.name, file: await file.handle.getFile(), peaks: peaks[i]! });
    }
    post({ type: "done", mode, frames, clipped, stems });
  } finally {
    engine.close();
  }
}

scope.onmessage = (e: MessageEvent<SplitRequest>) => {
  split(e.data).catch((error: unknown) => post({ type: "failed", code: codeOf(error) }));
};
