import { inboxRoot } from "./inbox.js";
import { assertNewFolderNames } from "./names.js";
import { personIsAdmin } from "../roles.js";
import {
  type RuleScope,
  assertReadersDeclared,
  repoScopeWarnings,
  repoRootBundleWarning,
  bundleTreeFindings,
  assertBundleTreeSound,
  BUNDLES_DIR,
  MANIFEST_FILENAME,
  type TreeFinding,
  EVERYONE,
  normalizeBundlePath,
  isWithinPath,
  dirOf,
  bundleIndexPathFor,
  BundleMap,
  WriteRuleError,
  type FileSystemPort,
  type GitPort,
  type GitAuthor,
  type Actor,
  type RoleRegistry,
  type Person,
  personEntry,
  isPersonEntry,
  PERSON_PREFIX,
  REPO_CONFIG_PATH,
  parseRepoConfig,
  AREA_UNUSED_DAYS_DEFAULT,
  parseManifest,
  serializeManifest,
  manifestPathFor,
  EDGE_SUGGESTIONS_PATH,
} from "@taflux/knowledge-store";
import {
  loadBundleMap,
  regenerateBundleIndexes,
  regenerateReferrerRegisters,
  newBundleFiles,
} from "../bundle-registry.js";
import { isKnowledgeFile } from "./notes.js";
import { policyExcluding } from "./edge-suggestions.js";

/** The last check of a bundle (ADR 0064), as list_bundles shows it to admins. */
export interface BundleCheckShown {
  checked_at: string;
  /** Notes that differed from git, over the spaces and the directory. */
  differing: number;
  /** Of them, directory notes read again. */
  repaired: number;
  /** Section ids twice in a note. */
  doubled: number;
}

export interface BundleNode {
  path: string;
  bundle_id: string;
  /** Admins only (ADR 0064); absent where never checked or not known here. */
  check?: BundleCheckShown;
  /** Reader groups in effect here, inherited when this node declares none. */
  readers: string[];
  /** True when the groups are this node's own declaration, not inherited. */
  readers_declared: boolean;
  /** Notes belonging to this bundle, not to a nested one. */
  /**
   * Notes in the bundle. Absent where the asker may not read it (an admin
   * sees the bundle, not what is in it).
   */
  notes?: number;
  /** Notes in the whole subtree, nested bundles included. */
  notes_in_subtree?: number;
  depth: number;
  /**
   * The asker may read it: a new note may name it as its
   * target. Without sign-in, as the endpoint's actor.
   */
  readable: boolean;
  /**
   * The general inbox: only imports and quarantined notes without a target
   * land here; not a target for a new note (ADR 0013, point 3).
   */
  general_inbox: boolean;
  /** Groups that may change knowledge here (ADR 0014). */
  maintainers: string[];
  /** Groups that may confirm here, resolved (the maintainers when unset). */
  confirmers: string[];
  /** Whether `confirmers` is a list of its own or follows `maintainers`. */
  confirmers_declared: boolean;
  /** Four-eyes principle (ADR 0019): who changed last may not confirm. */
  four_eyes: boolean;
  /** Where the bundle's rules hold (ADR 0036): `local` or `shared`. */
  scope: RuleScope;
  /**
   * The asker may change knowledge here. Without sign-in there are no roles
   * (ADR 0014): true.
   */
  may_change: boolean;
  /** The asker may confirm here. Without sign-in nobody confirms: false. */
  may_confirm: boolean;
  /** It is the asker's own area, read by her alone (ADR 0078). */
  my_area: boolean;
}

export interface ListBundlesResult {
  bundles: BundleNode[];
  /** Admins only (ADR 0064): the check of the notes outside every bundle. */
  outside_check?: BundleCheckShown;
  /** Ordinary folders: navigation for people, never a permission boundary. */
  plain_folders: string[];
  groups: string[];
  /** Shape problems in the tree itself. Reported here, refused on write. */
  warnings: string[];
  /** `warnings` with identifier and values, in the same order. */
  findings: TreeFinding[];
  /**
   * The asker is an admin of the repository (ADR 0014). Without sign-in
   * there are no roles: true.
   */
  admin: boolean;
  /** A person is signed in (ADR 0014): without, no roles and no confirming. */
  signed_in: boolean;
}

/**
 * The bundle tree for the editor's sidebar.
 *
 * Bundles and plain folders are reported separately: a folder with a manifest
 * is a permission boundary, a folder without one is only navigation. Blurring
 * the two would invite one bundle per folder.
 */
export async function listBundlesOp(
  fs: FileSystemPort,
  /** Whether the asker may read the bundle with this id; default: yes. */
  mayReadBundle: (bundleId: string) => boolean = () => true,
  /** The signed-in person; undefined without sign-in (no roles). */
  person?: Person,
): Promise<ListBundlesResult> {
  const bundles = await loadBundleMap(fs);
  const general = inboxRoot(bundles);
  // Which bundles name confirmers of their own (the map resolves them).
  const declaredConfirmers = new Set<string>();
  for (const b of bundles.all()) {
    const m = parseManifest(
      await fs.readFile(manifestPathFor(b.path)),
    );
    if (m?.confirmers) declaredConfirmers.add(b.bundle_id);
  }
  const files = await fs.listFiles(".");
  const notes = files.filter((f) => isKnowledgeFile(f));

  const folders = new Set<string>();
  for (const f of files) {
    let dir = dirOf(f);
    while (dir !== "") {
      folders.add(dir);
      dir = dirOf(dir);
    }
  }

  // Who sees what: someone who is no admin sees only
  // the bundles they may read — not even the name of another. An admin
  // sees every bundle with path, readers and roles, to manage them, but
  // not what is inside one they may not read: no note counts, no folders.
  // Without sign-in there are no roles: as an admin.
  const admin = person ? await personIsAdmin(fs, person) : true;
  const readable = (b: { bundle_id: string }): boolean =>
    mayReadBundle(b.bundle_id);
  const listed = bundles.all().filter((b) => admin || readable(b));
  const listedPaths = new Set(listed.map((b) => b.path));
  /** A path lies in (or is) a bundle the asker may not read. */
  const hidden = (path: string): boolean => {
    const owner = bundles.byPath(path) ?? bundles.bundleOf(`${path}/_`);
    return owner !== undefined && !readable(owner);
  };

  const mine = person ? personEntry(person) : null;
  const nodes: BundleNode[] = listed.map((b) => {
    const mayRead = readable(b);
    const own = notes.filter((n) => bundles.bundlePathOf(n) === b.path).length;
    const subtree = notes.filter((n) => isWithinPath(b.path, n)).length;
    return {
      path: b.path,
      bundle_id: b.bundle_id,
      readers: bundles.readersOf(b.path),
      readers_declared: b.readers.length > 0,
      ...(mayRead ? { notes: own, notes_in_subtree: subtree } : {}),
      depth: b.path === "" ? 0 : b.path.split("/").length,
      readable: mayRead,
      general_inbox: b.path === general,
      maintainers: b.maintainers ?? [],
      confirmers: b.confirmers ?? [],
      confirmers_declared: declaredConfirmers.has(b.bundle_id),
      four_eyes: b.four_eyes ?? false,
      scope: b.scope ?? "shared",
      may_change: person
        ? mayReadBundle(b.bundle_id) &&
          bundles.personHasRole(b.path, "maintainer", person)
        : true,
      may_confirm: person
        ? mayReadBundle(b.bundle_id) &&
          bundles.personHasRole(b.path, "confirmer", person)
        : false,
      my_area: mine !== null && b.readers.length === 1 && b.readers[0] === mine,
    };
  });

  // Shape problems are only reported here so that a broken repository still
  // opens and can be repaired. The write path refuses them (commit gate and
  // createBundleOp).
  const rootWarning = repoRootBundleWarning([...bundles.bundlePaths()]);
  const findings: TreeFinding[] = [
    ...(rootWarning
      ? [
          {
            reason: "tree_root_manifest" as const,
            params: { manifest: MANIFEST_FILENAME, dir: BUNDLES_DIR },
            message: rootWarning,
          },
        ]
      : []),
    ...bundleTreeFindings([...bundles.bundlePaths()], notes),
  ].filter((f) => findingVisible(f));
  /**
   * A finding names paths: none may lie in a bundle the asker may not read,
   * except that an admin may see a bundle's own path.
   */
  function findingVisible(f: TreeFinding): boolean {
    for (const v of Object.values(f.params ?? {})) {
      if (typeof v !== "string") continue;
      for (const path of v.split("\n")) {
        if (path === "" || !hidden(path)) continue;
        if (admin && listedPaths.has(path)) continue;
        return false;
      }
    }
    return true;
  }
  /**
   * A plain folder is shown only outside every unreadable bundle, and —
   * outside all bundles — only when it leads to a listed bundle or holds a
   * note outside all bundles: an empty container on the way to a hidden
   * bundle would name it.
   */
  const folderShown = (d: string): boolean => {
    if (bundles.bundlePaths().has(d)) return false;
    if (hidden(d)) return false;
    const owner = bundles.bundleOf(`${d}/_`);
    if (owner) return true;
    return (
      [...listedPaths].some((p) => isWithinPath(d, p)) ||
      notes.some((n) => isWithinPath(d, n) && !bundles.bundleOf(n))
    );
  };
  return {
    bundles: nodes,
    plain_folders: [...folders].filter(folderShown).sort(),
    // Group names say what exists (a group per project): an admin needs
    // all of them to set roles; anyone else gets those named by the
    // bundles listed.
    groups: admin
      ? bundles.roles.names()
      : bundles.roles
          .names()
          .filter((g) =>
            nodes.some(
              (n) =>
                n.readers.includes(g) ||
                n.maintainers.includes(g) ||
                n.confirmers.includes(g),
            ),
          ),
    warnings: findings.map((f) => f.message),
    findings,
    admin,
    signed_in: person !== undefined,
  };
}

export interface CreateBundleResult {
  path: string;
  bundle_id: string;
  readers: string[];
  commit: string;
  index_file: string;
  /** Reader circles that are tool-deep only; see repoScopeWarnings. */
  warnings: string[];
  /** Put into «excluded» of the policy of edge suggestions, in the same commit (ADR 0087). */
  edge_suggestions_excluded?: true;
}

/**
 * Turns a folder into a bundle: manifest, fresh id, generated index.
 *
 * Human-only: the bundle is the permission boundary, so creating one decides
 * who may read its content.
 */
export async function createBundleOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: {
    path: string;
    readers?: string[];
    maintainers?: string[];
    confirmers?: string[];
    /** Where its rules hold (ADR 0036); left out: the default, `shared`. */
    scope?: RuleScope;
    /**
     * False: the new bundle goes into «excluded» of the policy of edge
     * suggestions, in the same commit (ADR 0087). Left out: it takes part,
     * like any bundle not in the list.
     */
    edge_suggestions?: boolean;
    /**
     * Only from `createMyAreaOp`, never a tool input: the asker's own person
     * entry, admitted in readers and roles (ADR 0078).
     */
    own?: string;
  },
): Promise<CreateBundleResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `creating a bundle decides who may read what lands in it, which is a ` +
        `governance decision and belongs to a human. An agent may propose one.`,
      { reason: "bundle_create_human_only" },
    );
  }
  const ns = normalizeBundlePath(args.path);
  if (ns === "") {
    throw new WriteRuleError(
      `the bundle root is created by migration, not by this tool`,
      { reason: "bundle_root_migration" },
    );
  }
  const existing = await loadBundleMap(fs);
  if (existing.byPath(ns)) {
    throw new WriteRuleError(`"${ns}" is already a bundle`, {
      reason: "bundle_exists",
      params: { path: ns },
    });
  }
  // The folder may exist (it becomes a bundle) or come into being here;
  // its new parts must follow the rule for new names (ADR 0063).
  await assertNewFolderNames(fs, ns);

  // Bundles do not nest: an inner bundle's index.md would become a plain
  // subdirectory index of the outer one (OKF §8 forbids frontmatter there),
  // and file ownership would become ambiguous. The candidate is checked
  // first, then the existing tree as a whole so a broken repository is not
  // extended.
  const conflicts = existing.nestingConflicts(ns);
  if (conflicts.length > 0) {
    // biome-ignore lint/style/noNonNullAssertion: inside conflicts.length > 0.
    const otherPath = conflicts[0]!.path;
    const other = otherPath || "(repo root)";
    // Nothing can sit beside a root bundle, so that case needs a different
    // remedy: move the root manifest into a folder of its own.
    const wayOut =
      otherPath === ""
        ? `The repository root cannot hold a bundle: move its manifest into a ` +
          `folder of its own with \`git mv\`, then run \`create_bundle\` to name ` +
          `it. (See the README, "Taking an existing tree into use".)`
        : `Put it beside "${other}" instead; its notes can still point at ` +
          `that bundle's material.`;
    throw new WriteRuleError(
      `"${ns}" would nest with the bundle at "${other}", and bundles do not ` +
        `nest: a directory is either a bundle or a container of bundles. ` +
        wayOut,
      otherPath === ""
        ? { reason: "bundle_under_root", params: { path: ns } }
        : {
            reason: "bundle_would_nest",
            params: { path: ns, other: otherPath },
          },
    );
  }

  // Currently unreachable, because a root manifest already conflicts with
  // every candidate above. Kept as a second guard in case nestingConflicts
  // changes (docs/arbeitsweise.md#tfx-277dd97:
  // dead guards are kept and tested).
  const rootBundle = repoRootBundleWarning([...existing.bundlePaths()]);
  if (rootBundle) {
    throw new WriteRuleError(
      `${rootBundle} Move the root manifest into a folder of its own with ` +
        `\`git mv\`, then run \`create_bundle\` to name it. ` +
        `(See the README, "Taking an existing tree into use".)`,
      {
        reason: "root_manifest_blocks",
        params: { manifest: MANIFEST_FILENAME, dir: BUNDLES_DIR },
      },
    );
  }
  assertBundleTreeSound([...existing.bundlePaths()]);

  const readers = args.readers?.length ? args.readers : [EVERYONE];
  assertReadersDeclared(ns, readers, existing.roles, args.own);
  // Roles (ADR 0014): a new bundle needs someone who may change it, or it
  // would be locked from the start.
  assertRolesSound(
    ns,
    readers,
    args.maintainers ?? [],
    args.confirmers,
    existing.roles,
    args.own,
  );
  // The operator is not copied into the manifest; it lives once in
  // schema/repo.md so the copies cannot drift apart.
  const created = newBundleFiles(ns, existing, readers, {
    maintainers: args.maintainers ?? [],
    ...(args.confirmers ? { confirmers: args.confirmers } : {}),
    ...(args.scope ? { scope: args.scope } : {}),
  });
  // Read before anything is written: a policy that cannot be read refuses
  // the bundle (policyExcluding), and no manifest is left behind.
  const policyText =
    args.edge_suggestions === false
      ? await policyExcluding(fs, { bundle_id: created.bundle.bundle_id, path: ns })
      : null;
  await fs.writeFile(created.manifestPath, created.manifestText);
  // ADR 0087: written with the bundle, in its commit. There is no moment
  // in which the new bundle takes part; a second call afterwards could
  // fail and leave it taking part.
  if (policyText !== null) await fs.writeFile(EDGE_SUGGESTIONS_PATH, policyText);

  // The new bundle must be in the map before generating its index, otherwise
  // its notes would be attributed to the parent.
  const withNew = new BundleMap(
    [...existing.all(), created.bundle],
    existing.roles,
  );
  // Bundles are flat, so no enclosing index changes.
  const generated = await regenerateBundleIndexes(fs, withNew, [ns], { git });
  for (const g of generated) await fs.writeFile(g.path, g.text);
  const registers = await regenerateReferrerRegisters(fs, withNew, [ns], { git });
  for (const r of registers) await fs.writeFile(r.path, r.text);

  const commit = await git.commit(
    [
      created.manifestPath,
      ...generated.map((g) => g.path),
      ...registers.map((r) => r.path),
      ...(policyText !== null ? [EDGE_SUGGESTIONS_PATH] : []),
    ],
    `taflux: create_bundle ${ns} (${created.bundle.bundle_id})`,
    author,
  );

  return {
    path: ns,
    bundle_id: created.bundle.bundle_id,
    readers: withNew.readersOf(ns),
    commit,
    index_file: bundleIndexPathFor(ns),
    ...(policyText !== null ? { edge_suggestions_excluded: true } : {}),
    // Readers are enforced by taflux, not by git; warn now if a clone of the
    // repository would expose this bundle more widely.
    warnings: repoScopeWarnings(withNew.all(), withNew.roles).filter((w) =>
      w.startsWith(`"${ns}"`),
    ),
  };
}

/** The folder that holds every person's «Mein Bereich» (ADR 0078). */
export const AREAS_DIR = "bereiche";

/** What `create_my_area` made. */
export interface MyAreaResult {
  path: string;
  bundle_id: string;
  commit: string;
}

/**
 * The folder name of a person's area: her id from the identity provider,
 * brought to the rule for new names (ADR 0063: a-z, 0-9, - and _, starting
 * and ending with a letter or digit, at most 60). Two ids that differ only
 * where the rule cuts would come to one folder; the second is then refused
 * (`area_folder_taken`), never let into the first.
 */
export function areaFolderOf(personId: string): string {
  return personId
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 60)
    .replace(/[-_]+$/g, "");
}

/** The area of this person, if she has one: the bundle only she reads. */
export function areaOf(map: BundleMap, person: Pick<Person, "id">) {
  const entry = personEntry(person);
  return map
    .all()
    .find((b) => b.readers.length === 1 && b.readers[0] === entry);
}

/**
 * «Mein Bereich» (ADR 0078): a bundle whose readers, maintainers and
 * confirmers are only the asker, `person:<id>`, in `bereiche/<id>/`, its
 * rules holding only there (`scope: local`). Made only when she asks, and
 * only once: a second call is refused (`area_exists`). An agent acting for
 * her reads it through the reader circle but does not make it.
 */
export async function createMyAreaOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  person: Person | undefined,
): Promise<MyAreaResult> {
  if (actor !== "human" || !person) {
    throw new WriteRuleError(
      `«My area» is made by a signed-in person for herself, not by an agent`,
      { reason: "area_needs_person" },
    );
  }
  const map = await loadBundleMap(fs);
  const had = areaOf(map, person);
  if (had) {
    throw new WriteRuleError(`you already have an area: "${had.path}"`, {
      reason: "area_exists",
      params: { path: had.path },
    });
  }
  const folder = areaFolderOf(person.id);
  const path = `${AREAS_DIR}/${folder || "-"}`;
  if (!folder || map.byPath(path)) {
    throw new WriteRuleError(
      `"${path}" cannot be your area: the name is taken or empty`,
      { reason: "area_folder_taken", params: { path } },
    );
  }
  const entry = personEntry(person);
  const made = await createBundleOp(fs, git, author, actor, {
    path,
    readers: [entry],
    maintainers: [entry],
    confirmers: [entry],
    scope: "local",
    own: entry,
  });
  return { path: made.path, bundle_id: made.bundle_id, commit: made.commit };
}

/** One area in the admins' list (ADR 0078). */
export interface UnusedArea {
  path: string;
  bundle_id: string;
  /** The id at the IdP of the area's only reader. */
  person_id: string;
  /** Her last sign-in; null when the sign-in database does not know her. */
  last_sign_in: string | null;
  /** Whole days since then; null with `last_sign_in`. */
  days: number | null;
}

export interface UnusedAreasResult {
  /** `area_unused_days` from schema/repo.md, or the default. */
  threshold_days: number;
  /** Whether sign-ins are known here at all (only with an IdP). */
  known: boolean;
  /** Areas over the threshold, longest unused first. */
  areas: UnusedArea[];
  /** How many areas there are in all. */
  total: number;
}

/**
 * The areas whose only reader has not signed in for `area_unused_days`
 * (ADR 0078). Only shown: the operator decides what happens, nothing here
 * deletes or moves. Without an IdP (dev sign-in, a single person) sign-ins
 * are not recorded: `known` is false and every area is listed, with
 * `last_sign_in` null, so the list never claims something is in use.
 */
export async function listUnusedAreasOp(
  fs: FileSystemPort,
  lastSignIns: (() => Promise<ReadonlyMap<string, Date>>) | undefined,
  now: Date = new Date(),
): Promise<UnusedAreasResult> {
  const map = await loadBundleMap(fs);
  const threshold =
    parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH)).area_unused_days ??
    AREA_UNUSED_DAYS_DEFAULT;
  const seen = lastSignIns ? await lastSignIns() : undefined;
  const areas = map
    .all()
    // biome-ignore lint/style/noNonNullAssertion: the length is checked to be 1 just before.
    .filter((b) => b.readers.length === 1 && isPersonEntry(b.readers[0]!));
  const out: UnusedArea[] = [];
  for (const b of areas) {
    // biome-ignore lint/style/noNonNullAssertion: areas keeps only bundles with exactly one reader.
    const personId = b.readers[0]!.slice(PERSON_PREFIX.length);
    const at = seen?.get(personId);
    const days = at
      ? Math.floor((now.getTime() - at.getTime()) / 86_400_000)
      : null;
    if (days !== null && days < threshold) continue;
    out.push({
      path: b.path,
      bundle_id: b.bundle_id,
      person_id: personId,
      last_sign_in: at ? at.toISOString() : null,
      days,
    });
  }
  out.sort(
    (a, b) =>
      (b.days ?? Number.MAX_SAFE_INTEGER) - (a.days ?? Number.MAX_SAFE_INTEGER) ||
      a.path.localeCompare(b.path),
  );
  return {
    threshold_days: threshold,
    known: seen !== undefined,
    areas: out,
    total: areas.length,
  };
}

/** What a `rebuild_derived` run changed. */
export interface RebuildDerivedResult {
  /** Derived files that differed and were rewritten. Empty on a clean tree. */
  rewritten: string[];
  bundlePaths: number;
  /** Commit hash, or null when nothing differed (a typed no-op). */
  commit: string | null;
}

/**
 * Regenerates every bundle's committed derived files (the OKF `index.md` entry
 * points and the referrer registers) and commits only what differs.
 *
 * Needed after manual changes such as `git mv` of a note, which leave both
 * affected bundles with stale derived files. Unlike `rebuild_index`, this
 * does not touch the runtime search index.
 *
 * Human-only, since it writes into every bundle's published surface.
 * Unchanged files are skipped, so a clean tree yields no commit.
 */
export async function rebuildDerivedOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
): Promise<RebuildDerivedResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `rebuilding a bundle's published index and referrer register writes ` +
        `into every bundle's public surface, which is a governance action ` +
        `and belongs to a human. An agent may propose it.`,
      { reason: "rebuild_derived_human_only" },
    );
  }
  const bundles = await loadBundleMap(fs);
  if (bundles.size === 0) {
    return { rewritten: [], bundlePaths: 0, commit: null };
  }
  const allPaths = bundles.all().map((b) => b.path);
  // Both generators skip files that are already up to date.
  const writes = [
    // From the files on disk, not the last commit: a repair after a change
    // past taflux (docs/adr/0042-abgeleitete-dateien-aus-auszuegen.md).
    // Each content is parsed once per process (the summary store).
    ...(await regenerateBundleIndexes(fs, bundles, allPaths)),
    ...(await regenerateReferrerRegisters(fs, bundles, allPaths)),
  ];
  if (writes.length === 0) {
    return { rewritten: [], bundlePaths: bundles.size, commit: null };
  }
  for (const w of writes) await fs.writeFile(w.path, w.text);
  const commit = await git.commit(
    writes.map((w) => w.path),
    `taflux: rebuild_derived (${writes.length} file(s) across ${bundles.size} bundle(s))`,
    author,
  );
  return {
    rewritten: writes.map((w) => w.path).sort(),
    bundlePaths: bundles.size,
    commit,
  };
}

/**
 * Checks the roles of a bundle before they are written (ADR 0014):
 *  - at least one maintainer group, or nobody could ever change the bundle;
 *  - every group declared in schema/roles.md (a typo must lock out, never
 *    let in; as for readers);
 *  - every maintainer and confirmer group may read the bundle, since the
 *    reader circle is checked first and a role without reading does
 *    nothing. `everyone` among the readers covers every group.
 */
export function assertRolesSound(
  bundle: string,
  readers: readonly string[],
  maintainers: readonly string[],
  confirmers: readonly string[] | undefined,
  roles: RoleRegistry,
  /** See `assertReadersDeclared`: the asker's own person entry (ADR 0078). */
  own?: string,
): void {
  const path = normalizeBundlePath(bundle);
  if (maintainers.length === 0) {
    throw new WriteRuleError(
      `"${path}" needs at least one maintainer group: without one nobody ` +
        `could ever change it again, not even to set its roles' content.`,
      { reason: "roles_no_maintainer", params: { path } },
    );
  }
  const everyone = readers.includes(EVERYONE);
  for (const [role, groups] of [
    ["maintainer", maintainers],
    ["confirmer", confirmers ?? []],
  ] as const) {
    for (const g of groups) {
      if (g !== EVERYONE && !roles.has(g) && g !== own) {
        throw new WriteRuleError(
          `${role}s: the group "${g}" is not declared, and an undeclared ` +
            `group contains nobody. Declare it first.`,
          { reason: "group_undeclared", params: { group: String(g) } },
        );
      }
      if (!everyone && !readers.includes(g)) {
        throw new WriteRuleError(
          `"${g}" is to be ${role} of "${path}" but may not read it. The ` +
            `reader circle is checked first, so the role would do nothing. ` +
            `Add "${g}" to the readers too.`,
          {
            reason: `role_not_reader_${role}`,
            params: { group: String(g), path },
          },
        );
      }
    }
  }
}

export interface SetBundleRolesResult {
  path: string;
  readers: string[];
  maintainers: string[];
  /** As written; absent means «the same as maintainers». */
  confirmers?: string[];
  four_eyes: boolean;
  /** Where the bundle's rules hold (ADR 0036). */
  scope: RuleScope;
  commit: string | null;
}

/**
 * `set_bundle_roles` (ADR 0014): who may read, change and confirm in a
 * bundle, and the four-eyes setting (stored, no effect yet). Only admins
 * reach it (roles.ts); an admin need not read the bundle to set its roles,
 * since this reads no knowledge.
 *
 * An input left out keeps its value; `confirmers: []` removes the list, so
 * the maintainers confirm again (the usual case). Changing the readers
 * re-checks the inclusions in both directions, as creating a bundle does.
 */
export async function setBundleRolesOp(
  fs: FileSystemPort,
  git: GitPort,
  author: GitAuthor,
  actor: Actor,
  args: {
    bundle: string;
    readers?: string[];
    maintainers?: string[];
    confirmers?: string[];
    four_eyes?: boolean;
    /**
     * Where the bundle's rules hold (ADR 0036): `local` only here, `shared`
     * beyond it. Left out: kept. Decides whether a contradiction with
     * another bundle's rule blocks a confirmation.
     */
    scope?: RuleScope;
  },
): Promise<SetBundleRolesResult> {
  if (actor !== "human") {
    throw new WriteRuleError(
      `who may read, change and confirm in a bundle is a governance decision ` +
        `and belongs to a human`,
      { reason: "bundle_create_human_only" },
    );
  }
  const map = await loadBundleMap(fs);
  const path = normalizeBundlePath(args.bundle);
  const info = map.byPath(path);
  if (!info) {
    throw new WriteRuleError(`"${path}" is not a bundle`, {
      reason: "target_unknown",
      params: { target: path },
    });
  }
  const manifestPath = manifestPathFor(path);
  const previous = await fs.readFile(manifestPath);
  const current = parseManifest(previous);
  if (!current) {
    throw new WriteRuleError(`"${path}" has no readable manifest`, {
      reason: "target_unknown",
      params: { target: path },
    });
  }
  const readers = args.readers ?? current.readers;
  const maintainers = args.maintainers ?? current.maintainers ?? [];
  const confirmers =
    args.confirmers === undefined
      ? current.confirmers
      : args.confirmers.length === 0
        ? undefined
        : args.confirmers;
  const four_eyes = args.four_eyes ?? current.four_eyes ?? false;
  const scope = args.scope ?? current.scope ?? "shared";

  assertReadersDeclared(path, readers, map.roles);
  assertRolesSound(path, readers, maintainers, confirmers, map.roles);
  // Narrowing the reader circle is always allowed (ADR 0017): an edge into
  // this bundle is then hidden from whoever lost sight, who sees only that
  // it is there.

  const manifest = {
    ...current,
    readers,
    maintainers,
    four_eyes,
  };
  // Written only once it says something: `shared` is the value of a
  // manifest without the key, so a manifest that never had it keeps none.
  if (args.scope !== undefined || current.scope !== undefined) manifest.scope = scope;
  if (confirmers) manifest.confirmers = confirmers;
  else delete manifest.confirmers;
  const text = serializeManifest(manifest, previous);
  if (text === previous) {
    return {
      path,
      readers,
      maintainers,
      ...(confirmers ? { confirmers } : {}),
      four_eyes,
      scope,
      commit: null,
    };
  }
  await fs.writeFile(manifestPath, text);
  const commit = await git.commit(
    [manifestPath],
    `taflux: set_bundle_roles ${path}`,
    author,
  );
  return {
    path,
    readers,
    maintainers,
    ...(confirmers ? { confirmers } : {}),
    four_eyes,
    scope,
    commit,
  };
}
