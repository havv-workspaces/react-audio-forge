import { describe, expect, it } from "vitest";
import { opusEncoder, opusSupported, type OpusPlatform } from "./opus";

const text = (s: string) => new TextEncoder().encode(s);

/** An encoder that emits one 20 ms packet for every 960 frames, a tick after they are given. */
interface Fake {
  preSkip?: number;
  fail?: boolean;
  /** What every packet holds, and the duration the encoder claims for it. */
  packet?: number[];
  duration?: number;
}
function fakePlatform({ preSkip, fail, packet = [0xfc, 0xff, 0xfe], duration = 20_000 }: Fake = {}) {
  const log = { given: 0, maxQueue: 0, configured: null as unknown, muxed: [] as number[], finished: -1, preSkip: -1 };
  class Encoder extends EventTarget {
    encodeQueueSize = 0;
    state = "unconfigured";
    private buffered = 0;
    private described = false;
    constructor(private readonly init: AudioEncoderInit) {
      super();
    }
    configure(config: AudioEncoderConfig) {
      log.configured = config;
      this.state = "configured";
    }
    encode(data: { numberOfFrames: number }) {
      if (this.state === "closed") throw new DOMException("closed", "InvalidStateError");
      log.given += data.numberOfFrames;
      this.buffered += data.numberOfFrames;
      log.maxQueue = Math.max(log.maxQueue, ++this.encodeQueueSize);
      setTimeout(() => {
        if (fail) {
          if (this.state === "closed") return;
          // as the spec has it: the queue is reset and announced before the error is reported
          this.state = "closed";
          this.encodeQueueSize = 0;
          this.dispatchEvent(new Event("dequeue"));
          setTimeout(() => this.init.error(new DOMException("boom")));
          return;
        }
        this.encodeQueueSize--;
        for (; this.buffered >= 960; this.buffered -= 960) this.emit();
        this.dispatchEvent(new Event("dequeue"));
      });
    }
    async flush() {
      await new Promise((r) => setTimeout(r, 5));
      if (this.buffered) this.emit();
      this.buffered = 0;
    }
    close() {
      this.state = "closed";
    }
    private emit() {
      const head = new Uint8Array(19);
      new DataView(head.buffer).setUint16(10, preSkip ?? 0, true);
      const meta = !this.described && preSkip !== undefined ? { decoderConfig: { codec: "opus", sampleRate: 48_000, numberOfChannels: 2, description: head } } : {};
      this.described = true;
      this.init.output({ byteLength: packet.length, duration, copyTo: (to: Uint8Array) => to.set(packet) } as unknown as EncodedAudioChunk, meta);
    }
  }
  const platform: OpusPlatform = {
    AudioEncoder: Object.assign(Encoder, { isConfigSupported: async () => ({ supported: true }) }) as unknown as typeof AudioEncoder,
    AudioData: class {
      numberOfFrames: number;
      constructor(init: AudioDataInit) {
        this.numberOfFrames = init.numberOfFrames;
      }
      close() {}
    } as unknown as typeof AudioData,
    muxer: (_channels, skip) => {
      log.preSkip = skip;
      return {
        push: (_packet: Uint8Array, frames: number) => (log.muxed.push(frames), text("p")),
        finish: (frames: number) => ((log.finished = frames), text("end")),
        free() {},
      };
    },
  };
  return { platform, log };
}

const join = (parts: Uint8Array[]) => parts.map((p) => new TextDecoder().decode(p)).join("");

async function encode(frames: number, options?: Parameters<typeof fakePlatform>[0]) {
  const { platform, log } = fakePlatform(options);
  const stage = opusEncoder(2, 96, platform);
  const out = [await stage.push(new Float32Array(frames * 2))];
  const [header, tail] = await stage.finish();
  stage.free();
  return { log, file: join([header, ...out, tail]) };
}

describe("opusEncoder", () => {
  it("encodes at 48 kHz, pads by the pre-skip and tells the muxer the real length", async () => {
    const { log, file } = await encode(48_000);
    expect(log.configured).toMatchObject({ codec: "opus", sampleRate: 48_000, numberOfChannels: 2, bitrate: 96_000 });
    expect(log.given).toBe(48_000 + 312);
    expect(log.finished).toBe(48_000);
    expect(log.muxed).toEqual(Array(51).fill(960));
    expect(file).toBe("p".repeat(51) + "end");
  });

  it("takes the pre-skip from the encoder's OpusHead", async () => {
    const { log } = await encode(9600, { preSkip: 156 });
    expect(log.preSkip).toBe(156);
    expect(log.given).toBe(9600 + 156);
  });

  it("does not queue far ahead of the encoder", async () => {
    const { log } = await encode(48_000 * 5);
    expect(log.maxQueue).toBeLessThanOrEqual(9);
  });

  it("works for a clip shorter than one packet", async () => {
    const { log, file } = await encode(100);
    expect(log.finished).toBe(100);
    expect(file).toBe("pend");
  });

  // the TOC byte names the frame size and how many frames follow (RFC 6716, 3.1)
  it.each([
    ["one 20 ms CELT frame", [0xfc], 960],
    ["one 60 ms SILK frame", [3 << 3], 2880],
    ["two 10 ms hybrid frames", [(12 << 3) | 1], 960],
    ["eight 2.5 ms CELT frames", [(16 << 3) | 3, 8], 960],
  ])("counts %s from the packet, not from the duration the encoder claims", async (_name, packet, frames) => {
    const { log } = await encode(960, { packet, duration: 27_563 });
    expect(new Set(log.muxed)).toEqual(new Set([frames]));
  });

  it("fails with encode_failed when the browser's encoder does", async () => {
    await expect(encode(48_000, { fail: true })).rejects.toThrow("encode_failed");
  });
});

describe("opusSupported", () => {
  it("is false without WebCodecs, and follows what the browser says", async () => {
    expect(await opusSupported(undefined)).toBe(false);
    expect(await opusSupported(fakePlatform().platform.AudioEncoder)).toBe(true);
    expect(await opusSupported({ isConfigSupported: async () => Promise.reject(new Error("no")) } as unknown as typeof AudioEncoder)).toBe(false);
  });
});
