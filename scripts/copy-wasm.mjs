// Puts the wasm package built in the Rust repo at vendor/wasm (release downloads come with CI).
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** What the Rust repo builds, the file that proves it is there, and how to build it. */
const PACKAGES = [
  { from: "crates/wasm/pkg", to: "vendor/wasm", file: "audio_forge_wasm_bg.wasm", how: "wasm-pack build crates/wasm --target web --release" },
  { from: "wasm-mp3/pkg", to: "vendor/wasm-mp3", file: "lame.wasm", how: "WASI_SDK_PATH=<wasi-sdk 35> node wasm-mp3/build.mjs" },
];

for (const { from, to, file, how } of PACKAGES) {
  const source = resolve(root, "../../../rust/apps/audio-forge", from);
  if (!existsSync(resolve(source, file))) {
    console.error(`copy-wasm: ${source} is missing; build it first: ${how} (in rust/apps/audio-forge)`);
    process.exit(1);
  }
  rmSync(resolve(root, to), { recursive: true, force: true });
  cpSync(source, resolve(root, to), { recursive: true });
}
