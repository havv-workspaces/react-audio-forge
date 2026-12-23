import { outputName } from "../lib/names.ts";
import type { StemName } from "./types.ts";

/** "song - vocals.flac". The track's name is cleaned and cut first, so a long one never loses the label. */
export const stemFileName = (source: string, stem: StemName, extension: string): string => `${outputName(source, "", new Set())} - ${stem}.${extension}`;

/**
 * Splitting on the CPU is offered on desktops only: phones and tablets have not been measured. An iPad says it is
 * a Mac, which gives itself away by its touch screen.
 */
export function allowsCpu(nav: Navigator): boolean {
  if ((nav as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile) return false;
  const ua = nav.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  return !(/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
}
