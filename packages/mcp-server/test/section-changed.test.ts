import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { makeBundle, connectAs, noteText, type Bundle } from "./helpers.js";

/**
 * «Changed in the meantime» (ADR 0019, decided 2026-11-18).
 *
 * In a team everything that goes through taflux is committed straight to
 * `main`. Two people who open the same section and both save used to lose
 * the first save without a word: the write lock (ADR 0006) only puts the
 * saves one after the other, and the second one replaced the text the first
 * had just stored. Branches would have shown this as a merge conflict; with
 * one branch, the save itself has to notice.
 *
 * The rule: `write_section` takes the text the writer started from
 * (`base_body`). If the stored section no longer matches it, nothing is
 * written and the reason is `section_changed`.
 *
 * Each test states both halves: the refused save writes nothing AND the
 * other person's text is still there; the accepted save really writes.
 */

const FILE = "internal/guidelines/auth-service.md";
const TIMEOUT = "sec-b1e8d4";
const OVERVIEW = "sec-a01f22";
const START = "The client timeout is 30 seconds.";

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, any>;
};

let bundle: Bundle;

beforeEach(async () => {
  bundle = await makeBundle();
});
afterEach(async () => {
  await bundle.cleanup();
});

async function write(
  actor: "agent" | "human",
  sectionId: string,
  body: string,
  baseBody?: string,
): Promise<Result> {
  const { client, close } = await connectAs(bundle.root, actor);
  try {
    return (await client.callTool({
      name: "write_section",
      arguments: {
        file: FILE,
        section_id: sectionId,
        body,
        ...(baseBody !== undefined ? { base_body: baseBody } : {}),
      },
    })) as Result;
  } finally {
    await close();
  }
}

const reason = (r: Result): string | undefined =>
  r.structuredContent?.["error"]?.["reason"];
const ok = (r: Result): void => {
  expect(r.isError, JSON.stringify(r)).toBeFalsy();
};

const commits = async (): Promise<number> =>
  Number((await bundle.git(["rev-list", "--count", "HEAD"])).trim());

describe("a save from an outdated text is refused", () => {
  it("the second of two people who read the same text gets section_changed, and the first one's text stays", async () => {
    // Anna and Beat both opened the section when it read START.
    const anna = await write("human", TIMEOUT, "Timeout: 45 seconds.", START);
    expect(anna.isError, JSON.stringify(anna)).toBeFalsy();
    const before = await commits();

    const beat = await write("human", TIMEOUT, "Timeout: 60 seconds.", START);
    expect(beat.isError).toBe(true);
    expect(reason(beat)).toBe("section_changed");
    expect(beat.structuredContent?.["error"]?.["params"]).toEqual({
      section: TIMEOUT,
      file: FILE,
    });

    const text = await bundle.read(FILE);
    expect(text).toContain("Timeout: 45 seconds.");
    expect(text).not.toContain("Timeout: 60 seconds.");
    expect(await commits()).toBe(before);
  });

  it("the same holds for an agent that passes what it read", async () => {
    await write("human", TIMEOUT, "Timeout: 45 seconds.", START);
    const agent = await write("agent", TIMEOUT, "Timeout: 90 s.", START);
    expect(reason(agent)).toBe("section_changed");
    expect(await bundle.read(FILE)).toContain("Timeout: 45 seconds.");
  });

  it("is checked before the other write rules: a refused stale save does not depend on its new text", async () => {
    await write("human", TIMEOUT, "Timeout: 45 seconds.", START);
    // The new text holds a heading, which write_section refuses on its own
    // (heading_in_body); the outdated base is the more important news.
    const r = await write("human", TIMEOUT, "## Neu\n\nText", START);
    expect(reason(r)).toBe("section_changed");
  });

  it("saving from the current text goes through, and the next save builds on it", async () => {
    const first = await write("human", TIMEOUT, "Timeout: 45 seconds.", START);
    expect(first.isError, JSON.stringify(first)).toBeFalsy();
    const written = String(first.structuredContent?.["body"]);
    const second = await write("human", TIMEOUT, "Timeout: 50 seconds.", written);
    expect(second.isError, JSON.stringify(second)).toBeFalsy();
    expect(await bundle.read(FILE)).toContain("Timeout: 50 seconds.");
  });
});

describe("what does not count as a change", () => {
  it("re-serializing a hand-written file is not someone else's change", async () => {
    // A hand-written list with `*` markers. Any write to the file rewrites
    // it with `-` markers (STRINGIFY_OPTIONS), also in sections nobody
    // touched. A person editing the timeout section who meanwhile changed
    // the overview must not be told that someone changed their text.
    const handWritten = "* eins\n* zwei";
    await bundle.write(
      FILE,
      noteText({
        type: "guideline",
        title: "Auth Service",
        body:
          "## Overview {#sec-a01f22}\n\nThe auth service issues tokens.\n\n" +
          `## Timeout configuration {#sec-b1e8d4}\n\n${handWritten}`,
        sections: [
          { id: OVERVIEW, tier: "informational" },
          { id: TIMEOUT, tier: "binding" },
        ],
      }).replace("- eins\n- zwei", handWritten),
    );
    expect(await bundle.read(FILE)).toContain("* eins");
    await bundle.git(["add", "-A"]);
    await bundle.git(["commit", "-q", "-m", "hand-written"]);

    const other = await write("human", OVERVIEW, "Tokens are short-lived.");
    expect(other.isError, JSON.stringify(other)).toBeFalsy();
    // The premise: the untouched section's bytes did change.
    expect(await bundle.read(FILE)).toContain("- eins");
    expect(await bundle.read(FILE)).not.toContain("* eins");

    const mine = await write("human", TIMEOUT, "- eins\n- drei", handWritten);
    expect(mine.isError, JSON.stringify(mine)).toBeFalsy();
    expect(await bundle.read(FILE)).toContain("- drei");
  });

  it("line endings and surrounding blank lines are not a change", async () => {
    const r = await write(
      "human",
      TIMEOUT,
      "Timeout: 45 seconds.",
      `\n${START}\r\n\n`,
    );
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
  });

  it("a changed word is a change", async () => {
    const r = await write(
      "human",
      TIMEOUT,
      "Timeout: 45 seconds.",
      "The client timeout is 31 seconds.",
    );
    expect(reason(r)).toBe("section_changed");
  });
});

describe("without base_body (decided 2026-11-18: optional)", () => {
  it("the last save wins, as before — agents and scripts written earlier keep working", async () => {
    // Optional on purpose (ADR 0019): a required field would break every
    // agent client at once. The editor always sends it. Should this become
    // required, rewrite this test to say so, and why.
    await write("human", TIMEOUT, "Timeout: 45 seconds.");
    const r = await write("human", TIMEOUT, "Timeout: 60 seconds.");
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await bundle.read(FILE)).toContain("Timeout: 60 seconds.");
  });
});

/**
 * The same rule for the other tools that change a section's text or
 * heading (decided 2026-11-18, todo §V): renaming or moving a heading
 * (`set_heading`) and turning headings in a body into sections
 * (`promote_heading`, which truncates the parent body).
 */
async function call(
  name: string,
  args: Record<string, unknown>,
): Promise<Result> {
  const { client, close } = await connectAs(bundle.root, "human");
  try {
    return (await client.callTool({
      name,
      arguments: { file: FILE, section_id: TIMEOUT, ...args },
    })) as Result;
  } finally {
    await close();
  }
}

describe("set_heading from an outdated heading", () => {
  it("someone renamed it meanwhile: refused, the other title stays", async () => {
    const other = await call("set_heading", {
      title: "Timeouts",
      confirm: true,
      base_title: "Timeout configuration",
    });
    expect(other.isError, JSON.stringify(other)).toBeFalsy();
    const before = await commits();

    const mine = await call("set_heading", {
      title: "Zeitlimit",
      confirm: true,
      base_title: "Timeout configuration",
      base_level: 2,
    });
    expect(reason(mine)).toBe("section_changed");
    expect(await bundle.read(FILE)).toContain("## Timeouts {#sec-b1e8d4}");
    expect(await commits()).toBe(before);
  });

  it("someone moved it to another level meanwhile: refused, also for the preview", async () => {
    await call("set_heading", { level: 3, confirm: true, base_level: 2 });
    const preview = await call("set_heading", {
      title: "Zeitlimit",
      base_title: "Timeout configuration",
      base_level: 2,
    });
    expect(reason(preview)).toBe("section_changed");
  });

  it("from the current heading it goes through", async () => {
    const r = await call("set_heading", {
      title: "Zeitlimit",
      confirm: true,
      base_title: "Timeout configuration",
      base_level: 2,
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await bundle.read(FILE)).toContain("## Zeitlimit {#sec-b1e8d4}");
  });
});

describe("promote_heading from an outdated body", () => {
  it("someone saved the body meanwhile: refused, their text stays and no section is created", async () => {
    await write("human", TIMEOUT, "Timeout: 45 seconds.", START);
    const before = await commits();
    const r = await call("promote_heading", {
      body: `${START}\n\n### Details\n\nMehr.`,
      base_body: START,
    });
    expect(reason(r)).toBe("section_changed");
    const text = await bundle.read(FILE);
    expect(text).toContain("Timeout: 45 seconds.");
    expect(text).not.toContain("### Details");
    expect(await commits()).toBe(before);
  });

  it("from the current body it goes through", async () => {
    const r = await call("promote_heading", {
      body: `${START}\n\n### Details\n\nMehr.`,
      base_body: START,
    });
    expect(r.isError, JSON.stringify(r)).toBeFalsy();
    expect(await bundle.read(FILE)).toContain("### Details");
  });
});

/**
 * Decided 2026-11-18 (second round): also the note's own title
 * (`set_note_title`, `base_title`) and the axes (`set_section_state`,
 * `base` with the seen values of the changed keys). Edges are not checked
 * (ADR 0019): setting an edge twice gives the same edge.
 */
describe("set_note_title from an outdated title", () => {
  const setTitle = async (title: string, base?: string | null) => {
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      return (await client.callTool({
        name: "set_note_title",
        arguments: {
          file: FILE,
          title,
          ...(base !== undefined ? { base_title: base } : {}),
        },
      })) as Result;
    } finally {
      await close();
    }
  };

  it("someone set it meanwhile: refused, their title stays", async () => {
    // The seeded note has the title "Auth Service".
    ok(await setTitle("Authentifizierung", "Auth Service"));
    const before = await commits();
    const r = await setTitle("Login", "Auth Service");
    expect(reason(r)).toBe("note_title_changed");
    expect(await bundle.read(FILE)).toMatch(/title: "?Authentifizierung"?/);
    expect(await commits()).toBe(before);
  });

  it("from the current title it goes through", async () => {
    ok(await setTitle("Login", "Auth Service"));
    expect(await bundle.read(FILE)).toMatch(/title: "?Login"?/);
  });
});

describe("set_section_state from outdated values", () => {
  const setState = (
    patch: Record<string, string>,
    base?: Record<string, string | null>,
  ) => call("set_section_state", { patch, ...(base ? { base } : {}) });

  it("someone changed the same axis meanwhile: refused, their value stays", async () => {
    ok(await setState({ tier: "recommended" }, { tier: "binding" }));
    const before = await commits();
    const r = await setState({ tier: "informational" }, { tier: "binding" });
    expect(reason(r)).toBe("section_changed");
    expect(await bundle.read(FILE)).toMatch(/id: sec-b1e8d4[^}]*tier: recommended/);
    expect(await commits()).toBe(before);
  });

  it("a change to another axis meanwhile is no conflict", async () => {
    ok(await setState({ tier: "recommended" }, { tier: "binding" }));
    ok(await setState({ owner: "team-auth" }, { owner: null }));
    expect(await bundle.read(FILE)).toMatch(/id: sec-b1e8d4[^}]*owner: team-auth/);
  });
});

/**
 * Moving a whole note (decided 2026-11-18, second round): the person chose
 * the target from the content she saw. `read_note` returns a fingerprint
 * of the note; `file_note` and `supersede_note` take it back as
 * `base_fingerprint` and move nothing if the note changed since.
 */
describe("moving a note that changed since it was read", () => {
  const fingerprint = async (): Promise<string> => {
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      const r = (await client.callTool({
        name: "read_note",
        arguments: { file: FILE },
      })) as Result;
      return String(r.structuredContent?.["fingerprint"]);
    } finally {
      await close();
    }
  };
  const move = async (base: string) => {
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      return (await client.callTool({
        name: "file_note",
        arguments: { from: FILE, to: "internal/archiv", base_fingerprint: base },
      })) as Result;
    } finally {
      await close();
    }
  };

  it("the fingerprint changes with the content, not with a re-serialization", async () => {
    const a = await fingerprint();
    expect(a).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await fingerprint()).toBe(a);
    ok(await write("human", TIMEOUT, "Timeout: 45 seconds.", START));
    expect(await fingerprint()).not.toBe(a);
  });

  it("changed meanwhile: nothing moves; from the current content it moves", async () => {
    const seen = await fingerprint();
    ok(await write("human", TIMEOUT, "Timeout: 45 seconds.", START));
    const before = await commits();
    const r = await move(seen);
    expect(reason(r)).toBe("note_changed");
    expect(await commits()).toBe(before);
    expect(await bundle.read(FILE)).toContain("Timeout: 45 seconds.");

    const now = await move(await fingerprint());
    ok(now);
    expect(String(now.structuredContent?.["to"])).toBe(
      "internal/archiv/auth-service.md",
    );
  });

  it("superseding checks the same, before anything else (also a dry run)", async () => {
    const seen = await fingerprint();
    ok(await write("human", TIMEOUT, "Timeout: 45 seconds.", START));
    const { client, close } = await connectAs(bundle.root, "human");
    try {
      const r = (await client.callTool({
        name: "supersede_note",
        arguments: {
          from: FILE,
          to: "internal/archiv",
          dry_run: true,
          base_fingerprint: seen,
        },
      })) as Result;
      expect(reason(r)).toBe("note_changed");
    } finally {
      await close();
    }
  });
});
