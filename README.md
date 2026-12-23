# react-audio-forge

[Tiếng Việt](README.vi.md)

The web app of audio-forge: an audio tool that runs in the browser; files never leave the device.

The only thing sent is an anonymous counter per finished or failed conversion or split: source format, output format (or `stems2`/`stems4`), and whether it worked. No file name, size or content; nothing when Do Not Track or Global Privacy Control is on. Cancelled ones are not counted.

Status: early. Converts to WAV, FLAC, Opus and MP3, and splits a song into 2 stems (vocals, instrumental) or 4 (vocals, drums, bass, other).

Splitting runs HTDemucs (MIT) with ONNX Runtime in the browser, on the GPU (WebGPU) or, on a desktop, on the CPU. The first split downloads the model (about 153 MB) from this site and keeps it on the device. One song at a time, up to 20 minutes; up to 10 minutes it can also be played here with solo and mute. The model: [docs/models.md](docs/models.md).

Three looks to switch between (Vinyl, Headphones, Notebook), the same controls in each: they live in `src/skins/`, one folder per look. A change of look keeps the files, the options and any conversion under way. The fonts and pictures are self-hosted.

MP3 is written by LAME (GNU LGPL), a separate wasm file fetched only for MP3; see `public/licenses/lame.txt`.

Needs Node 22.18 or newer, pnpm 12, the private shared library at `../../shared`, and the Rust repo at `../../../rust/apps/audio-forge` with both wasm builds: the wasm-pack package and `wasm-mp3` (needs wasi-sdk; see its README).

The Rust artifacts are placed in `vendor/` by `pnpm forge:fetch`. `forge.version` says from where: `local` copies the builds of the Rust repo (the Worker too, when built with `worker-build --release crates/worker`); a release tag such as `v0.1.0` downloads that Release, after `pnpm forge:fetch --pin` wrote its hashes to `forge.sha256`. A released version is fetched by running `pnpm forge:fetch` yourself.

```sh
pnpm install --ignore-workspace --allow-build "esbuild,workerd,!protobufjs"
pnpm dev      # http://localhost:5190
pnpm test
pnpm e2e      # Microsoft Edge
```

Testing against the real Worker and headers, and deploying: [docs/deploy.md](docs/deploy.md).

MIT, Copyright Vu Van Ha.
