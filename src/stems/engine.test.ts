import { afterEach, describe, expect, it, vi } from "vitest";
import { Engine, fetched, INFER_TIMEOUT_MS, usableOutput, type Backend } from "./engine";
import type { Mode } from "./types";

type Infer = (mix: Float32Array) => Promise<Float32Array>;
const good: Infer = async (mix) => mix.map((v) => v / 2);
const loud = (fill: number) => new Float32Array(64).fill(fill);

/** A fake inference worker per mode. `fail` makes the start of that mode throw the code. */
function setup(behaviour: { gpu?: Infer; cpu?: Infer; fail?: Partial<Record<Mode, string>> } = {}, opts: { prefer?: "auto" | "cpu"; allowCpu?: boolean } = {}) {
  const starts: Mode[] = [];
  const events: string[] = [];
  const modes: [Mode, boolean][] = [];
  const seen: [Mode, Float32Array][] = [];
  const engine = new Engine(
    {
      start: async (mode): Promise<Backend> => {
        starts.push(mode);
        events.push(`start ${mode}`);
        const code = behaviour.fail?.[mode];
        if (code) throw new Error(code);
        const run = behaviour[mode] ?? good;
        return { infer: (mix) => (seen.push([mode, mix.slice()]), run(mix)), close: () => void events.push(`close ${mode}`) };
      },
      onMode: (mode, fellBack) => void modes.push([mode, fellBack]),
    },
    { prefer: opts.prefer ?? "auto", allowCpu: opts.allowCpu ?? true },
  );
  return { engine, starts, events, modes, seen };
}

afterEach(() => vi.useRealTimers());

describe("Engine", () => {
  it("opens the GPU at the first segment and keeps it", async () => {
    const { engine, starts, modes } = setup();
    expect(starts).toEqual([]);
    await engine.infer(loud(1));
    await engine.infer(loud(1));
    expect(starts).toEqual(["gpu"]);
    expect(modes).toEqual([["gpu", false]]);
  });

  it("does the segment again on the CPU when the GPU fails part way", async () => {
    let n = 0;
    const gpu: Infer = async (mix) => {
      if (++n === 2) throw new Error("stems_failed");
      return good(mix);
    };
    const { engine, starts, events, modes, seen } = setup({ gpu });
    await engine.infer(loud(1));
    expect(await engine.infer(loud(2))).toEqual(loud(1));
    await engine.infer(loud(3));
    expect(starts).toEqual(["gpu", "cpu"]);
    expect(modes).toEqual([["gpu", false], ["cpu", true]]);
    expect(events).toEqual(["start gpu", "close gpu", "start cpu"]);
    expect(seen.map(([mode, mix]) => [mode, mix[0]])).toEqual([["gpu", 1], ["gpu", 2], ["cpu", 2], ["cpu", 3]]);
  });

  it.each([
    ["NaN", async (mix: Float32Array) => mix.map((v, i) => (i === 3 ? NaN : v))],
    ["all zero for a loud input", async (mix: Float32Array) => new Float32Array(mix.length)],
  ])("treats %s from the GPU as a failure", async (_, gpu) => {
    const { engine, starts } = setup({ gpu });
    expect(await engine.infer(loud(1))).toEqual(loud(0.5));
    expect(starts).toEqual(["gpu", "cpu"]);
  });

  it("treats no answer within 60 s from the GPU as a failure", async () => {
    vi.useFakeTimers();
    const { engine, starts } = setup({ gpu: () => new Promise(() => undefined) });
    const out = engine.infer(loud(1));
    await vi.advanceTimersByTimeAsync(INFER_TIMEOUT_MS - 1);
    expect(starts).toEqual(["gpu"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await out).toEqual(loud(0.5));
    expect(starts).toEqual(["gpu", "cpu"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives the CPU as long as it needs", async () => {
    vi.useFakeTimers();
    const slow: Infer = (mix) => new Promise((resolve) => setTimeout(() => resolve(mix), 10 * INFER_TIMEOUT_MS));
    const { engine } = setup({ cpu: slow }, { prefer: "cpu" });
    const out = engine.infer(loud(1));
    await vi.advanceTimersByTimeAsync(10 * INFER_TIMEOUT_MS);
    expect(await out).toEqual(loud(1));
  });

  it("accepts silence for a silent input", async () => {
    const { engine, starts } = setup();
    expect(await engine.infer(loud(0))).toEqual(loud(0));
    expect(starts).toEqual(["gpu"]);
  });

  it.each(["model_unavailable", "model_corrupt", "ai_assets_missing"])("does not blame the GPU for %s", async (code) => {
    const { engine, starts } = setup({ fail: { gpu: code } });
    await expect(engine.infer(loud(1))).rejects.toThrow(code);
    expect(starts).toEqual(["gpu"]);
  });

  it("falls back when the GPU session cannot be built, and says so", async () => {
    const { engine, modes } = setup({ fail: { gpu: "stems_failed" } });
    await engine.infer(loud(1));
    expect(modes).toEqual([["cpu", true]]);
  });

  it("starts on the CPU when asked to, without trying the GPU", async () => {
    const { engine, starts, modes } = setup({}, { prefer: "cpu" });
    await engine.infer(loud(1));
    expect(starts).toEqual(["cpu"]);
    expect(modes).toEqual([["cpu", false]]);
  });

  it("a machine without a GPU is not reported as a fallback", async () => {
    const { engine, modes } = setup({ fail: { gpu: "no_gpu" } });
    await engine.infer(loud(1));
    expect(modes).toEqual([["cpu", false]]);
  });

  it.each([{ fail: { gpu: "no_gpu" } }, { gpu: async () => Promise.reject(new Error("stems_failed")) }])("refuses with needs_gpu where the CPU is not allowed", async (behaviour) => {
    const { engine, starts } = setup(behaviour, { allowCpu: false });
    await expect(engine.infer(loud(1))).rejects.toThrow("needs_gpu");
    expect(starts).toEqual(["gpu"]);
  });

  it.each([
    ["the CPU cannot start", { fail: { gpu: "no_gpu", cpu: "stems_failed" } }],
    ["the CPU fails a segment", { fail: { gpu: "no_gpu" }, cpu: async () => Promise.reject(new Error("boom")) }],
    ["the CPU answers NaN", { fail: { gpu: "no_gpu" }, cpu: async (mix: Float32Array) => mix.map(() => NaN) }],
  ])("gives stems_failed when %s", async (_, behaviour) => {
    const { engine } = setup(behaviour);
    await expect(engine.infer(loud(1))).rejects.toThrow("stems_failed");
  });

  it("closes the worker it has, and one that arrives after it was closed", async () => {
    const a = setup();
    await a.engine.infer(loud(1));
    a.engine.close();
    expect(a.events).toEqual(["start gpu", "close gpu"]);
    const b = setup();
    const pending = b.engine.infer(loud(1));
    b.engine.close();
    await expect(pending).rejects.toThrow("cancelled");
    expect(b.events).toEqual(["start gpu", "close gpu"]);
  });
});

describe("after close", () => {
  it("starts nothing more: not the CPU after a GPU start that fails late, not a worker for a late segment", async () => {
    const { engine, starts } = setup({ fail: { gpu: "stems_failed" } });
    const pending = engine.infer(loud(1));
    engine.close();
    await expect(pending).rejects.toThrow("cancelled");
    await expect(engine.infer(loud(1))).rejects.toThrow("cancelled");
    expect(starts).toEqual(["gpu"]);
  });
});

describe("fetched", () => {
  it("calls a runtime that could not be downloaded what it is, not a failure of the device", async () => {
    await expect(fetched(async () => 1)).resolves.toBe(1);
    await expect(fetched(async () => Promise.reject(new TypeError("Failed to fetch dynamically imported module")))).rejects.toThrow("model_unavailable");
  });
});

describe("usableOutput", () => {
  it("refuses numbers that are not finite, and silence from a loud input only", () => {
    expect(usableOutput(loud(1), loud(0.1))).toBe(true);
    expect(usableOutput(loud(1), loud(Infinity))).toBe(false);
    expect(usableOutput(loud(1), loud(0))).toBe(false);
    expect(usableOutput(loud(0.0005), loud(0))).toBe(true);
  });
});
