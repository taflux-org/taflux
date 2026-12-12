import { describe, it, expect } from "vitest";

import { parseRepoConfig, serializeRepoConfig } from "../src/index.js";

/**
 * Accountability settings in schema/repo.md: who
 * stands in git, whether the audit log names the person, and for how long.
 * Unknown values fall back to the defaults, like the quarantine settings.
 */
describe("accountability settings in schema/repo.md", () => {
  const md = (front: string): string =>
    `---\ntype: schema\n${front}---\n\n## Repository\n`;

  it("reads valid values", () => {
    expect(
      parseRepoConfig(
        md(
          "git_author: role\naudit_person: changes\naudit_person_retention_months: 6\n",
        ),
      ),
    ).toEqual({
      git_author: "role",
      audit_person: "changes",
      audit_person_retention_months: 6,
    });
  });

  it("ignores unknown values (defaults then apply)", () => {
    expect(
      parseRepoConfig(
        md(
          "git_author: everyone\naudit_person: always\naudit_person_retention_months: -1\n",
        ),
      ),
    ).toEqual({});
  });

  it("writes them back and keeps the text below", () => {
    const before = md("admins: [administration]\n");
    const text = serializeRepoConfig(
      {
        admins: ["administration", "it"],
        git_author: "name",
        audit_person: "changes",
        audit_person_retention_months: 24,
      },
      before,
    );
    expect(parseRepoConfig(text)).toEqual({
      admins: ["administration", "it"],
      git_author: "name",
      audit_person: "changes",
      audit_person_retention_months: 24,
    });
    expect(text.endsWith("## Repository\n")).toBe(true);
  });
});

describe("admins and the old operator (ADR 0014)", () => {
  const md = (front: string): string =>
    `---\ntype: schema\n${front}---\n\n## Repository\n`;
  it("reads admins as groups; an operator line is no longer read", () => {
    expect(
      parseRepoConfig(md("admins: [administration]\noperator: human:eva\n")),
    ).toEqual({ admins: ["administration"] });
    expect(parseRepoConfig(md("admins: administration\n"))).toEqual({});
  });
});

// ADR 0085 took `staleness_list_days` out of schema/repo.md: the list it
// set is gone, and its period lives in schema/edge-suggestions.md. A file
// written before still loads, and the key is ignored, so that putting it
// back does not look like a small, harmless extension.
describe("staleness_list_days is no longer read (ADR 0085)", () => {
  it("a file with the key loads; the key is ignored and not written back", () => {
    const md = "---\ntype: schema\ncompany: Acme\nstaleness_list_days: 10\n---\n\n## Repository\n";
    const config = parseRepoConfig(md);
    expect(config.company).toBe("Acme");
    expect(config).not.toHaveProperty("staleness_list_days");
    expect(serializeRepoConfig(config, md)).not.toContain("staleness_list_days");
  });
});
