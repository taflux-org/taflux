import { AsyncLocalStorage } from "node:async_hooks";

/**
 * One answer per call of a READ-ONLY tool, for reads that are the same
 * for the whole call: the bundle map (decided 2026-11-21) and, since
 * 2026-11-22, the repository's newest commit (`SystemGit.head`).
 *
 * Only inside `withReadOnlyCall`, which tools.ts puts around read-only
 * tools (through `withBundleMapOnce`): a writer may change a manifest or
 * make a commit during its own call and must see that. Between two calls
 * nothing is kept: what changed between them takes effect at the next
 * call ("resolved on every call, never cached").
 *
 * Why the commit too (measured 2026-11-22): opening one note asked git
 * twice for HEAD, each time with a git process of its own, 19–29 ms
 * together at 20 000 notes.
 */
const store = new AsyncLocalStorage<Map<object, Map<string, Promise<unknown>>>>();

export function withReadOnlyCall<T>(f: () => Promise<T>): Promise<T> {
  return store.run(new Map(), f);
}

export function oncePerCall<T>(owner: object, key: string, f: () => Promise<T>): Promise<T> {
  const memo = store.getStore();
  if (!memo) return f();
  let mine = memo.get(owner);
  if (!mine) {
    mine = new Map();
    memo.set(owner, mine);
  }
  let p = mine.get(key) as Promise<T> | undefined;
  if (!p) {
    p = f();
    mine.set(key, p);
    // A failed read is not kept: the next step reads again.
    const m = mine;
    p.catch(() => m.delete(key));
  }
  return p;
}
