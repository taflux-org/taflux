import { describe, it, expect, afterEach } from "vitest";

import { makeBundle, type Bundle } from "./helpers.js";
import { SystemGit } from "../src/git-adapter.js";

/**
 * git takes GIT_AUTHOR_NAME from the environment over `-c user.name`.
 * Before 2026-11-17 an inherited GIT_AUTHOR_NAME therefore replaced the
 * signed-in person as author (found with the demo «Ingenieurbüro», whose
 * generator sets that variable). Now the author is set in the environment
 * of the commit itself.
 */
let bundle: Bundle | undefined;
const saved = {
  name: process.env["GIT_AUTHOR_NAME"],
  committer: process.env["GIT_COMMITTER_NAME"],
};
afterEach(async () => {
  for (const [k, v] of [
    ["GIT_AUTHOR_NAME", saved.name],
    ["GIT_COMMITTER_NAME", saved.committer],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await bundle?.cleanup();
});

describe("the commit author", () => {
  it("is the given author even when the environment names another", async () => {
    bundle = await makeBundle();
    process.env["GIT_AUTHOR_NAME"] = "Inherited Name";
    process.env["GIT_COMMITTER_NAME"] = "Inherited Committer";
    await bundle.write("a.md", "x\n");
    await new SystemGit(bundle.root).commit(["a.md"], "first", {
      name: "Anna A",
      email: "anna@x.test",
      committer: { name: "endpoint", email: "e@taflux.test" },
    });
    expect(
      (await bundle.git(["log", "-1", "--format=%an <%ae>|%cn <%ce>"])).trim(),
    ).toBe("Anna A <anna@x.test>|endpoint <e@taflux.test>");
    // Without a separate committer the author commits.
    await bundle.write("b.md", "y\n");
    await new SystemGit(bundle.root).commit(["b.md"], "second", {
      name: "Bert B",
      email: "bert@x.test",
    });
    expect((await bundle.git(["log", "-1", "--format=%an|%cn"])).trim()).toBe(
      "Bert B|Bert B",
    );
  });
});
