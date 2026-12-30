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

/**
 * .env.example and the page about the settings name every value the Compose
 * files read. Without this check, a new value would be in Compose only, and
 * nobody would find it.
 */
describe(".env.example", () => {
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
  const compose = ["compose.yaml", ...readdirSync(join(ROOT, "docker/compose")).map((f) => `docker/compose/${f}`)]
    .map((f) => read(f).replace(/^\s*#.*$/gm, ""))
    .join("\n");
  const names = [...new Set([...compose.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]!))].sort();
  const example = read(".env.example");
  const shown = [...example.matchAll(/^#?([A-Z][A-Z0-9_]*)=(.*)$/gm)].map((m) => ({ name: m[1]!, value: m[2]! }));

  it("names every value of the Compose files once, and no other one", () => {
    expect(names.length).toBeGreaterThan(100);
    expect(shown.map((s) => s.name).sort()).toEqual(names);
  });

  it("docs/technical/deployment/settings.md explains every value by its full name", () => {
    const page = read("docs/technical/deployment/settings.md");
    expect(names.filter((n) => !page.includes(`\`${n}\``))).toEqual([]);
  });

  it("shows the default of the Compose files", () => {
    for (const { name, value } of shown) {
      const set = value.replace(/ {2}# .*$/, "");
      if (set === "") continue;
      const defaults = [...compose.matchAll(new RegExp(`\\$\\{${name}:-([^{}]*)\\}`, "g"))].map((m) => m[1]);
      expect(defaults, name).toContain(set);
    }
  });

  it("a value that must be filled in has no # in front, and only such a one", () => {
    const required = [...read("compose.yaml").matchAll(/\$\{([A-Z0-9_]+):\?/g)].map((m) => m[1]!);
    const open = [...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!);
    expect(open.sort()).toEqual([...new Set(required)].sort());
  });

  it("no comment behind an empty value: Compose would take it as the value", () => {
    expect(shown.filter((s) => /^\s*#/.test(s.value)).map((s) => s.name)).toEqual([]);
  });
});
