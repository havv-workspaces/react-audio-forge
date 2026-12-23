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

### Known limits

- On a very quiet stem the export returns about zero where PyTorch returns a faint signal (song 2's bass, about -62 dBFS, is the 0.9 dB above). The unpatched export does the same.
- The plain `wasm` runtime (browsers without JSPI) has not been measured. Neither have phones.
- GPU memory use is close to 4 GiB.
