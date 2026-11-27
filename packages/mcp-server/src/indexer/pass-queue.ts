/**
 * The passes an index service in this process owes after commits
 * (decided 2026-11-23, ADR 0039): a commit asks for a pass and does not
 * wait for it; whoever reads next waits until it is done (`settled`).
 *
 * WHO uses it: `InProcessIndexService` (the local agent, the editor while
 * developing) and the test harness. Over HTTP the service in its own
 * container does its own queueing.
 *
 * Commits made while a pass runs are taken by ONE further pass: it reads
 * up to HEAD, so it covers all of them. Before, every commit waited for
 * its own pass, one after the other.
 *
 * A pass that fails is not retried here: the next commit asks again, and
 * the service's own check (every 10 s) finds the commit too. `settled`
 * resolves either way; the reader then sees the index as it is, as it
 * did when a failed pass let the write answer.
 */
export class PassQueue {
  private dirty = false;
  private running: Promise<void> | undefined;

  constructor(private readonly pass: () => Promise<unknown>) {}

  /** A commit happened: a pass is due. Returns at once. */
  kick(): void {
    this.dirty = true;
    if (!this.running) this.running = this.loop();
  }

  /** Resolves once no pass is due or running. */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }

  private async loop(): Promise<void> {
    try {
      while (this.dirty) {
        this.dirty = false;
        await this.pass().catch(() => undefined);
      }
    } finally {
      // No await between the last check of `dirty` and here: a `kick`
      // cannot fall in between and be lost.
      this.running = undefined;
    }
  }
}
