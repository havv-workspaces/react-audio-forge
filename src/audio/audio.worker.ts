/// <reference lib="webworker" />
// One job at a time. The file is read in the pieces the wasm asks for; it is never loaded whole.
import init, { Encoder, Meter, OggOpus, probe, Processor, Source } from "../../vendor/wasm/audio_forge_wasm.js";
import { opusEncoder } from "./opus";
import { convert, type PipelineDeps } from "./pipeline";
import { position } from "./reads";
import { toCode, type Info, type Request, type Response } from "./types";
import { externalSource } from "./webcodecs";

const ready = init();
const post = (r: Response) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(r);

/** `read(offset, len)` over a File, noting where the decoder is. */
function reads(file: File) {
  const reader = new FileReaderSync();
  const at = position(file.size);
  return {
    read: (offset: number, len: number) => {
      at.read(offset, len);
      return new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + len)));
    },
    position: at.fraction,
  };
}

const deps: PipelineDeps = {
  openSource(file) {
    const { read, position } = reads(file);
    const source = new Source(file.size, read);
    const info = source.info() as Info;
    if (info.external) {
      const packets = { nextPacket: () => source.nextPacket(), free: () => source.free() };
      return externalSource(packets, { ...info, codecPrivate: info.codecPrivate ?? null }, { AudioDecoder: self.AudioDecoder, EncodedAudioChunk: self.EncodedAudioChunk }, position);
    }
    return {
      sampleRate: info.sampleRate,
      channels: info.channels,
      position,
      nextPcm: () => source.nextPcm(),
      damaged: () => source.damaged(),
      free: () => source.free(),
    };
  },
  processor: (rate, channels, options) => new Processor(rate, channels, options),
  meter: (rate, channels) => new Meter(rate, channels),
  encoder(format, rate, channels, bits, bitrate) {
    // the pipeline has resampled to 48 kHz for Opus
    if (format === "opus")
      return opusEncoder(channels, bitrate, {
        AudioEncoder: self.AudioEncoder,
        AudioData: self.AudioData,
        muxer: (ch, preSkip) => new OggOpus(ch, preSkip, 48_000),
      });
    const encoder = Encoder[format](rate, channels, bits);
    return {
      push: (pcm) => encoder.push(pcm),
      finish: () => encoder.finish() as [Uint8Array, Uint8Array],
      free: () => encoder.free(),
    };
  },
};

self.onmessage = async (e: MessageEvent<Request>) => {
  const request = e.data;
  const { id, file } = request;
  try {
    await ready;
    if (request.kind === "probe") {
      post({ id, kind: "probe", ok: true, info: probe(file.size, reads(file).read) });
      return;
    }
    const result = await convert(file, request.options, deps, (fraction) => post({ id, kind: "progress", fraction }));
    post(result.ok ? { id, kind: "convert", ...result } : { id, ...result });
  } catch (error) {
    post({ id, ok: false, code: toCode(error) });
  }
};
