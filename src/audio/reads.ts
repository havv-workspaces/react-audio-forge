/** How far into a file of `size` bytes the decoder is, from the reads it makes. */
export function position(size: number) {
  let end = 0;
  return {
    read(offset: number, len: number): void {
      // the latest, not the furthest: the pipeline ignores steps back
      end = offset + len;
    },
    fraction: (): number => (size ? Math.min(end / size, 1) : 1),
  };
}
