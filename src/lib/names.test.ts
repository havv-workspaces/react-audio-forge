import { describe, expect, it } from "vitest";
import { outputName } from "./names";

const name = (input: string, taken = new Set<string>()) => outputName(input, "flac", taken);

describe("outputName", () => {
  it("numbers files that share a base name, whatever their case or old extension", () => {
    const taken = new Set<string>();
    expect([name("name.wav", taken), name("Name.mp3", taken), name("name.m4a", taken)]).toEqual(["name.flac", "Name (2).flac", "name (3).flac"]);
  });
  it("drops directories and characters a file system refuses", () => {
    expect([name("../../evil.wav"), name('a<b>:"c?.wav'), name("CON.wav"), name("..."), name(".hidden.wav"), name("noext")]).toEqual(["evil.flac", "abc.flac", "CON (file).flac", "audio.flac", ".hidden.flac", "noext.flac"]);
  });
});
