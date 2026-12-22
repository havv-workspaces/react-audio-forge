# react-audio-forge

[Tiếng Việt](README.vi.md)

The web app of audio-forge: an audio tool that runs in the browser; files never leave the device.

Status: early. The shell is in place; conversion and stem splitting are not written yet.

Needs Node 22.18 or newer, pnpm 12, the private shared library at `../../shared`, and the Rust repo at `../../../rust/apps/audio-forge` with its wasm package built.

```sh
pnpm install --ignore-workspace
pnpm dev      # http://localhost:5190
pnpm test
pnpm e2e      # Microsoft Edge
```

MIT, Copyright Vu Van Ha.
