import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The example files of the demos (.env.example.<demo>) are in the public
 * repository. Their passwords are random and made only for them. A value that
 * comes from somewhere else would be a real secret: it must stay a
 * placeholder `<where it comes from>`.
 */

const ROOT = join(import.meta.dirname, "../../..");
const FILES = readdirSync(ROOT).filter((f) => f.startsWith(".env.example."));

/** Keys of a program or a provider that someone really uses, and addresses in one's own network. */
const FROM_ELSEWHERE = /_API_KEY$|_CLIENT_SECRET$|^AWS_|_ADDRESS$/;

// The Docker build does not get these files (.dockerignore).
describe.skipIf(FILES.length === 0)("the example files of the demos", () => {
  it.each(FILES)("%s says that it is a demo, and holds no value from elsewhere", (file) => {
    const text = readFileSync(join(ROOT, file), "utf8");
    expect(text.startsWith("# DEMO FILE. Never use these values for real data")).toBe(true);
    const values = [...text.matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)].filter((m) => FROM_ELSEWHERE.test(m[1]!));
    expect(values.map((m) => m[1])).toContain("TAFLUX_MODEL_API_KEY");
    for (const [, name, value] of values) expect(value, name).toMatch(/^<.+>$/);
  });
});
