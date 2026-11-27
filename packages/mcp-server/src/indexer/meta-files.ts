import {
  MANIFEST_FILENAME,
  REPO_CONFIG_PATH,
  TRUST_SPACES_PATH,
  parseRepoConfig,
  serializeRepoConfig,
  type FileSystemPort,
} from "@taflux/knowledge-store";

import { SCHEMA_ROLES_PATH } from "../bundle-registry.js";
import { SCHEMA_VOCAB_PATH } from "../operations/write-path.js";

/**
 * The metadata files an endpoint without the folder needs, for `meta_files`
 * in every database (decided 2026-11-20, docs/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-4e06a1b).
 *
 * WHO reads them: an endpoint of a filtering trust space, once it has no
 * folder (step 11 of the entwurf): to check and propose terms
 * (vocabulary), to know its own limits (trust spaces), to work out which
 * bundles a person may read (roles, manifests), and for the limit per agent
 * and the expiry of quarantine (repo settings).
 *
 * WHAT goes in, by a fixed list — nothing else, and that is the point:
 *  - `schema/vocabulary.md`, `schema/trust-spaces.md`, `schema/roles.md`;
 *  - every bundle manifest (`…/.taflux.yaml`);
 *  - `schema/repo.md`, written anew with only `quarantine_expiry_days` and
 *    `quarantine_quota_per_client`. The rest of it (for example `admins`,
 *    who administers the repository) stays out.
 * Not in it: notes (also notes under `schema/`), the audit log, `.git`.
 * File and folder names are no leak under the threat model
 * (docs/entwurf/meilenstein-5.md#tfx-f2b74b4); manifests name bundles and groups, no
 * content.
 */
export async function metaFilesOf(
  tree: FileSystemPort,
): Promise<{ path: string; content: string }[]> {
  const out: { path: string; content: string }[] = [];
  for (const path of [SCHEMA_VOCAB_PATH, TRUST_SPACES_PATH, SCHEMA_ROLES_PATH]) {
    const content = await tree.readFile(path);
    if (content !== null) out.push({ path, content });
  }
  const manifests = (await tree.listFiles("."))
    .filter((p) => p === MANIFEST_FILENAME || p.endsWith(`/${MANIFEST_FILENAME}`))
    .sort();
  for (const path of manifests) {
    const content = await tree.readFile(path);
    if (content !== null) out.push({ path, content });
  }
  const repo = parseRepoConfig(await tree.readFile(REPO_CONFIG_PATH));
  // Fail closed: only the two named fields are copied. A field added to
  // schema/repo.md later does not reach a filtering space by default.
  out.push({
    path: REPO_CONFIG_PATH,
    content: serializeRepoConfig({
      ...(repo.quarantine_expiry_days !== undefined
        ? { quarantine_expiry_days: repo.quarantine_expiry_days }
        : {}),
      ...(repo.quarantine_quota_per_client !== undefined
        ? { quarantine_quota_per_client: repo.quarantine_quota_per_client }
        : {}),
    }),
  });
  return out;
}

/**
 * A file system that reads only `meta_files` (entwurf §2.4): for an
 * endpoint without the folder. `loadVocabulary`, `loadBundleMap`,
 * `loadTrustSpaces` and the roles run on it unchanged. Any other path does
 * not exist here; writing is refused.
 */
export class MetaFileSystem implements FileSystemPort {
  private readonly files: Map<string, string>;

  constructor(rows: readonly { path: string; content: string }[]) {
    this.files = new Map(rows.map((r) => [r.path, r.content]));
  }

  async readFile(relPath: string): Promise<string | null> {
    return this.files.get(relPath.replace(/^\.\//, "")) ?? null;
  }

  async writeFile(relPath: string, _content?: string): Promise<void> {
    throw new Error(
      `${relPath}: this endpoint reads metadata from its database and writes no file there`,
    );
  }

  async listFiles(globOrDir: string): Promise<string[]> {
    const dir = globOrDir.replace(/^\.\/?/, "").replace(/\/$/, "");
    return [...this.files.keys()]
      .filter((p) => dir === "" || dir === "." || p.startsWith(`${dir}/`))
      .sort();
  }
}
