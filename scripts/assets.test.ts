import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { selectAssets } from "./assets.mjs";

const H = "a".repeat(64);
const TAG = "v0.1.0";
const names = { wasm: `audio-forge-wasm-${TAG}.tgz`, mp3: `audio-forge-mp3-${TAG}.tgz`, worker: `audio-forge-worker-${TAG}.tgz` };
const pins = (...n: string[]) => new Map(n.map((x) => [x, H]));

describe("selectAssets", () => {
  it("takes wasm, mp3 and worker into their vendor folders", () => {
    const sel = selectAssets(TAG, pins(names.wasm, names.mp3, names.worker), { wasmOnly: false });
    expect(sel.map((s: { name: string }) => s.name)).toEqual([names.wasm, names.mp3, names.worker]);
    expect(sel.map((s: { dir: string }) => s.dir)).toEqual(["wasm", "wasm-mp3", "worker"]);
  });

  it("--wasm-only takes the two browser packages and no worker, pinned or not", () => {
    for (const p of [pins(names.wasm, names.mp3, names.worker), pins(names.wasm, names.mp3)]) {
      expect(selectAssets(TAG, p, { wasmOnly: true }).map((s: { dir: string }) => s.dir)).toEqual(["wasm", "wasm-mp3"]);
    }
  });

  it("refuses when a required asset is not pinned", () => {
    expect(() => selectAssets(TAG, pins(names.mp3, names.worker), { wasmOnly: false })).toThrow(/wasm-v0/);
    expect(() => selectAssets(TAG, pins(names.wasm, names.worker), { wasmOnly: true })).toThrow(/mp3/);
    expect(() => selectAssets(TAG, pins(names.wasm, names.mp3), { wasmOnly: false })).toThrow(/worker/);
  });
});
