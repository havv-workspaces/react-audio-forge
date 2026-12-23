import { describe, expect, it } from "vitest";
import { externalSource, type DecoderPlatform, type PacketSource } from "./webcodecs";

const opusHead = (preSkip: number) => {
  const h = new Uint8Array(19);
  h.set(new TextEncoder().encode("OpusHead"));
  new DataView(h.buffer).setUint16(10, preSkip, true);
  return Array.from(h);
};
const INFO = { container: "ogg", codec: "opus", sampleRate: 48_000, channels: 2, durationSec: 0.05 as number | null, codecPrivate: opusHead(312) };

/** What the decoder is described with: version 1, 48 kHz, no pre-skip, no gain, mapping family 0. */
const plainHead = (channels: number) => new Uint8Array([79, 112, 117, 115, 72, 101, 97, 100, 1, channels, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]);

/** `n` packets of one byte each: its number. */
function packets(n: number): PacketSource & { freed: boolean } {
  let at = 0;
  return {
    freed: false,
    nextPacket: () => (at < n ? new Uint8Array([at++]) : undefined),
    free() {
      this.freed = true;
    },
  };
}

/** A decoder giving 960 frames a packet, a tick later: the left channel counts frames, the right is -1. */
function platform({ supported = true, failAt = -1, frames = 960, rate = 48_000 } = {}) {
  const log = { configured: null as unknown, maxQueue: 0, closed: false };
  let decoded = 0;
  class Decoder extends EventTarget {
    static isConfigSupported = async () => ({ supported });
    decodeQueueSize = 0;
    state = "unconfigured";
    private last: Promise<void> = Promise.resolve();
    constructor(private readonly init: AudioDecoderInit) {
      super();
    }
    configure(config: AudioDecoderConfig) {
      log.configured = config;
      this.state = "configured";
    }
    decode(chunk: { data: Uint8Array }) {
      log.maxQueue = Math.max(log.maxQueue, ++this.decodeQueueSize);
      this.last = new Promise((done) =>
        setTimeout(() => {
          this.decodeQueueSize--;
          if (chunk.data[0] === failAt) {
            this.state = "closed";
            this.init.error(new DOMException("bad"));
          } else {
            const from = decoded;
            decoded += frames;
            this.init.output({
              numberOfFrames: frames,
              numberOfChannels: 2,
              sampleRate: rate,
              copyTo: (to: Float32Array, o: { planeIndex: number }) => to.forEach((_, i) => (to[i] = o.planeIndex ? -1 : from + i)),
              close() {},
            } as unknown as AudioData);
          }
          this.dispatchEvent(new Event("dequeue"));
          done();
        }),
      );
    }
    async flush() {
      await this.last;
      if (this.state === "closed") throw new DOMException("closed");
    }
    close() {
      log.closed = true;
      this.state = "closed";
    }
  }
  const p: DecoderPlatform = {
    AudioDecoder: Decoder as unknown as typeof AudioDecoder,
    EncodedAudioChunk: class {
      data: Uint8Array;
      constructor(init: { data: Uint8Array }) {
        this.data = init.data;
      }
    } as unknown as typeof EncodedAudioChunk,
  };
  return { platform: p, log };
}

async function drain(source: Awaited<ReturnType<typeof externalSource>>) {
  const out: number[] = [];
  for (let pcm = await source.nextPcm(); pcm; pcm = await source.nextPcm()) out.push(...pcm);
  return out;
}

const open = (info = INFO, n = 5, options?: Parameters<typeof platform>[0]) => {
  const { platform: p, log } = platform(options);
  const wasm = packets(n);
  return { source: externalSource(wasm, info, p, () => 0.5), log, wasm };
};

describe("externalSource", () => {
  it("interleaves, drops the Opus pre-skip and stops at the file's length", async () => {
    const { source, log, wasm } = open();
    const s = await source;
    expect([s.sampleRate, s.channels, s.position(), s.damaged()]).toEqual([48_000, 2, 0.5, false]);
    const out = await drain(s);
    expect(out.length).toBe(2400 * 2);
    expect(out.slice(0, 4)).toEqual([312, -1, 313, -1]);
    expect(out.at(-2)).toBe(312 + 2399);
    expect(log.configured).toEqual({ codec: "opus", sampleRate: 48_000, numberOfChannels: 2, description: plainHead(2) });
    s.free();
    expect([log.closed, wasm.freed]).toEqual([true, true]);
  });

  // WebKit on Linux refuses every Opus packet without a description
  it("describes a mono Opus stream that has no OpusHead of its own", async () => {
    const { source, log } = open({ ...INFO, container: "webm", channels: 1, codecPrivate: null as unknown as number[] });
    await source;
    expect(log.configured).toMatchObject({ description: plainHead(1) });
  });

  it("applies the output gain the OpusHead asks for", async () => {
    const head = opusHead(312);
    // -6 dB in Q7.8, signed little-endian
    [head[16], head[17]] = [0x00, 0xfa];
    const out = await drain(await open({ ...INFO, codecPrivate: head }).source);
    const k = 10 ** (-6 / 20);
    expect(out[0]).toBeCloseTo(312 * k, 2);
    expect(out[1]).toBeCloseTo(-k, 5);
  });

  it("keeps everything after the pre-skip when the length is not known", async () => {
    const webm = { ...INFO, container: "webm", durationSec: null };
    expect((await drain(await open(webm).source)).length).toBe((5 * 960 - 312) * 2);
  });

  it("asks for the AAC profile the file names, and takes the rate the decoder gives", async () => {
    const aac = { ...INFO, container: "m4a", codec: "aac", sampleRate: 22_050, codecPrivate: [0x2b, 0x92] };
    const { source, log } = open(aac, 2, { rate: 44_100 });
    const s = await source;
    expect(s.sampleRate).toBe(44_100);
    expect((await drain(s)).length).toBe(2 * 960 * 2);
    expect(log.configured).toMatchObject({ codec: "mp4a.40.5", sampleRate: 22_050, numberOfChannels: 2, description: new Uint8Array([0x2b, 0x92]) });
  });

  it("does not queue far ahead of the decoder", async () => {
    const { source, log } = open({ ...INFO, durationSec: null }, 200);
    await drain(await source);
    expect(log.maxQueue).toBeLessThanOrEqual(9);
  });

  it("calls a codec the browser refuses, or a browser without WebCodecs, unsupported", async () => {
    const refused = open(INFO, 5, { supported: false });
    await expect(refused.source).rejects.toThrow("unsupported");
    expect(refused.wasm.freed).toBe(true);
    await expect(externalSource(packets(1), INFO, {} as DecoderPlatform, () => 0)).rejects.toThrow("unsupported");
  });

  it("calls a packet the decoder cannot take corrupt, and frees both", async () => {
    const { source, wasm } = open({ ...INFO, durationSec: null }, 50, { failAt: 20 });
    const s = await source;
    await expect(drain(s)).rejects.toThrow("corrupt");
    s.free();
    expect(wasm.freed).toBe(true);
  });

  it("finds no audio in a file whose packets give none", async () => {
    await expect(open(INFO, 0).source).rejects.toThrow("no_audio");
  });
});
