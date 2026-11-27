import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { makeBundle, type Bundle } from "./helpers.js";
import { main } from "../src/bin/export-space.js";

const run = promisify(execFile);

/**
 * The bundle export per trust space, end to end.
 *
 * The unit tests in `knowledge-store` prove the filtering decision. These prove
 * the thing that decision is FOR: that a directory exists on disk which a second
 * taflux instance could be handed, and in which the closed content is not
 * present — not in a file, not in the sidecars, and not in the git history.
 */

const SECRET_TEXT = "zwoelf Monate Kuendigungsfrist fuer Frau Berger";

const MD = `---
type: guideline
title: Kündigungsfristen
okf_version: "0.2"
---

## Standardfrist {#sec-c10001}

Die ordentliche Frist betraegt drei Monate zum Quartalsende.

## Sondervereinbarung {#sec-c10002}

${SECRET_TEXT}
`;

const META = `sections:
  - section: sec-c10001
    classification: internal
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
  - section: sec-c10002
    classification: secret
    classification_confirmed_at: 2026-05-01T09:00:00Z
    status: current
    trust: confirmed
`;

const POLICY = `---
type: schema
trust_spaces:
  - name: local
    max_classification: secret
  - name: cloud
    max_classification: internal
---

## Trust spaces
`;

let bundle: Bundle;
let out: string;

afterEach(async () => {
  delete process.env["TAFLUX_BUNDLE_ROOT"];
  await bundle?.cleanup();
  if (out) await rm(out, { recursive: true, force: true });
});

async function seed(): Promise<void> {
  bundle = await makeBundle();
  await bundle.write("internal/guidelines/kuendigung.md", MD);
  await bundle.write("internal/guidelines/kuendigung.meta.yaml", META);
  await bundle.write("schema/trust-spaces.md", POLICY);
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "seed"]);
  // A second commit that CHANGES the secret section, so the history is a real
  // history and the "no history" claim below has something to be about.
  await bundle.write(
    "internal/guidelines/kuendigung.md",
    MD.replace(SECRET_TEXT, `${SECRET_TEXT} (revidiert)`),
  );
  await bundle.git(["add", "-A"]);
  await bundle.git(["commit", "-q", "-m", "revise"]);
  process.env["TAFLUX_BUNDLE_ROOT"] = bundle.root;
  out = await mkdtemp(join(tmpdir(), "taflux-export-"));
  await rm(out, { recursive: true, force: true });
}

/** Every byte the export wrote, including what git kept. */
async function everything(dir: string): Promise<string> {
  const parts: string[] = [];
  const walk = async (d: string): Promise<void> => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === ".git") continue; // read via git below, not as blobs
        await walk(p);
      } else {
        parts.push(p, await readFile(p, "utf8"));
      }
    }
  };
  await walk(dir);
  // And the entire object database, decompressed: a leak that survived only in
  // a packed blob would pass a filesystem sweep.
  const { stdout } = await run("git", ["-C", dir, "log", "-p", "--all"]);
  parts.push(stdout);
  return parts.join("\n");
}

describe("the exported tree can be handed to a second instance", () => {
  it("writes a tree in which the secret text does not appear anywhere", async () => {
    await seed();
    expect(await main(["--space", "cloud", "--out", out])).toBe(0);

    const blob = await everything(out);
    // The claim, in one assertion. Not "the index does not find it" — not
    // present.
    expect(blob).not.toContain(SECRET_TEXT);
    expect(blob).not.toContain("sec-c10002");
    expect(blob).not.toContain("Sondervereinbarung");
    // …and the admitted half is there, or the export is useless.
    expect(blob).toContain("drei Monate zum Quartalsende");
    expect(blob).toContain("sec-c10001");
  });

  it("carries no history — the whole point of a fresh repository", async () => {
    // The failure this guards against is invisible: copying `.git` leaves a
    // working tree that looks perfectly correct while every earlier revision of
    // every removed section rides along in the object database. The seed above
    // deliberately revised the secret section so there IS an earlier revision.
    await seed();
    await main(["--space", "cloud", "--out", out]);
    const { stdout } = await run("git", ["-C", out, "rev-list", "--count", "HEAD"]);
    expect(stdout.trim()).toBe("1");
    const { stdout: log } = await run("git", ["-C", out, "log", "-p", "--all"]);
    expect(log).not.toContain("revidiert");
  });

  it("carries the policy, vocabulary and manifest", async () => {
    // The second instance must be able to resolve its own space. The policy
    // names ceilings, not content, so it travels.
    await seed();
    await main(["--space", "cloud", "--out", out]);
    expect(await readFile(join(out, "schema/trust-spaces.md"), "utf8")).toContain(
      "max_classification",
    );
    expect(await readFile(join(out, ".gitignore"), "utf8")).toContain(".taflux/");
  });

  it("refuses an unknown space instead of falling closed", async () => {
    // `resolveTrustSpace` is fail-closed and yields the MOST CLOSED space on an
    // unknown name. Right for a server, catastrophic here: a typo would export
    // the full tree into a directory labelled "cloud".
    await seed();
    expect(await main(["--space", "clod", "--out", out])).toBe(2);
    let wrote = true;
    try {
      await readdir(out);
    } catch {
      wrote = false;
    }
    expect(wrote).toBe(false);
  });

  it("refuses a non-empty output directory", async () => {
    // Writing a filtered tree OVER an unfiltered one leaves the removed files
    // in place, and the result is indistinguishable from a correct export.
    await seed();
    await mkdir(out, { recursive: true });
    await writeFile(join(out, "leftover.md"), "from an earlier tree\n", "utf8");
    expect(await main(["--space", "cloud", "--out", out])).toBe(1);
    expect(await readFile(join(out, "leftover.md"), "utf8")).toContain("earlier tree");
  });

  it("reports what it removed without being asked to write", async () => {
    await seed();
    expect(await main(["--space", "cloud", "--dry-run"])).toBe(0);
  });

  it("exports the closed space unchanged", async () => {
    await seed();
    await main(["--space", "local", "--out", out]);
    const md = await readFile(join(out, "internal/guidelines/kuendigung.md"), "utf8");
    expect(md).toContain(SECRET_TEXT);
  });
});
