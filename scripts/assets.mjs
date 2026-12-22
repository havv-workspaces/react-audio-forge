// Which release tarballs belong in vendor/ and where they go: the browser package (wasm), the LAME MP3 encoder
// (wasm-mp3, fetched by the app only for MP3 output) and the Worker bundle, which is the server side.
export function selectAssets(tag, pins, { wasmOnly }) {
  const all = [
    { name: `audio-forge-wasm-${tag}.tgz`, dir: "wasm" },
    { name: `audio-forge-mp3-${tag}.tgz`, dir: "wasm-mp3" },
    { name: `audio-forge-worker-${tag}.tgz`, dir: "worker", server: true },
  ];
  const wanted = all.filter((a) => !(wasmOnly && a.server));
  const missing = wanted.filter((a) => !pins.has(a.name));
  if (missing.length > 0) throw new Error(`forge.sha256 does not pin ${missing.map((m) => m.name).join(", ")}`);
  return wanted;
}
