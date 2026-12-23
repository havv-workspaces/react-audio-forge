import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without types
import { argsProblem, clearStamp, stampProblem, writeStamp } from "./fetch-rules.mjs";

let vendor: string;
beforeEach(() => {
  vendor = join(mkdtempSync(join(tmpdir(), "stamp-")), "vendor");
});
afterEach(() => rmSync(join(vendor, ".."), { recursive: true, force: true }));

describe("release stamp", () => {
  it("is missing until a release was fetched completely", () => {
    expect(stampProblem(vendor, "v0.2.0")).toMatch(/pnpm forge:fetch/);
    mkdirSync(vendor, { recursive: true });
    writeStamp(vendor, "v0.2.0");
    expect(stampProblem(vendor, "v0.2.0")).toBeNull();
    clearStamp(vendor);
    expect(stampProblem(vendor, "v0.2.0")).not.toBeNull();
  });

  it("names both versions when vendor/ holds another release", () => {
    mkdirSync(vendor, { recursive: true });
    writeStamp(vendor, "v0.1.0");
    expect(stampProblem(vendor, "v0.2.0")).toMatch(/v0\.1\.0.*v0\.2\.0/);
  });

  it("clearing what is not there is fine", () => {
    expect(() => clearStamp(vendor)).not.toThrow();
  });
});

describe("argsProblem", () => {
  it("accepts the flags the scripts use", () => {
    for (const [args, version] of [[[], "local"], [["--if-local"], "v1.0.0"], [["--wasm-only"], "local"], [["--pin"], "v1.0.0"], [["--verify-attestation"], "v1.0.0"]] as const) {
      expect(argsProblem([...args], version)).toBeNull();
    }
  });

  it("refuses a flag it does not know, rather than skipping the check it was meant to be", () => {
    expect(argsProblem(["--verify-attestations"], "v1.0.0")).toMatch(/unknown/);
  });

  it("refuses to claim a verification or a pin that would not happen", () => {
    expect(argsProblem(["--pin"], "local")).toMatch(/--pin/);
    expect(argsProblem(["--verify-attestation"], "local")).toMatch(/--verify-attestation/);
    expect(argsProblem(["--verify-attestation", "--pin"], "v1.0.0")).toMatch(/--verify-attestation/);
    expect(argsProblem(["--verify-attestation", "--if-local"], "v1.0.0")).toMatch(/--verify-attestation/);
  });
});
