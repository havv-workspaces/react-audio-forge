// audio-forge's offline-shell values. Also read by vite.config.ts, so it must not have runtime imports.
import type { SwRules } from "@workspaces/shared/sw";
import type { PrecacheRules } from "@workspaces/shared/vite";

export const SW_CACHE_PREFIX = "audio-";
export const AUDIO_RULES: SwRules = { assetPrefixes: ["/assets/", "/ort/"], ignorePaths: [] };
// LAME is fetched only when an MP3 is asked for, and kept until the next version of the app. ONNX Runtime and the
// model are fetched only when a track is split (the model is then kept by the shared loader, not by the worker).
export const AUDIO_PRECACHE: PrecacheRules = { optional: /^assets\/lame[^/]*\.wasm$/, onDemandDirs: ["ort", "models"] };

/**
 * Files whose changes must rename the offline cache. The runtime's package.json is one: /ort/ keeps its file names
 * across versions and is cache-first, so an upgrade would otherwise leave returning visitors on the old runtime.
 */
export const SW_HASH_FILES = ["src/sw/sw.ts", "src/sw/config.ts", "node_modules/onnxruntime-web/package.json"] as const;

/**
 * Cloudflare redirects /index.html to /, and the shell is precached under both names. A browser refuses a
 * response marked as redirected when it answers a navigation, so the app would not open offline.
 */
export function unredirected(res: Response): Response {
  return res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
}
