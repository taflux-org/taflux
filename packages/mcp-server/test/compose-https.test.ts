// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the strings are Docker Compose variables («${NAME:-default}»), compared as written in the compose files; a template literal would substitute them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * The entrances with HTTPS (compose.https.yaml, compose.rauthy-https.yaml,
 * ADR 0115). Docker is not started here. These checks catch what would open
 * an entrance to other computers, leave one without encryption beside it, or
 * hand the private key to a service that does not need it.
 */

const ROOT = join(import.meta.dirname, "../../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

interface Bind {
  source: string;
  target: string;
  read_only: boolean;
  bind: { create_host_path: boolean };
}
interface Service {
  ports?: string[];
  volumes?: Bind[];
  environment?: Record<string, string>;
  configs?: { source: string; target: string }[];
  networks?: Record<string, { aliases?: string[] }>;
}
interface File {
  services: Record<string, Service>;
  configs: Record<string, { content: string }>;
}
/** `!override` tells Compose to replace a list instead of adding to it; here its content is enough. */
const load = (f: string): File =>
  parse(read(f), {
    merge: true,
    customTags: ["seq", "map"].map((collection) => ({
      tag: "!override",
      collection: collection as "seq" | "map",
    })),
  }) as File;

const https = load("docker/compose/compose.https.yaml");
const rauthy = load("docker/compose/compose.rauthy-https.yaml");
const NAMES = ["editor", "local", "cloud"];
/** `${NAME:-default}` → default, also inside a longer text. */
const defaults = (v: string): string => v.replace(/\$\{[A-Z0-9_]+:-([^{}]*)\}/g, "$1");

describe("compose.https.yaml", () => {
  it("opens each entrance on this computer only, unless .env says otherwise, with TCP and UDP", () => {
    for (const [i, n] of NAMES.entries()) {
      const port = 8848 + i;
      const ports = https.services[`gateway-${n}`]!.ports!;
      expect(ports.map(defaults), n).toEqual([`127.0.0.1:${port}:8443/tcp`, `127.0.0.1:${port}:8443/udp`]);
      // Each entrance has a switch of its own: opening the editor must not
      // open the endpoints of the agents.
      for (const p of ports) expect(p).toContain(`\${TAFLUX_HTTPS_BIND_${n.toUpperCase()}:-`);
    }
  });

  it("replaces the ports of compose.yaml; otherwise the entrance without encryption stays open", () => {
    const text = read("docker/compose/compose.https.yaml");
    expect(text.match(/^ {4}ports: !override$/gm)).toHaveLength(3);
    expect(text.match(/^ {4}volumes: !override\b/gm)).toHaveLength(3);
    for (const { content } of Object.values(https.configs)) expect(content).not.toMatch(/^listen_port\s*=/m);
  });

  it("passes on the same paths to the same services as docker/rpxy/*.toml", () => {
    const upstreams = (toml: string) =>
      [
        ...toml.matchAll(/^\s*(?:reverse_proxy = \[)?\{ (?:path = "([^"]+)", )?upstream = \[\{ location = "([^"]+)"/gm),
      ].map((m) => [m[1], m[2]]);
    for (const n of NAMES) {
      const expected = upstreams(read(`docker/rpxy/${n}.toml`));
      expect(expected.length, n).toBeGreaterThan(0);
      expect(upstreams(https.configs[`rpxy-${n}`]!.content), n).toEqual(expected);
      expect(https.services[`gateway-${n}`]!.configs).toEqual([{ source: `rpxy-${n}`, target: "/etc/rpxy.toml" }]);
    }
  });

  it("speaks HTTP/2 without a setting, HTTP/3 with 3, and names the port outside", () => {
    for (const [i, n] of NAMES.entries()) {
      const { content } = https.configs[`rpxy-${n}`]!;
      expect(defaults(content)).toMatch(/^\[experimental\.h2\]$/m);
      expect(content).toContain("[experimental.h${TAFLUX_HTTPS_HTTP_VERSION:-2}]");
      expect(defaults(content)).toMatch(new RegExp(`^public_https_port = ${8848 + i}$`, "m"));
    }
  });

  it("replaces a running entrance when a value in its settings changes", () => {
    // Compose does not notice a change in `configs`. Every value used there
    // must therefore also be an environment variable or a port of the entrance.
    for (const n of NAMES) {
      const { ports, environment } = https.services[`gateway-${n}`]!;
      const seen = JSON.stringify([ports, environment]);
      const used = https.configs[`rpxy-${n}`]!.content.match(/\$\{[A-Z0-9_]+/g)!;
      expect(used.length, n).toBeGreaterThan(2);
      for (const u of used) expect(seen, n).toContain(u);
    }
  });

  it("also starts for one person: asks for nothing of an identity provider", () => {
    expect(read("docker/compose/compose.https.yaml")).not.toMatch(/\$\{(TAFLUX_OIDC|TAFLUX_AUTH|RAUTHY)/);
  });
});

describe("the private key", () => {
  it("reaches only the entrances and Rauthy, read only; a wrong folder stops the start", () => {
    const holders: string[] = [];
    for (const file of [https, rauthy]) {
      for (const [name, s] of Object.entries(file.services)) {
        for (const v of s.volumes ?? []) {
          expect(v, name).toMatchObject({ read_only: true, bind: { create_host_path: false } });
          if (v.source.endsWith("/server")) holders.push(name);
          else expect(v.source, name).toMatch(/\/ca$/);
        }
      }
    }
    expect(holders.sort()).toEqual(["gateway-cloud", "gateway-editor", "gateway-local", "rauthy"]);
  });
});

describe("compose.rauthy-https.yaml", () => {
  it("one address for Rauthy, inside and outside", () => {
    const r = rauthy.services.rauthy!;
    const env = Object.fromEntries(Object.entries(r.environment!).map(([k, v]) => [k, defaults(v)]));
    const host = "${TAFLUX_HTTPS_HOST}";
    expect(env).toMatchObject({
      LISTEN_SCHEME: "https",
      LISTEN_PORT_HTTPS: "8443",
      PUB_URL: `${host}:8443`,
      RP_ID: host,
      RP_ORIGIN: `https://${host}:8443`,
    });
    expect(r.ports!.map(defaults)).toEqual(["127.0.0.1:8443:8443"]);
    expect(r.networks!.taflux!.aliases).toEqual([host]);
    expect(r.networks!.dmz!.aliases).toEqual([host]);
    for (const n of ["taflux-editor", "taflux-local", "taflux-cloud"]) {
      const e = rauthy.services[n]!.environment!;
      expect(defaults(e.TAFLUX_OIDC_DISCOVERY_URL!)).toBe(
        `https://${host}:8443/auth/v1/.well-known/openid-configuration`,
      );
      expect(e.NODE_EXTRA_CA_CERTS).toBe("/https-ca/ca.pem");
    }
  });
});

describe(".env.example", () => {
  it("names every value the two files read", () => {
    const example = read(".env.example");
    const text = read("docker/compose/compose.https.yaml") + read("docker/compose/compose.rauthy-https.yaml");
    const names = new Set([...text.matchAll(/\$\{([A-Z0-9_]+)/g)].map((m) => m[1]!));
    expect(names.size).toBeGreaterThan(10);
    for (const n of names) expect(example, n).toMatch(new RegExp(`^#?\\s*${n}=`, "m"));
  });
});
