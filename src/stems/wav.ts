// The one WAV this app writes and reads itself: 44.1 kHz stereo float with the 44-byte header the converter's
// encoder also writes.
import { RATE } from "./types.ts";

const HEADER = 44;
const FRAME = 8; // two float32

export function floatHeader(frames: number): Uint8Array {
  const data = frames * FRAME;
  const view = new DataView(new ArrayBuffer(HEADER));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + data, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true); // IEEE float
  view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * FRAME, true);
  view.setUint16(32, FRAME, true);
  view.setUint16(34, 32, true);
  text(36, "data");
  view.setUint32(40, data, true);
  return new Uint8Array(view.buffer);
}

/** Frames of a mix decoded by the converter. Any other layout is refused: the samples are read at byte 44. */
export async function mixFrames(mix: Blob): Promise<number> {
  // bytes 20 to 40: the sample format, channels, rate and the start of the data
  const head = new Uint8Array(await mix.slice(20, 40).arrayBuffer());
  const expected = floatHeader(0);
  if (mix.size < HEADER || head.some((byte, i) => byte !== expected[20 + i])) throw new Error("stems_failed");
  return Math.floor((mix.size - HEADER) / FRAME);
}
