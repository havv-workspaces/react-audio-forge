import { describe, expect, it, vi } from "vitest";
import { cpuBundle, startBackend } from "./backend";
import type { InferReply, InferRequest } from "./types";

class FakeWorker {
  sent: InferRequest[] = [];
  terminated = false;
  onmessage: ((e: { data: InferReply }) => void) | null = null;
  onerror: ((e?: { preventDefault(): void }) => void) | null = null;
  postMessage(m: InferRequest, transfer?: unknown[]) {
    expect(transfer).toBeUndefined(); // the engine needs the mix again if the GPU fails
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: InferReply) {
    this.onmessage!({ data });
  }
}

function start() {
  const worker = new FakeWorker();
  const progress: InferReply[] = [];
  const backend = startBackend(worker as unknown as Worker, "gpu", (p) => void progress.push(p));
  return { worker, progress, backend };
}
const mix = new Float32Array([1, 2]);

describe("cpuBundle", () => {
  const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0";
  const edge = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0";

  it("uses the jspi build where the browser has it, but not in Firefox, which logs errors from it", () => {
    expect(cpuBundle({ jspi: true }, edge)).toBe("jspi");
    expect(cpuBundle({ jspi: true }, firefox)).toBe("wasm");
  });

  it("uses the plain build without jspi", () => {
    expect(cpuBundle({ jspi: false }, edge)).toBe("wasm");
  });
});

describe("startBackend", () => {
  it("asks for the mode, passes progress on and is ready when the worker says so", async () => {
    const { worker, progress, backend } = start();
    expect(worker.sent).toEqual([{ type: "start", mode: "gpu" }]);
    worker.reply({ type: "model", loaded: 1, total: 2, cached: false });
    worker.reply({ type: "waiting" });
    worker.reply({ type: "starting" });
    worker.reply({ type: "ready" });
    await expect(backend).resolves.toBeDefined();
    expect(progress.map((p) => p.type)).toEqual(["model", "waiting", "starting"]);
  });

  it("matches answers to segments", async () => {
    const { worker, backend } = start();
    worker.reply({ type: "ready" });
    const b = await backend;
    const out = b.infer(mix);
    const id = (worker.sent[1] as { id: number }).id;
    worker.reply({ type: "stems", id: id + 7, data: new Float32Array([9]) });
    worker.reply({ type: "stems", id, data: new Float32Array([3]) });
    await expect(out).resolves.toEqual(new Float32Array([3]));
  });

  it("refuses with the worker's code, at the start or at a segment", async () => {
    const early = start();
    early.worker.reply({ type: "failed", code: "no_gpu" });
    await expect(early.backend).rejects.toThrow("no_gpu");
    expect(early.worker.terminated).toBe(true);

    const late = start();
    late.worker.reply({ type: "ready" });
    const out = (await late.backend).infer(mix);
    late.worker.reply({ type: "failed", code: "stems_failed" });
    await expect(out).rejects.toThrow("stems_failed");
  });

  it("a worker that dies fails the start, the running segment and every later one", async () => {
    const early = start();
    early.worker.onerror!();
    await expect(early.backend).rejects.toThrow("stems_failed");

    const late = start();
    late.worker.reply({ type: "ready" });
    const b = await late.backend;
    const out = b.infer(mix);
    late.worker.onerror!();
    await expect(out).rejects.toThrow("stems_failed");
    await expect(b.infer(mix)).rejects.toThrow("stems_failed");
  });

  it("keeps a worker's uncaught error to itself: unhandled it would reach the page and end the whole split", async () => {
    const { worker, backend } = start();
    const event = { preventDefault: vi.fn() };
    worker.onerror!(event);
    await expect(backend).rejects.toThrow("stems_failed");
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("close terminates the worker and ends the segment that was running", async () => {
    const { worker, backend } = start();
    worker.reply({ type: "ready" });
    const b = await backend;
    const out = b.infer(mix);
    b.close();
    await expect(out).rejects.toThrow("stems_failed");
    expect(worker.terminated).toBe(true);
  });
});
