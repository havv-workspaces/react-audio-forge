// The real models.lock, checked against the shared fetcher.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
// @ts-expect-error plain ESM script without types
import { parseModelsLock } from "@workspaces/shared/tools/fetch-models.mjs";
import { MODEL } from "../src/stems/types";

describe("models.lock", () => {
  it("pins the patched HTDemucs model of our own release", () => {
    const [model, ...more] = parseModelsLock(fs.readFileSync("models.lock", "utf8")).models;
    expect(more).toEqual([]);
    expect(model).toMatchObject({
      id: "htdemucs",
      feature: "stems",
      bytes: 161_726_509,
      sha256: "7c59549365c38e9621912ca7787a93b6ebd0a8e4d4a2ec109c23c11523c505fb",
      url: "https://github.com/havv-workspaces/react-audio-forge/releases/download/model-htdemucs-1/htdemucs_fp16w_f32.onnx",
      license: { spdx: "MIT", file: "licenses/htdemucs.LICENSE" },
    });
    expect(fs.readFileSync(model.license.file, "utf8")).toContain("Meta Platforms");
    // the size the page announces before the first split
    expect(MODEL.bytes).toBe(model.bytes);
  });
});
