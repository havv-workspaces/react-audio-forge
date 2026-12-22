// The form's fields as typed, and what they mean to the pipeline.
import { MP3_RATES } from "./audio/mp3.ts";
import type { ConvertOptions } from "./audio/types";

export const DEFAULT_OPTIONS: ConvertOptions = { format: "flac", bits: 16, bitrate: 128, sampleRate: null, channels: null, trimStart: 0, trimEnd: null, fadeIn: 0, fadeOut: 0, loudness: null };
export const DEFAULT_TARGET_LUFS = -14;
export const SAMPLE_RATES = [8000, 16000, 22050, 44100, 48000, 96000] as const;

export interface Form {
  format: ConvertOptions["format"];
  bits: ConvertOptions["bits"];
  /** For Opus. */
  bitrate: number;
  mp3Bitrate: number;
  sampleRate: number | null;
  channels: ConvertOptions["channels"];
  trimStart: string;
  trimEnd: string;
  fadeIn: string;
  fadeOut: string;
  normalise: boolean;
  target: number;
}

export const DEFAULT_FORM: Form = { format: "flac", bits: 16, bitrate: 128, mp3Bitrate: 192, sampleRate: null, channels: null, trimStart: "", trimEnd: "", fadeIn: "", fadeOut: "", normalise: false, target: DEFAULT_TARGET_LUFS };

export type TimeField = "trimStart" | "trimEnd" | "fadeIn" | "fadeOut";

/** Seconds from "90", "1:30" or "1:02:03.5"; null for anything else. */
export function parseTime(text: string): number | null {
  // a comma is the decimal mark in Vietnamese, among others
  const parts = text.trim().replace(",", ".").split(":");
  if (parts.length > 3) return null;
  let seconds = 0;
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1;
    if (!(last ? /^\d+(\.\d+)?$/ : /^\d+$/).test(part)) return null;
    const value = Number(part);
    // after a colon, minutes and seconds stop at 59
    if (i > 0 && value >= 60) return null;
    seconds = seconds * 60 + value;
  }
  return seconds;
}

export type Parsed = { ok: true; options: ConvertOptions } | { ok: false; invalid: TimeField[] };

export function toOptions(form: Form): Parsed {
  const invalid: TimeField[] = [];
  const time = <T>(field: TimeField, empty: T): number | T => {
    if (!form[field].trim()) return empty;
    const value = parseTime(form[field]);
    if (value === null) invalid.push(field);
    return value ?? empty;
  };
  const trimStart = time("trimStart", 0);
  const trimEnd = time("trimEnd", null);
  const fadeIn = time("fadeIn", 0);
  const fadeOut = time("fadeOut", 0);
  if (trimEnd !== null && !invalid.includes("trimStart") && trimEnd <= trimStart) invalid.push("trimEnd");
  if (invalid.length) return { ok: false, invalid };
  const { format, channels } = form;
  // what a format does not use stays fixed, so that changing it does not make finished files stale
  const lossy = format === "opus" || format === "mp3";
  const bits = lossy ? DEFAULT_OPTIONS.bits : format === "flac" && form.bits === 32 ? 24 : form.bits;
  const bitrate = format === "opus" ? form.bitrate : format === "mp3" ? form.mp3Bitrate : DEFAULT_OPTIONS.bitrate;
  const sampleRate = format === "opus" || (format === "mp3" && !(MP3_RATES as readonly number[]).includes(form.sampleRate ?? 0)) ? null : form.sampleRate;
  return { ok: true, options: { format, bits, bitrate, sampleRate, channels, trimStart, trimEnd, fadeIn, fadeOut, loudness: form.normalise ? form.target : null } };
}
