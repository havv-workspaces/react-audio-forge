// audio-forge's offline-shell values. Also read by vite.config.ts, so it must not have runtime imports.
import type { SwRules } from "@workspaces/shared/sw";
import type { PrecacheRules } from "@workspaces/shared/vite";

export const SW_CACHE_PREFIX = "audio-";
export const AUDIO_RULES: SwRules = { assetPrefixes: ["/assets/"], ignorePaths: [] };
export const AUDIO_PRECACHE: PrecacheRules = {};
