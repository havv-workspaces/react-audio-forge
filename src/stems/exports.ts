// A stem in the format asked for, encoded by the converter's pool when it is first asked for and kept until the
// stems it came from go.
import type { AudioPool } from "../audio/pool";
import type { ConvertOptions } from "../audio/types";
import { DEFAULT_FORM, toOptions } from "../options.ts";
import type { StemFile } from "./types.ts";
import { stemFileName } from "./names.ts";

export interface Exported {
  name: string;
  blob: Blob;
}

export class StemExports {
  private readonly made = new Map<string, Promise<Exported>>();
  private readonly running = new Set<string>();
  private generation = 0;

  constructor(private readonly pool: Pick<AudioPool, "convert" | "cancel">) {}

  /** `source` is the song's file name. Rejects with the converter's error code. */
  get(source: string, stem: Pick<StemFile, "name" | "file">, format: ConvertOptions["format"]): Promise<Exported> {
    const key = `stem-export-${this.generation}-${stem.name}-${format}`;
    let made = this.made.get(key);
    if (!made) {
      made = this.encode(key, source, stem, format);
      this.made.set(key, made);
      // a failure is not kept: the next press tries again
      made.catch(() => this.made.delete(key));
    }
    return made;
  }

  clear(): void {
    for (const key of this.running) this.pool.cancel(key);
    this.running.clear();
    this.made.clear();
    this.generation++;
  }

  private async encode(key: string, source: string, stem: Pick<StemFile, "name" | "file">, format: ConvertOptions["format"]): Promise<Exported> {
    const parsed = toOptions({ ...DEFAULT_FORM, format });
    if (!parsed.ok) throw new Error("bad_options");
    this.running.add(key);
    const result = await this.pool.convert(key, stem.file, parsed.options, () => undefined);
    this.running.delete(key);
    if (!result.ok) throw new Error(result.code);
    return { name: stemFileName(source, stem.name, result.extension), blob: result.blob };
  }
}
