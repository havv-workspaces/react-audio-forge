import { describe, expect, it } from "vitest";
import type { ConvertOptions, ConvertResult } from "../audio/types";
import { StemExports } from "./exports";

const stem = (name: "vocals" | "drums") => ({ name, file: new File([name], `${name}.wav`), peaks: new Float32Array(1) });

function setup(results: ConvertResult[] = []) {
  const calls: { key: string; file: string; options: ConvertOptions }[] = [];
  const cancelled: string[] = [];
  const exports = new StemExports({
    convert: async (key, file, options) => {
      calls.push({ key, file: file.name, options });
      return results.shift() ?? { ok: true, blob: new Blob([`${file.name} ${options.format}`]), extension: options.format, gainCapped: false, damaged: false };
    },
    cancel: (key) => void cancelled.push(key),
  });
  return { exports, calls, cancelled };
}

describe("StemExports", () => {
  it("encodes a stem with the form's defaults for that format, and names it after the song", async () => {
    const { exports, calls } = setup();
    const got = await exports.get("song.mp3", stem("vocals"), "mp3");
    expect(got.name).toBe("song - vocals.mp3");
    expect(await got.blob.text()).toBe("vocals.wav mp3");
    expect(calls[0]!.options).toMatchObject({ format: "mp3", bitrate: 192, sampleRate: null, channels: null, trimEnd: null, loudness: null });
  });

  it("encodes once per stem and format, also when asked again before it is done", async () => {
    const { exports, calls } = setup();
    await Promise.all([exports.get("a.wav", stem("vocals"), "flac"), exports.get("a.wav", stem("vocals"), "flac")]);
    await exports.get("a.wav", stem("vocals"), "flac");
    await exports.get("a.wav", stem("vocals"), "wav");
    await exports.get("a.wav", stem("drums"), "flac");
    expect(calls.map((c) => `${c.file} ${c.options.format}`)).toEqual(["vocals.wav flac", "vocals.wav wav", "drums.wav flac"]);
  });

  it("does not keep a failure: the next press tries again", async () => {
    const { exports, calls } = setup([{ ok: false, code: "encode_failed" }]);
    await expect(exports.get("a.wav", stem("vocals"), "flac")).rejects.toThrow("encode_failed");
    await expect(exports.get("a.wav", stem("vocals"), "flac")).resolves.toMatchObject({ name: "a - vocals.flac" });
    expect(calls).toHaveLength(2);
  });

  it("clear cancels what is being encoded and forgets the rest", async () => {
    const { exports, calls, cancelled } = setup();
    await exports.get("a.wav", stem("vocals"), "flac");
    const running = exports.get("a.wav", stem("drums"), "flac");
    exports.clear();
    expect(cancelled).toEqual([calls[1]!.key]);
    await running;
    await exports.get("a.wav", stem("vocals"), "flac");
    expect(calls).toHaveLength(3);
  });
});
