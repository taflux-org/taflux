// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the strings are Docker Compose variables («${NAME:-default}»), compared as written in the compose files; a template literal would substitute them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { readSignIn } from "../src/server.js";

/**
 * The cloud endpoint on a server of its own (compose.cloud-host.yaml,
 * compose.inside-host.yaml, ADR 0116), and sign-in at an identity provider on
 * a third one (ADR 0117). Docker is not started here. These
 * checks catch what would let the other server know or reach the inside, or
 * give a service of the inside a way to the internet.
 */

const ROOT = join(import.meta.dirname, "../../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

interface Service {
  image?: string;
  pull_policy?: string;
  environment?: Record<string, string>;
  networks?: string[] | Record<string, unknown>;
  ports?: string[];
  volumes?: (string | { source: string; target: string; read_only?: boolean; bind?: { create_host_path: boolean } })[];
  configs?: { source: string; target: string }[];
  read_only?: boolean;
  cap_drop?: string[];
  cap_add?: string[];
  security_opt?: string[];
}
interface File {
  services: Record<string, Service | null>;
  networks: Record<string, { internal?: boolean }>;
  configs: Record<string, { content: string }>;
}
/** Compose's own tags (`!override`, `!reset`) are unknown to `parse`; it then keeps the content. */
const load = (f: string) => parse(read(f), { merge: true, logLevel: "error" }) as File;
const cloud = load("docker/compose/compose.cloud-host.yaml");
const inside = load("docker/compose/compose.inside-host.yaml");
const service = (f: File, name: string): Service => {
  const s = f.services[name];
  if (!s) throw new Error(`service ${name} is missing`);
  return s;
};
const networksOf = (s: Service) => (Array.isArray(s.networks) ? s.networks : Object.keys(s.networks ?? {}));
const defaults = (v: string) => v.replace(/\$\{[A-Z0-9_]+:-([^{}]*)\}/g, "$1");
/** The value Compose passes on when .env contains only `env`. */
const resolved = (v: string, env: Record<string, string> = {}): string => {
  const next = v.replace(/\$\{([A-Z0-9_]+)(?::([-?])([^{}]*))?\}/g, (_, name: string, op?: string, rest?: string) => {
    if (env[name]) return env[name];
    if (op === "?") throw new Error(`${name}: ${rest}`);
    return rest ?? "";
  });
  return next === v ? v : resolved(next, env);
};
const paths = (toml: string) => [...toml.matchAll(/\{ path = "([^"]+)"/g)].map((m) => m[1]);

describe("compose.cloud-host.yaml", () => {
  it("knows no secret, no address and no folder of the inside", () => {
    const names = new Set(
      [...read("docker/compose/compose.cloud-host.yaml").matchAll(/\$\{([A-Z0-9_]+)/g)].map((m) => m[1]!),
    );
    expect(names.size).toBeGreaterThan(8);
    for (const n of names)
      expect(n).not.toMatch(/^POSTGRES_|_PG_|INDEXER|BUNDLE_DIR|BACKUP|RESTIC|OIDC_CLIENT|AUTH_SECRET/);
    const env = service(cloud, "taflux-cloud").environment!;
    expect(env.TAFLUX_TRUST_SPACE).toBe("cloud");
    expect(env.TAFLUX_BUNDLE_ROOT).toBe("");
  });

  it("the endpoint has no port and no way out; only the entrances stand in both networks", () => {
    expect(cloud.networks.dmz!.internal).toBe(true);
    expect(networksOf(service(cloud, "taflux-cloud"))).toEqual(["dmz"]);
    expect(service(cloud, "taflux-cloud").ports).toBeUndefined();
    for (const g of ["gateway-agents", "gateway-inside"]) {
      expect(networksOf(service(cloud, g)), g).toEqual(["dmz", "edge"]);
      for (const p of service(cloud, g).ports!) expect(defaults(p), g).toMatch(/^127\.0\.0\.1:/);
    }
  });

  it("two entrances: the agents never reach the addresses for the inside, and the other way round", () => {
    const agents = paths(cloud.configs["rpxy-agents"]!.content);
    const forInside = paths(cloud.configs["rpxy-inside"]!.content);
    expect(agents).toEqual(["/mcp", "/health", "/auth/me", "/.well-known/oauth-protected-resource"]);
    expect(forInside).toEqual(["/inbox", "/counts/requests"]);
    for (const [name, { content }] of Object.entries(cloud.configs)) {
      // A target without a path would take every other address.
      expect(content.match(/upstream = /g), name).toHaveLength(paths(content).length);
      expect(content, name).not.toMatch(/default_app|^listen_port\s*=/m);
    }
    const port = (g: string) => defaults(service(cloud, g).ports![0]!).split(":")[1];
    expect(port("gateway-agents")).not.toBe(port("gateway-inside"));
  });

  it("every service is hardened, and taflux is never fetched from the internet", () => {
    for (const name of Object.keys(cloud.services)) {
      const s = service(cloud, name);
      expect(s.cap_drop, name).toEqual(["ALL"]);
      expect(s.security_opt, name).toEqual(["no-new-privileges:true"]);
      if (name.startsWith("gateway-")) expect(s.cap_add, name).toEqual(["CHOWN", "SETUID", "SETGID"]);
      else expect(s, name).toMatchObject({ read_only: true, pull_policy: "never" });
    }
  });
});

describe("compose.inside-host.yaml", () => {
  it("takes the services of the other server away", () => {
    for (const n of ["taflux-cloud", "gateway-cloud", "postgres-cloud"]) {
      expect(read("docker/compose/compose.inside-host.yaml")).toMatch(new RegExp(`^ {2}${n}: !reset null$`, "m"));
      expect(networksOf(inside.services[n] ?? {})).toEqual([]);
    }
  });

  it("only cloud-link has a way out, to one address, and it opens nothing", () => {
    const out = Object.keys(inside.services).filter((n) => {
      const s = inside.services[n];
      return s && networksOf(s).some((x) => x !== "taflux");
    });
    expect(out).toEqual(["cloud-link"]);
    const link = service(inside, "cloud-link");
    expect(link).toMatchObject({ read_only: true, cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"] });
    expect(link.ports).toBeUndefined();
    const content = read("docker/haproxy/cloud-link.cfg");
    expect(link.volumes).toEqual(["./docker/haproxy/cloud-link.cfg:/usr/local/etc/haproxy/haproxy.cfg:ro"]);
    expect(content).toMatch(/^ *mode tcp$/m);
    expect(content).not.toMatch(/\bssl\b|\bcrt\b|mode http/);
    for (const m of content.matchAll(/^ *server \S+ (\S+)/gm)) expect(m[1]).toMatch(/^"\$\{TAFLUX_CLOUD_ADDRESS\}:/);
  });

  it("the other server is called with https and checked by its name", () => {
    const host = "https://${TAFLUX_CLOUD_HOST}:${TAFLUX_CLOUD_PORT_INSIDE:-8852}";
    expect(
      (service(inside, "cloud-link").networks as Record<string, { aliases: string[] }>).taflux!.aliases[0],
    ).toMatch(/^\$\{TAFLUX_CLOUD_HOST:\?/);
    const editor = service(inside, "taflux-editor").environment!;
    const indexer = service(inside, "taflux-indexer").environment!;
    expect(editor.TAFLUX_INBOX_SOURCES).toBe(`cloud=${host}/inbox/bundle`);
    expect(indexer.TAFLUX_INBOX_REMOVE_CLOUD).toBe(`${host}/inbox/remove`);
    for (const env of [editor, indexer]) expect(env.NODE_EXTRA_CA_CERTS).toBe("/https-ca/ca.pem");
    // The editor backend may read the inbox, not remove from it (ADR 0083, point 5).
    expect(Object.keys(editor)).not.toContain("TAFLUX_INBOX_TOKEN_CLOUD");
  });

  it("cloud-link gets every value its settings use", () => {
    const names = Object.keys(service(inside, "cloud-link").environment!);
    const used = [...read("docker/haproxy/cloud-link.cfg").matchAll(/"[^"\n]*\$\{[^"\n]*"/g)]
      .join()
      .match(/[A-Z][A-Z0-9_]+/g)!;
    expect([...new Set(used)].sort()).toEqual(names.sort());
  });

  it("no read-only service takes its settings from `configs`: Compose refuses to start it", () => {
    for (const file of [cloud, inside]) {
      for (const [name, s] of Object.entries(file.services)) if (s?.read_only) expect(s.configs, name).toBeUndefined();
    }
  });
});

describe("compose.cloud-host-search.yaml and compose.inside-host-search.yaml", () => {
  const search = load("docker/compose/compose.cloud-host-search.yaml");
  const insideSearch = load("docker/compose/compose.inside-host-search.yaml");

  it("the database and the model stand in the closed network only, without a port", () => {
    for (const n of ["postgres-cloud", "embedding"]) {
      expect(networksOf(service(search, n)), n).toEqual(["dmz"]);
      expect(service(search, n).ports, n).toBeUndefined();
    }
    const gateway = service(search, "gateway-database");
    expect(networksOf(gateway)).toEqual(["dmz", "edge"]);
    expect(gateway.ports!.map(defaults)).toEqual(["127.0.0.1:8853:5432/tcp"]);
    const content = read("docker/haproxy/gateway-database.cfg");
    expect(content).toMatch(/^ *mode tcp$/m);
    expect([...content.matchAll(/^ *server \S+ (\S+)/gm)].map((m) => m[1])).toEqual(['"postgres-cloud:5432"']);
  });

  it("every new service is hardened", () => {
    for (const n of ["postgres-cloud", "gateway-database", "embedding"]) {
      expect(service(search, n), n).toMatchObject({ cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"] });
    }
    for (const n of ["gateway-database", "embedding"]) {
      expect(service(search, n), n).toMatchObject({ read_only: true });
      expect(service(search, n).cap_add, n).toBeUndefined();
    }
  });

  it("the database exists for this trust space only, and is always asked with a checked certificate", () => {
    expect(service(search, "postgres-cloud").environment!.TAFLUX_PG_DATABASES).toBe("taflux_cloud");
    const endpoint = service(search, "taflux-cloud").environment!.TAFLUX_PG_URL!;
    const indexer = service(insideSearch, "taflux-indexer").environment!.TAFLUX_PG_URL_CLOUD!;
    expect(endpoint).toMatch(/^postgres:\/\/taflux_cloud:.*\/taflux_cloud\?sslmode=verify-full$/);
    expect(indexer).toMatch(/^postgres:\/\/taflux_indexer:.*\/taflux_cloud\?sslmode=verify-full$/);
  });

  it("the other server gets a password of its own, never one of the inside", () => {
    const names = [...read("docker/compose/compose.inside-host-search.yaml").matchAll(/\$\{([A-Z0-9_]+)/g)].map(
      (m) => m[1],
    );
    expect(names).toContain("TAFLUX_CLOUD_PG_INDEXER_PASSWORD");
    expect(names).not.toContain("TAFLUX_PG_INDEXER_PASSWORD");
    expect(read("docker/compose/compose.cloud-host-search.yaml")).not.toMatch(/taflux_local|PG_CLOSED|taflux_auth/);
  });

  it("over the network, the database lets in two roles, with TLS, into one database", () => {
    const script = read("docker/postgres/start-with-tls.sh");
    const rules = [...script.matchAll(/^(local|host\w*) .*$/gm)].map((m) => m[0].split(/\s+/).slice(0, 3).join(" "));
    expect(rules).toEqual(["local all all", "hostssl taflux_cloud taflux_indexer,taflux_cloud", "host all all"]);
    expect(script).toMatch(/^host\s+all\s+all\s+all\s+reject$/m);
    expect(script).toContain("ssl_min_protocol_version=TLSv1.3");
  });
});

describe("compose.cloud-host-sign-in.yaml and compose.inside-host-sign-in.yaml", () => {
  const signIn = load("docker/compose/compose.cloud-host-sign-in.yaml");
  const insideSignIn = load("docker/compose/compose.inside-host-sign-in.yaml");
  const idp = load("docker/compose/compose.idp.yaml");
  const IDP = { TAFLUX_IDP_HOST: "idp.example.com", TAFLUX_IDP_ADDRESS: "192.0.2.20" };
  const envOf = (f: File, name: string, env: Record<string, string>) =>
    Object.fromEntries(Object.entries(service(f, name).environment!).map(([k, v]) => [k, resolved(v, env)]));

  it("the other server gets no service, no secret and no folder of the inside", () => {
    expect(Object.keys(signIn.services).sort()).toEqual(["idp-link", "taflux-cloud"]);
    const names = [...read("docker/compose/compose.cloud-host-sign-in.yaml").matchAll(/\$\{([A-Z0-9_]+)/g)].map(
      (m) => m[1]!,
    );
    expect(names.length).toBeGreaterThan(5);
    for (const n of names)
      expect(n).not.toMatch(/^POSTGRES_|_PG_|INDEXER|BUNDLE_DIR|BACKUP|RESTIC|OIDC_CLIENT|AUTH_SECRET|RAUTHY/);
  });

  it("the endpoint signs in as compose.idp.yaml says, only at another address", () => {
    const theirs = service(idp, "taflux-cloud").environment!;
    const ours = service(signIn, "taflux-cloud").environment!;
    // Where the identity provider and the endpoint are differs on purpose.
    const address = ["TAFLUX_OIDC_DISCOVERY_URL", "TAFLUX_PUBLIC_URL"];
    for (const [k, v] of Object.entries(theirs)) if (!address.includes(k)) expect(ours[k], k).toBe(v);
    expect(Object.keys(ours).sort()).toEqual([...Object.keys(theirs), "NODE_EXTRA_CA_CERTS"].sort());
  });

  it("neither a person nor sign-in: the endpoint refuses to start, also one that only writes", () => {
    const tokens = { TAFLUX_INBOX_TOKEN: "a", TAFLUX_INBOX_FETCH_TOKEN: "b" };
    const base = envOf(cloud, "taflux-cloud", tokens);
    expect(base.TAFLUX_PROFILE).toBe("write-only");
    expect(() => readSignIn(base, "agent")).toThrow(/Refusing to start rather than run as nobody/);
    // One value forgotten is as bad as all three.
    const person = {
      TAFLUX_AGENT_PERSON_ID: "reto",
      TAFLUX_AGENT_PERSON_NAME: "Reto Brunner",
      TAFLUX_AGENT_PERSON_GROUPS: "inhaber",
    };
    for (const left of Object.keys(person)) {
      const env = envOf(cloud, "taflux-cloud", { ...tokens, ...person, [left]: "" });
      expect(() => readSignIn(env, "agent"), left).toThrow(/Refusing to start|NOT-SET/);
    }
    const env = envOf(cloud, "taflux-cloud", { ...tokens, ...person });
    expect(readSignIn(env, "agent")).toMatchObject({ kind: "single", person: { id: "reto", name: "Reto Brunner" } });
  });

  it("with sign-in, a person left in .env has no effect, and the address is always https", () => {
    const values = {
      ...IDP,
      ...{ TAFLUX_INBOX_TOKEN: "a", TAFLUX_INBOX_FETCH_TOKEN: "b", TAFLUX_HTTPS_HOST: "cloud.example.com" },
      ...{ TAFLUX_AGENT_PERSON_ID: "reto", TAFLUX_AGENT_PERSON_NAME: "Reto", TAFLUX_AGENT_PERSON_GROUPS: "inhaber" },
    };
    const env = { ...envOf(cloud, "taflux-cloud", values), ...envOf(signIn, "taflux-cloud", values) };
    expect(readSignIn(env, "agent")).toEqual({
      kind: "oidc-agent",
      discoveryUrl: "https://idp.example.com:8443/auth/v1/.well-known/openid-configuration",
      audience: "https://cloud.example.com:8850/mcp",
      groupsClaim: "groups",
    });
  });

  it("both servers name the same identity provider, also one that is not Rauthy", () => {
    const company = { TAFLUX_IDP_PORT: "443", TAFLUX_IDP_ISSUER: "idp.example.com/realms/company" };
    for (const extra of [{}, company] as Record<string, string>[]) {
      const urls = [
        envOf(signIn, "taflux-cloud", { ...IDP, TAFLUX_HTTPS_HOST: "x", ...extra }),
        envOf(insideSignIn, "taflux-editor", { ...IDP, ...extra }),
        envOf(insideSignIn, "taflux-local", { ...IDP, ...extra }),
      ].map((e) => e.TAFLUX_OIDC_DISCOVERY_URL);
      expect(new Set(urls).size, urls.join("\n")).toBe(1);
      expect(urls[0]).toMatch(/^https:\/\/idp\.example\.com[:/]/);
    }
  });

  it("idp-link is the only way to it, to one address; it opens nothing and decrypts nothing", () => {
    for (const [file, closed] of [
      [signIn, "dmz"],
      [insideSignIn, "taflux"],
    ] as const) {
      // No other service gets another network here.
      for (const [name, s] of Object.entries(file.services))
        if (name !== "idp-link") expect(s?.networks).toBeUndefined();
      const link = service(file, "idp-link");
      expect(networksOf(link)).toEqual([closed, "idp-egress"]);
      expect((link.networks as Record<string, { aliases: string[] }>)[closed]!.aliases).toEqual(["${TAFLUX_IDP_HOST}"]);
      expect(link).toMatchObject({ read_only: true, cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"] });
      expect(link.ports).toBeUndefined();
      expect(link.configs).toBeUndefined();
      expect(link.volumes).toEqual(["./docker/haproxy/idp-link.cfg:/usr/local/etc/haproxy/haproxy.cfg:ro"]);
      expect(Object.keys(link.environment!).sort()).toEqual(["TAFLUX_IDP_ADDRESS", "TAFLUX_IDP_PORT"]);
    }
    const content = read("docker/haproxy/idp-link.cfg");
    expect(content).toMatch(/^ *mode tcp$/m);
    expect(content).not.toMatch(/\bssl\b|\bcrt\b|mode http/);
    expect([...content.matchAll(/^ *server \S+ (\S+)/gm)].map((m) => m[1])).toEqual([
      '"${TAFLUX_IDP_ADDRESS}:${TAFLUX_IDP_PORT}"',
    ]);
  });
});

describe("compose.idp-host.yaml", () => {
  const host = load("docker/compose/compose.idp-host.yaml");
  const rauthy = service(host, "rauthy");

  it("stands alone: only the identity provider, and nothing of taflux", () => {
    expect(Object.keys(host.services)).toEqual(["rauthy"]);
    const names = [...read("docker/compose/compose.idp-host.yaml").matchAll(/\$\{([A-Z0-9_]+)/g)].map((m) => m[1]!);
    for (const n of names) expect(n).toMatch(/^(TAFLUX_HTTPS_|RAUTHY_)/);
  });

  it("speaks only https, at one address, and is open to this computer only until .env says otherwise", () => {
    const env = Object.fromEntries(
      Object.entries(rauthy.environment!)
        .filter(([k]) => /^(LISTEN|PUB|RP)_/.test(k))
        .map(([k, v]) => [k, resolved(v, { TAFLUX_HTTPS_HOST: "idp.example.com" })]),
    );
    expect(env).toEqual({
      LISTEN_SCHEME: "https",
      LISTEN_PORT_HTTPS: "8443",
      PUB_URL: "idp.example.com:8443",
      RP_ID: "idp.example.com",
      RP_ORIGIN: "https://idp.example.com:8443",
    });
    expect(rauthy.ports!.map(defaults)).toEqual(["127.0.0.1:8443:8443/tcp"]);
  });

  it("at port 443, the tokens name no port, as browsers do; the passkeys still need it", () => {
    const env = {
      TAFLUX_HTTPS_HOST: "idp.example.com",
      TAFLUX_HTTPS_PORT_IDP: "443",
      TAFLUX_HTTPS_PUBLIC_IDP: "idp.example.com",
      TAFLUX_HTTPS_BIND_IDP: "0.0.0.0",
    };
    const { PUB_URL, RP_ORIGIN } = rauthy.environment!;
    expect(resolved(PUB_URL!, env)).toBe("idp.example.com");
    expect(resolved(RP_ORIGIN!, env)).toBe("https://idp.example.com:443");
    expect(rauthy.ports!.map((p) => resolved(p, env))).toEqual(["0.0.0.0:443:8443/tcp"]);
  });

  it("has no test settings of the demo: a passkey for the administration, no API key", () => {
    expect(defaults(rauthy.environment!.ADMIN_FORCE_MFA!)).toBe("true");
    expect(Object.keys(rauthy.environment!).join()).not.toMatch(/API_KEY|LOCAL_TEST/);
    expect(rauthy).toMatchObject({ cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"] });
  });
});

describe(".env.example", () => {
  it("names every value the inside server reads for the two other servers", () => {
    const example = read(".env.example");
    const text = ["inside-host", "inside-host-search", "inside-host-sign-in"]
      .map((f) => read(`docker/compose/compose.${f}.yaml`))
      .join();
    const names = new Set([...text.matchAll(/\$\{([A-Z0-9_]+)/g)].map((m) => m[1]!));
    expect(names.size).toBeGreaterThan(10);
    for (const n of names) expect(example, n).toMatch(new RegExp(`^#?\\s*${n}=`, "m"));
  });
});
