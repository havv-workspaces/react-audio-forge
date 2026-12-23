// Listening to the stems together: every stem is a buffer source started at the same moment from the same place,
// each through its own gain, so that mute and solo change nothing but the gains.
import { RATE } from "./types.ts";
import { mixFrames } from "./wav.ts";

/** Longer tracks are download only: ten minutes of four decoded stems is already close to 850 MB. */
export const MAX_AUDITION_SEC = 600;

/** A time ahead of now, so that every source is ready when it comes. */
const LEAD_SEC = 0.02;

export function gains(tracks: readonly { muted: boolean; solo: boolean }[]): number[] {
  const soloing = tracks.some((t) => t.solo);
  return tracks.map((t) => (!t.muted && (t.solo || !soloing) ? 1 : 0));
}

/** A stem file as floatHeader describes it, a second at a time: no second copy of the whole file in memory. */
export async function loadBuffer(ctx: BaseAudioContext, wav: Blob): Promise<AudioBuffer> {
  const frames = await mixFrames(wav);
  const buffer = ctx.createBuffer(2, Math.max(1, frames), RATE);
  const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  for (let from = 0; from < frames; from += RATE) {
    const pcm = new Float32Array(await wav.slice(44 + from * 8, 44 + Math.min(frames, from + RATE) * 8).arrayBuffer());
    for (let i = 0; i < pcm.length / 2; i++) {
      left[from + i] = pcm[2 * i]!;
      right[from + i] = pcm[2 * i + 1]!;
    }
  }
  return buffer;
}

export class Mixer {
  readonly duration: number;
  onEnd: (() => void) | null = null;
  private readonly nodes: GainNode[];
  private sources: AudioBufferSourceNode[] = [];
  /** Where the track was when it last stopped or started, and the context time of that start. */
  private offset = 0;
  private when = 0;
  private wanted = false;
  private disposed = false;

  constructor(
    private readonly ctx: AudioContext,
    private readonly buffers: readonly AudioBuffer[],
  ) {
    this.duration = Math.max(0, ...buffers.map((b) => b.duration));
    this.nodes = buffers.map(() => {
      const node = ctx.createGain();
      node.connect(ctx.destination);
      return node;
    });
  }

  get playing(): boolean {
    return this.wanted;
  }

  position(): number {
    if (!this.sources.length) return this.offset;
    return Math.min(this.duration, this.offset + Math.max(0, this.ctx.currentTime - this.when));
  }

  async play(): Promise<void> {
    if (this.wanted) return;
    this.wanted = true;
    try {
      await this.ctx.resume();
    } catch (e) {
      this.wanted = false;
      throw e;
    }
    // paused or disposed while the context was waking up, or started by a second call
    if (!this.wanted || this.sources.length) return;
    if (this.offset >= this.duration) this.offset = 0;
    this.start();
  }

  pause(): void {
    this.offset = this.position();
    this.wanted = false;
    this.stop();
  }

  seek(seconds: number): void {
    const to = Math.min(this.duration, Math.max(0, seconds));
    const running = this.sources.length > 0;
    this.stop();
    this.offset = to;
    // `wanted` without sources: play() is still waking the context up
    if (!running && !this.wanted) return;
    if (to >= this.duration) this.finish();
    else if (running) this.start();
  }

  setGains(values: readonly number[]): void {
    this.nodes.forEach((node, i) => (node.gain.value = values[i] ?? 0));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pause();
    this.onEnd = null;
    void this.ctx.close().catch(() => undefined);
  }

  private start(): void {
    this.when = this.ctx.currentTime + LEAD_SEC;
    this.sources = this.buffers.map((buffer, i) => {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.nodes[i]!);
      source.start(this.when, this.offset);
      return source;
    });
    // the stems are all one length: the first speaks for them
    const [first] = this.sources;
    if (first) first.onended = () => this.finish();
  }

  private stop(): void {
    for (const source of this.sources) {
      source.onended = null; // a stop of our own is not the end of the track
      source.stop();
      source.disconnect();
    }
    this.sources = [];
  }

  private finish(): void {
    this.stop();
    this.wanted = false;
    this.offset = this.duration;
    this.onEnd?.();
  }
}
