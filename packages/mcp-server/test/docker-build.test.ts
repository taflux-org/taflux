import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What the Docker build promises (Dockerfile, .dockerignore). Docker is not
 * started here.
 */

const ROOT = join(import.meta.dirname, "../../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("the Docker build", () => {
  it("gets no passwords, no knowledge base and no private notes", () => {
    const lines = read(".dockerignore").split("\n");
    for (const entry of ["bundle", "backups", "daten", ".env", ".env.*", "docs/uebergabe", ".git"])
      expect(lines, entry).toContain(entry);
    // The only one that is let in again holds no password, unlike the examples of the demos.
    expect(lines.filter((l) => l.startsWith("!"))).toEqual(["!.env.example"]);
  });

  it("no image without the leak attempts of this very build", () => {
    // Without the comments, and with the continued lines joined.
    const steps = read("Dockerfile")
      .replace(/^#.*\n/gm, "")
      .replace(/\\\n/g, "")
      .split("\n");
    const verify = steps.findIndex((l) => / AS verify$/.test(l));
    const tests = steps.findIndex((l) => l.includes("--outputFile.json=.vitest/report.json"));
    const leak = steps.findIndex((l) => l.includes("pnpm test:leak --report packages/mcp-server/.vitest/report.json"));
    expect(verify).toBeGreaterThan(0);
    expect(tests).toBeGreaterThan(verify);
    expect(leak).toBeGreaterThan(tests);
    // An old report would hide that they did not run.
    expect(steps[tests]).toMatch(/^RUN rm -rf packages\/\*\/\.vitest\s+&& /);
    expect(steps[leak]).not.toMatch(/\|\||;/);
    // Both images come from the tested stage.
    expect(steps.filter((l) => /^COPY --from=(build|deps) /.test(l) && steps.indexOf(l) > leak)).toEqual([]);
  });
});

describe("the user interface after an update", () => {
  it("the browser asks for a new page every time, instead of showing the old editor for a day", () => {
    expect(read("Dockerfile")).toContain("COPY docker/editor-ui.toml /editor-ui.toml");
    expect(read("Dockerfile")).toContain("SERVER_CONFIG_FILE=/editor-ui.toml");
    const rules = read("docker/editor-ui.toml").split("[[advanced.headers]]").slice(1);
    for (const source of ["/", "**/*.html"]) {
      expect(
        rules.find((r) => r.includes(`source = "${source}"`)),
        source,
      ).toContain('Cache-Control = "no-cache"');
    }
  });
});
