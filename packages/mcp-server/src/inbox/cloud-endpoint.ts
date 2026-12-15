import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import type { FileSystemPort, TrustSpace } from "@taflux/knowledge-store";
import {
  cloudAccessOf,
  getSectionState,
  listSections,
  noteStateOf,
  parseTrustSpaces,
  resolveTrustSpace,
  TRUST_SPACES_PATH,
} from "@taflux/knowledge-store";
import { MetaFileSystem } from "../indexer/meta-files.js";
import { isKnowledgeFile, readView } from "../operations/notes.js";

/**
 * The endpoint of a filtering trust space without the folder of the
 * knowledge base (docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-68df271, #tfx-1482647, #tfx-ccf96e4,
 * §2.10; Schritt 11).
 *
 * What it has: its inbox repository (TAFLUX_INBOX_DIR), its own folder for
 * logs (TAFLUX_STATE_DIR) and, with `cloud_access: read_write` only, its
 * database (TAFLUX_PG_URL), from which it also reads the metadata
 * (`meta_files`). What it has not: `/bundle`. With `write_only` it knows
 * no metadata at all: no vocabulary, no bundles, not even the trust spaces.
 */

/** No file at all: the metadata of an endpoint under `write_only`. */
export class EmptyFileSystem implements FileSystemPort {
  async readFile(_relPath: string): Promise<string | null> {
    return null;
  }
  async writeFile(relPath: string, _content?: string): Promise<void> {
    throw new Error(`${relPath}: this endpoint writes no file here`);
  }
  async listFiles(_globOrDir: string): Promise<string[]> {
    return [];
  }
}

/**
 * The metadata from `meta_files` of the endpoint's own database, read again
 * at most every `ttlMs` (the index service rewrites it with every change
 * to `schema/` or a manifest). Read only.
 */
export class DbMetaFileSystem implements FileSystemPort {
  private pool: pg.Pool | undefined;
  private cached: { at: number; fs: MetaFileSystem } | undefined;
  private loading: Promise<MetaFileSystem> | undefined;

  constructor(
    private readonly url: string,
    private readonly ttlMs = 5_000,
  ) {}

  private async current(): Promise<MetaFileSystem> {
    if (this.cached && Date.now() - this.cached.at < this.ttlMs) {
      return this.cached.fs;
    }
    this.loading ??= (async () => {
      if (!this.pool) {
        this.pool = new pg.Pool({ connectionString: this.url, max: 2 });
        // An idle connection the server closes (restart, a dropped
        // database) is reported here; without a listener Node ends the
        // whole endpoint (as in postgres-index.ts). The next read connects
        // anew.
        this.pool.on("error", () => undefined);
      }
      const res = await this.pool.query<{ path: string; content: string }>(
        "SELECT path, content FROM meta_files",
      );
      const fs = new MetaFileSystem(res.rows);
      this.cached = { at: Date.now(), fs };
      return fs;
    })().finally(() => {
      this.loading = undefined;
    });
    return this.loading;
  }

  async readFile(relPath: string): Promise<string | null> {
    return (await this.current()).readFile(relPath);
  }
  async writeFile(relPath: string, _content?: string): Promise<void> {
    throw new Error(
      `${relPath}: this endpoint reads metadata from its database and writes no file there`,
    );
  }
  async listFiles(globOrDir: string): Promise<string[]> {
    return (await this.current()).listFiles(globOrDir);
  }
  /**
   * The term counts the index service wrote for this trust space
   * (`term_usage`, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-30dad5a Frage 7),
   * keyed like `list_vocabulary` keys them (`kind\u0000term`). Counted
   * only over what this space admits. `undefined` when the table cannot be
   * read (a database of an older layout): then the counts stay 0.
   */
  async termUsage(): Promise<Map<string, number> | undefined> {
    try {
      await this.current();
      // biome-ignore lint/style/noNonNullAssertion: current() creates the pool before it reads, or throws.
      const res = await this.pool!.query<{ kind: string; term: string; count: number }>(
        "SELECT kind, term, count FROM term_usage",
      );
      return new Map(res.rows.map((r) => [`${r.kind}\u0000${r.term}`, r.count]));
    } catch {
      return undefined;
    }
  }
  async close(): Promise<void> {
    await this.pool?.end();
    this.pool = undefined;
  }
}

/**
 * The trust space for the endpoint's offer of tools, decided before the
 * first request without reading anything: filtering, by name. What it may
 * read is decided by its profile (write_only or not); what its search
 * admits comes from the database. Fail-closed: the lowest ceiling.
 */
export function inboxEndpointSpace(name: string | undefined): TrustSpace {
  return { name: name ?? "cloud", max_classification: "public" };
}

/**
 * Start refusals (§2.8, §2.10), before the port opens. Returns nothing;
 * throws with the reason.
 *
 *  - a folder of the main repository given to it (TAFLUX_BUNDLE_ROOT), or
 *    one found in its inbox or state folder: `schema/` or a manifest;
 *  - in its inbox repository a note with a section that is not in
 *    quarantine (not written by a cloud endpoint);
 *  - write_only with a database; read_write without one;
 *  - read_write while `cloud_access` of its space in the database is not
 *    read_write (checked by `assertCloudAccessMatches`).
 */
export function assertInboxEndpointStart(opts: {
  bundleRoot: string | undefined;
  inboxDir: string;
  stateDir: string | undefined;
  writeOnly: boolean;
  pgUrl: string | undefined;
}): void {
  const refuse = (why: string): never => {
    throw new Error(`refusing to start the endpoint of a filtering space: ${why}`);
  };
  if (opts.bundleRoot) {
    refuse(
      "TAFLUX_BUNDLE_ROOT is set. It gets no folder of the knowledge base; " +
        "it has its inbox (TAFLUX_INBOX_DIR) and its state (TAFLUX_STATE_DIR).",
    );
  }
  const stateDir = opts.stateDir || refuse("TAFLUX_STATE_DIR is not set.");
  for (const dir of [opts.inboxDir, stateDir]) {
    if (looksLikeMainRepo(dir)) {
      refuse(`${dir} holds schema/ or a bundle manifest: the knowledge base.`);
    }
  }
  if (opts.writeOnly && opts.pgUrl) {
    refuse(
      "TAFLUX_PG_URL is set under the profile write-only (cloud_access: " +
        "write_only): this endpoint reads no database.",
    );
  }
  if (!opts.writeOnly && !opts.pgUrl) {
    refuse(
      "it reads (cloud_access: read_write) but TAFLUX_PG_URL is not set.",
    );
  }
  const foreign = foreignNoteIn(opts.inboxDir);
  if (foreign) {
    refuse(
      `${foreign} in the inbox repository has a section not in quarantine: ` +
        "it was not written by a cloud endpoint.",
    );
  }
}

function looksLikeMainRepo(dir: string): boolean {
  if (!existsSync(dir)) return false;
  if (existsSync(join(dir, "schema"))) return true;
  if (existsSync(join(dir, ".taflux.yaml"))) return true;
  // A manifest one level down (a bundle folder).
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    if (existsSync(join(dir, entry.name, ".taflux.yaml"))) return true;
  }
  return false;
}

/** The first note in the inbox with a section outside quarantine. */
function foreignNoteIn(inboxDir: string): string | undefined {
  if (!existsSync(inboxDir)) return undefined;
  const walk = (rel: string): string | undefined => {
    for (const e of readdirSync(join(inboxDir, rel), { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        const found = walk(path);
        if (found) return found;
      } else if (isKnowledgeFile(path)) {
        // Synchronous read on purpose: this runs once, before the port opens.
        const md = readFileSync(join(inboxDir, path), "utf8");
        const doc = readView(md);
        const note = noteStateOf(doc);
        const sections = listSections(doc);
        if (
          sections.length === 0 ||
          sections.some((s) => !getSectionState(note, s.id)?.quarantine?.by)
        ) {
          return path;
        }
      }
    }
    return undefined;
  };
  return walk("");
}

/**
 * read_write only: the database must say `cloud_access: read_write` for
 * this space (§2.10). Read once at start from `meta_files`.
 */
export async function assertCloudAccessMatches(
  meta: FileSystemPort,
  spaceName: string | undefined,
): Promise<void> {
  const text = await meta.readFile(TRUST_SPACES_PATH);
  if (text === null) {
    throw new Error(
      "refusing to start: the database holds no trust spaces (meta_files). " +
        "Either cloud_access is not read_write, or the index service has " +
        "not filled it yet.",
    );
  }
  const space = resolveTrustSpace(parseTrustSpaces(text), spaceName);
  if (space.name !== spaceName || cloudAccessOf(space) !== "read_write") {
    throw new Error(
      `refusing to start: the profile reads, but cloud_access of trust space ` +
        `"${spaceName}" is not read_write in schema/trust-spaces.md.`,
    );
  }
}
