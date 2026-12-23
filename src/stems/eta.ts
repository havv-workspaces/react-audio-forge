// Time left, from the segments that just ran.
import type { Mode } from "./types.ts";

const KEPT = 5;

export class Eta {
  private mode: Mode | null = null;
  private times: number[] = [];
  private seen = 0;

  add(mode: Mode, ms: number): void {
    if (mode !== this.mode) {
      this.mode = mode;
      this.times = [];
      this.seen = 0;
    }
    // the first GPU segment includes compiling the shaders
    if (this.seen++ === 0 && mode === "gpu") return;
    this.times = [...this.times, ms].slice(-KEPT);
  }

  /** Seconds, or null while there is nothing to go by. */
  remaining(segmentsLeft: number): number | null {
    if (!this.times.length) return null;
    const sorted = [...this.times].sort((a, b) => a - b);
    const middle = (sorted.length - 1) / 2;
    const median = (sorted[Math.floor(middle)]! + sorted[Math.ceil(middle)]!) / 2;
    return (median * segmentsLeft) / 1000;
  }
}
