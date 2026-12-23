/// <reference lib="webworker" />
// Offline shell. Built to /sw.js by the plugin in @workspaces/shared/vite (which defines __PRECACHE__ and __CACHE__).
import { runServiceWorker } from "@workspaces/shared/sw";
import { AUDIO_RULES, SW_CACHE_PREFIX, unredirected } from "./config";

declare const __PRECACHE__: string[];
declare const __CACHE__: string;

const scope = self as unknown as ServiceWorkerGlobalScope;
const network = scope.fetch.bind(scope);
scope.fetch = async (input, init) => unredirected(await network(input, init));

runServiceWorker(scope, { cache: __CACHE__, cachePrefix: SW_CACHE_PREFIX, precache: __PRECACHE__, rules: AUDIO_RULES });
