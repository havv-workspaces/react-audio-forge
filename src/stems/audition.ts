// Play and seek as the page asks for them. The AudioContext is made, and the stems are loaded into memory, only when
// play is first pressed; until then the position and the gains are just remembered.
import { loadBuffer, Mixer } from "./mixer.ts";

export interface AuditionDeps {
  makeContext: () => AudioContext;
  load: (ctx: BaseAudioContext, wav: Blob) => Promise<AudioBuffer>;
}

const browser: AuditionDeps = { makeContext: () => new AudioContext({ sampleRate: 44_100 }), load: loadBuffer };

export class Audition {
  /** Called when playing starts or stops. */
  onChange: (() => void) | null = null;
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private loading = false;
  private wanted = false;
  private disposed = false;
  private offset = 0;
  private values: readonly number[];

  constructor(
    private readonly files: readonly Blob[],
    readonly duration: number,
    private readonly deps: AuditionDeps = browser,
  ) {
    this.values = files.map(() => 1);
  }

  get playing(): boolean {
    return this.mixer ? this.mixer.playing : this.wanted;
  }

  position(): number {
    return this.mixer ? this.mixer.position() : this.offset;
  }

  seek(seconds: number): void {
    if (this.mixer) this.mixer.seek(seconds);
    else this.offset = Math.min(this.duration, Math.max(0, seconds));
  }

  setGains(values: readonly number[]): void {
    this.values = values;
    this.mixer?.setGains(values);
  }

  pause(): void {
    if (!this.playing) return;
    this.wanted = false;
    this.mixer?.pause();
    this.onChange?.();
  }

  /** Call from a click: a browser starts an audio context only for one. */
  async toggle(): Promise<void> {
    if (this.disposed) return;
    if (this.playing) return this.pause();
    this.wanted = true;
    try {
      if (this.mixer) {
        const started = this.mixer.play();
        this.onChange?.();
        await started;
      } else {
        this.onChange?.();
        // a press while the stems are loading only changes what happens when they have
        if (!this.loading) await this.open();
      }
    } finally {
      this.onChange?.();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.wanted = false;
    this.onChange = null;
    if (this.mixer) this.mixer.dispose();
    else void this.ctx?.close().catch(() => undefined);
  }

  private async open(): Promise<void> {
    this.loading = true;
    try {
      const ctx = (this.ctx = this.deps.makeContext());
      // still inside the click that asked for this
      void ctx.resume().catch(() => undefined);
      const buffers: AudioBuffer[] = [];
      for (const file of this.files) {
        buffers.push(await this.deps.load(ctx, file));
        if (this.disposed) return;
      }
      const mixer = new Mixer(ctx, buffers);
      mixer.onEnd = () => this.onChange?.();
      mixer.setGains(this.values);
      mixer.seek(this.offset);
      this.mixer = mixer;
      if (this.wanted) await mixer.play();
    } catch (e) {
      this.wanted = false;
      // the stems went, and their files with them, while they were being read
      if (this.disposed) return;
      if (!this.mixer) {
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null;
      }
      throw e;
    } finally {
      this.loading = false;
    }
  }
}
