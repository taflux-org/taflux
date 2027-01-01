import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type Person, resetRuntime } from "@taflux/knowledge-store";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { pseudonymOf } from "../src/attribution.js";
import { KGI_PEOPLE } from "../src/demo/fixture-ingenieurbuero.js";
import { buildServer } from "../src/server.js";
import { hasJustRead, seenNow } from "./helpers.js";

/**
 * The four-eyes principle per bundle (ADR 0019), on the
 * demo «Ingenieurbüro».
 *
 *  - Every change of a section's content (text, title, classification)
 *    through taflux records who made it: `last_change` in the header, with
 *    a fingerprint of the content.
 *  - In a bundle with `four_eyes: true` that person may not confirm the
 *    section; another person with the role confirmer does.
 *  - Saving and confirming in one step is refused there.
 *  - When the record is missing, no longer matches the content, or the file
 *    has uncommitted changes, nobody is known as the author for sure, and
 *    every confirmation is refused (fail-closed: there
 *    is no «older than the rule»).
 *
 * In the demo `brandschutz` is changed by `sicherheit` (Thomas) and
 * confirmed by `sicherheit` and `geschaeftsleitung` (Martin).
 */

const person = (id: keyof typeof KGI_PEOPLE): Person => ({
  id,
  name: KGI_PEOPLE[id]!.name,
  groups: [...KGI_PEOPLE[id]!.groups],
});
const THOMAS = person("thomas.wyss");
const MARTIN = person("martin.graf");
const PETRA = person("petra.schmid");

const FILE = "brandschutz/brandabschnitte.md";
const ID = "sec-86ae";

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown> & {
    error?: { reason?: string };
  };
};

let root: string;

const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const commits = (): number => Number(git("rev-list", "--count", "HEAD").trim());
const file = () => readFile(join(root, FILE), "utf8");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "taflux-four-eyes-"));
  await cp(inject("kgiTree"), root, { recursive: true });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
});
afterEach(async () => {
  resetRuntime();
  await rm(root, { recursive: true, force: true });
});

async function call(
  who: Person,
  name: string,
  args: Record<string, unknown>,
  actor: "human" | "agent" = "human",
): Promise<Result> {
  const server = buildServer({
    bundleRoot: root,
    author: { name: "t", email: "t@taflux.test" },
    actor,
    currentPerson: () => who,
  });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), c.connect(ct)]);
  if (actor === "agent") hasJustRead(c, root);
  try {
    return (await c.callTool({ name, arguments: args })) as Result;
  } finally {
    await c.close();
    await server.close();
  }
}

const reason = (r: Result): string | undefined => r.structuredContent?.error?.reason;
const ok = (r: Result): void => {
  expect(r.isError, JSON.stringify(r)).toBeFalsy();
};

async function fourEyes(on: boolean): Promise<void> {
  ok(await call(PETRA, "set_bundle_roles", { bundle: "brandschutz", four_eyes: on }));
}
const write = (who: Person, body: string, actor: "human" | "agent" = "human") =>
  call(who, "write_section", { file: FILE, section_id: ID, body }, actor);
const confirm = async (who: Person) =>
  call(who, "confirm_section", { file: FILE, section_id: ID, seen_hash: await seenNow(root, FILE, ID) });

describe("who changed a section last is recorded", () => {
  it("a save records the person and a fingerprint", async () => {
    ok(await write(THOMAS, "Brandabschnitte im Vorprojekt festlegen."));
    expect(await file()).toMatch(/last_change: \{ by: human:thomas\.wyss, at: [^,]+, hash: "sha256:[0-9a-f]{64}" \}/);
  });

  it("an agent's change is recorded for its person", async () => {
    // The demo section is human_only; Thomas lets agents maintain it.
    ok(
      await call(THOMAS, "set_section_state", {
        file: FILE,
        section_id: ID,
        patch: { curation: "human_on_doubt" },
      }),
    );
    ok(await write(THOMAS, "Vorschlag des Agenten.", "agent"));
    expect(await file()).toMatch(/last_change: \{ by: human:thomas\.wyss/);
  });

  it("a change of classification counts as a change of content", async () => {
    ok(await write(THOMAS, "Text von Thomas."));
    await fourEyes(true);
    // Martin may not change here; Thomas raises the level, then Martin's
    // confirmation is allowed and Thomas's is not.
    ok(
      await call(THOMAS, "set_section_state", {
        file: FILE,
        section_id: ID,
        patch: { classification: "confidential" },
      }),
    );
    expect(reason(await confirm(THOMAS))).toBe("four_eyes_self");
  });
});

describe("in a bundle with the four-eyes principle", () => {
  beforeEach(async () => {
    await fourEyes(true);
  });

  it("the author may not confirm; another confirmer may", async () => {
    ok(await write(THOMAS, "Text von Thomas."));
    const before = commits();
    const own = await confirm(THOMAS);
    expect(reason(own)).toBe("four_eyes_self");
    expect(commits()).toBe(before);
    ok(await confirm(MARTIN));
    expect(await file()).toMatch(/verified: \[\{ by: human:martin\.graf/);
  });

  it("saving and confirming in one step is refused, and nothing is written", async () => {
    const before = commits();
    const r = await call(THOMAS, "write_section", {
      file: FILE,
      section_id: ID,
      body: "Neu und gleich bestätigt.",
      confirm: true,
    });
    expect(reason(r)).toBe("four_eyes_same_step");
    expect(commits()).toBe(before);
    expect(await file()).not.toContain("Neu und gleich bestätigt.");
  });

  it("a change outside taflux, committed: nobody may confirm until someone saves through taflux", async () => {
    ok(await write(THOMAS, "Text von Thomas."));
    const text = (await file()).replace("Text von Thomas.", "Von Hand geändert.");
    await writeFile(join(root, FILE), text);
    git("-c", "user.name=h", "-c", "user.email=h@h", "commit", "-qam", "by hand");

    expect(reason(await confirm(MARTIN))).toBe("four_eyes_unknown");
    expect(reason(await confirm(THOMAS))).toBe("four_eyes_unknown");

    // Martin may not change here. Thomas saves the text as it is through
    // taflux, and so becomes its author: then Martin confirms, Thomas not.
    ok(await write(THOMAS, "Von Hand geändert."));
    expect(reason(await confirm(THOMAS))).toBe("four_eyes_self");
    ok(await confirm(MARTIN));
  });

  it("a change outside taflux, not committed: refused even when the record still matches", async () => {
    ok(await write(THOMAS, "Text von Thomas."));
    // Only the name in the record changed by hand; the fingerprint still
    // matches the content. The working copy gives it away.
    const forged = (await file()).replace(
      "last_change: { by: human:thomas.wyss",
      "last_change: { by: human:martin.graf",
    );
    await writeFile(join(root, FILE), forged);
    expect(reason(await confirm(THOMAS))).toBe("four_eyes_unknown");
  });

  it("without a record of the last change: refused", async () => {
    ok(await write(THOMAS, "Text von Thomas."));
    const stripped = (await file()).replace(/, last_change: \{[^}]*\}/, "");
    expect(stripped).not.toContain("last_change");
    await writeFile(join(root, FILE), stripped);
    git("-c", "user.name=h", "-c", "user.email=h@h", "commit", "-qam", "strip");
    expect(reason(await confirm(MARTIN))).toBe("four_eyes_unknown");
  });

  it("a write that does not change the content does not make its writer the author of a hand edit", async () => {
    ok(await write(THOMAS, "Text von Thomas."));
    const text = (await file()).replace("Text von Thomas.", "Von Hand geändert.");
    await writeFile(join(root, FILE), text);
    git("-c", "user.name=h", "-c", "user.email=h@h", "commit", "-qam", "by hand");
    // Thomas changes only the tier: no change of content, so the record
    // stays as it was — stale — and nobody may confirm. Were he recorded
    // now, Martin could confirm a hand edit as Thomas's text.
    ok(
      await call(THOMAS, "set_section_state", {
        file: FILE,
        section_id: ID,
        patch: { tier: "binding" },
      }),
    );
    expect(reason(await confirm(MARTIN))).toBe("four_eyes_unknown");
  });
});

describe("without the four-eyes principle", () => {
  it("the author confirms their own text, as before", async () => {
    await fourEyes(false);
    ok(await write(THOMAS, "Text von Thomas."));
    ok(await confirm(THOMAS));
  });

  it("saving and confirming in one step works, as before", async () => {
    await fourEyes(false);
    ok(
      await call(THOMAS, "write_section", {
        file: FILE,
        section_id: ID,
        body: "Neu und gleich bestätigt.",
        confirm: true,
      }),
    );
  });
});

describe("with git_author: role", () => {
  it("the record names a pseudonym, not the person, and the check still knows her", async () => {
    ok(await call(PETRA, "set_accountability", { git_author: "role" }));
    await fourEyes(true);

    ok(await write(THOMAS, "Text von Thomas."));
    const header = await file();
    expect(header).toContain(`last_change: { by: ${pseudonymOf("human:thomas.wyss")}`);
    expect(header).not.toMatch(/last_change: \{ by: human:/);
    expect(reason(await confirm(THOMAS))).toBe("four_eyes_self");
    ok(await confirm(MARTIN));
  });
});
