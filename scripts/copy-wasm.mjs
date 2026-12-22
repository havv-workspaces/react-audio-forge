// Puts the wasm package built in the Rust repo at vendor/wasm (release downloads come with CI).
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = resolve(root, "../../../rust/apps/audio-forge/crates/wasm/pkg");
const to = resolve(root, "vendor/wasm");

if (!existsSync(resolve(from, "audio_forge_wasm_bg.wasm"))) {
  console.error(`copy-wasm: ${from} is missing; build it first: wasm-pack build crates/wasm --target web --release (in rust/apps/audio-forge)`);
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
