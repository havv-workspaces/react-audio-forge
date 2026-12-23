// The real models.lock, checked against the shared fetcher.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
// @ts-expect-error plain ESM script without types
import { parseModelsLock } from "@workspaces/shared/tools/fetch-models.mjs";

describe("models.lock", () => {
  it("pins the patched HTDemucs model of our own release", () => {
    const [model, ...more] = parseModelsLock(fs.readFileSync("models.lock", "utf8")).models;
    expect(more).toEqual([]);
    expect(model).toMatchObject({
      id: "htdemucs",
      feature: "stems",
      bytes: 160_042_068,
      sha256: "f29ce0e6128765ae7dfe7d3a8ff215e966815ed5b45611a720d9c7d0682d4f10",
      url: "https://github.com/havv-workspaces/react-audio-forge/releases/download/model-htdemucs-1/htdemucs_fp16w_f32.onnx",
      license: { spdx: "MIT", file: "licenses/htdemucs.LICENSE" },
    });
    expect(fs.readFileSync(model.license.file, "utf8")).toContain("Meta Platforms");
  });
});
