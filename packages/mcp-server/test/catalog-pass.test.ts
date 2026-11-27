import { describe, it, expect, beforeEach, afterEach } from "vitest";
import pg from "pg";
import { HashingEmbedder } from "@taflux/retrieval";
import {
  freshTestDatabase,
  type TestDatabase,
} from "@taflux/retrieval/testing";

import { confirmedBy, makeBundle, noteText, type Bundle } from "./helpers.js";
import { Indexer } from "../src/indexer/indexer.js";
import { SystemGit } from "../src/git-adapter.js";
import { NullAuditLog } from "../src/audit.js";

/**
 * The directory written by the index service (Teil C, Schritt 6,
 * 2026-11-20; docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-be51de3, #tfx-fbeb052):
 *  - every note and section of the main repository, also in quarantine;
 *  - only in the most closed space's database (Entscheid 27);
 *  - read piece by piece it equals a rebuild (§8, Regel 1);
 *  - a row that differs from git is found and read again (§8, Regel 3);
 *  - a doubled section id is reported, the pass does not stop.
 */

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
    cloud_access: read_write
---

## Trust spaces
`;

const OPEN_TEXT = "Reisekosten werden gegen Beleg erstattet.";
const NOTE = noteText({
  title: "Spesen",
  body:
    `## Regel {#sec-a10001}\n\n${OPEN_TEXT}\n\n` +
    `## Neu {#sec-a10002}\n\nAus der Cloud, wartet.`,
  sections: [
    {
      id: "sec-a10001",
      classification: "public",
      classification_confirmed_at: "2026-05-01T09:00:00Z",
      verified: [confirmedBy(OPEN_TEXT)],
      edges: [{ type: "see_also", to: "sec-a10002", state: "confirmed" }],
    },
    {
      id: "sec-a10002",
      classification: "internal",
      quarantine: {
        by: "cloud",
        at: "2026-11-20T10:00:00Z",
        token: "qtok-0123456789abcdef01",
      },
    },
  ],
});

let bundle: Bundle;
let local: TestDatabase;
let cloud: TestDatabase;
let lines: string[];

function indexer(localUrl = local.url): Indexer {
  return new Indexer({
    git: new SystemGit(bundle.root),
    embedder: new HashingEmbedder(64),
    spaces: [
      { name: "local", url: localUrl },
      { name: "cloud", url: cloud.url },
    ],
    audit: new NullAuditLog(),
    log: (l) => lines.push(l),
  });
}

async function q<T>(url: string, sql: string): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Everything in the directory that comes from git, in a fixed order. */
const dump = (url: string) =>
  q(
    url,
    `SELECT n.path, n.bundle_id, n.title, n.blob, s.section_id, s.position,
            s.title AS st, s.body, s.trust, s.quarantine_by, s.verified_by
       FROM catalog.notes n JOIN catalog.sections s USING (note_id)
      ORDER BY n.path, s.position`,
  );

async function commit(message: string): Promise<void> {
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", message]);
}

beforeEach(async () => {
  bundle = await makeBundle();
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.write("richtlinien/spesen.md", NOTE);
  await commit("seed");
  local = await freshTestDatabase("k_local");
  cloud = await freshTestDatabase("k_cloud");
  lines = [];
});

afterEach(async () => {
  await local.drop();
  await cloud.drop();
  await bundle.cleanup();
});

describe("the directory, written by the index service", () => {
  it("holds every section, also in quarantine, and only in the closed database", async () => {
    const ix = indexer();
    try {
      await ix.sync();
    } finally {
      await ix.close();
    }
    const rows = await q<{ section_id: string; quarantine_by: string | null }>(
      local.url,
      `SELECT s.section_id, s.quarantine_by FROM catalog.sections s
         JOIN catalog.notes n USING (note_id)
        WHERE n.path = 'richtlinien/spesen.md' ORDER BY s.position`,
    );
    expect(rows).toEqual([
      { section_id: "sec-a10001", quarantine_by: null },
      { section_id: "sec-a10002", quarantine_by: "cloud" },
    ]);
    // The search index has no row for the quarantined section.
    expect(
      await q(local.url, "SELECT 1 FROM docs WHERE section_id = 'sec-a10002'"),
    ).toEqual([]);
    // The edge is in the directory.
    expect(
      await q(
        local.url,
        "SELECT kind, rel, dst_section_id FROM catalog.links WHERE src_section_id = 'sec-a10001' AND kind = 'edge'",
      ),
    ).toEqual([{ kind: "edge", rel: "see_also", dst_section_id: "sec-a10002" }]);
    // No directory in the filtering space's database (Entscheid 27).
    expect(
      await q(cloud.url, "SELECT 1 FROM pg_namespace WHERE nspname = 'catalog'"),
    ).toEqual([]);
  });

  it("read piece by piece, it equals a rebuild (§8, Regel 1)", async () => {
    const ix = indexer();
    try {
      await ix.sync();
      await bundle.write(
        "richtlinien/spesen.md",
        NOTE.replace("Aus der Cloud, wartet.", "Geändert."),
      );
      await bundle.write(
        "richtlinien/zweite.md",
        noteText({ title: "Zweite", body: "## Z {#sec-c10001}\n\nText.", sections: [{ id: "sec-c10001" }] }),
      );
      await commit("change and add");
      await ix.sync();
      await bundle.git(["mv", "richtlinien/zweite.md", "richtlinien/dritte.md"]);
      await commit("rename");
      await ix.sync();
    } finally {
      await ix.close();
    }
    const fresh = await freshTestDatabase("k_fresh");
    try {
      const rebuilt = indexer(fresh.url);
      try {
        await rebuilt.sync();
      } finally {
        await rebuilt.close();
      }
      const stepwise = await dump(local.url);
      expect(stepwise.length).toBeGreaterThan(2);
      expect(stepwise).toEqual(await dump(fresh.url));
      expect(JSON.stringify(stepwise)).toContain("richtlinien/dritte.md");
      expect(JSON.stringify(stepwise)).not.toContain("richtlinien/zweite.md");
    } finally {
      await fresh.drop();
    }
  });

  it("a row that differs from git is read again (§8, Regel 3)", async () => {
    const first = indexer();
    try {
      await first.sync();
    } finally {
      await first.close();
    }
    const before = await dump(local.url);
    // Damaged behind the index service's back: a wrong blob, a lost note,
    // a note that is not in git.
    await q(local.url, "UPDATE catalog.notes SET blob = 'x', title = 'falsch' WHERE path = 'richtlinien/spesen.md'");
    await q(local.url, "DELETE FROM catalog.notes WHERE path LIKE 'internal/%'");
    await q(
      local.url,
      "INSERT INTO catalog.notes (repo_id, path, title, blob, commit) VALUES ('main', 'gibt/es-nicht.md', 'x', 'y', 'z')",
    );
    const second = indexer();
    try {
      await second.sync();
    } finally {
      await second.close();
    }
    expect(await dump(local.url)).toEqual(before);
    expect(
      await q(local.url, "SELECT 1 FROM catalog.notes WHERE path = 'gibt/es-nicht.md'"),
    ).toEqual([]);
    expect(lines.some((l) => /catalog: \d+ note\(s\) differed from git/.test(l))).toBe(true);
  });

  it("a doubled section id is reported; the pass goes on", async () => {
    await bundle.write(
      "richtlinien/doppelt.md",
      noteText({
        title: "Doppelt",
        body: "## A {#sec-d10001}\n\nEins.\n\n## B {#sec-d10001}\n\nZwei.",
        sections: [{ id: "sec-d10001" }],
      }),
    );
    await commit("doubled");
    const ix = indexer();
    try {
      await ix.sync();
    } finally {
      await ix.close();
    }
    expect(lines.some((l) => /sec-d10001 appears twice/.test(l))).toBe(true);
    expect(
      await q(local.url, "SELECT 1 FROM catalog.notes WHERE path = 'richtlinien/spesen.md'"),
    ).toHaveLength(1);
  });
});
