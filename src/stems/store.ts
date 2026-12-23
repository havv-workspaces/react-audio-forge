// Where the stems are kept: one folder per job in the origin's private file system (`stems/<id>/<stem>.wav`), and a
// Web Lock of the same name held for as long as a tab uses it.
import type { StemCount } from "./types.ts";

const FOLDER = "stems";

export const newJobId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export const jobLock = (id: string): string => `stems-job-${id}`;

export async function jobDir(root: FileSystemDirectoryHandle, id: string, create = false): Promise<FileSystemDirectoryHandle> {
  const stems = await root.getDirectoryHandle(FOLDER, { create });
  return stems.getDirectoryHandle(id, { create });
}

/** Float stereo stems and the decoded mix, with a tenth to spare. */
export const spaceNeeded = (frames: number, count: StemCount): number => Math.ceil(frames * 8 * (count + 1) * 1.1);

export async function hasSpace(storage: Pick<StorageManager, "estimate">, bytes: number): Promise<boolean> {
  try {
    const { quota, usage } = await storage.estimate();
    // a browser that will not say: the write itself decides
    return quota === undefined || usage === undefined || quota - usage >= bytes;
  } catch {
    return true;
  }
}

/** Marks a job as in use until the returned function is called (or the tab goes away). */
export function holdJob(locks: LockManager, id: string): () => void {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  // without a lock the only risk is that another tab's clean-up takes the files
  // (an insecure page has no `navigator.locks` at all)
  void locks?.request(jobLock(id), () => held).catch(() => undefined);
  return release;
}

/** Removes the folders no tab is using: left behind by a closed or crashed tab. */
export async function purgeOrphans(root: FileSystemDirectoryHandle, locks: LockManager): Promise<void> {
  try {
    const stems = await root.getDirectoryHandle(FOLDER);
    const names: string[] = [];
    for await (const name of stems.keys()) names.push(name);
    for (const name of names) {
      await locks.request(jobLock(name), { ifAvailable: true }, async (lock) => {
        if (lock) await stems.removeEntry(name, { recursive: true }).catch(() => undefined);
      });
    }
  } catch {
    // nothing was ever stored, or storage is refused: nothing to clean
  }
}

export async function removeJob(root: FileSystemDirectoryHandle, id: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await (await root.getDirectoryHandle(FOLDER)).removeEntry(id, { recursive: true });
      return;
    } catch (e) {
      // the handle of a worker that was just terminated may not be closed yet; anything left is purged next visit
      if (!(e instanceof Error && e.name === "NoModificationAllowedError") || attempt === 5) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}
