import { saveBlob, useToast } from "@workspaces/shared";
import { useEffect, useState } from "react";
import { MP3_RATES } from "../audio/mp3.ts";
import { opusSupported } from "../audio/opus.ts";
import type { Translate } from "../i18n";
import { zipBlobs } from "../lib/zip";
import { DEFAULT_FORM, toOptions, type Form } from "../options";
import { resultOf, type Row } from "../state";

/**
 * The rows Convert would start with these settings: not the ones being converted, nor the ones already converted
 * with them. `count` is what the button says: the waiting rows, or every ready row when there is nothing to do.
 */
export function waitingRows(rows: readonly Row[], settings: string | null): { waiting: Row[]; count: number } {
  const ready = rows.filter((r) => r.status === "ready");
  const waiting = ready.filter((r) => r.job?.state !== "converting" && !(r.job?.state === "done" && r.job.settings === settings));
  return { waiting, count: waiting.length || ready.length };
}

/** One line about the options a frame may fold away. */
export function advancedSummary(t: Translate, form: Form): string {
  const { format } = form;
  const lossy = format === "mp3" || format === "opus";
  const depth = format === "flac" && form.bits === 32 ? 24 : form.bits;
  const size = lossy ? `${format === "mp3" ? form.mp3Bitrate : form.bitrate} kbps` : depth === 32 ? t("options.float") : `${depth}-bit`;
  // Opus has one rate; a rate MP3 cannot carry reads as the source's, which is what happens
  const rate = format === "opus" ? 48_000 : format === "mp3" && !(MP3_RATES as readonly number[]).includes(form.sampleRate ?? 0) ? null : form.sampleRate;
  const channels = form.channels === null ? null : t(form.channels === 1 ? "channels.mono" : "channels.stereo");
  const source =
    rate === null && channels === null ? [t("summary.keepBoth")] : [rate === null ? t("summary.keepRate") : `${rate / 1000} kHz`, channels ?? t("summary.keepChannels")];
  return [
    size,
    ...source,
    ...(form.trimStart.trim() || form.trimEnd.trim() ? [t("summary.trim")] : []),
    ...(form.fadeIn.trim() || form.fadeOut.trim() ? [t("summary.fades")] : []),
    ...(form.normalise ? [`${form.target} LUFS`] : []),
  ].join(", ");
}

/** What the convert tab keeps beside its rows. It lives in App, so that a change of skin loses nothing. */
export function useConvert(rows: readonly Row[], t: Translate) {
  const [form, setAll] = useState<Form>(DEFAULT_FORM);
  /** null until the browser has answered. */
  const [opus, setOpus] = useState<boolean | null>(null);
  const [zipping, setZipping] = useState(false);
  const toast = useToast();
  useEffect(() => void opusSupported().then(setOpus), []);

  const parsed = toOptions(form);
  const done = rows.flatMap((r) => {
    const kept = resultOf(r.job);
    return kept ? [{ name: kept.name, blob: kept.result.blob }] : [];
  });
  const downloadAll = async () => {
    if (zipping) return;
    setZipping(true);
    try {
      saveBlob(await zipBlobs(done), "audio-forge.zip");
    } catch {
      toast.show(t("results.zipFailed"), "error");
    } finally {
      setZipping(false);
    }
  };
  const setForm = (change: Partial<Form>) => setAll((f) => ({ ...f, ...change }));
  return { form, setForm, parsed, opus, zipping, done, downloadAll, ...waitingRows(rows, parsed.ok ? JSON.stringify(parsed.options) : null) };
}
