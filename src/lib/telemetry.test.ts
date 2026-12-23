import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordConversion, Telemetry } from "./telemetry";

interface Env {
  win: EventTarget;
  doc: EventTarget & { visibilityState: string };
  nav: Record<string, unknown>;
}

function installEnv(nav: Record<string, unknown> = {}): Env {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const navigator = { ...nav };
  vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
  vi.stubGlobal("removeEventListener", win.removeEventListener.bind(win));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", navigator);
  return { win, doc, nav: navigator };
}

function parse(body: string): Record<string, unknown>[] {
  return JSON.parse(body) as Record<string, unknown>[];
}

let env: Env;
beforeEach(() => {
  env = installEnv();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Telemetry batching", () => {
  it("flushes at threshold 20", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send });
    for (let i = 0; i < 19; i++) t.record("wav", "flac", true);
    expect(send).not.toHaveBeenCalled();
    t.record("wav", "flac", false);
    expect(send).toHaveBeenCalledTimes(1);
    const items = parse(send.mock.calls[0]![0] as string);
    expect(items).toHaveLength(20);
    expect(items[19]).toEqual({ src: "wav", dst: "flac", ok: false });
    t.dispose();
  });

  it("splits 120 events into 50/50/20", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 120 });
    for (let i = 0; i < 120; i++) t.record("mp3", "opus", true);
    expect(send.mock.calls.map((c) => parse(c[0] as string).length)).toEqual([50, 50, 20]);
    t.dispose();
  });

  it("splits further when a body would exceed 8 KiB", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 50 });
    // Force a tiny byte budget through many items is impossible with short names, so
    // exercise the guard through the internal limit override.
    (t as unknown as { maxBodyBytes: number }).maxBodyBytes = 200;
    for (let i = 0; i < 50; i++) t.record("wav", "flac", true);
    const bodies = send.mock.calls.map((c) => c[0] as string);
    expect(bodies.length).toBeGreaterThan(1);
    for (const b of bodies) expect(new TextEncoder().encode(b).length).toBeLessThanOrEqual(200);
    expect(bodies.reduce((n, b) => n + parse(b).length, 0)).toBe(50);
    t.dispose();
  });

  it("flush on an empty queue sends nothing", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send });
    t.flush();
    expect(send).not.toHaveBeenCalled();
    t.dispose();
  });

  it("flushes on pagehide with sendBeacon", () => {
    const sendBeacon = vi.fn((_u: string, _b: Blob) => true);
    env = installEnv({ sendBeacon });
    const t = new Telemetry();
    for (let i = 0; i < 5; i++) t.record("ogg", "mp3", true);
    expect(sendBeacon).not.toHaveBeenCalled();
    env.win.dispatchEvent(new Event("pagehide"));
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [url, blob] = sendBeacon.mock.calls[0] as unknown as [string, Blob];
    expect(url).toBe("/api/events");
    expect(blob.type).toBe("text/plain");
    t.dispose();
  });

  it("flushes when the page becomes hidden but not when visible", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send });
    t.record("wav", "mp3", true);
    env.doc.dispatchEvent(new Event("visibilitychange"));
    expect(send).not.toHaveBeenCalled();
    env.doc.visibilityState = "hidden";
    env.doc.dispatchEvent(new Event("visibilitychange"));
    expect(send).toHaveBeenCalledTimes(1);
    t.dispose();
  });

  it("sends at once what finishes while the page is already hidden", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send });
    env.doc.visibilityState = "hidden";
    t.record("wav", "flac", true);
    expect(send).toHaveBeenCalledTimes(1);
    t.dispose();
  });

  it("registers exactly one pagehide and one visibilitychange listener per instance", () => {
    const winAdd = vi.spyOn(env.win, "addEventListener");
    const docAdd = vi.spyOn(env.doc, "addEventListener");
    vi.stubGlobal("addEventListener", env.win.addEventListener.bind(env.win));
    const t = new Telemetry({ send: vi.fn((_b: string) => true) });
    expect(winAdd.mock.calls.filter((c) => c[0] === "pagehide")).toHaveLength(1);
    expect(docAdd.mock.calls.filter((c) => c[0] === "visibilitychange")).toHaveLength(1);
    t.dispose();
  });

  it("one pagehide sends one request per instance and instances share no state", () => {
    const sendA = vi.fn((_b: string) => true);
    const sendB = vi.fn((_b: string) => true);
    const a = new Telemetry({ send: sendA });
    const b = new Telemetry({ send: sendB });
    for (let i = 0; i < 7; i++) a.record("wav", "mp3", true);
    for (let i = 0; i < 3; i++) b.record("ogg", "flac", false);
    env.win.dispatchEvent(new Event("pagehide"));
    expect(sendA).toHaveBeenCalledTimes(1);
    expect(sendB).toHaveBeenCalledTimes(1);
    expect(parse(sendA.mock.calls[0]![0])).toHaveLength(7);
    expect(parse(sendB.mock.calls[0]![0])).toHaveLength(3);
    expect(parse(sendA.mock.calls[0]![0]).every((i) => i.src === "wav")).toBe(true);
    a.dispose();
    b.dispose();
  });

  it("dispose removes the same handler references and is safe twice", () => {
    const send = vi.fn((_b: string) => true);
    const winAdd = vi.spyOn(env.win, "addEventListener");
    const docAdd = vi.spyOn(env.doc, "addEventListener");
    const winRemove = vi.spyOn(env.win, "removeEventListener");
    const docRemove = vi.spyOn(env.doc, "removeEventListener");
    vi.stubGlobal("addEventListener", env.win.addEventListener.bind(env.win));
    vi.stubGlobal("removeEventListener", env.win.removeEventListener.bind(env.win));
    const t = new Telemetry({ send });
    t.record("wav", "mp3", true);
    t.dispose();
    expect(() => t.dispose()).not.toThrow();
    expect(winRemove).toHaveBeenCalledTimes(1);
    expect(docRemove).toHaveBeenCalledTimes(1);
    expect(winRemove.mock.calls[0]![0]).toBe("pagehide");
    expect(winRemove.mock.calls[0]![1]).toBe(winAdd.mock.calls[0]![1]);
    expect(docRemove.mock.calls[0]![0]).toBe("visibilitychange");
    expect(docRemove.mock.calls[0]![1]).toBe(docAdd.mock.calls[0]![1]);
    env.win.dispatchEvent(new Event("pagehide"));
    env.doc.visibilityState = "hidden";
    env.doc.dispatchEvent(new Event("visibilitychange"));
    expect(send).not.toHaveBeenCalled();
    t.record("wav", "mp3", true);
    t.flush();
    expect(send).not.toHaveBeenCalled();
  });

  it("send failure is swallowed", () => {
    const throwing = vi.fn((_b: string): boolean => {
      throw new Error("boom");
    });
    const t = new Telemetry({ send: throwing, threshold: 2 });
    expect(() => {
      t.record("wav", "mp3", true);
      t.record("wav", "mp3", true);
      t.flush();
    }).not.toThrow();
    const falsy = vi.fn((_b: string) => false);
    const t2 = new Telemetry({ send: falsy, threshold: 1 });
    expect(() => t2.record("wav", "mp3", true)).not.toThrow();
    // dropped events are not retried
    t2.flush();
    expect(falsy).toHaveBeenCalledTimes(1);
    t.dispose();
    t2.dispose();
  });

  it("missing sendBeacon is swallowed", () => {
    env = installEnv({});
    const t = new Telemetry({ threshold: 1 });
    expect(() => t.record("wav", "mp3", true)).not.toThrow();
    t.dispose();
  });

  it("caps the queue at 500 items", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 100000 });
    for (let i = 0; i < 700; i++) t.record("wav", "mp3", true);
    t.flush();
    const total = send.mock.calls.reduce((n, c) => n + parse(c[0] as string).length, 0);
    expect(total).toBe(500);
    t.dispose();
  });
});

describe("Telemetry privacy", () => {
  it("payload items contain exactly src, dst, ok and no planted data", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 4 });
    const loose = t as unknown as { record: (...a: unknown[]) => void };
    loose.record("mp3", "flac", true, "secret-song.mp3", "audio/mpeg", 123456789);
    loose.record("WAV", "Opus", false, { name: "secret-song.mp3", size: 987654321 });
    loose.record("wav; DROP TABLE", "flac", true);
    loose.record("wav", "flac\u0000", true);
    loose.record("m4a", "mp3", true);
    loose.record("webm", "wav", true);
    t.flush();
    const body = send.mock.calls.map((c) => c[0] as string).join("\n");
    for (const marker of ["secret-song", "audio/mpeg", "123456789", "987654321", "DROP", "\\u0000"]) {
      expect(body).not.toContain(marker);
    }
    const items = send.mock.calls.flatMap((c) => parse(c[0] as string));
    expect(items).toHaveLength(4);
    for (const item of items) expect(Object.keys(item).sort()).toEqual(["dst", "ok", "src"]);
    expect(items[1]).toEqual({ src: "wav", dst: "opus", ok: false });
    t.dispose();
  });

  it("accepts every allow-listed format and drops everything else", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 1000 });
    const names = ["wav", "flac", "mp3", "opus", "ogg", "aac", "m4a", "mp4", "webm", "mkv", "stems2", "stems4"];
    for (const n of names) t.record(n, "flac", true);
    for (const bad of ["", "aiff", "audio/wav", "song.mp3", "__proto__", " wav", "wav ", "wavv"]) {
      t.record(bad, "flac", true);
      t.record("wav", bad, true);
    }
    t.flush();
    const items = send.mock.calls.flatMap((c) => parse(c[0] as string));
    expect(items.map((i) => i.src)).toEqual(names);
    t.dispose();
  });

  it("respects Do Not Track", () => {
    env = installEnv({ doNotTrack: "1" });
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 1 });
    t.record("wav", "mp3", true);
    t.flush();
    env.win.dispatchEvent(new Event("pagehide"));
    expect(send).not.toHaveBeenCalled();
    t.dispose();
  });

  it("respects Global Privacy Control", () => {
    env = installEnv({ globalPrivacyControl: true });
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 1 });
    t.record("wav", "mp3", true);
    t.flush();
    expect(send).not.toHaveBeenCalled();
    t.dispose();
  });

  it("sends when DNT is 0 and a custom enabled() can disable it", () => {
    env = installEnv({ doNotTrack: "0" });
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send, threshold: 1 });
    t.record("wav", "mp3", true);
    expect(send).toHaveBeenCalledTimes(1);
    t.dispose();
    const off = vi.fn((_b: string) => true);
    const t2 = new Telemetry({ send: off, threshold: 1, enabled: () => false });
    t2.record("wav", "mp3", true);
    expect(off).not.toHaveBeenCalled();
    t2.dispose();
  });

  it("drops events queued before DNT turned on at flush time", () => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send });
    t.record("wav", "mp3", true);
    env.nav.doNotTrack = "1";
    t.flush();
    expect(send).not.toHaveBeenCalled();
    t.dispose();
  });
});

describe("conversion results", () => {
  const sent = (run: (t: Telemetry) => void) => {
    const send = vi.fn((_b: string) => true);
    const t = new Telemetry({ send });
    run(t);
    t.flush();
    t.dispose();
    return send.mock.calls.flatMap((c) => parse(c[0]));
  };

  it("drops_unknown_container", () => {
    // whatever else a probe might one day call a container, a MIME type included
    for (const container of ["aiff", "caf", "audio/wav", "unknown", ""]) {
      expect(sent((t) => recordConversion(t, container, "flac", { ok: true }))).toEqual([]);
    }
  });

  it("counts a finished and a failed conversion", () => {
    expect(
      sent((t) => {
        recordConversion(t, "wav", "flac", { ok: true });
        recordConversion(t, "mkv", "mp3", { ok: false, code: "corrupt" });
      }),
    ).toEqual([
      { src: "wav", dst: "flac", ok: true },
      { src: "mkv", dst: "mp3", ok: false },
    ]);
  });

  it("cancelled_is_not_recorded", () => {
    expect(sent((t) => recordConversion(t, "wav", "flac", { ok: false, code: "cancelled" }))).toEqual([]);
  });
});
