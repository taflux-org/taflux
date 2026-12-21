/**
 * The two kinds of actor a `verified` entry may name. A module of their own
 * so that `verified-compaction.ts` and `derive.ts` can both use them without
 * importing each other.
 */
export function isHumanActor(by: string): boolean {
  return by.startsWith("human:");
}

export function isProcessActor(by: string): boolean {
  return by.startsWith("process:");
}
