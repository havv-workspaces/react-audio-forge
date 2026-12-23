import { afterEach, describe, expect, it, vi } from "vitest";
import { hasSpace, holdJob, jobDir, jobLock, newJobId, purgeOrphans, removeJob, spaceNeeded } from "./store";

const domError = (name: string) => Object.assign(new Error(name), { name });

/** An OPFS directory with the few methods the store uses. `open` names entries whose file is still held open. */
class Dir {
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
class Locks {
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

const root = (dir: Dir) => dir as unknown as FileSystemDirectoryHandle;
const locksOf = (locks: Locks) => locks as unknown as LockManager;
const stemsOf = async (dir: Dir) => dir.getDirectoryHandle("stems", { create: true });

afterEach(() => vi.useRealTimers());

describe("job ids and folders", () => {
  it("gives every job its own folder under stems/", async () => {
    const dir = new Dir();
    const [a, b] = [newJobId(), newJobId()];
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
    await jobDir(root(dir), a, true);
    expect([...(await stemsOf(dir)).entries.keys()]).toEqual([a]);
  });
});

describe("spaceNeeded and hasSpace", () => {
  it("asks for every stem and the mix, with a tenth to spare", () => {
    expect(spaceNeeded(44_100 * 60, 4)).toBe(Math.ceil(44_100 * 60 * 8 * 5 * 1.1));
  });
  it("compares what the browser says is left", async () => {
    const storage = { estimate: async () => ({ quota: 1000, usage: 400 }) };
    expect(await hasSpace(storage, 600)).toBe(true);
    expect(await hasSpace(storage, 601)).toBe(false);
  });
  it("a_browser_without_estimate_is_allowed_to_try", async () => {
    expect(await hasSpace({ estimate: async () => ({}) }, 600)).toBe(true);
    expect(await hasSpace({ estimate: async () => Promise.reject(new Error("no")) }, 600)).toBe(true);
    expect(await hasSpace({} as StorageManager, 600)).toBe(true);
  });
});

describe("holdJob", () => {
  it("holds the lock of the job until it is released", async () => {
    const locks = new Locks();
    const release = holdJob(locksOf(locks), "a");
    expect(locks.held).toContain(jobLock("a"));
    release();
    await new Promise((r) => setTimeout(r));
    expect(locks.held.size).toBe(0);
  });
});

describe("purgeOrphans", () => {
  it("purge_keeps_the_files_of_another_tab", async () => {
    const dir = new Dir();
    const locks = new Locks();
    const stems = await stemsOf(dir);
    await jobDir(root(dir), "mine", true);
    await jobDir(root(dir), "gone", true);
    const release = holdJob(locksOf(locks), "mine");
    await purgeOrphans(root(dir), locksOf(locks));
    expect([...stems.entries.keys()]).toEqual(["mine"]);
    release();
  });
  it("does nothing before the first split, and leaves what it cannot remove", async () => {
    await expect(purgeOrphans(root(new Dir()), locksOf(new Locks()))).resolves.toBeUndefined();
    const dir = new Dir();
    const stems = await stemsOf(dir);
    await jobDir(root(dir), "stuck", true);
    await jobDir(root(dir), "gone", true);
    stems.open.set("stuck", 99);
    await purgeOrphans(root(dir), locksOf(new Locks()));
    expect([...stems.entries.keys()]).toEqual(["stuck"]);
  });
});

describe("removeJob", () => {
  it("remove_retries_while_the_file_is_still_open", async () => {
    vi.useFakeTimers();
    const dir = new Dir();
    const stems = await stemsOf(dir);
    await jobDir(root(dir), "a", true);
    stems.open.set("a", 4);
    const done = removeJob(root(dir), "a");
    await vi.advanceTimersByTimeAsync(799);
    expect(stems.entries.has("a")).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(stems.entries.has("a")).toBe(false);
  });
  it("gives up quietly after five tries: the next visit cleans up", async () => {
    vi.useFakeTimers();
    const dir = new Dir();
    const stems = await stemsOf(dir);
    await jobDir(root(dir), "a", true);
    stems.open.set("a", 5);
    const done = removeJob(root(dir), "a");
    await vi.runAllTimersAsync();
    await expect(done).resolves.toBeUndefined();
    expect(stems.entries.has("a")).toBe(true);
    expect(stems.open.get("a")).toBe(0);
  });
  it("a job that left no files is already removed", async () => {
    await expect(removeJob(root(new Dir()), "never")).resolves.toBeUndefined();
  });
});
