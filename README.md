# react-audio-forge

[Tiếng Việt](README.vi.md)

The web app of audio-forge: an audio tool that runs in the browser; files never leave the device.

Status: early. Converts to WAV, FLAC, Opus and MP3; stem splitting is not written yet.

MP3 is written by LAME (GNU LGPL), a separate wasm file fetched only for MP3; see `public/licenses/lame.txt`.

Needs Node 22.18 or newer, pnpm 12, the private shared library at `../../shared`, and the Rust repo at `../../../rust/apps/audio-forge` with both wasm builds: the wasm-pack package and `wasm-mp3` (needs wasi-sdk; see its README).

```sh
pnpm install --ignore-workspace
pnpm dev      # http://localhost:5190
pnpm test
pnpm e2e      # Microsoft Edge
```

MIT, Copyright Vu Van Ha.
