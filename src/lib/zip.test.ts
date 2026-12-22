import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { MAX_ZIP_BYTES, zipBlobs } from "./zip";

describe("zipBlobs", () => {
  it("stores every file under its name", async () => {
    const zip = await zipBlobs([
      { name: "a.flac", blob: new Blob([new Uint8Array([1, 2, 3])]) },
      { name: "a (2).flac", blob: new Blob([new Uint8Array(200_000).fill(7)]) },
      { name: "empty.wav", blob: new Blob() },
    ]);
    expect(zip.type).toBe("application/zip");
    const out = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(out)).toEqual(["a.flac", "a (2).flac", "empty.wav"]);
    expect([...out["a.flac"]!]).toEqual([1, 2, 3]);
    expect(out["a (2).flac"]).toHaveLength(200_000);
    expect(out["empty.wav"]).toHaveLength(0);
  });

  it("refuses more than a plain ZIP can hold before reading anything", async () => {
    const huge = { size: MAX_ZIP_BYTES / 2 + 1 } as Blob;
    await expect(zipBlobs([{ name: "a", blob: huge }, { name: "b", blob: huge }])).rejects.toThrow("zip_too_large");
  });
});
