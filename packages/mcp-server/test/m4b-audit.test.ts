import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AUDIT_DIR, type AuditEntry, auditPathFor, FileAuditLog } from "../src/audit.js";
import { type Bundle, makeBundle } from "./helpers.js";

/**
 * The audit log (Milestone 4b, point 9): never versioned, and never able to
 * fail a call. What goes in: ADR 0112.
 */

let bundle: Bundle;
afterEach(async () => {
  await bundle?.cleanup();
});

const line = (over: Partial<AuditEntry> = {}): AuditEntry =>
  ({
    kind: "refusal",
    at: "2026-05-01T09:00:00Z",
    tool: "write_section",
    actor: "agent",
    profile: "read-write",
    space: "cloud",
    reason: "role_missing",
    ...over,
  }) as AuditEntry;

async function readLog(root: string, iso = "2026-05-01T09:00:00Z"): Promise<Record<string, unknown>[]> {
  const text = await readFile(auditPathFor(root, iso), "utf8");
  return text
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("the log is append-only JSONL, one file per day", () => {
  it("writes each entry as its own line under the entry's own date", async () => {
    bundle = await makeBundle();
    const log = new FileAuditLog(bundle.root);
    await log.append(line());
    await log.append(line({ tool: "create_section" }));
    // A second day goes to a second file, so rotation needs no separate job.
    await log.append(line({ at: "2026-05-02T09:00:00Z" }));

    const day1 = await readLog(bundle.root);
    expect(day1).toHaveLength(2);
    expect(day1[0]!.tool).toBe("write_section");
    expect(day1[1]!.tool).toBe("create_section");
    expect(await readLog(bundle.root, "2026-05-02T00:00:00Z")).toHaveLength(1);
    expect(log.lastError).toBeUndefined();
  });

  it("records roles and spaces, never a person", async () => {
    // Reports built on this are role- and team-level by construction: there is
    // no person field to group by, so there is nothing to forget to omit.
    bundle = await makeBundle();
    const log = new FileAuditLog(bundle.root);
    await log.append(line());
    const [entry] = await readLog(bundle.root);
    const keys = Object.keys(entry!);
    for (const forbidden of ["user", "person", "email", "author", "query"]) {
      expect(keys).not.toContain(forbidden);
    }
    expect(keys).toContain("profile");
    expect(keys).toContain("space");
  });
});

describe("the log is operations, not knowledge", () => {
  it("ignores itself in git on first write", async () => {
    bundle = await makeBundle();
    await new FileAuditLog(bundle.root).append(line());
    const ignore = await readFile(join(bundle.root, ".gitignore"), "utf8");
    expect(ignore).toMatch(/^\.taflux\/$/m);
  });

  it("does not add the entry twice when one is already there", async () => {
    bundle = await makeBundle();
    await bundle.write(".gitignore", "node_modules\n.taflux/\n");
    await new FileAuditLog(bundle.root).append(line());
    const ignore = await readFile(join(bundle.root, ".gitignore"), "utf8");
    expect(ignore.match(/^\.taflux\/$/gm)).toHaveLength(1);
  });

  it("lands under .taflux/, which is outside any knowledge path", async () => {
    bundle = await makeBundle();
    await new FileAuditLog(bundle.root).append(line());
    expect(auditPathFor(bundle.root, "2026-05-01T09:00:00Z")).toContain(AUDIT_DIR);
    // Not a note, not a schema, not a bundle root: nothing indexes it.
    expect(AUDIT_DIR.startsWith(".")).toBe(true);
  });
});

describe("a failing log never fails a call", () => {
  it("swallows the error and reports it out of band", async () => {
    // A failing log must not stop the endpoint; the log is best-effort. The
    // path's parent is a file, so mkdir fails portably.
    bundle = await makeBundle();
    await bundle.write("blocker", "not a directory\n");
    const log = new FileAuditLog(join(bundle.root, "blocker"));
    await expect(log.append(line())).resolves.toBeUndefined();
    expect(log.lastError).toBeInstanceOf(Error);
  });
});
