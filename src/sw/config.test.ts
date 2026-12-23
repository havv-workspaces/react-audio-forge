import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { routeFor } from "@workspaces/shared/sw";
import { buildPrecacheList } from "@workspaces/shared/vite";
import { AUDIO_PRECACHE, AUDIO_RULES, SW_HASH_FILES, unredirected } from "./config";

/** What fetch() gives back after following a redirect. */
function followed(body: string, init: ResponseInit): Response {
  return Object.defineProperty(new Response(body, init), "redirected", { value: true });
}

describe("unredirected", () => {
  it("copies a redirected response, so that it may answer a navigation", async () => {
    const res = unredirected(followed("<html>", { status: 200, headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'" } }));
    expect(res.redirected).toBe(false);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
    expect(await res.text()).toBe("<html>");
  });

  it("leaves every other response alone", () => {
    const res = new Response("x");
    expect(unredirected(res)).toBe(res);
  });
});

describe("the runtime and the model", () => {
  it("are not stored at install: only a split needs them", () => {
    const list = buildPrecacheList(["index.html", "ort/a.wasm", "models/htdemucs/manifest.json", "assets/app.js"], AUDIO_PRECACHE);
    expect(list).toEqual(["/", "/assets/app.js", "/index.html"]);
  });

  it("give the offline cache a new name when the runtime is upgraded: its files keep their names", () => {
    expect(SW_HASH_FILES).toContain("node_modules/onnxruntime-web/package.json");
    for (const file of SW_HASH_FILES) expect(existsSync(file), file).toBe(true);
  });

  it("are cached on first use (the runtime) or left to the shared model cache (the model)", () => {
    const route = (path: string) => routeFor({ method: "GET", mode: "cors", url: `https://app.test${path}` }, "https://app.test", new Set(), AUDIO_RULES);
    expect(route("/ort/ort.jspi.min.mjs")).toBe("assets");
    expect(route("/models/htdemucs/p/htdemucs.f29ce0e6.part0")).toBe("ignore");
  });
});
