// The Split stems tab's state, its client and its mixer. It lives in App, so that a change of skin (which replaces
// the frame) loses nothing: not the running split, not the playback.
import { saveBlob, useToast } from "@workspaces/shared";
import { requestPersistence } from "@workspaces/shared/ml";
import { useEffect, useRef, useState } from "react";
import type { AudioPool } from "../audio/pool";
import type { ConvertOptions } from "../audio/types";
import type { Translate } from "../i18n";
import { outputName } from "../lib/names";
import { recordConversion, type Telemetry } from "../lib/telemetry";
import { zipBlobs } from "../lib/zip";
import { MAX_FILE_BYTES } from "../state";
import { Audition } from "./audition";
import { StemsClient } from "./client";
import { StemExports } from "./exports";
import { gains, MAX_AUDITION_SEC } from "./mixer";
import { allowsCpu } from "./names";
import { stemsReducer, type StemsAction, type StemsState } from "./state";
import { purgeOrphans } from "./store";
import { RATE, type StemCount } from "./types";

export interface Track {
  muted: boolean;
  solo: boolean;
}

// one for the page's life, like the pool: StrictMode's double effects must not make two
let client: StemsClient | undefined;

export function useStems(t: Translate, telemetry: Telemetry, getPool: () => AudioPool, shown: boolean) {
  const [allowCpu] = useState(() => allowsCpu(navigator));
  const stateRef = useRef<StemsState>({ step: "empty" });
  const [state, setState] = useState<StemsState>(stateRef.current);
  const [count, setCount] = useState<StemCount>(2);
  const [prefer, setPrefer] = useState<"auto" | "cpu">("auto");
  const [format, setFormat] = useState<ConvertOptions["format"]>("flac");
  const [fellBack, setFellBack] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [zipping, setZipping] = useState(false);
  /** Goes up with every split, cancel and new file: what an earlier one still says is ignored. */
  const job = useRef(0);
  const audition = useRef<Audition | null>(null);
  const made = useRef<StemExports | null>(null);
  /** The stems whose download is being written: another press for one of them is the same request. */
  const saving = useRef(new Set<string>());
  const toast = useToast();

  const stemsClient = () =>
    (client ??= new StemsClient({
      pool: getPool(),
      makeWorker: () => new Worker(new URL("./stems.worker.ts", import.meta.url), { type: "module" }),
      storage: navigator.storage,
      locks: navigator.locks,
      allowCpu,
    }));

  /** Applies the action at once, so that the caller knows whether it was taken. */
  const send = (action: StemsAction): boolean => {
    const next = stemsReducer(stateRef.current, action);
    if (next === stateRef.current) return false;
    stateRef.current = next;
    setState(next);
    return true;
  };

  // files left behind by a tab that was closed or crashed
  useEffect(() => {
    void navigator.storage
      ?.getDirectory?.()
      .then((root) => purgeOrphans(root, navigator.locks))
      .catch(() => undefined);
  }, []);

  // the other tab has no button to stop the sound with
  useEffect(() => {
    if (!shown) audition.current?.pause();
  }, [shown]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setPosition(audition.current?.position() ?? 0), 100);
    return () => clearInterval(timer);
  }, [playing]);

  /** Lets go of everything made from the stems shown now. */
  const discard = () => {
    audition.current?.dispose();
    audition.current = null;
    made.current?.clear();
    setTracks([]);
    setPlaying(false);
    setPosition(0);
  };

  const choose = (file: File) => {
    const before = stateRef.current;
    job.current++;
    if (before.step === "splitting") client?.cancel();
    if (before.step === "done") void stemsClient().release(before.result.id);
    discard();
    send({ type: "file", file });
    if (file.size > MAX_FILE_BYTES) return void send({ type: "failed", file, code: "too_large" });
    void getPool()
      .probe(file)
      .then((r) => send(r.ok ? { type: "probed", file, info: r.info } : { type: "failed", file, code: r.code }));
  };

  const split = async () => {
    const from = stateRef.current;
    if (from.step !== "ready" && from.step !== "done") return;
    // the stems asked for are here already: splitting again would only throw them away first
    if (from.step === "done" && from.count === count) return;
    const { file, info } = from;
    if (!send({ type: "start", file, count })) return;
    discard();
    setFellBack(false);
    const mine = ++job.current;
    const result = await stemsClient().split(file, info, { count, prefer: allowCpu ? prefer : "auto" }, (progress) => {
      if (mine !== job.current) return;
      if (progress.phase === "running" && progress.fellBack) setFellBack(true);
      // the model is on the device by now: ask the browser to keep it
      if (progress.phase === "starting") void requestPersistence(navigator.storage);
      send({ type: "progress", file, progress });
    });
    const current = mine === job.current;
    if (current) recordConversion(telemetry, info.container, count === 2 ? "stems2" : "stems4", result);
    if (!current || !send({ type: "finished", file, result })) {
      if (result.ok) void stemsClient().release(result.id);
      return;
    }
    if (!result.ok) return;
    setTracks(result.stems.map(() => ({ muted: false, solo: false })));
    if (result.frames > MAX_AUDITION_SEC * RATE) return;
    const player = new Audition(
      result.stems.map((s) => s.file),
      result.frames / RATE,
    );
    player.onChange = () => {
      setPlaying(player.playing);
      setPosition(player.position());
    };
    audition.current = player;
  };

  const cancel = () => {
    const now = stateRef.current;
    if (now.step !== "splitting") return;
    job.current++;
    client?.cancel();
    send({ type: "finished", file: now.file, result: { ok: false, code: "cancelled" } });
  };

  const toggle = () => void audition.current?.toggle().catch(() => toast.show(t("stems.playFailed"), "error"));
  const seek = (seconds: number) => {
    audition.current?.seek(seconds);
    setPosition(seconds);
  };
  const setTrack = (index: number, change: Partial<Track>) => {
    const next = tracks.map((track, i) => (i === index ? { ...track, ...change } : track));
    setTracks(next);
    audition.current?.setGains(gains(next));
  };

  const exporter = () => (made.current ??= new StemExports(getPool()));
  /** An export that was dropped with its stems is not a failure to report. */
  const exportFailed = (message: "stems.exportFailed" | "results.zipFailed") => (e: unknown) => {
    if (!(e instanceof Error && e.message === "cancelled")) toast.show(t(message), "error");
  };
  const download = (index: number) => {
    const now = stateRef.current;
    if (now.step !== "done") return;
    const stem = now.result.stems[index]!;
    const key = `${job.current}-${stem.name}-${format}`;
    if (saving.current.has(key)) return;
    saving.current.add(key);
    void exporter()
      .get(now.file.name, stem, format)
      .then((got) => saveBlob(got.blob, got.name), exportFailed("stems.exportFailed"))
      .finally(() => saving.current.delete(key));
  };
  const downloadAll = async () => {
    const now = stateRef.current;
    if (now.step !== "done" || zipping) return;
    setZipping(true);
    const mine = job.current;
    try {
      const files = await Promise.all(now.result.stems.map((stem) => exporter().get(now.file.name, stem, format)));
      const zip = await zipBlobs(files);
      if (mine === job.current) saveBlob(zip, `${outputName(now.file.name, "", new Set())} - stems.zip`);
    } catch (e) {
      exportFailed("results.zipFailed")(e);
    } finally {
      setZipping(false);
    }
  };

  return {
    state,
    count,
    // fixed while a split runs: the button and the notes describe that split
    setCount: (next: StemCount) => stateRef.current.step !== "splitting" && setCount(next),
    prefer,
    setPrefer: (next: "auto" | "cpu") => stateRef.current.step !== "splitting" && setPrefer(next),
    allowCpu,
    format,
    setFormat,
    fellBack,
    tracks,
    setTrack,
    playing,
    position,
    zipping,
    choose,
    split,
    cancel,
    toggle,
    seek,
    download,
    downloadAll,
  };
}

export type Stems = ReturnType<typeof useStems>;
