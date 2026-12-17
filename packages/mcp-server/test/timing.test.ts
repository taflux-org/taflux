import { afterEach, describe, expect, it } from "vitest";

import { mark, runTimed } from "../src/timing.js";

/**
 * The timing log (TAFLUX_TIMING): one line per call of a named tool, the
 * stages in the order their marks ended them; nothing for any other tool.
 */
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  delete process.env.TAFLUX_TIMING;
});

describe("the timing log", () => {
  it("writes one line with the stages of a named tool, marks from nested calls included", async () => {
    process.env.TAFLUX_TIMING = "set_relation, other";
    const lines: string[] = [];
    const nested = async () => {
      await wait(5);
      mark("inner");
    };
    const result = await runTimed(
      "set_relation",
      async () => {
        mark("first");
        await nested();
        return 42;
      },
      (l) => lines.push(l),
    );
    expect(result).toBe(42);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^timing set_relation \d+ ms: first \d+ · inner \d+/);
  });

  it("writes nothing for a tool it does not name, and a mark outside a timed call is ignored", async () => {
    process.env.TAFLUX_TIMING = "set_relation";
    const lines: string[] = [];
    mark("outside");
    await runTimed(
      "read_note",
      async () => mark("x"),
      (l) => lines.push(l),
    );
    expect(lines).toEqual([]);
  });

  it("`all` times every tool; a failing call still writes its line", async () => {
    process.env.TAFLUX_TIMING = "all";
    const lines: string[] = [];
    await expect(
      runTimed(
        "write_section",
        async () => {
          mark("before");
          throw new Error("refused");
        },
        (l) => lines.push(l),
      ),
    ).rejects.toThrow("refused");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^timing write_section \d+ ms: before \d+/);
  });
});
