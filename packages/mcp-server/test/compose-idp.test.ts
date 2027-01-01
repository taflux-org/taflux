// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the strings are Docker Compose variables («${NAME:-default}»), compared as written in the compose files; a template literal would substitute them.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * The sign-in in the Compose setup (compose.idp.yaml) only
 * works if several files agree with each other. Docker is not started here
 * (it cannot be in a test run); these checks catch the mistakes that would
 * otherwise only show in a browser, after a 20-minute build:
 *
 *  - the IdP's address is the same for the browser and the containers:
 *    its network alias, its public name and its port inside and outside;
 *  - the editor's address and the agent endpoints' addresses are what the
 *    IdP knows (redirect address, audience);
 *  - the setup never runs single-person mode beside an IdP (ADR 0016);
 *  - the portal endpoint only writes (quarantine).
 */

const root = (p: string): string => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
/** The part of a Compose file these tests read. */
interface ComposeService {
  environment: Record<string, string>;
  volumes?: string[];
  ports?: string[];
  /** A list, or per network its settings (`taflux: { aliases: [...] }`). */
  networks?: string[] | Record<string, { aliases?: string[] }>;
  profiles?: string[];
  hostname?: string;
  command?: string | string[];
  cap_drop?: string[];
  cap_add?: string[];
  security_opt?: string[];
  read_only?: boolean;
}
interface ComposeFile {
  services: Record<string, ComposeService>;
}
const yaml = async (p: string): Promise<ComposeFile> => parse(await readFile(root(p), "utf8")) as ComposeFile;

/** As `yaml`, with the merge keys (`<<: *anchor`) resolved as Compose does. */
const yamlMerged = async (p: string): Promise<ComposeFile> =>
  parse(await readFile(root(p), "utf8"), { merge: true, logLevel: "error" }) as ComposeFile;

/** A service of a Compose file; one that is missing fails the test by name. */
const serviceOf = (c: ComposeFile, name: string): ComposeService => {
  const s = c.services[name];
  if (!s) throw new Error(`service ${name} is missing in the compose file`);
  return s;
};

/** The client list of the Keycloak realm, as far as these tests read it. */
interface Realm {
  clients: {
    clientId: string;
    redirectUris?: string[];
    protocolMappers?: { config: Record<string, string> }[];
  }[];
}

/** `${NAME:-default}` → default; anything else as written. */
const dflt = (v: string): string => /^\$\{[A-Z_]+:-(.*)\}$/.exec(v)?.[1] ?? v;

describe("compose.rauthy.yaml, compose.keycloak.yaml: one address for the IdP, inside and outside", () => {
  it("Rauthy: alias, public URL and port agree", async () => {
    const c = await yaml("docker/compose/compose.rauthy.yaml");
    const r = serviceOf(c, "rauthy");
    const [host, port] = r.environment.PUB_URL!.split(":");
    expect(host).toMatch(/\.localhost$/);
    expect((r.networks as Record<string, { aliases?: string[] }>).taflux!.aliases).toEqual([host]);
    expect(r.ports).toEqual([`127.0.0.1:${port}:${port}`]);
    expect(r.environment.LISTEN_SCHEME).toBe("http");
    expect(r.environment.RP_ORIGIN).toBe(`http://${host}:${port}`);
    // Its own keys, not the insecure test setting of compose.auth.yaml.
    expect(r.environment.LOCAL_TEST).toBeUndefined();
  });

  it("Keycloak: alias, hostname and port agree", async () => {
    const c = await yaml("docker/compose/compose.keycloak.yaml");
    const k = serviceOf(c, "keycloak");
    const url = new URL(k.environment.KC_HOSTNAME!);
    expect(url.hostname).toMatch(/\.localhost$/);
    expect((k.networks as Record<string, { aliases?: string[] }>).taflux!.aliases).toEqual([url.hostname]);
    expect(k.environment.KC_HTTP_PORT).toBe(url.port);
    expect(k.ports).toEqual([`127.0.0.1:${url.port}:${url.port}`]);
  });

  it("the discovery addresses in .env.example point at those names", async () => {
    const env = await readFile(root(".env.example"), "utf8");
    const rauthy = serviceOf(await yaml("docker/compose/compose.rauthy.yaml"), "rauthy").environment.PUB_URL;
    const keycloak = new URL(
      serviceOf(await yaml("docker/compose/compose.keycloak.yaml"), "keycloak").environment.KC_HOSTNAME!,
    ).host;
    expect(env).toContain(`http://${rauthy}/auth/v1/.well-known/openid-configuration`);
    expect(env).toContain(`http://${keycloak}/realms/taflux/.well-known/openid-configuration`);
  });
});

describe("compose.idp.yaml: the endpoints' addresses are the IdP's", () => {
  it("the editor's callback is registered at Keycloak and in the Rauthy fill script", async () => {
    const c = await yaml("docker/compose/compose.idp.yaml");
    const base = dflt(serviceOf(c, "taflux-editor").environment.TAFLUX_PUBLIC_URL!);
    const callback = `${base}/auth/callback/idp`;
    const realm = JSON.parse(await readFile(root("docker/auth/keycloak/taflux-realm.json"), "utf8")) as Realm;
    const editor = realm.clients.find((x) => x.clientId === "taflux-editor")!;
    expect(editor.redirectUris).toContain(callback);
    const fill = await import(root("docker/auth/rauthy/fill-demo.mjs"));
    expect(fill.EDITOR_REDIRECTS).toContain(callback);
    expect(fill.EDITOR_AFTER_LOGOUT).toContain(`${base}/`);
  });

  it("Keycloak puts both agent endpoints into the token's audience (ADR 0012)", async () => {
    const c = await yaml("docker/compose/compose.idp.yaml");
    const realm = JSON.parse(await readFile(root("docker/auth/keycloak/taflux-realm.json"), "utf8")) as Realm;
    const audiences = realm.clients
      .flatMap((x) => x.protocolMappers ?? [])
      .map((m) => m.config["included.custom.audience"])
      .filter(Boolean);
    for (const svc of ["taflux-local", "taflux-cloud"]) {
      const url = dflt(serviceOf(c, svc).environment.TAFLUX_PUBLIC_URL!);
      expect(audiences).toContain(`${url}/mcp`);
    }
  });
});

describe("compose.idp.yaml: no single person beside an IdP (ADR 0016)", () => {
  it("clears the single-person settings of compose.yaml for the editor", async () => {
    const base = await yaml("compose.yaml");
    const idp = await yaml("docker/compose/compose.idp.yaml");
    // compose.yaml passes them through from .env …
    expect(serviceOf(base, "taflux-editor").environment.TAFLUX_SINGLE_PERSON_ID).toBe("${TAFLUX_SINGLE_PERSON_ID:-}");
    // … and with an IdP they are empty, whatever .env says. (taflux would
    // refuse to start anyway; this keeps the setup from trying.)
    const env = serviceOf(idp, "taflux-editor").environment;
    for (const k of ["TAFLUX_SINGLE_PERSON_ID", "TAFLUX_SINGLE_PERSON_NAME", "TAFLUX_SINGLE_PERSON_GROUPS"]) {
      expect(env[k]).toBe("");
    }
    expect(env.TAFLUX_AUTH).toBe("oidc");
  });

  // ADR 0051: the agent endpoints act on behalf of a person. In compose.yaml
  // the editor's person, or a system user of their own; beside the IdP
  // neither, the person comes from the token.
  it("passes a person to the agent endpoints, and clears it beside the IdP", async () => {
    const base = await yamlMerged("compose.yaml");
    const idp = await yamlMerged("docker/compose/compose.idp.yaml");
    for (const svc of ["taflux-local", "taflux-cloud"]) {
      expect(serviceOf(base, svc).environment.TAFLUX_SINGLE_PERSON_ID).toBe(
        "${TAFLUX_AGENT_PERSON_ID:-${TAFLUX_SINGLE_PERSON_ID:-}}",
      );
      const env = serviceOf(idp, svc).environment;
      for (const k of ["TAFLUX_SINGLE_PERSON_ID", "TAFLUX_SINGLE_PERSON_NAME", "TAFLUX_SINGLE_PERSON_GROUPS"]) {
        expect(env[k], `${svc} ${k}`).toBe("");
      }
      expect(env.TAFLUX_AUTH).toBe("oidc");
    }
  });
});

describe("compose files: signing out at Rauthy", () => {
  it("also takes away the refresh tokens of the agent apps, in every file", async () => {
    for (const file of ["compose.rauthy.yaml", "compose.auth.yaml", "compose.idp-host.yaml"]) {
      const env = serviceOf(await yaml(`docker/compose/${file}`), "rauthy").environment;
      expect(env.TOKEN_REVOKE_ON_LOGOUT, file).toBe("true");
    }
  });
  it("does not happen by itself when an app renews its token 5 minutes before the end", async () => {
    for (const file of ["compose.rauthy.yaml", "compose.auth.yaml", "compose.idp-host.yaml"]) {
      const env = serviceOf(await yaml(`docker/compose/${file}`), "rauthy").environment;
      expect(Number.parseInt(env.REFRESH_NBF_SKEW_DURATION ?? "", 10), file).toBeGreaterThan(300);
    }
  });
});

describe("compose files: the links agents get lead to the editor (ADR 0135)", () => {
  it("both agent endpoints know its address; the cloud one can do without", async () => {
    const base = await yaml("compose.yaml");
    const editor = "${TAFLUX_EDITOR_PUBLIC_URL:-http://localhost:8848}";
    expect(serviceOf(base, "taflux-local").environment.TAFLUX_EDITOR_BASE_URL).toBe(editor);
    // `-` and not `:-`: an empty value in .env switches the links off there.
    expect(serviceOf(base, "taflux-cloud").environment.TAFLUX_EDITOR_BASE_URL).toBe(
      `\${TAFLUX_CLOUD_EDITOR_URL-${editor}}`,
    );
    // With HTTPS, the same address the editor itself has.
    const https = await yaml("docker/compose/compose.https.yaml");
    const own = serviceOf(https, "taflux-editor").environment.TAFLUX_PUBLIC_URL!.replace(/:\?[^}]*\}/, "}");
    expect(serviceOf(https, "taflux-local").environment.TAFLUX_EDITOR_BASE_URL).toBe(own);
    expect(serviceOf(https, "taflux-cloud").environment.TAFLUX_EDITOR_BASE_URL).toBe(
      `\${TAFLUX_CLOUD_EDITOR_URL-${own}}`,
    );
  });
});

describe("compose.portal.yaml: the portal only writes", () => {
  it("write-only, with a client id, at its own loopback port", async () => {
    const c = await yaml("docker/compose/compose.portal.yaml");
    const p = serviceOf(c, "taflux-portal").environment;
    expect(p.TAFLUX_PROFILE).toBe("write-only");
    expect(p.TAFLUX_ACTOR).toBe("agent");
    expect(dflt(p.TAFLUX_CLIENT_ID!)).not.toBe("");
    expect(serviceOf(c, "gateway-portal").ports).toEqual(["127.0.0.1:8851:8080"]);
    // Only the gateway has a port; the endpoint stays in the internal net.
    expect(serviceOf(c, "taflux-portal").ports).toBeUndefined();
    expect(serviceOf(c, "taflux-portal").networks).toEqual(["taflux"]);
  });
});

describe("compose files: the knowledge base folder is a setting", () => {
  it("every service mounts the same folder, ./bundle by default", async () => {
    const mount = "${TAFLUX_BUNDLE_DIR:-./bundle}:/bundle";
    const base = await yaml("compose.yaml");
    for (const svc of ["taflux-editor", "taflux-local", "taflux-indexer"]) {
      expect(serviceOf(base, svc).volumes).toContain(mount);
    }
    // Schritt 8: the inbox repository of cloud, written
    // by the cloud endpoint, read-only for the editor backend, and the
    // editor's own copy of it. Nothing else.
    // Schritt 11: the cloud endpoint has no folder of
    // the knowledge base at all: its inbox and its own state folder.
    expect(serviceOf(base, "taflux-cloud").volumes).toEqual(["inbox-cloud:/inbox", "cloud-state:/state"]);
    expect(serviceOf(base, "taflux-cloud").environment.TAFLUX_BUNDLE_ROOT).toBe("");
    expect(serviceOf(base, "taflux-editor").volumes).toEqual([
      mount,
      "inbox-cloud:/inbox-cloud:ro",
      "inbox-copy:/inbox-copy",
    ]);
    // The encrypted log lies outside the knowledge base on purpose (ADR 0113).
    expect(serviceOf(base, "taflux-local").volumes).toEqual([mount, "delivery-log:/delivery-log"]);
    // The index service reads the cloud endpoint's count requests there.
    expect(serviceOf(base, "taflux-indexer").volumes).toEqual([mount, "cloud-state:/cloud-state:ro"]);
    // The backup service reads it only.
    expect(serviceOf(base, "backup").volumes).toContain(`${mount}:ro`);
    const portal = await yaml("docker/compose/compose.portal.yaml");
    expect(serviceOf(portal, "taflux-portal").volumes).toEqual([mount]);
    const idp = await yaml("docker/compose/compose.idp.yaml");
    expect(serviceOf(idp, "taflux-editor").volumes).toContain(mount);
  });
});

describe("compose.yaml: the backup folder is a setting", () => {
  it("database and backup service use the same folder, ./backups by default", async () => {
    const c = await yaml("compose.yaml");
    const mount = "${TAFLUX_BACKUP_DIR:-./backups}:/backups";
    expect(serviceOf(c, "postgres").volumes).toContain(mount);
    expect(serviceOf(c, "backup").volumes).toContain(mount);
  });
});

describe("compose.yaml: the backup profile", () => {
  it("reaches both containers that write the pgBackRest configuration", async () => {
    // write-pgbackrest-conf.sh runs in postgres (archive-push) and in backup;
    // both must read the same profile, or the configurations differ.
    const c = await yaml("compose.yaml");
    for (const service of ["postgres", "backup"]) {
      expect(serviceOf(c, service).environment.BACKUP_PROFILE).toBe("${BACKUP_PROFILE:-default}");
      expect(serviceOf(c, service).environment.BACKUP_RETENTION_FULL).toBe("${BACKUP_RETENTION_FULL:-}");
    }
  });

  it("gives the backup service a fixed host name for restic", async () => {
    // restic finds the previous snapshot by host name; a random one per
    // container would read all files again on every restart.
    const c = await yaml("compose.yaml");
    expect(serviceOf(c, "backup").hostname).toBe("taflux-backup");
  });

  it("compresses the WAL before it is archived", async () => {
    const c = await yaml("compose.yaml");
    expect(serviceOf(c, "postgres").command).toContain("wal_compression=zstd");
  });
});

describe("compose.yaml: the encrypted log of what agents received (ADR 0113)", () => {
  it("is off without a key, and only taflux-local writes it", async () => {
    const c = await yamlMerged("compose.yaml");
    expect(serviceOf(c, "taflux-local").environment.TAFLUX_DELIVERY_LOG_KEYS).toBe("${TAFLUX_DELIVERY_LOG_KEYS:-}");
    for (const [name, svc] of Object.entries(c.services)) {
      const mounts = (svc.volumes ?? []).filter((v) => String(v).startsWith("delivery-log:"));
      const expected =
        name === "taflux-local"
          ? ["delivery-log:/delivery-log"]
          : name === "backup"
            ? ["delivery-log:/delivery-log:ro"]
            : [];
      expect(mounts, name).toEqual(expected);
      if (name === "taflux-local") continue;
      expect(Object.keys(svc.environment ?? {}), name).not.toContain("TAFLUX_DELIVERY_LOG_KEYS");
    }
  });

  it("the server and the backup keep it for the same period", async () => {
    const c = await yamlMerged("compose.yaml");
    const days = "${TAFLUX_DELIVERY_LOG_DAYS:-90}";
    expect(serviceOf(c, "taflux-local").environment.TAFLUX_DELIVERY_LOG_DAYS).toBe(days);
    expect(serviceOf(c, "backup").environment.TAFLUX_DELIVERY_LOG_DAYS).toBe(days);
    // The backup reads its settings from a file (cron starts without them).
    const entrypoint = await readFile(root("docker/backup/entrypoint.sh"), "utf8");
    expect(entrypoint).toContain("put TAFLUX_DELIVERY_LOG_DAYS");
  });

  it("the image gives the folder to the user taflux runs as", async () => {
    // A named volume takes over the owner of the folder in the image. Without
    // it the volume belongs to root, and taflux-local does not start.
    const dockerfile = await readFile(root("Dockerfile"), "utf8");
    expect(dockerfile).toMatch(/chown taflux:taflux [^\n]*\/delivery-log/);
  });
});

describe("one file per IdP", () => {
  it("compose.idp.yaml holds no IdP, and no file uses profiles", async () => {
    // Compose checks the required values (${X:?}) of every service in a
    // file, even of a profile that is off. One file per IdP keeps the
    // Rauthy secrets out of the Keycloak setup and the other way round.
    const idp = await yaml("docker/compose/compose.idp.yaml");
    // `postgres`: it only gets the password for the sign-in database
    // taflux_auth. Not an IdP.
    expect(Object.keys(idp.services).sort()).toEqual(["postgres", "taflux-cloud", "taflux-editor", "taflux-local"]);
    for (const f of ["docker/compose/compose.rauthy.yaml", "docker/compose/compose.keycloak.yaml"]) {
      const c = await yaml(f);
      for (const svc of Object.values(c.services)) {
        expect(svc.profiles).toBeUndefined();
      }
    }
    const raw = await readFile(root("docker/compose/compose.keycloak.yaml"), "utf8");
    expect(raw).not.toContain("RAUTHY_");
    const raw2 = await readFile(root("docker/compose/compose.rauthy.yaml"), "utf8");
    expect(raw2).not.toContain("KEYCLOAK_");
  });
});

describe("compose.yaml: the suggestion process and its LLM bridge (ADR 0085)", () => {
  it("taflux-suggester: inside only, the reading role, hardened; the LLM bridge not in the network dmz, unlike the model bridge", async () => {
    const base = await yamlMerged("compose.yaml");
    const s = serviceOf(base, "taflux-suggester");
    // Inside only: it reads the closed database and must not reach the
    // cloud endpoint's network.
    expect(s.networks).toEqual(["taflux"]);
    expect(s.volumes).toEqual(["${TAFLUX_BUNDLE_DIR:-./bundle}:/bundle"]);
    expect(s.environment.TAFLUX_PG_URL).toMatch(/^postgres:\/\/taflux_closed:/);
    expect(s.environment.TAFLUX_LLM).toBe("local");
    expect(new URL(s.environment.TAFLUX_LLM_URL!).hostname).toBe("llm-bridge");
    // Its query vectors must match the index service's.
    expect(s.environment.TAFLUX_EMBED_URL).toBe(serviceOf(base, "taflux-indexer").environment.TAFLUX_EMBED_URL);
    expect(s.cap_drop).toEqual(["ALL"]);
    expect(s.security_opt).toEqual(["no-new-privileges:true"]);
    expect(s.read_only).toBe(true);
    // The LLM bridge reaches the Mac and the inside, never dmz; the model
    // bridge stays where the cloud endpoint needs it for its embeddings.
    expect(serviceOf(base, "llm-bridge").networks).toEqual(["taflux", "edge"]);
    expect(serviceOf(base, "llm-bridge").ports).toBeUndefined();
    // rpxy's start script switches from root to its own user: these three
    // rights and no others.
    expect(serviceOf(base, "llm-bridge").cap_drop).toEqual(["ALL"]);
    expect(serviceOf(base, "llm-bridge").cap_add).toEqual(["CHOWN", "SETUID", "SETGID"]);
    expect(serviceOf(base, "models").networks).toContain("dmz");
    const toml = await readFile(root("docker/rpxy/llm.toml"), "utf8");
    expect(toml.match(/path = "/g)).toHaveLength(1);
    expect(toml).toContain('path = "/v1/chat/completions"');
  });

  it("compose.llm-external.yaml: a model at a provider only with this file; the process itself still has no way out (ADR 0111)", async () => {
    const add = await yamlMerged("docker/compose/compose.llm-external.yaml");
    expect(Object.keys(add.services).sort()).toEqual(["llm-egress", "taflux-suggester"]);
    const s = serviceOf(add, "taflux-suggester");
    // Only the settings change: no network of its own, so it stays inside.
    expect(s.networks).toBeUndefined();
    expect(s.environment.TAFLUX_LLM).toBe("external");
    expect(new URL(s.environment.TAFLUX_LLM_URL!).hostname).toBe("llm-egress");
    // The key of the own models must not go to the provider.
    expect(s.environment.TAFLUX_LLM_API_KEY).toMatch(/^\$\{TAFLUX_LLM_EXTERNAL_API_KEY:\?/);
    const egress = serviceOf(add, "llm-egress");
    expect(egress.networks).toEqual(["taflux", "llm-egress"]);
    expect(egress.ports).toBeUndefined();
    expect(egress.cap_drop).toEqual(["ALL"]);
    // The provider is named by whoever runs taflux; there is no default.
    expect(egress.volumes).toEqual(["${TAFLUX_LLM_EGRESS_TOML:?set it in .env}:/etc/rpxy.toml:ro"]);
    const toml = await readFile(root("docker/rpxy/llm-external.example.toml"), "utf8");
    // One path to one host, over TLS.
    expect(toml.match(/^\s*path = "/gm)).toHaveLength(1);
    expect(toml.match(/location = "/g)).toHaveLength(1);
    expect(toml).toContain("tls = true");
  });

  it("compose.models-external.yaml: embedding model and reranker at a provider only with this file; no service gets a way out (ADR 0120)", async () => {
    const names = ["taflux-cloud", "taflux-editor", "taflux-indexer", "taflux-local", "taflux-suggester"];
    const file = "docker/compose/compose.models-external.yaml";
    const base = await yamlMerged("compose.yaml");
    const add = await yamlMerged(file);
    expect(Object.keys(add.services).sort()).toEqual(["models", "models-egress", ...names]);
    // Every service that calls the embedding model is switched over, or its
    // vectors would not match those of the index service.
    const calls = Object.entries(base.services).filter(([, s]) => s.environment?.TAFLUX_EMBED_URL);
    expect(calls.map(([n]) => n).sort()).toEqual(names);
    for (const n of names) {
      const { networks, environment } = serviceOf(add, n);
      expect(networks, n).toBeUndefined();
      expect(environment.TAFLUX_EMBED_LOCATION, n).toBe("external");
      for (const key of ["TAFLUX_EMBED_URL", "TAFLUX_RERANK_URL"]) {
        expect(new URL(environment[key]!).hostname, n).toBe("models-egress");
      }
      // The key of the own models must not go to the provider.
      for (const key of ["TAFLUX_EMBED_API_KEY", "TAFLUX_RERANK_API_KEY"]) {
        expect(environment[key], n).toMatch(/^\$\{TAFLUX_MODELS_EXTERNAL_API_KEY[:}]/);
      }
    }
    expect(serviceOf(add, "taflux-cloud").environment.TAFLUX_RERANKER).toBe("none");

    const egress = serviceOf(add, "models-egress");
    expect(egress.networks).toEqual(["taflux", "dmz", "models-egress"]);
    expect(egress.ports).toBeUndefined();
    expect(egress.cap_drop).toEqual(["ALL"]);
    // Two paths to the one host named in .env, over TLS.
    const text = await readFile(root(file), "utf8");
    expect(text.match(/^ *path = "/gm)).toHaveLength(2);
    const upstreams = text.match(/upstream = .*/g)!;
    expect(upstreams).toHaveLength(2);
    for (const u of upstreams) expect(u).toMatch(/location = "\$\{TAFLUX_MODELS_EXTERNAL_HOST[:}].*tls = true/);

    // Nothing else in Compose names a way to such a model, and .env.example
    // names every value.
    const example = await readFile(root(".env.example"), "utf8");
    for (const m of text.matchAll(/\$\{([A-Z0-9_]+)/g)) expect(example, m[1]).toMatch(new RegExp(`^#?${m[1]}=`, "m"));
    expect(await readFile(root("compose.yaml"), "utf8")).not.toContain("TAFLUX_EMBED_LOCATION");
  });
});
