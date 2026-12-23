# Models

Every model is pinned in `models.lock` (URL, size, SHA-256, licence) and served from this site's own origin. Nothing is fetched from a third party while the app runs.

## htdemucs (stem separation)

| | |
|---|---|
| Model | HTDemucs (Demucs v4), 4 stems: drums, bass, other, vocals |
| Licence | MIT, Meta Platforms (`licenses/htdemucs.LICENSE`) |
| ONNX export | [StemSplitio/htdemucs-onnx](https://huggingface.co/StemSplitio/htdemucs-onnx), revision `d54ed9eb60e258ea82131c6ee14578628816456a`, `htdemucs_fp16weights.onnx` (165,612,636 bytes, SHA-256 `d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a`). Its README states MIT; the repository has no LICENSE file. The terms of the training data have not been reviewed |
| Change | every float64 value rewritten as float32 (`models/htdemucs/patch_f64.py`, 342 values): as published, the file does not create a WebGPU session |
| Served file | 160,042,068 bytes, SHA-256 `f29ce0e6128765ae7dfe7d3a8ff215e966815ed5b45611a720d9c7d0682d4f10` |
| Contract | input `mix` [1, 2, 343980] (44.1 kHz stereo, 7.8 s, normalised) to output `stems` [1, 4, 2, 343980]; STFT and iSTFT are inside the graph |

### Measurements before adoption (2026-12-22)

Machine: RTX 5060, driver 610.88, Microsoft Edge, ONNX Runtime Web 1.31.1. Songs: three, first 240 s. Reference: PyTorch demucs 4.0.1 `htdemucs` on the same segment inputs.

WebGPU:

| file (patched) | session ms | first segment ms | warm median segment ms | x-realtime warm | peak VRAM delta MiB | NaN |
|---|---|---|---|---|---|---|
| fp32 weights (~316 MB) | 4669-7085 | 1775-2051 | 766-779 | 7.4-7.5 | 3765-3860 | 0 |
| fp16 weights (this file) | 4358-5687 | 1757-2099 | 756-763 | 7.5-7.6 | 3693-3918 | 0 |

SNR in dB against PyTorch (per segment, energy weighted), drums / bass / other / vocals; the two files are within 1 dB of each other: song 1 58.6 / 39.2 / 42.9 / 51.0; song 2 46.8 / 0.9 / 50.4 / 55.8; song 3 52.6 / 46.5 / 51.0 / 56.7.

CPU (wasm provider, `jspi` runtime, 30 s of song 1, same machine while another build was running):

| file | threads | session ms | warm median segment ms | x-realtime warm |
|---|---|---|---|---|
| fp32 weights | 4 | 10954 | 6785 | 0.73 |
| fp16 weights | 4 | 11205 | 6897 | 0.73 |
| fp16 weights | 8 | 12225 | 6058 | 0.76 |

With graph optimisation on, the CPU run fails with `std::bad_alloc`; it runs with `graphOptimizationLevel: "disabled"`, `enableCpuMemArena: false`, `enableMemPattern: false`.

### Measurements in the app (2026-12-23)

Machine: AMD Ryzen 5 5600X, 32 GB RAM, RTX 5060 8 GB (driver 610.88), Windows 11, Microsoft Edge 159.0.4402.72, ordinary desktop programs open. The built app served by `wrangler dev --local` (COOP/COEP), the real model. Songs: the three of the spike, first 240 s. Run with `e2e/stems-real.spec.ts` (its header lists the variables):

```sh
pnpm build && pnpm exec wrangler dev --local --port 8798
STEMS_REAL=1 STEMS_VRAM=1 STEMS_PROFILE=<dir> PLAYWRIGHT_BASE_URL=http://localhost:8798 STEMS_SONGS="song1.240s.wav;song2.240s.wav;song3.240s.wav" \
  STEMS_REFERENCE=<spike references> pnpm exec playwright test stems-real --project=edge --workers=1
```

Run it twice with the same `STEMS_PROFILE`: the first run also downloads the model.

WebGPU, 4 stems, 240 s songs (42 segments). Whole job = from the press to the stems on screen, model already downloaded: decoding, session, segments, writing.

| song | whole job s | median segment ms | VRAM over the level before, MiB | SNR dB (level dBFS): vocals | drums | bass | other |
|---|---|---|---|---|---|---|---|
| 1 | 42.6 | 827 | 3673 | 52.1 (-21.2) | 60.0 (-14.2) | 41.3 (-16.5) | 44.7 (-18.9) |
| 2 | 42.1 | 835 | 3675 | 56.4 (-19.1) | 47.7 (-30.9) | 0.9 (-62.0) | 51.4 (-16.7) |
| 3 | 42.2 | 829 | 3661 | 57.8 (-19.9) | 53.5 (-26.9) | 50.8 (-20.1) | 54.1 (-20.1) |

SNR is against the PyTorch stems of the whole song (32-bit float, so this covers normalisation and overlap-add). Every stem above -30 dBFS passes 25 dB. That is about 5.7x real time for the whole job, 7x while segments run.

Little video memory: with another process holding it so that 3,326 MiB were free, song 1 took 68.2 s (median segment 1407 ms) with the same SNR: the GPU only slowed down, no error and no move to the CPU. Less free memory than that was not tried.

CPU, 4 stems, 30 s of song 1 (6 segments), SNR 41.5-59.3 dB in each run:

| browser | runtime | whole job s | median segment ms | x-realtime of the segments |
|---|---|---|---|---|
| Edge 159 | `jspi` | 46.3, 52.5 | 5481, 5483 | 1.07 |
| Firefox 159 (Playwright's build), JSPI off | `wasm` | 64.3 | 6205 | 0.94 |
| Firefox 159 (Playwright's build) | `jspi` | 65.4, 66.4 | 6257, 6283 | 0.93 |

Firefox with the `jspi` runtime logs `uncaught exception: undefined` from `ort-wasm-simd-threaded.jspi.mjs` three times a run; the stems are right. The app therefore runs Firefox on the CPU with the `wasm` runtime. The GPU path in Firefox (`jspi` with WebGPU) has not been tried.

Long tracks, WebGPU, 4 stems (private memory of Edge's processes, `Win32_Process.PrivatePageCount`; the mixer figures are the spec's (`STEMS_MIXER=1`), the peaks of the 20-minute run were sampled every 3 s by a separate script beside it):

| track | whole job s | page's renderer MiB | all processes MiB |
|---|---|---|---|
| 599.9 s, then the mixer playing | 93.7 | 1140 while playing | 1504 while playing |
| 1199.9 s | 183 | 4233 at most | 8896 at most |

The renderer stays near 4 GB while the GPU splits, however long the track (samples every 3 s over the 20-minute run); just after the 10-minute split it was 4021 MiB. The ZIP of the four FLAC stems of the 20-minute track: 92 s, 300 MB.

### Known limits

- On a very quiet stem the export returns about zero where PyTorch returns a faint signal (song 2's bass, about -62 dBFS, is the 0.9 dB above). The unpatched export does the same.
- Not measured: phones, Safari, a release build of Firefox, Linux and macOS, other graphics cards, WebGPU outside Edge.
- GPU memory use is close to 4 GiB, and so is the memory of the page while the GPU splits.
