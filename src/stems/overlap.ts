// How demucs cuts a track into segments and blends them again (demucs/apply.py 4.0.1: overlap 0.25,
// transition power 1).
import { HOP, SEGMENT } from "./types";

export interface Segment {
  /** First frame of the track this segment contributes to, and how many frames it contributes. */
  offset: number;
  length: number;
  /** Where the model's window begins: a short last segment is centred in it, so this may be negative (silence). */
  start: number;
}

export function planSegments(frames: number): Segment[] {
  const segments: Segment[] = [];
  for (let offset = 0; offset < frames; offset += HOP) {
    const length = Math.min(SEGMENT, frames - offset);
    segments.push({ offset, length, start: offset - Math.floor((SEGMENT - length) / 2) });
  }
  return segments;
}

/** The weight of frame k of a segment's output: a triangle, 1 in the middle. */
export function weightAt(k: number): number {
  return Math.min(k + 1, SEGMENT - k) / (SEGMENT / 2);
}
