import { describe, expect, it, vi } from "vitest";
import { gains, loadBuffer, MAX_AUDITION_SEC, Mixer } from "./mixer";
import { RATE } from "./types";
import { floatHeader } from "./wav";

describe("gains", () => {
  const t = (muted = false, solo = false) => ({ muted, solo });
  it("plays every track that is not muted while nothing is soloed", () => {
    expect(gains([t(), t(true), t()])).toEqual([1, 0, 1]);
  });
  it("plays only the soloed tracks that are not muted", () => {
    expect(gains([t(false, true), t(), t(true, true)])).toEqual([1, 0, 0]);
  });
});

describe("loadBuffer", () => {
  it("splits the channels of a stem, one second of the file at a time", async () => {
    const frames = 2 * RATE + 10;
    const pcm = Float32Array.from({ length: 2 * frames }, (_, i) => (i % 2 ? -(i >> 1) : i >> 1) / frames);
    const wav = new Blob([floatHeader(frames) as BlobPart, pcm]);
    const slice = vi.spyOn(wav, "slice");
    const channels = [new Float32Array(frames), new Float32Array(frames)];
    const createBuffer = vi.fn(() => ({ getChannelData: (c: number) => channels[c]! }));
    await loadBuffer({ createBuffer } as unknown as BaseAudioContext, wav);
    expect(createBuffer).toHaveBeenCalledWith(2, frames, RATE);
    expect(channels[0]).toEqual(pcm.filter((_, i) => i % 2 === 0));
    expect(channels[1]).toEqual(pcm.filter((_, i) => i % 2 === 1));
    for (const [from, to] of slice.mock.calls.filter(([from]) => from! >= 44)) expect(to! - from!).toBeLessThanOrEqual(RATE * 8);
  });
  it("allows ten minutes of audition", () => {
    expect(MAX_AUDITION_SEC).toBe(600);
  });
});

function fakeContext() {
  const sources: { buffer: unknown; started?: [number, number]; stopped: boolean; onended: (() => void) | null }[] = [];
  const nodes: { gain: { value: number } }[] = [];
  const ctx = {
    currentTime: 5,
    destination: {},
    closed: false,
    resume: async () => undefined,
    close: async () => void (ctx.closed = true),
    createGain: () => {
      const node = { gain: { value: 1 }, connect: () => undefined };
      nodes.push(node);
      return node;
    },
    createBufferSource: () => {
      const source = {
        buffer: null as unknown,
        started: undefined as [number, number] | undefined,
        stopped: false,
        onended: null as (() => void) | null,
        connect: () => undefined,
        disconnect: () => undefined,
        start: (when: number, offset: number) => void (source.started = [when, offset]),
        stop: () => void (source.stopped = true),
      };
      sources.push(source);
      return source;
    },
  };
  return { ctx, sources, nodes };
}

function mixer() {
  const fake = fakeContext();
  const buffers = [{ duration: 30 }, { duration: 30 }] as AudioBuffer[];
  return { ...fake, mixer: new Mixer(fake.ctx as unknown as AudioContext, buffers) };
}
/** Time passes until the music has played for `seconds` since the last start. */
const pass = (m: ReturnType<typeof mixer>, seconds: number) => (m.ctx.currentTime = m.sources.at(-1)!.started![0] + seconds);

describe("Mixer", () => {
  it("starts every stem at the same moment and place", async () => {
    const m = mixer();
    await m.mixer.play();
    expect(m.sources).toHaveLength(2);
    expect(m.sources[0]!.started).toEqual(m.sources[1]!.started);
    expect(m.sources[0]!.started![1]).toBe(0);
    expect(m.sources[0]!.started![0]).toBeGreaterThanOrEqual(5);
    expect(m.mixer.playing).toBe(true);
    expect(m.mixer.duration).toBe(30);
    await m.mixer.play(); // already playing: nothing new
    expect(m.sources).toHaveLength(2);
  });

  it("goes on from where it was paused", async () => {
    const m = mixer();
    await m.mixer.play();
    pass(m, 7);
    m.mixer.pause();
    expect(m.sources.every((s) => s.stopped)).toBe(true);
    m.ctx.currentTime += 100;
    expect(m.mixer.position()).toBeCloseTo(7, 9);
    await m.mixer.play();
    expect(m.sources[2]!.started![1]).toBeCloseTo(7, 9);
    pass(m, 1);
    expect(m.mixer.position()).toBeCloseTo(8, 9);
  });

  it("seeks while playing and while paused, and stops at the end", async () => {
    const m = mixer();
    m.mixer.seek(12);
    expect(m.mixer.position()).toBe(12);
    expect(m.sources).toHaveLength(0);
    await m.mixer.play();
    m.mixer.seek(20);
    expect(m.sources.slice(2).map((s) => s.started![1])).toEqual([20, 20]);
    const ended = vi.fn();
    m.mixer.onEnd = ended;
    m.mixer.seek(99);
    expect(m.mixer.position()).toBe(30);
    expect(m.mixer.playing).toBe(false);
    expect(ended).toHaveBeenCalledTimes(1);
    m.mixer.seek(-4);
    expect(m.mixer.position()).toBe(0);
  });

  it("says when the track has played to its end, and starts over on the next play", async () => {
    const m = mixer();
    const ended = vi.fn();
    m.mixer.onEnd = ended;
    await m.mixer.play();
    pass(m, 30);
    m.sources[0]!.onended!();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(m.mixer.playing).toBe(false);
    expect(m.mixer.position()).toBe(30);
    await m.mixer.play();
    expect(m.sources.at(-1)!.started![1]).toBe(0);
  });

  it("does not take a stop of its own for the end", async () => {
    const m = mixer();
    const ended = vi.fn();
    m.mixer.onEnd = ended;
    await m.mixer.play();
    const first = m.sources[0]!;
    m.mixer.pause();
    first.onended?.();
    expect(ended).not.toHaveBeenCalled();
  });

  it("mutes without new nodes", async () => {
    const m = mixer();
    await m.mixer.play();
    m.mixer.setGains([0, 1]);
    expect(m.nodes.map((n) => n.gain.value)).toEqual([0, 1]);
    expect(m.sources).toHaveLength(2);
    expect(m.nodes).toHaveLength(2);
  });

  it("does not start if paused or disposed while the context was waking up", async () => {
    const paused = mixer();
    const first = paused.mixer.play();
    paused.mixer.pause();
    await first;
    expect(paused.sources).toHaveLength(0);
    const gone = mixer();
    const second = gone.mixer.play();
    gone.mixer.dispose();
    await second;
    expect(gone.sources).toHaveLength(0);
  });

  it("can play after the context failed to wake", async () => {
    const m = mixer();
    m.ctx.resume = async () => Promise.reject(new Error("device"));
    await expect(m.mixer.play()).rejects.toThrow("device");
    expect(m.mixer.playing).toBe(false);
    m.ctx.resume = async () => undefined;
    await m.mixer.play();
    expect(m.sources).toHaveLength(2);
  });

  it("stays at the end when sought there while the context was waking up", async () => {
    const m = mixer();
    const ended = vi.fn();
    m.mixer.onEnd = ended;
    const playing = m.mixer.play();
    m.mixer.seek(99);
    await playing;
    expect(m.sources).toHaveLength(0);
    expect(m.mixer.playing).toBe(false);
    expect(m.mixer.position()).toBe(30);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("disposes once, however often it is asked to", () => {
    const m = mixer();
    const close = vi.fn(async () => undefined);
    m.ctx.close = close;
    m.mixer.dispose();
    m.mixer.dispose();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("closes the context when disposed", async () => {
    const m = mixer();
    await m.mixer.play();
    m.mixer.dispose();
    expect(m.sources.every((s) => s.stopped)).toBe(true);
    expect(m.ctx.closed).toBe(true);
  });
});
