import { fileURLToPath } from "node:url";
import { build } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { ortPlugin, serviceWorkerPlugin } from "@workspaces/shared/vite";
import { AUDIO_PRECACHE, SW_CACHE_PREFIX } from "./src/sw/config.ts";

// Reserved ports: 5190 (dev), 4190 (preview). Never 5173.
export default defineConfig({
  plugins: [
    react(),
    // ONNX Runtime from our own origin (dist/ort/), for stem separation
    ortPlugin({ ortDist: fileURLToPath(new URL("node_modules/onnxruntime-web/dist", import.meta.url)) }),
    serviceWorkerPlugin({ name: "audio-forge-sw", entry: "src/sw/sw.ts", hashFiles: ["src/sw/sw.ts", "src/sw/config.ts"], cachePrefix: SW_CACHE_PREFIX, precache: AUDIO_PRECACHE, build }),
  ],
  // The shared library is linked from vendor/: force one copy of React.
  resolve: { dedupe: ["react", "react-dom", "lucide-react"] },
  server: { port: 5190, strictPort: true },
  preview: { port: 4190, strictPort: true },
  // CSP has no data: for fonts/workers: never inline assets (fonts, wasm).
  build: { assetsInlineLimit: 0 },
  worker: { format: "es" },
  // Playwright specs live in e2e/ and run with `pnpm e2e`, not under vitest.
  test: { exclude: ["e2e/**", "node_modules/**", "dist/**", "vendor/**"] },
});
