import { describe, expect, it } from "vitest";
import { Audition } from "./audition";

function setup() {
  const made: { closed: number; sources: { at: number; stopped: boolean }[]; gains: { gain: { value: number } }[] }[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const audition = new Audition([new Blob(), new Blob()], 10, {
    makeContext: () => {
      const context = { closed: 0, sources: [] as { at: number; stopped: boolean }[], gains: [] as { gain: { value: number } }[] };
      made.push(context);
      return {
        currentTime: 0,
        destination: {},
        resume: async () => undefined,
        close: async () => void context.closed++,
        createGain: () => {
          const node = { gain: { value: 1 }, connect: () => undefined };
          context.gains.push(node);
          return node;
        },
        createBufferSource: () => {
          const source = { at: -1, stopped: false, buffer: null, onended: null, connect: () => undefined, disconnect: () => undefined, start: (_: number, at: number) => (source.at = at), stop: () => (source.stopped = true) };
          context.sources.push(source);
          return source;
        },
      } as unknown as AudioContext;
    },
    load: async () => {
      await gate;
      return { duration: 10 } as AudioBuffer;
    },
  });
  return { audition, made, release };
}

describe("Audition", () => {
  it("makes no audio context until play is pressed", () => {
    const { audition, made } = setup();
    audition.seek(4);
    audition.setGains([1, 0]);
    expect(made).toEqual([]);
    expect(audition.position()).toBe(4);
    expect(audition.playing).toBe(false);
  });

  it("plays from where the bar was put, with the gains set before", async () => {
    const { audition, made, release } = setup();
    audition.seek(4);
    audition.setGains([1, 0]);
    const playing = audition.toggle();
    expect(audition.playing).toBe(true);
    release();
    await playing;
    expect(made[0]!.sources.map((s) => s.at)).toEqual([4, 4]);
    expect(made[0]!.gains.map((g) => g.gain.value)).toEqual([1, 0]);
  });

  it("a second press while the stems are still loading stops it from starting", async () => {
    const { audition, made, release } = setup();
    const first = audition.toggle();
    await audition.toggle();
    release();
    await first;
    expect(audition.playing).toBe(false);
    expect(made).toHaveLength(1);
    expect(made[0]!.sources).toEqual([]);
  });

  it("dispose while loading closes the context and never starts", async () => {
    const { audition, made, release } = setup();
    const first = audition.toggle();
    audition.dispose();
    release();
    await first;
    expect(made[0]!.closed).toBe(1);
    expect(made[0]!.sources).toEqual([]);
  });

  it("pauses and plays on from the same place", async () => {
    const { audition, made, release } = setup();
    release();
    await audition.toggle();
    await audition.toggle();
    expect(audition.playing).toBe(false);
    expect(made[0]!.sources.every((s) => s.stopped)).toBe(true);
    await audition.toggle();
    expect(audition.playing).toBe(true);
    expect(made).toHaveLength(1);
  });
});

it("a file that can no longer be read after dispose is not a failure", async () => {
  let fail!: (e: Error) => void;
  const audition = new Audition([new Blob()], 10, {
    makeContext: () => ({ resume: async () => undefined, close: async () => undefined }) as unknown as AudioContext,
    load: () => new Promise<AudioBuffer>((_, reject) => (fail = reject)),
  });
  const playing = audition.toggle();
  audition.dispose(); // the stems are deleted with it
  fail(new Error("NotFoundError"));
  await expect(playing).resolves.toBeUndefined();
});
