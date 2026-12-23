// What the tab says and draws, apart from the browser.
import type { ErrorCode } from "../audio/types";
import type { Key, Translate } from "../i18n";
import { STEMS_ERRORS, type StemsError, type StemsProgress } from "./types.ts";

/** The stems' own words where they differ (their limit is 20 minutes, the converter's 3 hours). */
export function stemsErrorText(t: Translate, code: StemsError | ErrorCode): string {
  const own = code !== "cancelled" && (STEMS_ERRORS as readonly string[]).includes(code);
  return t((own ? `stems.error.${code}` : `error.${code}`) as Key);
}

export function progressFraction(p: StemsProgress): number | undefined {
  if (p.phase === "decoding") return p.fraction;
  if (p.phase === "model") return p.total ? p.loaded / p.total : undefined;
  return p.phase === "running" ? p.done / p.total : undefined;
}

/** The phase alone: what is announced, so that a screen reader is not told every percent. */
export function phaseText(t: Translate, p: StemsProgress): string {
  if (p.phase === "model") return t(p.cached ? "stems.modelCached" : "stems.model");
  if (p.phase === "waiting") return t("stems.waiting");
  return t(p.phase === "decoding" ? "stems.decoding" : p.phase === "starting" ? "stems.starting" : "stems.running");
}

export function progressText(t: Translate, p: StemsProgress): string {
  if (p.phase === "running") return t("stems.segment", { done: p.done, total: p.total });
  const fraction = progressFraction(p);
  return fraction === undefined ? phaseText(t, p) : `${phaseText(t, p)} ${Math.floor(fraction * 100)}%`;
}

export const etaText = (t: Translate, seconds: number): string =>
  seconds < 90 ? t("stems.etaSec", { n: Math.max(1, Math.round(seconds)) }) : t("stems.etaMin", { n: Math.round(seconds / 60) });

/** `count` bar heights from 0 to 1, against the loudest sample of all the stems so that a quiet stem looks quiet. */
export function bars(peaks: Float32Array, count: number, max: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    let top = 0;
    for (let at = Math.floor((i * peaks.length) / count); at < Math.floor(((i + 1) * peaks.length) / count); at++) top = Math.max(top, peaks[at]!);
    return max > 0 ? Math.round(Math.min(1, top / max) * 1000) / 1000 : 0;
  });
}
