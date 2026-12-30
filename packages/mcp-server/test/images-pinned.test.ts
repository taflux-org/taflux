import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * Tripwire: every image of another project is named with its checksum, and
 * with the same one everywhere. `node:26` alone means «the newest 26 on the
 * day of the build»: two builds of the same commit could differ, and nobody
 * would notice why.
 */

const ROOT = join(import.meta.dirname, "../../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
const DOCKERFILES = ["Dockerfile", "docker/postgres/Dockerfile", "docker/backup/Dockerfile"];
const COMPOSE = ["compose.yaml", ...readdirSync(join(ROOT, "docker/compose")).map((f) => `docker/compose/${f}`)];

/** What a Dockerfile starts from, without its own stages and `pg` (built here, compose.yaml). */
function basesOf(file: string): string[] {
  const text = read(file);
  const args = new Map([...text.matchAll(/^ARG (\w+)=(\S+)$/gm)].map((m) => [m[1]!, m[2]!]));
  const stages = new Set(["pg", ...[...text.matchAll(/^FROM \S+ AS (\S+)$/gm)].map((m) => m[1]!)]);
  return [...text.matchAll(/^FROM (\S+)/gm)]
    .map((m) => m[1]!.replace(/\$\{(\w+)\}/g, (_, name: string) => args.get(name) ?? `missing ARG ${name}`))
    .filter((image) => !stages.has(image));
}

/** The images a Compose file fetches; one with `build` only gets its name there, one from .env is our own. */
function imagesOf(file: string): string[] {
  // logLevel: `parse` would warn about every `!override`, a tag only Compose knows.
  const { services } = parse(read(file), { logLevel: "error" }) as {
    services: Record<string, { image?: string; build?: unknown }>;
  };
  return Object.values(services).flatMap((s) => (s.image && !s.build && !s.image.startsWith("$") ? [s.image] : []));
}

describe("the images of other projects", () => {
  const all = [...DOCKERFILES.flatMap(basesOf), ...COMPOSE.flatMap(imagesOf)];

  it("each has a version and a checksum", () => {
    expect(new Set(all.map((i) => i.split(":")[0])).size).toBe(8);
    for (const image of all) expect(image).toMatch(/^[a-z0-9./-]+:(\d+\.\d+[\w.-]*|server-b\d+)@sha256:[0-9a-f]{64}$/);
  });

  it("each is the same one everywhere", () => {
    const names = new Set(all.map((i) => i.split(":")[0]));
    expect(new Set(all).size, [...new Set(all)].join("\n")).toBe(names.size);
  });

  it("Node.js and PostgreSQL stand on the same Debian: the tests in the build use the git of the image (ADR 0123)", () => {
    const debian = (name: string) => all.find((i) => i.startsWith(`${name}:`))?.match(/^[^:]+:[\d.]+-([a-z]+)/)?.[1];
    expect(debian("node")).toMatch(/^[a-z]+$/);
    expect(debian("node")).toBe(debian("postgres"));
  });
});

describe("scripts/images.sh", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "taflux-images-"));
    mkdirSync(join(dir, "bin"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Runs it with stand-ins for `docker` and `curl` that know only these answers. */
  function run(answers: Record<string, string>) {
    const cases = Object.entries(answers).map(([call, answer]) => `*"${call}"*) echo '${answer}' ;;`);
    for (const program of ["docker", "curl"]) {
      const file = join(dir, "bin", program);
      writeFileSync(file, `#!/bin/bash\ncase "$*" in\n${cases.join("\n")}\n*) exit 1 ;;\nesac\n`);
      chmodSync(file, 0o755);
    }
    const r = spawnSync("/bin/bash", [join(ROOT, "scripts/images.sh")], {
      encoding: "utf8",
      env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin` },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  }
  const OTHER = `sha256:${"0".repeat(64)}`;
  const releaseOf = (path: string) => `repos/${path.slice(path.indexOf("/") + 1)}/releases/latest`;
  /** The answers if everything is as in the files. */
  function current(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const image of [...DOCKERFILES.flatMap(basesOf), ...COMPOSE.flatMap(imagesOf)]) {
      const [name, digest] = image.split("@") as [string, string];
      if (name.startsWith("node:")) out["node:26-trixie-slim --format {{.Manifest"] = digest;
      else if (name.startsWith("postgres:")) out["postgres:18-trixie --format {{.Manifest"] = digest;
      else if (name.startsWith("haproxy:")) out["haproxy:3.4-trixie --format {{.Manifest"] = digest;
      else {
        out[`${name} --format`] = digest;
        const [path, version] = name.split(":") as [string, string];
        // llama.cpp calls the release of the image «server-b123» «b123».
        const tag = version.startsWith("server-") ? version.slice("server-".length) : `v${version}`;
        out[releaseOf(path)] = `{"tag_name": "${tag}"}`;
      }
    }
    return out;
  }

  it("nothing newer: says so for all eight", () => {
    const r = run(current());
    expect(r.code, r.out).toBe(0);
    expect(r.out.match(/^ok /gm)).toHaveLength(8);
  });

  it("a newer Node.js: names the line to put into the Dockerfile", () => {
    const r = run({
      ...current(),
      "node:26-trixie-slim --format {{.Manifest": OTHER,
      "node:26-trixie-slim --format {{json": '{"Env":["PATH=/bin","NODE_VERSION=26.99.1"]}',
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain(`node:26.99.1-trixie-slim@${OTHER}`);
  });

  it("tells a later release from the same version built again", () => {
    const name = imagesOf("docker/compose/compose.rauthy.yaml")[0]!.split("@")[0]!;
    const path = name.split(":")[0]!;
    expect(run({ ...current(), [`${name} --format`]: OTHER }).out).toContain(`${name}@${OTHER}  (the same version`);
    const later = { ...current(), [releaseOf(path)]: '{"tag_name": "v99.0.1"}', [`${path}:99.0.1 --format`]: OTHER };
    expect(run(later)).toMatchObject({ code: 1, out: expect.stringContaining(`${path}:99.0.1@${OTHER}`) });
  });

  it("llama.cpp: the newest release that has an image, with the name of the image", () => {
    const name = imagesOf("docker/compose/compose.cloud-host-search.yaml")
      .find((i) => i.includes("llama.cpp"))!
      .split("@")[0]!;
    const path = name.split(":")[0]!;
    const used = Number(name.split("server-b")[1]);
    const latest = (n: number) => ({ ...current(), [releaseOf(path)]: `{"tag_name": "b${n}"}` });
    // Two releases without an image in between.
    const later = { ...latest(used + 5), [`${path}:server-b${used + 3} --format`]: OTHER };
    expect(run(later)).toMatchObject({
      code: 1,
      out: expect.stringContaining(`${path}:server-b${used + 3}@${OTHER}`),
    });
    // Later releases, none with an image: nothing newer to use.
    expect(run(latest(used + 5)).code).toBe(0);
    // Not one image among very many releases: that is no answer.
    expect(run(latest(used + 500)).code).toBe(2);
  });

  it("an update of an older line is nothing newer", () => {
    const path = imagesOf("docker/compose/compose.keycloak.yaml")[0]!.split(":")[0]!;
    expect(run({ ...current(), [releaseOf(path)]: '{"tag_name": "1.2.3"}' }).code).toBe(0);
  });

  it("a registry or GitHub that does not answer is no «nothing newer»", () => {
    const answers = current();
    delete answers["postgres:18-trixie --format {{.Manifest"];
    const r = run(answers);
    expect(r.code).toBe(2);
    expect(r.out).toContain("no answer for postgres:18-trixie");
    const silent = current();
    delete silent[releaseOf("ghcr.io/sebadob/rauthy")];
    expect(run(silent)).toMatchObject({ code: 2, out: expect.stringContaining("releases of sebadob/rauthy") });
  });
});
