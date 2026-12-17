// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the strings are Docker Compose variables («${NAME:-default}»), compared as written in the compose files; a template literal would substitute them.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, it, expect } from "vitest";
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

const root = (p: string): string =>
  fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const yaml = async (p: string): Promise<any> =>
  parse(await readFile(root(p), "utf8"));

/** As `yaml`, with the merge keys (`<<: *anchor`) resolved as Compose does. */
const yamlMerged = async (p: string): Promise<any> =>
  parse(await readFile(root(p), "utf8"), { merge: true });

/** `${NAME:-default}` → default; anything else as written. */
const dflt = (v: string): string => /^\$\{[A-Z_]+:-(.*)\}$/.exec(v)?.[1] ?? v;

describe("compose.rauthy.yaml, compose.keycloak.yaml: one address for the IdP, inside and outside", () => {
  it("Rauthy: alias, public URL and port agree", async () => {
    const c = await yaml("compose.rauthy.yaml");
    const r = c.services.rauthy;
    const [host, port] = r.environment.PUB_URL.split(":");
    expect(host).toMatch(/\.localhost$/);
    expect(r.networks.taflux.aliases).toEqual([host]);
    expect(r.ports).toEqual([`127.0.0.1:${port}:${port}`]);
    expect(r.environment.LISTEN_SCHEME).toBe("http");
    expect(r.environment.RP_ORIGIN).toBe(`http://${host}:${port}`);
    // Its own keys, not the insecure test setting of compose.auth.yaml.
    expect(r.environment.LOCAL_TEST).toBeUndefined();
  });

  it("Keycloak: alias, hostname and port agree", async () => {
    const c = await yaml("compose.keycloak.yaml");
    const k = c.services.keycloak;
    const url = new URL(k.environment.KC_HOSTNAME);
    expect(url.hostname).toMatch(/\.localhost$/);
    expect(k.networks.taflux.aliases).toEqual([url.hostname]);
    expect(k.environment.KC_HTTP_PORT).toBe(url.port);
    expect(k.ports).toEqual([`127.0.0.1:${url.port}:${url.port}`]);
  });

  it("the discovery addresses in .env.example point at those names", async () => {
    const env = await readFile(root(".env.example"), "utf8");
    const rauthy = (await yaml("compose.rauthy.yaml")).services.rauthy
      .environment.PUB_URL;
    const keycloak = new URL(
      (await yaml("compose.keycloak.yaml")).services.keycloak.environment
        .KC_HOSTNAME,
    ).host;
    expect(env).toContain(
      `http://${rauthy}/auth/v1/.well-known/openid-configuration`,
    );
    expect(env).toContain(
      `http://${keycloak}/realms/taflux/.well-known/openid-configuration`,
    );
  });
});

describe("compose.idp.yaml: the endpoints' addresses are the IdP's", () => {
  it("the editor's callback is registered at Keycloak and in the Rauthy fill script", async () => {
    const c = await yaml("compose.idp.yaml");
    const base = dflt(
      c.services["taflux-editor"].environment.TAFLUX_PUBLIC_URL,
    );
    const callback = `${base}/auth/callback/idp`;
    const realm = JSON.parse(
      await readFile(root("docker/auth/keycloak/taflux-realm.json"), "utf8"),
    );
    const editor = realm.clients.find(
      (x: any) => x.clientId === "taflux-editor",
    );
    expect(editor.redirectUris).toContain(callback);
    const fill = await import(root("docker/auth/rauthy/fill-demo.mjs"));
    expect(fill.EDITOR_REDIRECTS).toContain(callback);
    expect(fill.EDITOR_AFTER_LOGOUT).toContain(`${base}/`);
  });

  it("Keycloak puts both agent endpoints into the token's audience (ADR 0012)", async () => {
    const c = await yaml("compose.idp.yaml");
    const realm = JSON.parse(
      await readFile(root("docker/auth/keycloak/taflux-realm.json"), "utf8"),
    );
    const audiences = realm.clients
      .flatMap((x: any) => x.protocolMappers ?? [])
      .map((m: any) => m.config["included.custom.audience"])
      .filter(Boolean);
    for (const svc of ["taflux-local", "taflux-cloud"]) {
      const url = dflt(c.services[svc].environment.TAFLUX_PUBLIC_URL);
      expect(audiences).toContain(`${url}/mcp`);
    }
  });
});

describe("compose.idp.yaml: no single person beside an IdP (ADR 0016)", () => {
  it("clears the single-person settings of compose.yaml for the editor", async () => {
    const base = await yaml("compose.yaml");
    const idp = await yaml("compose.idp.yaml");
    // compose.yaml passes them through from .env …
    expect(
      base.services["taflux-editor"].environment.TAFLUX_SINGLE_PERSON_ID,
    ).toBe("${TAFLUX_SINGLE_PERSON_ID:-}");
    // … and with an IdP they are empty, whatever .env says. (taflux would
    // refuse to start anyway; this keeps the setup from trying.)
    const env = idp.services["taflux-editor"].environment;
    for (const k of [
      "TAFLUX_SINGLE_PERSON_ID",
      "TAFLUX_SINGLE_PERSON_NAME",
      "TAFLUX_SINGLE_PERSON_GROUPS",
    ]) {
      expect(env[k]).toBe("");
    }
    expect(env.TAFLUX_AUTH).toBe("oidc");
  });

  // ADR 0051: the agent endpoints act on behalf of a person. In compose.yaml
  // the editor's person, or a system user of their own; beside the IdP
  // neither, the person comes from the token.
  it("passes a person to the agent endpoints, and clears it beside the IdP", async () => {
    const base = await yamlMerged("compose.yaml");
    const idp = await yamlMerged("compose.idp.yaml");
    for (const svc of ["taflux-local", "taflux-cloud"]) {
      expect(base.services[svc].environment.TAFLUX_SINGLE_PERSON_ID).toBe(
        "${TAFLUX_AGENT_PERSON_ID:-${TAFLUX_SINGLE_PERSON_ID:-}}",
      );
      const env = idp.services[svc].environment;
      for (const k of [
        "TAFLUX_SINGLE_PERSON_ID",
        "TAFLUX_SINGLE_PERSON_NAME",
        "TAFLUX_SINGLE_PERSON_GROUPS",
      ]) {
        expect(env[k], `${svc} ${k}`).toBe("");
      }
      expect(env.TAFLUX_AUTH).toBe("oidc");
    }
  });
});

describe("compose.portal.yaml: the portal only writes", () => {
  it("write-only, with a client id, at its own loopback port", async () => {
    const c = await yaml("compose.portal.yaml");
    const p = c.services["taflux-portal"].environment;
    expect(p.TAFLUX_PROFILE).toBe("write-only");
    expect(p.TAFLUX_ACTOR).toBe("agent");
    expect(dflt(p.TAFLUX_CLIENT_ID)).not.toBe("");
    expect(c.services["gateway-portal"].ports).toEqual(["127.0.0.1:8851:8080"]);
    // Only the gateway has a port; the endpoint stays in the internal net.
    expect(c.services["taflux-portal"].ports).toBeUndefined();
    expect(c.services["taflux-portal"].networks).toEqual(["taflux"]);
  });
});

describe("compose files: the knowledge base folder is a setting", () => {
  it("every service mounts the same folder, ./bundle by default", async () => {
    const mount = "${TAFLUX_BUNDLE_DIR:-./bundle}:/bundle";
    const base = await yaml("compose.yaml");
    for (const svc of ["taflux-editor", "taflux-local", "taflux-indexer"]) {
      expect(base.services[svc].volumes).toContain(mount);
    }
    // Schritt 8: the inbox repository of cloud, written
    // by the cloud endpoint, read-only for the editor backend, and the
    // editor's own copy of it. Nothing else.
    // Schritt 11: the cloud endpoint has no folder of
    // the knowledge base at all: its inbox and its own state folder.
    expect(base.services["taflux-cloud"].volumes).toEqual([
      "inbox-cloud:/inbox",
      "cloud-state:/state",
    ]);
    expect(base.services["taflux-cloud"].environment.TAFLUX_BUNDLE_ROOT).toBe("");
    expect(base.services["taflux-editor"].volumes).toEqual([
      mount,
      "inbox-cloud:/inbox-cloud:ro",
      "inbox-copy:/inbox-copy",
    ]);
    expect(base.services["taflux-local"].volumes).toEqual([mount]);
    // The index service reads the cloud endpoint's count requests there.
    expect(base.services["taflux-indexer"].volumes).toEqual([
      mount,
      "cloud-state:/cloud-state:ro",
    ]);
    // The backup service reads it only.
    expect(base.services.backup.volumes).toContain(`${mount}:ro`);
    const portal = await yaml("compose.portal.yaml");
    expect(portal.services["taflux-portal"].volumes).toEqual([mount]);
    const idp = await yaml("compose.idp.yaml");
    expect(idp.services["taflux-editor"].volumes).toContain(mount);
  });
});

describe("compose.yaml: the backup folder is a setting", () => {
  it("database and backup service use the same folder, ./backups by default", async () => {
    const c = await yaml("compose.yaml");
    const mount = "${TAFLUX_BACKUP_DIR:-./backups}:/backups";
    expect(c.services.postgres.volumes).toContain(mount);
    expect(c.services.backup.volumes).toContain(mount);
  });
});

describe("compose.yaml: the backup profile", () => {
  it("reaches both containers that write the pgBackRest configuration", async () => {
    // write-pgbackrest-conf.sh runs in postgres (archive-push) and in backup;
    // both must read the same profile, or the configurations differ.
    const c = await yaml("compose.yaml");
    for (const service of ["postgres", "backup"]) {
      expect(c.services[service].environment.BACKUP_PROFILE).toBe(
        "${BACKUP_PROFILE:-default}",
      );
      expect(c.services[service].environment.BACKUP_RETENTION_FULL).toBe(
        "${BACKUP_RETENTION_FULL:-}",
      );
    }
  });

  it("gives the backup service a fixed host name for restic", async () => {
    // restic finds the previous snapshot by host name; a random one per
    // container would read all files again on every restart.
    const c = await yaml("compose.yaml");
    expect(c.services.backup.hostname).toBe("taflux-backup");
  });

  it("compresses the WAL before it is archived", async () => {
    const c = await yaml("compose.yaml");
    expect(c.services.postgres.command).toContain("wal_compression=zstd");
  });
});

describe("one file per IdP", () => {
  it("compose.idp.yaml holds no IdP, and no file uses profiles", async () => {
    // Compose checks the required values (${X:?}) of every service in a
    // file, even of a profile that is off. One file per IdP keeps the
    // Rauthy secrets out of the Keycloak setup and the other way round.
    const idp = await yaml("compose.idp.yaml");
    // `postgres`: it only gets the password for the sign-in database
    // taflux_auth. Not an IdP.
    expect(Object.keys(idp.services).sort()).toEqual([
      "postgres",
      "taflux-cloud",
      "taflux-editor",
      "taflux-local",
    ]);
    for (const f of ["compose.rauthy.yaml", "compose.keycloak.yaml"]) {
      const c = await yaml(f);
      for (const svc of Object.values<any>(c.services)) {
        expect(svc.profiles).toBeUndefined();
      }
    }
    const raw = await readFile(root("compose.keycloak.yaml"), "utf8");
    expect(raw).not.toContain("RAUTHY_");
    const raw2 = await readFile(root("compose.rauthy.yaml"), "utf8");
    expect(raw2).not.toContain("KEYCLOAK_");
  });
});

describe("compose.yaml: the suggestion process and its LLM bridge (ADR 0085)", () => {
  it("taflux-suggester: inside only, the reading role, hardened; the LLM bridge not in the network dmz, unlike the model bridge", async () => {
    const base = await yamlMerged("compose.yaml");
    const s = base.services["taflux-suggester"];
    // Inside only: it reads the closed database and must not reach the
    // cloud endpoint's network.
    expect(s.networks).toEqual(["taflux"]);
    expect(s.volumes).toEqual(["${TAFLUX_BUNDLE_DIR:-./bundle}:/bundle"]);
    expect(s.environment.TAFLUX_PG_URL).toMatch(/^postgres:\/\/taflux_closed:/);
    expect(s.environment.TAFLUX_LLM).toBe("local");
    expect(new URL(s.environment.TAFLUX_LLM_URL).hostname).toBe("llm-bridge");
    // Its query vectors must match the index service's.
    expect(s.environment.TAFLUX_EMBED_URL).toBe(base.services["taflux-indexer"].environment.TAFLUX_EMBED_URL);
    expect(s.cap_drop).toEqual(["ALL"]);
    expect(s.security_opt).toEqual(["no-new-privileges:true"]);
    expect(s.read_only).toBe(true);
    // The LLM bridge reaches the Mac and the inside, never dmz; the model
    // bridge stays where the cloud endpoint needs it for its embeddings.
    expect(base.services["llm-bridge"].networks).toEqual(["taflux", "edge"]);
    expect(base.services["llm-bridge"].ports).toBeUndefined();
    // rpxy's start script switches from root to its own user: these three
    // rights and no others.
    expect(base.services["llm-bridge"].cap_drop).toEqual(["ALL"]);
    expect(base.services["llm-bridge"].cap_add).toEqual(["CHOWN", "SETUID", "SETGID"]);
    expect(base.services.models.networks).toContain("dmz");
    const toml = await readFile(root("docker/rpxy/llm.toml"), "utf8");
    expect(toml.match(/path = "/g)).toHaveLength(1);
    expect(toml).toContain('path = "/v1/chat/completions"');
  });
});
