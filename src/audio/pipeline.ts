// Pulls one file through the wasm stages in chunks. The stages come in as `deps`, so the order of the
// work can be tested without a browser or wasm.
import { MAX_FILE_BYTES } from "../state";
import { mp3Rate } from "./mp3.ts";
import { toCode, type ConvertOptions, type ConvertResult, type Format, type ProcessorOptions } from "./types";

interface Stage {
  free(): void;
}
export interface SourceStage extends Stage {
  sampleRate: number;
  channels: number;
  /** Answers later for a codec the browser decodes. */
  nextPcm(): Float32Array | undefined | Promise<Float32Array | undefined>;
  damaged(): boolean;
  /** How far into the file the decoder has read, 0 to 1. */
  position(): number;
}
export interface ProcessorStage extends Stage {
  outRate: number;
  outChannels: number;
  push(pcm: Float32Array): Float32Array;
  finish(): Float32Array;
}
export interface MeterStage extends Stage {
  push(pcm: Float32Array): void;
  finish(target: number | null): { frames: number; gainDb: number; capped: boolean };
}
export type Ends = [header: Uint8Array, tail: Uint8Array, replaced?: number];
/** The Opus stage answers later: the browser's encoder is asynchronous. */
export interface EncoderStage extends Stage {
  push(pcm: Float32Array): Uint8Array | Promise<Uint8Array>;
  /** `[header, tail]`, and how many bytes at the start of what `push` gave the header takes the place of. */
  finish(): Ends | Promise<Ends>;
}
export interface PipelineDeps {
  openSource(file: File): SourceStage | Promise<SourceStage>;
  processor(rate: number, channels: number, options: ProcessorOptions): ProcessorStage;
  meter(rate: number, channels: number): MeterStage;
  encoder(format: Format, rate: number, channels: number, bits: number, bitrate: number): EncoderStage | Promise<EncoderStage>;
}

/** Output held on the JS heap before it is handed to a Blob, which the browser may keep on disk. */
const FOLD_BYTES = 16 * 1024 * 1024;

class Output {
  private blobs: Blob[] = [];
  private parts: Uint8Array[] = [];
  private held = 0;

  add(part: Uint8Array): void {
    this.parts.push(part);
    this.held += part.length;
    if (this.held >= FOLD_BYTES) this.fold();
  }

  file([header, tail, replaced = 0]: Ends): Blob {
    this.fold();
    const body = new Blob([...this.blobs, tail as BlobPart]);
    return new Blob([header as BlobPart, body.slice(replaced)]);
  }

  private fold(): void {
    this.blobs.push(new Blob(this.parts as BlobPart[]));
    this.parts = [];
    this.held = 0;
  }
}

/** Frees the stages made through it, whatever way the job ends. */
class Stages {
  private readonly made: Stage[] = [];
  keep<T extends Stage>(stage: T): T {
    this.made.push(stage);
    return stage;
  }
  free(): void {
    for (const stage of this.made.splice(0)) stage.free();
  }
}

/** Decodes the whole source through a processor, giving each chunk of its output to `sink`. */
async function pass(stages: Stages, deps: PipelineDeps, file: File, options: (sourceRate: number) => ProcessorOptions, sink: (pcm: Float32Array, p: ProcessorStage) => void | Promise<void>, onPosition: (fraction: number) => void) {
  const source = stages.keep(await deps.openSource(file));
  const processor = stages.keep(deps.processor(source.sampleRate, source.channels, options(source.sampleRate)));
  for (let pcm = await source.nextPcm(); pcm; pcm = await source.nextPcm()) {
    await sink(processor.push(pcm), processor);
    onPosition(source.position());
  }
  await sink(processor.finish(), processor);
  return { damaged: source.damaged() };
}

export async function convert(file: File, o: ConvertOptions, deps: PipelineDeps, onProgress: (fraction: number) => void): Promise<ConvertResult> {
  if (file.size > MAX_FILE_BYTES) return { ok: false, code: "too_large" };
  const format = o.format;

  const stages = new Stages();
  // two passes when the gain or the length of the output must be known before writing
  const passes = o.loudness !== null || o.fadeOut > 0 ? 2 : 1;
  let done = 0;
  const report = (index: number) => (position: number) => {
    // 1 is kept for the finished file
    const next = Math.min((index + position) / passes, 0.99);
    if (next - done >= 0.01) onProgress((done = next));
  };
  // Opus always runs at 48 kHz
  const sampleRate = format === "opus" ? 48_000 : o.sampleRate;
  const trim = { trimStart: o.trimStart, trimEnd: o.trimEnd, channels: o.channels };
  // MP3 carries only some rates, so what to resample to can depend on the source
  const rate = (source: number) => (format === "mp3" ? mp3Rate(sampleRate ?? source) : sampleRate);
  try {
    let gainDb = 0;
    let gainCapped = false;
    let totalOutFrames: number | null = null;
    if (passes === 2) {
      let meter: MeterStage | undefined;
      await pass(
        stages,
        deps,
        file,
        (source) => ({ ...trim, sampleRate: rate(source), gainDb: 0, fadeIn: 0, fadeOut: 0, totalOutFrames: null }),
        (pcm, p) => (meter ??= stages.keep(deps.meter(p.outRate, p.outChannels))).push(pcm),
        report(0),
      );
      const measured = meter!.finish(o.loudness);
      ({ gainDb, capped: gainCapped, frames: totalOutFrames } = measured);
      stages.free();
    }

    const output = new Output();
    let encoder: EncoderStage | undefined;
    const { damaged } = await pass(
      stages,
      deps,
      file,
      (source) => ({ ...trim, sampleRate: rate(source), gainDb, fadeIn: o.fadeIn, fadeOut: o.fadeOut, totalOutFrames }),
      async (pcm, p) => output.add(await (encoder ??= stages.keep(await deps.encoder(format, p.outRate, p.outChannels, o.bits, o.bitrate))).push(pcm)),
      report(passes - 1),
    );
    const blob = output.file(await encoder!.finish());
    onProgress(1);
    return { ok: true, blob, extension: format, gainCapped, damaged };
  } catch (error) {
    if (typeof BroadcastChannel !== "undefined") new BroadcastChannel("diag").postMessage(`pipeline: ${error}`);
    return { ok: false, code: toCode(error) };
  } finally {
    stages.free();
  }
}
