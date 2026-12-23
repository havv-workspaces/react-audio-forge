/**
 * The level of the reference stem and how close ours is to it, both in dB. `want` is planar (all of the left channel,
 * then all of the right), `got` interleaved.
 */
export function score(want: Float32Array, got: Float32Array): { levelDbfs: number; snrDb: number } {
  if (got.length !== want.length) throw new Error(`stem length ${got.length}, reference ${want.length}`);
  const frames = want.length / 2;
  let signal = 0;
  let error = 0;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < 2; c++) {
      const w = want[c * frames + i]!;
      const d = w - got[2 * i + c]!;
      signal += w * w;
      error += d * d;
    }
  }
  // one such sample would otherwise pass for no error at all
  if (!Number.isFinite(error)) throw new Error("the stem is not finite");
  const db = (x: number) => Math.round(100 * Math.log10(x)) / 10;
  return { levelDbfs: db(signal / want.length), snrDb: error === 0 ? 999 : db(signal / error) };
}
