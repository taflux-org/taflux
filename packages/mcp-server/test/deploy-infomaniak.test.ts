import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * The inside server at Infomaniak (deploy/infomaniak/, ADR 0122). Neither
 * Docker nor OpenStack is started here. These checks catch what would only
 * show on the server, or would be dangerous: a missing setting, a secret in
 * what OpenStack keeps, a change to the DNS record of another name.
 */

const ROOT = join(import.meta.dirname, "../../..");
const DEPLOY = join(ROOT, "deploy", "infomaniak");
const read = (...f: string[]) => readFileSync(join(ROOT, ...f), "utf8");
const server = read("deploy/infomaniak/app/server.sh");
const app = read("deploy/infomaniak/app/compose.app.yaml");

interface Service {
  image?: string;
  build?: unknown;
  pull_policy?: string;
}
const services = (yaml: string) =>
  (parse(yaml, { merge: true, logLevel: "error" }) as { services: Record<string, Service | null> }).services;
/** The files in the order in which the server names them. */
const files = [...server.matchAll(/-f ((?:docker\/compose\/)?compose[a-z.-]*\.yaml)/g)].map((m) => m[1]!);
const text = (f: string) => (f === "compose.app.yaml" ? app : read(f));
const removed = [...app.slice(app.indexOf("\nservices:")).matchAll(/^ {2}([a-z-]+): !reset null$/gm)].map((m) => m[1]!);

describe("compose.app.yaml", () => {
  it("is the last file, after all it changes", () => {
    expect(files).toEqual([
      "compose.yaml",
      "docker/compose/compose.models-external.yaml",
      "docker/compose/compose.idp.yaml",
      "docker/compose/compose.https.yaml",
      "docker/compose/compose.inside-host-sign-in.yaml",
      "compose.app.yaml",
    ]);
  });

  it("builds nothing on the server and never looks for an image of taflux in the internet", () => {
    const here = services(app);
    const built = Object.entries(services(read("compose.yaml")))
      .filter(([name, s]) => s?.build && !removed.includes(name))
      .map(([name]) => name);
    expect(built.length).toBeGreaterThan(5);
    for (const name of built) {
      expect(here[name]?.image, name).toMatch(/^taflux\//);
      expect(here[name]?.pull_policy, name).toBe("never");
    }
    expect(app.match(/build: !reset null/g)).toHaveLength(3);
  });

  it("runs nothing of the cloud endpoint, and no way to a language model", () => {
    expect(removed.sort()).toEqual(
      ["gateway-cloud", "llm-bridge", "postgres-cloud", "taflux-cloud", "taflux-suggester"].sort(),
    );
  });
});

describe("server.sh", () => {
  it("sets every value the Compose files ask for", () => {
    const required = new Set(files.flatMap((f) => [...text(f).matchAll(/\$\{([A-Z0-9_]+):\?/g)].map((m) => m[1]!)));
    // Services that are removed still count: Compose reads each file before it merges them.
    expect(required.size).toBeGreaterThan(20);
    for (const name of required) expect(server, name).toMatch(new RegExp(`\\b${name}\\b`));
  });
});

describe("the scripts for the operator", () => {
  it("OpenStack gets no secret: it keeps what a server gets at its creation", () => {
    const create = read("deploy/infomaniak/create-app.sh");
    const userData = create.slice(create.indexOf('echo "#cloud-config"'), create.indexOf('} >"$data"'));
    const names = new Set([...userData.matchAll(/\$\{?([A-Za-z_]+)/g)].map((m) => m[1]!));
    expect([...names].sort()).toEqual(["KEY", "host", "idp", "lib", "product", "shutdown_after", "volume"]);
    // Only the public half of the key for SSH.
    expect(userData.match(/\$KEY/g)).toHaveLength(1);
    expect(userData).toContain('cat "$KEY.pub"');
  });

  it("says at the top of each file, and in the guide, that this is not for production", () => {
    const scripts = readdirSync(DEPLOY).filter((f) => /^(create|deploy|start|stop)-app\.sh$/.test(f));
    expect(scripts).toHaveLength(4);
    for (const f of [...scripts.map((s) => `deploy/infomaniak/${s}`), "deploy/infomaniak/app/lib.sh"]) {
      const head = read(f).split("\n").slice(0, 25).join(" ").replace(/# /g, "");
      expect(head, f).toMatch(/WARNING: only for a private demo, never in production/);
    }
    expect(read("docs/technical/guides/install-for-production.md")).toMatch(
      /> \[!CAUTION\]\n> \*\*Only for a private demo\. Never use this in production\.\*\*/,
    );
  });

  it("changes the DNS before it gives the address back", () => {
    const lib = read("deploy/infomaniak/app/lib.sh");
    expect(lib).toContain('park_name() { dns remove "$1" AAAA && dns set "$1" A "$PARKED"; }');
    // Reserved for examples (RFC 5737): nobody else can get it.
    expect(lib).toMatch(/^PARKED=192\.0\.2\.1$/m);
    for (const f of ["start-app.sh", "stop-app.sh"]) {
      const script = read(`deploy/infomaniak/${f}`);
      expect(script.indexOf('park_name "$host"'), f).toBeGreaterThan(0);
      expect(script.indexOf('park_name "$host"'), f).toBeLessThan(script.indexOf("give_back_address"));
      expect(script, f).not.toContain("openstack port delete");
    }
  });

  it("never prints the token for the DNS", () => {
    for (const f of ["create-app.sh", "deploy-app.sh", "start-app.sh", "stop-app.sh", "app/lib.sh"]) {
      const printed = read(`deploy/infomaniak/${f}`).match(/^.*\b(echo|printf)\b.*\$\{?DNS_TOKEN.*$/gm) ?? [];
      expect(printed, f).toEqual([]);
    }
  });
});

interface DnsRecord {
  id: number;
  type: string;
  source: string;
  target: string;
  ttl: number;
}
type Call = (method: string, path: string, body?: Partial<DnsRecord>) => Promise<unknown>;
interface Dns {
  zoneOf: (call: Call, name: string) => Promise<string>;
  change: (call: Call, name: string, type: string, address?: string) => Promise<{ zone: string; before?: string }>;
}

describe("dns.mjs", async () => {
  const dns = (await import(join(DEPLOY, "app", "dns.mjs"))) as Dns;
  const NAME = "app.prod.example.com";
  /** An account with the zone example.com; collects what was changed. */
  const account = (records: DnsRecord[]) => {
    const changes: string[] = [];
    const call: Call = async (method, path, body) => {
      if (path.endsWith("/exists")) return path === "example.com/exists";
      if (method === "GET") return records;
      changes.push(`${method} ${path} ${body?.target ?? ""}`.trim());
      return true;
    };
    return { call, changes };
  };
  const others: DnsRecord[] = [
    { id: 1, type: "A", source: "prod", target: "9.9.9.1", ttl: 3600 },
    { id: 2, type: "A", source: "idp.prod", target: "9.9.9.2", ttl: 3600 },
    { id: 3, type: "AAAA", source: "app.prod", target: "2001:db8::1", ttl: 60 },
    { id: 4, type: "A", source: "app.prod.old", target: "9.9.9.3", ttl: 60 },
  ];
  const own: DnsRecord = { id: 5, type: "A", source: "app.prod", target: "9.9.9.5", ttl: 60 };

  it("changes only the record of this name and this type", async () => {
    const a = account([...others, own]);
    expect(await dns.change(a.call, NAME, "A", "9.9.9.9")).toEqual({ zone: "example.com", before: "9.9.9.5" });
    await dns.change(a.call, NAME, "A");
    expect(a.changes).toEqual(["PUT example.com/records/5 9.9.9.9", "DELETE example.com/records/5"]);
  });

  it("creates it if it is missing, and removes nothing that is not there", async () => {
    const a = account(others);
    await dns.change(a.call, NAME, "A");
    expect(a.changes).toEqual([]);
    await dns.change(a.call, NAME, "A", "9.9.9.9");
    expect(a.changes).toEqual(["POST example.com/records 9.9.9.9"]);
  });

  it("changes nothing if the address is right, or if there are several records", async () => {
    const same = account([own]);
    await dns.change(same.call, NAME, "A", "9.9.9.5");
    expect(same.changes).toEqual([]);
    const several = account([own, { ...own, id: 6 }]);
    await expect(dns.change(several.call, NAME, "A", "9.9.9.9")).rejects.toThrow(/Nothing changed/);
    expect(several.changes).toEqual([]);
  });

  it("a token that is refused is reported, not taken for a missing zone", async () => {
    const refused: Call = async () => {
      throw Object.assign(new Error("DNS GET: HTTP 401"), { status: 401 });
    };
    await expect(dns.zoneOf(refused, NAME)).rejects.toThrow(/401/);
  });
});
