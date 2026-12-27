/**
 * Per-key async mutex (in-process).
 *
 * SQLite allows one writer at a time, and concurrent read-then-write
 * transactions can deadlock on lock upgrade. Serializing dose mutations per
 * user inside the Node process avoids that. Correctness across processes or
 * instances still comes from the conditional updates in lib/services/doses.ts
 * (which Postgres enforces with row locks).
 */
const tails = new Map<string, Promise<unknown>>();

export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((r) => (release = r));
  const tail = prev.then(() => current);
  tails.set(key, tail);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}
