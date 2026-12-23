# Models

Every model is pinned in `models.lock` (URL, size, SHA-256, licence) and served from this site's own origin. Nothing is fetched from a third party while the app runs.

## htdemucs (stem separation)

| | |
|---|---|
| Model | HTDemucs (Demucs v4), 4 stems: drums, bass, other, vocals |
| Licence | MIT, Meta Platforms (`licenses/htdemucs.LICENSE`) |
| ONNX export | [StemSplitio/htdemucs-onnx](https://huggingface.co/StemSplitio/htdemucs-onnx), revision `d54ed9eb60e258ea82131c6ee14578628816456a`, `htdemucs_fp16weights.onnx` (165,612,636 bytes, SHA-256 `d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a`). Its README states MIT; the repository has no LICENSE file. The terms of the training data have not been reviewed |
| Change | every float64 value rewritten as float32 (`models/htdemucs/patch_f64.py`, 342 values): as published, the file does not create a WebGPU session |
| Second change | every value that follows from tensor shapes alone computed in advance (`models/htdemucs/fold_shapes.py`; 24,917 nodes to 1,542, outputs identical on the CPU) |
| Served file | 161,726,509 bytes, SHA-256 `7c59549365c38e9621912ca7787a93b6ebd0a8e4d4a2ec109c23c11523c505fb` |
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

### Memory of the page, and why the file is folded (2026-12-23)

With the file that only has the float64 change (160,042,068 bytes), the inference worker's wasm heap grew to 3,707 MiB while the session was built and stayed until the worker ended: the page's process peaked at 6,425 MiB and held about 4,200 MiB while splitting. The export unrolls the inverse STFT's overlap-add into 680 `ScatterND` steps; ONNX Runtime folds them and keeps every intermediate (3,432 MiB of tensors). Wasm memory does not shrink.

Turning the folding off instead (`graphOptimizationLevel: "disabled"`) gave a 406 MiB heap but a session of 12-14 s instead of 4 s and segments about 20% slower.

| WebGPU, 4 stems, 240 s | before | folded file |
|---|---|---|
| wasm heap of the inference worker, MiB | 3707 | 801 |
| page's process, peak / while splitting, MiB | 6425 / about 4200 | 1550 / about 1400 |
| session, s | 4.1 | 1.7 |
| median segment ms | 827-835 | 820-828 |

SNR against PyTorch is the same to 0.1 dB for all three songs, and video memory is unchanged (3,611-3,826 MiB).

CPU with the folded file (Edge, `jspi`, 30 s of song 1): 38.2 and 38.1 s for the whole job, median segment 5,208 and 5,234 ms, the same SNR in both, page's process about 2,700 MiB. CPU memory was not measured with the earlier file; Firefox was not measured again.

### Measurements in the app (2026-12-23)

These were taken with the file before the folding (160,042,068 bytes).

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
- GPU memory use is close to 4 GiB.
