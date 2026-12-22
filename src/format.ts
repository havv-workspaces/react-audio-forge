import type { Info } from "./audio/types";
import type { Translate } from "./i18n";

/** "1:05" or "1:02:04". */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** "86 KB", "5.0 MB", "1.5 GB". */
export function bytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** The source's name with `extension` in place of its own. */
export function outputName(name: string, extension: string): string {
  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}.${extension}`;
}

/** One line about a file: "M4A · AAC · 48 kHz · stereo · 3:05". */
export function describeInfo(t: Translate, i: Info): string {
  const container = i.container.toUpperCase();
  const channels = i.channels === 1 ? t("channels.mono") : i.channels === 2 ? t("channels.stereo") : i.channels ? t("channels.many", { n: i.channels }) : null;
  return [
    container,
    i.codec !== i.container && i.codec !== "pcm" && i.codec !== "unknown" ? i.codec.toUpperCase() : null,
    i.sampleRate ? `${i.sampleRate / 1000} kHz` : null,
    channels,
    i.durationSec === null ? null : duration(i.durationSec),
  ]
    .filter(Boolean)
    .join(" · ");
}
