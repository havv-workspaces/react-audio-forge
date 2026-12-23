// Stand-ins for the origin private file system and Web Locks, for tests.

const domError = (name: string) => Object.assign(new Error(name), { name });

/** An OPFS directory with the few methods the store uses. `open` names entries whose file is still held open. */
export class Dir {
  entries = new Map<string, Dir>();
  /** How many more removals of an entry fail because its file is still open. */
  open = new Map<string, number>();
  async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
    let dir = this.entries.get(name);
    if (!dir) {
      if (!opts?.create) throw domError("NotFoundError");
      this.entries.set(name, (dir = new Dir()));
    }
    return dir;
  }
  async removeEntry(name: string) {
    const held = this.open.get(name) ?? 0;
    if (held > 0) {
      this.open.set(name, held - 1);
      throw domError("NoModificationAllowedError");
    }
    if (!this.entries.delete(name)) throw domError("NotFoundError");
  }
  async *keys() {
    yield* [...this.entries.keys()];
  }
}

/** Web Locks: one holder per name, `ifAvailable` answers null when there is one. */
export class Locks {
  held = new Set<string>();
  async request(name: string, a: unknown, b?: (lock: unknown) => unknown) {
    const [opts, run] = typeof a === "function" ? [{}, a as (lock: unknown) => unknown] : [a as { ifAvailable?: boolean }, b!];
    if (this.held.has(name)) {
      if (!opts.ifAvailable) throw new Error("the fake does not queue");
      return run(null);
    }
    this.held.add(name);
    try {
      return await run({ name });
    } finally {
      this.held.delete(name);
    }
  }
}
