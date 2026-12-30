import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVER_VERSION } from "../src/version.js";

/** One version, only in the package.json at the top (ADR 0127). */

const ROOT = join(import.meta.dirname, "../../..");
const versionOf = (file: string): unknown => JSON.parse(readFileSync(join(ROOT, file), "utf8")).version;

describe("the version of taflux", () => {
  it("is a version after Semantic Versioning, finished or with alpha or beta", () => {
    expect(versionOf("package.json")).toMatch(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(alpha|beta)\.[1-9]\d*)?$/);
  });

  it("stands in no package: a second place would soon say something else", () => {
    const packages = readdirSync(join(ROOT, "packages"), { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(packages.length).toBeGreaterThanOrEqual(4);
    for (const { name } of packages) expect(versionOf(`packages/${name}/package.json`), name).toBeUndefined();
  });

  it("is what the server announces", () => {
    expect(SERVER_VERSION).toBe(versionOf("package.json"));
  });
});
