import { Document, parseDocument as parseYamlDoc } from "yaml";
import { WriteRuleError } from "./ports.js";
import { type ReadableBundles, sealReadableBundles } from "./readable-bundles.js";
import type { TreeFinding } from "./reasons.js";
import { randomSalt } from "./runtime.js";
import type { RuleScope } from "./types.js";

/**
 * Bundles and the manifest (`.taflux.yaml`) that makes a folder one.
 *
 * **Bundles do not nest**: a directory is either a bundle or a container of
 * bundles (as in OKF §3). So every bundle is conformant on its own, and moving
 * one into its own repository is a `git mv`.
 *
 * Bundles stand side by side; nothing relates one bundle to another
 * (ADR 0017). Every rule such a relation could carry is better carried
 * elsewhere: the search
 * reaches every readable bundle (ADR 0009), precedence is decided per pair of
 * sections by an edge (docs/entwurf/vorrang.md), and an edge may cross into any
 * bundle; whoever may not read one end does not see the edge, only that it
 * is there (ADR 0017). A manifest that still carries `includes` loads; the
 * key is ignored and left as written.
 *
 * Limits: `readers` is enforced by taflux (retrieval, references, search), but
 * anyone who can clone the repository reads every bundle in it, history
 * included; only a separate repository is a hard boundary.
 */

/** The file whose presence makes a folder a bundle. */
export const MANIFEST_FILENAME = ".taflux.yaml";

/** The generated entry point every bundle carries. */
export const BUNDLE_INDEX_FILENAME = "index.md";

/**
 * The OKF version a bundle root declares (ADR 0096; the text is pinned in
 * docs/okf/okf-v0.3.md).
 */
export const OKF_VERSION = "0.3";

/**
 * The name of an inbox. Every bundle has one
 * (ADR 0013), a folder `<bundle>/inbox/`: a new note waits there,
 * read by that bundle's readers, until a human files it. The bundle of this
 * name is the general inbox, with narrow reader groups: only imports and
 * quarantined notes without a target land there. All inboxes are indexed.
 */
export const INBOX_BUNDLE = "inbox";

export interface BundleManifest {
  /** Stable, opaque, survives every move. Never derived from the path. */
  bundle_id: string;
  /**
   * The groups that may read this bundle. Required and non-empty, so the
   * manifest is understandable on its own; `everyone` is a valid answer.
   */
  readers: string[];
  /**
   * The groups that may write, change, delete, restructure and file here
   * (ADR 0014). Missing: nobody (fail-closed).
   */
  maintainers?: string[];
  /**
   * The groups that may confirm here, i.e. take responsibility (ADR 0014).
   * Missing: the same as `maintainers` (the usual case).
   */
  confirmers?: string[];
  /**
   * Four-eyes rule for confirming (ADR 0019): who changed a section last
   * may not confirm it.
   */
  four_eyes?: boolean;
  /**
   * Where the rules of this bundle hold (ADR 0036): `local` only here,
   * `shared` beyond it. Missing: `shared`. For every section in it
   * (ADR 0049).
   */
  scope?: RuleScope;
}

/** A bundle as it exists on disk: its path, its id and its roles. */
export interface BundleInfo {
  /** Repo-relative POSIX directory; "" for the repository root. */
  path: string;
  bundle_id: string;
  /** Declared reader groups. Never empty; see BundleManifest.readers. */
  readers: string[];
  /** Groups that may change knowledge here; [] when none (ADR 0014). */
  maintainers?: string[];
  /** Groups that may confirm here, resolved: `maintainers` when unset. */
  confirmers?: string[];
  /** Four-eyes rule declared (ADR 0019). */
  four_eyes?: boolean;
  /** Where its rules hold, resolved: `shared` when unset (ADR 0036). */
  scope?: RuleScope;
}

/** The roles in a bundle beside reading (ADR 0014). */
export type BundleRole = "maintainer" | "confirmer";

/**
 * Whether a person holds a role given by these groups: one of her groups is
 * among them, or they name `everyone`. The same rule as for reading
 * (`personMayRead`).
 */
export function personHasGroupIn(groups: readonly string[], person: Person): boolean {
  return groups.some((g) => namesPerson(g, person));
}

/** The implicit group containing every principal. */
export const EVERYONE = "everyone";

/**
 * How a single person stands in `readers` and in the roles of a bundle
 * (ADR 0078, «Mein Bereich»): `person:` and the identity provider's
 * immutable id, not the e-mail address (it can change, and a new person with
 * the same address would read the area). No group may have such a name:
 * a group of the IdP or of `schema/roles.md` called `person:…` counts for
 * nobody, so it cannot stand in for a person.
 */
export const PERSON_PREFIX = "person:";

/** Whether an entry of `readers` or of a role names one person. */
export function isPersonEntry(entry: string): boolean {
  return entry.startsWith(PERSON_PREFIX);
}

/** The entry that names this person in `readers` and the roles. */
export function personEntry(person: Pick<Person, "id">): string {
  return `${PERSON_PREFIX}${person.id}`;
}

/**
 * Whether an entry of `readers` or of a role takes in this person:
 * `everyone`, one of her groups, or her own person entry (ADR 0078). A group
 * of hers that looks like a person entry counts for nothing.
 */
function namesPerson(entry: string, person: Person): boolean {
  if (entry === EVERYONE) return true;
  if (isPersonEntry(entry)) return entry === personEntry(person);
  return person.groups.includes(entry);
}

/**
 * The principals that exist so far: the server-set actors (`agent` for the MCP
 * process, `human` for the editor backend). Real users arrive with an identity
 * provider; that will only change the membership table, not the rules.
 */
export const KNOWN_PRINCIPALS = ["agent", "human"] as const;
export type Principal = (typeof KNOWN_PRINCIPALS)[number] | (string & {});

/**
 * A signed-in person and the groups she belongs to (ADR 0011). Without
 * sign-in there is no Person: the server-set actor asks, and its groups come
 * from `schema/roles.md` (`personForActor`).
 *
 * The groups come from the identity provider's token (or the dev login), not
 * from `schema/roles.md`: taflux does not know who else is in a group, only
 * which groups this person names.
 */
export interface Person {
  /** Stable id from the identity provider (`sub`), e.g. `andrea.keller`. */
  readonly id: string;
  /** Display name, for the editor and the audit log. */
  readonly name: string;
  /** taflux group names, already translated from the IdP's names. */
  readonly groups: readonly string[];
  /** E-mail address, when the sign-in knows one; for the git author. */
  readonly email?: string;
  /**
   * The app the person works through in this request, as the IdP names it
   * (`azp` or `client_id` of a verified agent token). Only from a verified
   * token; for the git trailer `Taflux-Client`, never for a permission.
   */
  readonly app?: string;
}

/**
 * Without sign-in: the actor as a Person, with the groups `schema/roles.md`
 * lists it in (`everyone` included). The reader groups then give exactly
 * what it gave by membership before persons existed: a group reads a
 * bundle for the actor iff the actor is among the group's members.
 */
export function personForActor(actor: Principal, roles: RoleRegistry): Person {
  return {
    id: actor,
    name: actor,
    groups: roles.names().filter((g) => roles.membersOf(g).has(actor)),
  };
}

/**
 * Whether a person may read a bundle with these readers: one of her groups
 * is among them, they name `everyone`, or they name her (`person:<id>`,
 * ADR 0078). With sign-in, `everyone` means every signed-in person
 * (ADR 0011), so it counts without being among her groups.
 */
export function personMayRead(readers: readonly string[], person: Person): boolean {
  return readers.some((g) => namesPerson(g, person));
}

/**
 * Group membership. `everyone` always contains every known principal; any
 * other group must be declared, and an undeclared group is empty (a typo must
 * lock people out, not let them in).
 */
export class RoleRegistry {
  private readonly groups = new Map<string, Set<string>>();

  constructor(
    groups: Readonly<Record<string, readonly string[]>> = {},
    principals: readonly string[] = KNOWN_PRINCIPALS,
  ) {
    this.groups.set(EVERYONE, new Set(principals));
    for (const [name, members] of Object.entries(groups)) {
      // `everyone` cannot be redefined, and no group may look like a person
      // (ADR 0078): undeclared, it contains nobody.
      if (name === EVERYONE || isPersonEntry(name)) continue;
      this.groups.set(name, new Set(members));
    }
  }

  /** Whether the group is declared. */
  has(group: string): boolean {
    return this.groups.has(group);
  }

  names(): string[] {
    return [...this.groups.keys()].sort();
  }

  membersOf(group: string): Set<string> {
    return new Set(this.groups.get(group) ?? []);
  }

  /** The principals covered by a set of groups. */
  expand(groups: readonly string[]): Set<string> {
    const out = new Set<string>();
    for (const g of groups) for (const m of this.membersOf(g)) out.add(m);
    return out;
  }

  /**
   * Whether every reader of `narrow` is also a reader of `wide`.
   *
   * Group by group: a group of `narrow` is covered when `wide` names it too,
   * when `wide` names `everyone`, or when its members are all members of
   * `wide`'s groups.
   *
   * A group without members is covered **only by name**. With sign-in
   * (ADR 0011) groups are declared without members — the identity provider
   * knows them, taflux does not — and comparing members alone would let
   * every check built on this (references between bundles, filing,
   * superseding) through. Fail-closed: what taflux cannot compare, only the
   * same name covers. An undeclared group (a typo) has no members either and
   * is refused as well.
   */
  covers(wide: readonly string[], narrow: readonly string[]): boolean {
    if (wide.includes(EVERYONE)) return true;
    const wideMembers = this.expand(wide);
    return narrow.every((group) => {
      if (wide.includes(group)) return true;
      const members = this.membersOf(group);
      if (members.size === 0) return false;
      for (const m of members) if (!wideMembers.has(m)) return false;
      return true;
    });
  }

  /** The groups of `narrow` that `wide` does not cover (see `covers`). */
  uncovered(wide: readonly string[], narrow: readonly string[]): string[] {
    return narrow.filter((g) => !this.covers(wide, [g]));
  }

  mayRead(groups: readonly string[], principal: string): boolean {
    return this.expand(groups).has(principal);
  }
}

const BUNDLE_ID_RE = /^bnd_[0-9a-f]{6}(?:[0-9a-f]{2})*$/;

/** True if `s` is a syntactically valid bundle id. */
export function isBundleId(s: string): boolean {
  return BUNDLE_ID_RE.test(s);
}

/** A fresh, opaque bundle id; it must not encode the path, which can change. */
export function newBundleId(taken: ReadonlySet<string> = new Set()): string {
  for (;;) {
    const candidate = `bnd_${randomSalt(3).toString("hex")}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Normalises a directory path: POSIX, no leading or trailing slash, "" = root. */
export function normalizeBundlePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\.?\/+/, "")
    .replace(/\/+$/, "");
}

/** The directory a bundle-relative file sits in ("" for a file at the root). */
export function dirOf(file: string): string {
  const norm = normalizeBundlePath(file);
  const slash = norm.lastIndexOf("/");
  return slash < 0 ? "" : norm.slice(0, slash);
}

/** The manifest path for a bundle directory. */
export function manifestPathFor(bundle: string): string {
  const ns = normalizeBundlePath(bundle);
  return ns === "" ? MANIFEST_FILENAME : `${ns}/${MANIFEST_FILENAME}`;
}

/** The generated index path for a bundle directory. */
export function bundleIndexPathFor(bundle: string): string {
  const ns = normalizeBundlePath(bundle);
  return ns === "" ? BUNDLE_INDEX_FILENAME : `${ns}/${BUNDLE_INDEX_FILENAME}`;
}

/** True when `ancestor` is `path` itself or one of its ancestors. */
export function isWithinPath(ancestor: string, path: string): boolean {
  const a = normalizeBundlePath(ancestor);
  const p = normalizeBundlePath(path);
  if (a === "") return true;
  return p === a || p.startsWith(`${a}/`);
}

/** Every enclosing directory of `file`, nearest first, ending at the root "". */
export function enclosingDirs(file: string): string[] {
  const out: string[] = [];
  let dir = dirOf(file);
  for (;;) {
    out.push(dir);
    if (dir === "") break;
    dir = dirOf(dir);
  }
  return out;
}

/**
 * The bundle a file belongs to: the nearest enclosing folder with a manifest.
 * Null if there is none.
 */
export function bundlePathOf(file: string, bundlePaths: ReadonlySet<string> | readonly string[]): string | null {
  const set =
    bundlePaths instanceof Set
      ? bundlePaths
      : new Set([...(bundlePaths as readonly string[])].map(normalizeBundlePath));
  for (const dir of enclosingDirs(file)) {
    if (set.has(dir)) return dir;
  }
  return null;
}

export function parseManifest(text: string | null | undefined): BundleManifest | null {
  if (!text || text.trim() === "") return null;
  const parsed = parseYamlDoc(text).toJS() as unknown;
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  const id = obj.bundle_id;
  if (typeof id !== "string" || !isBundleId(id)) {
    throw new WriteRuleError(`a bundle manifest must carry a valid \`bundle_id\` (got ${JSON.stringify(id)})`, {
      reason: "manifest_bundle_id",
      params: { got: JSON.stringify(id) },
    });
  }
  // `includes` is not read: a manifest that has it still loads, and the key
  // has no effect (ADR 0017). Refusing it would break existing trees;
  // reading it would bring back a rule that does not exist.
  const rawReaders = obj.readers;
  const readers = Array.isArray(rawReaders)
    ? rawReaders.filter((v): v is string => typeof v === "string" && v.trim() !== "")
    : [];
  if (readers.length === 0) {
    throw new WriteRuleError(
      `a bundle manifest must carry a non-empty \`readers\` list. There is no ` +
        `inheritance to fall back on, and a manifest that states its own ` +
        `reader groups can be read correctly by somebody holding only that file. ` +
        `\`readers: [${EVERYONE}]\` is a fine answer, but it has to be given.`,
      { reason: "manifest_readers_missing" },
    );
  }
  const out: BundleManifest = { bundle_id: id, readers };
  // Roles (ADR 0014). Kept as written; a group in a role that may not read
  // the bundle has no effect (reading is checked first) and is a finding of
  // set_bundle_roles, not a reason to refuse the whole tree here.
  const groupList = (v: unknown): string[] | undefined =>
    Array.isArray(v) ? v.filter((g): g is string => typeof g === "string" && g.trim() !== "") : undefined;
  const maintainers = groupList(obj.maintainers);
  if (maintainers) out.maintainers = maintainers;
  const confirmers = groupList(obj.confirmers);
  if (confirmers) out.confirmers = confirmers;
  if (typeof obj.four_eyes === "boolean") out.four_eyes = obj.four_eyes;
  // Anything but the two words is refused, not read as `shared`: the value
  // decides whether a contradiction blocks a confirmation (ADR 0036), and
  // a typo must not change that unseen.
  if (obj.scope !== undefined) {
    if (obj.scope !== "local" && obj.scope !== "shared") {
      throw new WriteRuleError(
        `a bundle manifest's \`scope\` is \`local\` or \`shared\`, not ${JSON.stringify(obj.scope)}`,
        { reason: "manifest_scope_invalid", params: { value: String(obj.scope) } },
      );
    }
    out.scope = obj.scope;
  }
  return out;
}

/** Serialises a manifest, keeping comments and key order of `previousText`. */
export function serializeManifest(manifest: BundleManifest, previousText?: string | null): string {
  if (previousText && previousText.trim() !== "") {
    const doc = parseYamlDoc(previousText);
    doc.set("bundle_id", manifest.bundle_id);
    // A retired `includes` key is left as written (ADR 0017): taflux
    // neither reads nor removes it, so a rewrite of the roles changes
    // nothing else in the file.
    doc.set("readers", manifest.readers);
    for (const key of ["maintainers", "confirmers", "four_eyes", "scope"] as const) {
      const v = manifest[key];
      if (v === undefined) {
        if (doc.has(key)) doc.delete(key);
      } else {
        doc.set(key, v);
      }
    }
    return String(doc);
  }
  const plain: Record<string, unknown> = { bundle_id: manifest.bundle_id };
  plain.readers = manifest.readers;
  if (manifest.maintainers) plain.maintainers = manifest.maintainers;
  if (manifest.confirmers) plain.confirmers = manifest.confirmers;
  if (manifest.four_eyes !== undefined) plain.four_eyes = manifest.four_eyes;
  if (manifest.scope !== undefined) plain.scope = manifest.scope;
  return String(new Document(plain));
}

/**
 * Checks OKF §7's actor convention: `human:<id>`, `process:<id>` or
 * `<producer>/<version>`. OKF derives the trust tier from the prefix (§5.3),
 * so a typo would produce a wrong trust tier downstream.
 */
export function assertActor(actor: string): void {
  if (/^(human|process):[^\s:]+$/.test(actor)) return;
  if (/^[^\s/]+\/[^\s/]+$/.test(actor)) return;
  throw new WriteRuleError(
    `"${actor}" is not an OKF actor (§7). Use \`human:<id>\` for a person, ` +
      `\`process:<id>\` for an automated process, or \`<producer>/<version>\` ` +
      `for a tool.`,
    { reason: "actor_invalid", params: { actor } },
  );
}

/**
 * A snapshot of the bundle tree, resolved once per operation so every check of
 * a write sees the same tree. Answers which bundle a file belongs to, its id,
 * and whether a reference may cross between bundles.
 */
export class BundleMap {
  private readonly byPathMap = new Map<string, BundleInfo>();
  private readonly byIdMap = new Map<string, BundleInfo>();
  private readonly paths: ReadonlySet<string>;
  readonly roles: RoleRegistry;

  constructor(bundles: readonly BundleInfo[], roles?: RoleRegistry) {
    this.roles = roles ?? new RoleRegistry();
    for (const b of bundles) {
      const info: BundleInfo = {
        path: normalizeBundlePath(b.path),
        bundle_id: b.bundle_id,
        readers: [...(b.readers ?? [])],
        maintainers: [...(b.maintainers ?? [])],
        // Unset: the same as maintainers (ADR 0014, the usual case).
        confirmers: [...(b.confirmers ?? b.maintainers ?? [])],
        four_eyes: b.four_eyes ?? false,
        scope: b.scope ?? "shared",
      };
      this.byPathMap.set(info.path, info);
      this.byIdMap.set(info.bundle_id, info);
    }
    this.paths = new Set(this.byPathMap.keys());
  }

  /** The declared reader groups; none for an unknown path (fail-closed). */
  readersOf(bundle: string): string[] {
    return [...(this.byPathMap.get(normalizeBundlePath(bundle))?.readers ?? [])];
  }

  /**
   * Whether a person holds a role in the bundle (ADR 0014). Reading is not
   * implied: the reader groups are checked on their own, before.
   */
  personHasRole(bundle: string, role: BundleRole, person: Person): boolean {
    const b = this.byPathMap.get(normalizeBundlePath(bundle));
    if (!b) return false;
    const groups = role === "maintainer" ? b.maintainers : b.confirmers;
    return personHasGroupIn(groups ?? [], person);
  }

  /** Whether the principal may read the bundle; unknown groups are empty. */
  mayRead(bundle: string, principal: string): boolean {
    return this.roles.mayRead(this.readersOf(bundle), principal);
  }

  /** The bundle paths this principal may read. */
  readableBundles(principal: string): string[] {
    return this.all()
      .filter((b) => this.mayRead(b.path, principal))
      .map((b) => b.path);
  }

  /** Every bundle, sorted by path (stable order for generated output). */
  all(): BundleInfo[] {
    return [...this.byPathMap.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  get size(): number {
    return this.byPathMap.size;
  }

  bundlePaths(): ReadonlySet<string> {
    return this.paths;
  }

  /** The nearest enclosing bundle of a file, or null when there is none. */
  bundlePathOf(file: string): string | null {
    return bundlePathOf(file, this.paths);
  }

  /** The bundle a file belongs to. */
  bundleOf(file: string): BundleInfo | undefined {
    const ns = this.bundlePathOf(file);
    return ns === null ? undefined : this.byPathMap.get(ns);
  }

  byId(bundleId: string): BundleInfo | undefined {
    return this.byIdMap.get(bundleId);
  }

  byPath(bundle: string): BundleInfo | undefined {
    return this.byPathMap.get(normalizeBundlePath(bundle));
  }

  /**
   * Bundles that would nest with `candidate` (containing or contained). Must be
   * empty before a bundle can be created there.
   */
  nestingConflicts(candidate: string): BundleInfo[] {
    const ns = normalizeBundlePath(candidate);
    return this.all().filter((b) => b.path !== ns && (isWithinPath(b.path, ns) || isWithinPath(ns, b.path)));
  }
}

/**
 * Checks that a bundle names at least one reader group and that every group
 * is declared (an undeclared group is empty).
 */
export function assertReadersDeclared(
  bundle: string,
  readers: readonly string[],
  roles: RoleRegistry,
  /**
   * The asker's own person entry, admitted for «Mein Bereich» (ADR 0078);
   * any other person entry is refused like an undeclared group.
   */
  own?: string,
): void {
  if (readers.length === 0) {
    throw new WriteRuleError(
      `readers: "${displayPath(normalizeBundlePath(bundle), "(bundle root)")}" must name at ` +
        `least one group. \`${EVERYONE}\` is a fine answer, but it has to be given.`,
      {
        reason: "readers_empty",
        params: { bundle: normalizeBundlePath(bundle) },
      },
    );
  }
  for (const g of readers) {
    if (!roles.has(g) && g !== own) {
      throw new WriteRuleError(
        `readers: the group "${g}" is not declared, and an undeclared group ` +
          `contains nobody. Declare it first — a typo must lock people out, ` +
          `never let them in.`,
        { reason: "group_undeclared", params: { group: String(g) } },
      );
    }
  }
}

/**
 * Warnings for bundles whose reader groups are narrower than another bundle's
 * in the same repository. `readers` is enforced by taflux, not by git: whoever
 * can clone the repository reads everything. Reported rather than refused, so
 * a planned repository split can be prepared.
 */
export function repoScopeWarnings(bundles: readonly BundleInfo[], roles: RoleRegistry): string[] {
  const out: string[] = [];
  for (const a of bundles) {
    for (const b of bundles) {
      if (a.path === b.path) continue;
      if (roles.covers(a.readers, b.readers)) continue;
      if (!roles.covers(b.readers, a.readers)) continue;
      const aPath = displayPath(a.path);
      out.push(
        `"${aPath}" is read by [${a.readers.join(", ")}] but shares a ` +
          `repository with "${displayPath(b.path)}", read by [${b.readers.join(", ")}]. ` +
          `That narrowing is tool-deep only: anyone who may clone this repository ` +
          `reads both, history included. Cut "${aPath}" into its own ` +
          `repository when the difference is meant to be confidential.`,
      );
    }
  }
  return out.sort();
}

/**
 * Every problem with the shape of the bundle tree, as sentences. The rule:
 * every knowledge file belongs to exactly one bundle. Checked for whole trees,
 * including cloned, hand-edited or merged ones:
 *
 *  1. **A manifest inside another bundle**, reported at the manifest itself
 *     (an empty inner bundle has no file that would reveal it).
 *  2. **A knowledge file in zero or several bundles.** Zero means no reader
 *     groups, index or export; several means the nearest silently wins.
 *
 * Returns sentences rather than throwing, so a broken tree can still be opened
 * and repaired, while writes refuse (see `assertBundleTreeSound`).
 */
export function bundleTreeProblems(bundlePaths: readonly string[], knowledgeFiles: readonly string[] = []): string[] {
  return bundleTreeFindings(bundlePaths, knowledgeFiles).map((f) => f.message);
}

/**
 * `bundleTreeProblems` with a stable identifier and the values of each
 * sentence, for callers that show it in another language. Same checks, same
 * sentences, same order: `bundleTreeProblems` is derived from this.
 */
export function bundleTreeFindings(
  bundlePaths: readonly string[],
  knowledgeFiles: readonly string[] = [],
): TreeFinding[] {
  const paths = bundlePaths.map(normalizeBundlePath);
  const set = new Set(paths);
  const out: TreeFinding[] = [];

  for (const path of [...set].sort()) {
    // Ancestors only; for the root, `enclosingDirs` returns the root itself.
    const enclosing = enclosingDirs(path).filter((dir) => dir !== path && set.has(dir));
    for (const outer of enclosing) {
      out.push({
        reason: "tree_nested",
        params: { path, outer },
        message:
          `bundle: "${path}" is a bundle inside the bundle at ` +
          `"${displayPath(outer, "(repo root)")}". Bundles do not nest — a directory is ` +
          `either a bundle or a container of bundles. Move it beside the outer ` +
          `one; its notes can still point at the material there.`,
      });
    }
  }

  for (const file of knowledgeFiles) {
    const owners = enclosingDirs(file).filter((dir) => set.has(dir));
    if (owners.length === 1) continue;
    if (owners.length === 0) {
      out.push({
        reason: "tree_no_bundle",
        params: { file },
        message:
          `bundle: "${file}" is in no bundle. Nothing states who may read it, ` +
          `so it reaches no index and no export. Create a bundle for its ` +
          `folder, or move it into one.`,
      });
    } else {
      const ownerList = owners.map((o) => displayPath(o, "(repo root)")).join(", ");
      out.push({
        reason: "tree_several_bundles",
        // Paths stay raw ("" is the root); the reader's language names the root.
        params: { file, count: owners.length, owners: owners.join("\n") },
        message:
          `bundle: "${file}" is inside ${owners.length} bundles ` +
          `(${ownerList}). Which one ` +
          `answers "who may read this" would depend on which is nearer.`,
      });
    }
  }

  // Deduplicated and ordered by sentence, exactly as the sentences always were.
  const byMessage = new Map(out.map((f) => [f.message, f]));
  // biome-ignore lint/style/noNonNullAssertion: m is one of the keys of byMessage.
  return [...byMessage.keys()].sort().map((m) => byMessage.get(m)!);
}

/** `bundleTreeProblems`, but throwing; used on the write path. */
export function assertBundleTreeSound(bundlePaths: readonly string[], knowledgeFiles: readonly string[] = []): void {
  const findings = bundleTreeFindings(bundlePaths, knowledgeFiles);
  if (findings.length > 0) {
    // One finding travels with its identifier, so the editor can translate
    // it. Several keep the joined English text: picking one identifier
    // would silently drop the others from the translated display.
    // biome-ignore lint/style/noNonNullAssertion: inside `findings.length > 0`.
    const { message: _first, ...detail } = findings[0]!;
    throw new WriteRuleError(findings.map((f) => f.message).join(" "), findings.length === 1 ? detail : undefined);
  }
}

/**
 * A warning if the repository root carries a manifest. Not ambiguous (unlike
 * `bundleTreeProblems`), but against OKF §3: the repository is a container, and
 * no bundle could be added below it. Only warned, not refused, so older
 * repositories can still be written to and migrated.
 */
export function repoRootBundleWarning(bundlePaths: readonly string[]): string | null {
  if (!bundlePaths.map(normalizeBundlePath).includes("")) return null;
  return (
    `bundle: the repository root carries a ${MANIFEST_FILENAME}. The repository ` +
    `is a container of bundles, not a bundle itself — a bundle belongs under ` +
    `${BUNDLES_DIR}/<name>/. Nothing below the root may become a bundle while ` +
    `this manifest is there.`
  );
}

/**
 * The bundles `principal` may search, as the value `IndexPort.query`
 * requires. Resolved from the manifests on every request, so a changed
 * `readers` list applies to the next search without rebuilding the index.
 *
 * A search reaches exactly what the principal may read.
 *
 * Files outside every bundle: in a tree that has bundles they reach no index
 * (`tree_no_bundle`), and `""` is never readable — fail-closed. In a tree
 * without any bundle nothing declares reader groups for anything and every
 * file is indexed under `""`; then `""` is the one readable id, exactly what
 * the search returned before this list existed. A tree changes from the one
 * case to the other with its first manifest.
 */
export function readableBundlesFor(
  map: BundleMap,
  /**
   * A signed-in Person, or — without sign-in — the server-set actor, whose
   * groups come from `schema/roles.md` (`personForActor`).
   */
  who: Person | Principal,
): ReadableBundles {
  if (map.size === 0) return sealReadableBundles([""]);
  const person = typeof who === "string" ? personForActor(who, map.roles) : who;
  return sealReadableBundles(
    map
      .all()
      .filter((b) => personMayRead(map.readersOf(b.path), person))
      .map((b) => b.bundle_id),
  );
}

/**
 * The readable bundles another taflux process resolved with
 * `readableBundlesFor` and sent as ids: an endpoint asks the index service
 * to count left-out sections and sends only these ids, not who asks. Ids the
 * tree does not know are dropped; `""` counts only in a tree without any
 * bundle, as in `readableBundlesFor`.
 */
export function readableBundlesFromIds(map: BundleMap, ids: readonly string[]): ReadableBundles {
  const known = new Set(map.size === 0 ? [""] : map.all().map((b) => b.bundle_id));
  return sealReadableBundles(ids.filter((id) => known.has(id)));
}

/**
 * The bundles an internal run reads, chosen by the run's own rule instead
 * of a person's reader groups (ADR 0085: the suggestion process, which
 * acts for no person and reads the bundles its policy names). Never for a
 * request of a person or an agent: those go through `readableBundlesFor`.
 * Fail-closed: a tree without bundles yields nothing to read.
 */
export function bundlesOfInternalRun(map: BundleMap, include: (bundlePath: string) => boolean): ReadableBundles {
  return sealReadableBundles(
    map
      .all()
      .filter((b) => include(b.path))
      .map((b) => b.bundle_id),
  );
}

/**
 * The conventional container for bundles, named in messages. Bundles are found
 * by their manifests, wherever they are.
 */
export const BUNDLES_DIR = "bundles";

/** A bundle path for messages; the root has no name of its own. */
function displayPath(path: string, rootLabel = "(root)"): string {
  return path || rootLabel;
}
