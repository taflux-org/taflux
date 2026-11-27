import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
  AUTH_MD,
  AUTH_TIMEOUT,
  connectAs,
  makeBundle,
  type Bundle,
} from "./helpers.js";
import { testIndexHarness } from "../src/indexer/test-harness.js";

/**
 * Commits of other processes reach the search through the index service,
 * not through the endpoint (decided 2026-11-20, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69).
 *
 * What held from 2026-11-19 to 2026-11-20 (ADR 0023, points 9–11): a SQLite
 * index asked git before a search, at most every 2 s, and read the notes
 * changed by other processes into itself. That is gone with SQLite. Now the
 * index service reads every commit — after a server's own announcement, and
 * on its own check every 10 s for commits nobody announced (a commit in a
 * terminal, `taflux-expire-quarantine`, the other endpoint). Here the other
 * process is a plain commit in the repository, and the test calls the
 * service's check instead of waiting 10 s.
 *
 * Both halves in each test: before the check the endpoint still finds the
 * old state (it does not read git itself), after it the new one.
 *
 * Dropped with this rewrite, and where its claim stands now: «this
 * process's own commits are not read a second time» (two tests). No
 * endpoint reads commits any more; that the index service reads only what
 * changed is asserted in indexer.test.ts («after a write only the changed
 * note is read…»).
 */

const NOTE = "internal/guidelines/auth-service.md";
const WORD = "Zahnpastatube";

let bundle: Bundle;
beforeEach(async () => {
  bundle = await makeBundle();
});
afterEach(async () => {
  await bundle.cleanup();
});

async function found(
  client: Awaited<ReturnType<typeof connectAs>>["client"],
  query: string,
): Promise<string[]> {
  const r = (await client.callTool({
    name: "search_knowledge",
    arguments: { query, limit: 20 },
  })) as {
    structuredContent?: { hits?: { body?: string; title: string }[] };
  };
  return (r.structuredContent?.hits ?? []).map(
    (h) => `${h.title} ${h.body ?? ""}`,
  );
}

/** What the index service does every 10 s on its own. */
async function serviceChecks(root: string): Promise<void> {
  const service = testIndexHarness()?.serviceFor(root);
  if (!service) throw new Error("no index service for this repository");
  service.changed("check");
  await service.settled();
}

describe("commits of other processes reach the search through the index service", () => {
  it("a note changed elsewhere is found after the service's next check", async () => {
    const a = await connectAs(bundle.root, "human");
    expect((await found(a.client, WORD)).join()).not.toContain(WORD);

    await bundle.write(
      NOTE,
      AUTH_MD.replace(AUTH_TIMEOUT, `The client timeout is 30 seconds. ${WORD}.`),
    );
    await bundle.git(["commit", "-q", "-am", "elsewhere"]);

    // The endpoint does not ask git: the old text until the service reads.
    expect((await found(a.client, WORD)).join()).not.toContain(WORD);
    await serviceChecks(bundle.root);
    expect((await found(a.client, WORD)).join()).toContain(WORD);
    await a.close();
  });

  it("a note deleted elsewhere is gone after the service's next check", async () => {
    const a = await connectAs(bundle.root, "human");
    expect((await found(a.client, "client timeout")).join()).toContain(
      "timeout",
    );

    await bundle.git(["rm", "-q", NOTE]);
    await bundle.git(["commit", "-q", "-m", "deleted elsewhere"]);
    expect((await found(a.client, "client timeout")).join()).toContain(
      "timeout",
    );
    await serviceChecks(bundle.root);

    expect((await found(a.client, "client timeout")).join()).not.toContain(
      "timeout",
    );
    await a.close();
  });
});
