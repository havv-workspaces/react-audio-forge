// Populate vendor/wasm, vendor/wasm-mp3 and vendor/worker from forge.version ("local" or a release tag).
// --if-local (used by dev, build and test): do nothing for a released version, which is fetched explicitly.
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { buildPinText, parsePins, verifyPinned } from "./pins.mjs";
import { verifyAttestation } from "./attest.mjs";
import { selectAssets } from "./assets.mjs";
import { installAsset } from "./install-asset.mjs";
import { argsProblem, clearStamp, stampProblem, writeStamp } from "./fetch-rules.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// FORGE_VERSION=local (or a tag) overrides the committed forge.version for one run, e.g. to try unreleased Rust work.
const version = process.env.FORGE_VERSION?.trim() || fs.readFileSync(path.join(root, "forge.version"), "utf8").trim();
const vendor = path.join(root, "vendor");
const REPO = "havv-workspaces/rust-audio-forge";

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

const args = process.argv.slice(2);
const ifLocal = args.includes("--if-local");
const wasmOnly = args.includes("--wasm-only");
// Every release carries a build attestation; CI and Deploy pass this flag.
const verifyProvenance = args.includes("--verify-attestation");
const problem = argsProblem(args, version);
if (problem) {
  console.error(`forge:fetch: ${problem}`);
  process.exit(2);
}

/** What the Rust repo builds: where to, the file that proves it is there, and how to build it. */
const LOCAL = [
  { from: "crates/wasm/pkg", to: "wasm", file: "audio_forge_wasm_bg.wasm", how: "wasm-pack build crates/wasm --target web --release" },
  { from: "wasm-mp3/pkg", to: "wasm-mp3", file: "lame.wasm", how: "WASI_SDK_PATH=<wasi-sdk 35> node wasm-mp3/build.mjs" },
  { from: "crates/worker/build", to: "worker/build", file: "index.js", how: "worker-build --release crates/worker", server: true },
  { from: "migrations", to: "worker/migrations", file: "0001_daily_stats.sql", how: "(part of the repo)", server: true },
];

function fetchLocal() {
  const base = path.resolve(root, "../../../rust/apps/audio-forge");
  const built = (p) => fs.existsSync(path.join(base, p.from, p.file));
  let wanted = LOCAL.filter((p) => !(wasmOnly && p.server));
  // dev, build and test need only the browser packages: take the Worker when it is there
  if (ifLocal && wanted.some((p) => p.server && !built(p))) {
    console.warn("forge:fetch: the Worker is not built; vendor/worker is left as it is (wrangler needs it)");
    wanted = wanted.filter((p) => !p.server);
  }
  const missing = wanted.filter((p) => !built(p));
  if (missing.length > 0) {
    console.error("forge:fetch: Rust artifacts are not built yet (run these in rust/apps/audio-forge):");
    for (const p of missing) console.error(`  - ${p.from}: ${p.how}`);
    process.exit(3);
  }
  clearStamp(vendor);
  for (const { from, to } of wanted) {
    resetDir(path.join(vendor, to));
    fs.cpSync(path.join(base, from), path.join(vendor, to), { recursive: true });
  }
  console.log(`forge:fetch: copied local artifacts into vendor/ (${wanted.map((p) => p.to).join(", ")})`);
}

// no answer, or no more data, for this long
const IDLE_TIMEOUT_MS = 60_000;

function get(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const request = https
      .get(url, { headers: { "User-Agent": "react-audio-forge-fetch" } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirects <= 0) return reject(new Error("too many redirects"));
          return resolve(get(new URL(res.headers.location, url).href, redirects - 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`GET ${url} -> HTTP ${res.statusCode}`));
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      })
      .on("error", reject);
    request.setTimeout(IDLE_TIMEOUT_MS, () => request.destroy(new Error(`GET ${url} timed out`)));
  });
}

// Minimal ustar reader: regular files only, rejects paths escaping the destination.
function extractTar(buf, dest) {
  const destAbs = path.resolve(dest);
  let off = 0;
  let longName = null;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (s, e) => h.toString("utf8", s, e).replace(/\0.*$/s, "");
    let name = str(0, 100);
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(345, 500);
    if (prefix) name = prefix + "/" + name;
    off += 512;
    const data = buf.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    if (type === "L") {
      longName = data.toString("utf8").replace(/\0.*$/s, "");
      continue;
    }
    if (longName) {
      name = longName;
      longName = null;
    }
    if (type === "x" || type === "g") continue;
    if (type !== "0" && type !== "\0" && type !== "5") continue;
    const target = path.resolve(destAbs, name);
    if (target !== destAbs && !target.startsWith(destAbs + path.sep)) {
      throw new Error("unsafe path in archive: " + name);
    }
    if (type === "5") fs.mkdirSync(target, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }
  }
}

async function fetchRelease() {
  const tag = /^v/.test(version) ? version : `v${version}`;
  const base = `https://github.com/${REPO}/releases/download/${tag}`;
  const assetNames = ["wasm", "mp3", "worker"].map((k) => `audio-forge-${k}-${tag}.tgz`);
  const pinFile = path.join(root, "forge.sha256");

  if (args.includes("--pin")) {
    // Owner step: review the printed hashes against the release, then commit forge.sha256.
    const sums = (await get(`${base}/SHA256SUMS`)).toString("utf8");
    fs.writeFileSync(pinFile, buildPinText(sums, assetNames, tag));
    console.log(`forge:fetch: wrote forge.sha256 for ${tag}; review it, then commit`);
    return;
  }

  if (!fs.existsSync(pinFile)) throw new Error("forge.sha256 is missing; run `pnpm forge:fetch --pin` and commit it");
  const pins = parsePins(fs.readFileSync(pinFile, "utf8"));
  const selected = selectAssets(tag, pins, { wasmOnly });
  // every download and hash first: a failure here leaves vendor/ as it was
  const downloads = [];
  for (const { name, dir } of selected) {
    const tgz = await get(`${base}/${name}`);
    verifyPinned(name, tgz, pins);
    downloads.push({ name, dir, tgz });
  }
  clearStamp(vendor);
  for (const { name, dir, tgz } of downloads) {
    const dest = path.join(vendor, dir);
    installAsset({
      name,
      tgz,
      pins,
      dest,
      repo: REPO,
      provenance: verifyProvenance,
      verifyPinned,
      verifyAttestation,
      reset: resetDir,
      extract: (buf, to) => extractTar(zlib.gunzipSync(buf), to),
    });
    if (verifyProvenance) console.log(`forge:fetch: ${name} build attestation verified`);
    console.log(`forge:fetch: ${name} verified against forge.sha256 and extracted to ${path.relative(root, dest)}`);
  }
  writeStamp(vendor, version);
}

if (version === "local") fetchLocal();
else if (ifLocal) {
  const stale = stampProblem(vendor, version);
  if (stale) {
    console.error(`forge:fetch: ${stale}`);
    process.exit(3);
  }
  console.log(`forge:fetch: vendor/ holds ${version}`);
}
else
  fetchRelease().catch((e) => {
    console.error("forge:fetch failed: " + e.message);
    process.exit(1);
  });
