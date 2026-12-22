/** A silent 16-bit stereo WAV built in memory. */
export function wav(seconds = 1, rate = 44100): Buffer {
  const data = Math.round(rate * seconds) * 4;
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + data, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(data, 40);
  return b;
}

/** MPEG-1 layer III, 128 kbit/s, 44.1 kHz stereo: `good` silent frames, then `bad` ones the decoder refuses. */
export function mp3(good: number, bad = 0): Buffer {
  const frame = Buffer.alloc(417);
  frame.writeUInt32BE(0xfffb9000, 0);
  const broken = Buffer.from(frame);
  broken.fill(0xff, 4, 36);
  return Buffer.concat([...Array<Buffer>(good).fill(frame), ...Array<Buffer>(bad).fill(broken)]);
}
