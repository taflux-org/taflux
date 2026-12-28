import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  assertCreateInvariants,
  type Classification,
  canonicalizeTerm,
  createFile,
  defaultTierForType,
  type FileSystemPort,
  type GitAuthor,
  type GitPort,
  getSectionState,
  insertSection,
  listSections,
  type NoteState,
  normalizeIds,
  noteStateOf,
  nowIso,
  parseDocument,
  parseRepoConfig,
  QUARANTINE_QUOTA_PER_CLIENT_DEFAULT,
  REPO_CONFIG_PATH,
  randomSalt,
  type SectionState,
} from "@taflux/knowledge-store";
import { loadBundleMap } from "../bundle-registry.js";
import type { Directory } from "../directory.js";
import { enumerateQuarantined, UNKNOWN_TYPE } from "../operations/create-section.js";
import { takeoverPath } from "../operations/inbox.js";
import { parseForWrite } from "../operations/notes.js";
import { withUniqueIds } from "../operations/unique-ids.js";
import { finalizeWrite, loadVocabulary } from "../operations/write-path.js";
import type { WriteLock } from "../write-lock.js";
import { isRemovablePath } from "./inbox-repo.js";
import { validProposal } from "./proposals.js";
import { assertRemoteSource, downloadInboxBundle, isRemoteSource, requireToken } from "./transfer.js";

const run = promisify(execFile);

/**
 * Takes new files from the inbox repository of a filtering trust space into
 * the main repository (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-8e619be,
 * Schritt 8: the editor backend takes every new file
 * over itself, still in quarantine). From there on everything runs as for
 * a write-only endpoint today: no index holds it, a human frees, confirms
 * or discards it in the editor, the quota per client and the expiry apply,
 * and the link with the token works.
 *
 * Safety, because the inbox was written by the side we trust less:
 *  - The inbox repository is never worked in directly. Its commits are
 *    fetched (`git fetch`, file:// transport: git runs upload-pack, which
 *    is made for untrusted repositories; `git help git`, SECURITY) into a
 *    bare copy that belongs to this process, and read only there. A
 *    `.git/config` or a hook written by the cloud runs nothing here (test).
 *  - Nothing of the file's state is believed. The note is written anew:
 *    fresh section ids, every section in quarantine under the name of the
 *    inbox (not the client id the file claims, which could dodge the
 *    quota), arrival time set here, unconfirmed, human_only. Only text,
 *    title, type (if in the vocabulary), classification, the quarantine
 *    token (for the receipt link) and the proposed location are kept.
 *  - Only files in an inbox folder are taken, into the inbox of the bundle
 *    the note is meant for (`takeoverPath`, ADR 0118); over the quota nothing is
 *    taken (the file waits in the inbox, where the endpoint counts it).
 *
 * The commit carries `Taflux-Inbox: <name>:<path> <blob>`. That is how a
 * file is known to be taken already, and how the index service knows to
 * ask the endpoint to remove it (inbox/remover.ts).
 */
export interface InboxSource {
  /** The trust space whose inbox this is (TAFLUX_INBOX_SOURCES). */
  name: string;
  /**
   * The inbox repository, mounted read-only (Compose on one host), or the
   * address of the cloud endpoint's `GET /inbox/bundle` (ADR 0083).
   */
  source: string;
  /** For an address: TAFLUX_INBOX_FETCH_TOKEN_<NAME>. */
  token?: string;
}

export interface TakeoverOptions {
  sources: InboxSource[];
  /** Where the bare copies live (TAFLUX_INBOX_COPY_DIR), outside the bundle. */
  copyDir: string;
  /** The main repository. */
  root: string;
  fs: FileSystemPort;
  /** Announces its commits to the index service like every writer. */
  git: GitPort;
  author: GitAuthor;
  lock?: WriteLock;
  /** Narrows the quota count to the files that matter (Schritt 7). */
  directory?: Directory;
  log?: (line: string) => void;
  /** Largest file taken over; default 256 KiB. */
  maxBytes?: number;
}

export interface TakeoverItem {
  inbox: string;
  path: string;
  blob: string;
  outcome: "taken" | "refused" | "over_quota";
  /** Where it landed in the main repository. */
  file?: string;
  reason?: string;
}

const TOKEN_RE = /^qtok-[0-9a-f]{18}$/;
const CLASSIFICATIONS: Classification[] = ["public", "internal", "confidential", "secret"];

/** The trailer a takeover commit carries. */
export function takeoverTrailer(name: string, path: string, blob: string): string {
  return `Taflux-Inbox: ${name}:${path} ${blob}`;
}

/** Parses `TAFLUX_INBOX_SOURCES` ("cloud=/inbox-cloud,other=/x"). */
export function parseInboxSources(value: string | undefined): InboxSource[] {
  if (!value?.trim()) return [];
  return value.split(",").map((part) => {
    const m = /^\s*([a-z0-9][a-z0-9_-]{0,31})=(\S+)\s*$/.exec(part);
    if (!m) {
      throw new Error(`TAFLUX_INBOX_SOURCES: "${part}" is not name=/path (refusing to start)`);
    }
    // biome-ignore lint/style/noNonNullAssertion: groups 1 and 2 of the pattern are not optional, so a match always has them.
    return { name: m[1]!, source: m[2]! };
  });
}

/**
 * `TAFLUX_INBOX_SOURCES` with the token of each source fetched over the
 * network (`TAFLUX_INBOX_FETCH_TOKEN_<NAME>`, ADR 0083). Fail-closed: an
 * address without TLS to another host, or without a token of its own,
 * refuses the start. The token only reads the inbox; removing files needs
 * the index service's token, which the editor backend does not have.
 */
export function inboxSourcesFromEnv(env: NodeJS.ProcessEnv): InboxSource[] {
  return parseInboxSources(env.TAFLUX_INBOX_SOURCES).map((src) => {
    if (!isRemoteSource(src.source)) return src;
    assertRemoteSource(src.source, "TAFLUX_INBOX_SOURCES");
    const key = `TAFLUX_INBOX_FETCH_TOKEN_${src.name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
    return {
      ...src,
      token: requireToken(env[key], key, `the inbox source "${src.name}" as an address`),
    };
  });
}

/** `TAFLUX_INBOX_POLL_SECONDS`: how often the inboxes are asked; default 10. */
export function inboxPollSeconds(env: NodeJS.ProcessEnv): number {
  const raw = env.TAFLUX_INBOX_POLL_SECONDS?.trim();
  if (!raw) return 10;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 3600) {
    throw new Error(
      `TAFLUX_INBOX_POLL_SECONDS must be a whole number from 1 to 3600, not "${raw}". Refusing to start.`,
    );
  }
  return n;
}

export class InboxTakeover {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<TakeoverItem[]> | undefined;
  /** Refusals already logged, so a waiting file is not logged every round. */
  private readonly told = new Set<string>();

  constructor(private readonly opts: TakeoverOptions) {}

  start(everyMs = 10_000): void {
    const tick = (): void => {
      void this.once().catch((err) => this.log(`inbox takeover failed: ${(err as Error).message}`));
    };
    tick();
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One round over every inbox; rounds never overlap. */
  once(): Promise<TakeoverItem[]> {
    if (!this.running) {
      this.running = (async () => {
        const out: TakeoverItem[] = [];
        for (const src of this.opts.sources) out.push(...(await this.round(src)));
        return out;
      })().finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }

  private log(line: string): void {
    (this.opts.log ?? ((l) => console.error(`taflux: ${l}`)))(line);
  }

  private copyOf(name: string): string {
    return join(resolve(this.opts.copyDir), `${name}.git`);
  }

  /** git in the own bare copy; nothing of the inbox's config applies. */
  private copyGit(name: string, args: string[], maxBuffer?: number) {
    return run("git", [`--git-dir=${this.copyOf(name)}`, "-c", "core.hooksPath=/dev/null", ...args], {
      encoding: "utf8",
      ...(maxBuffer ? { maxBuffer } : {}),
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
  }

  /** The own bare copy of an inbox, created on first use. */
  private async ensureCopy(name: string): Promise<void> {
    const copy = this.copyOf(name);
    if (!existsSync(copy)) {
      mkdirSync(copy, { recursive: true });
      await run("git", ["init", "--bare", "--quiet", copy]);
    }
  }

  /**
   * From the cloud endpoint on its own host (ADR 0083): the commits after
   * the copy's newest, as a `git bundle`. `git bundle verify` checks the
   * file against the copy before anything is fetched from it; a file that
   * fails is not read. False while neither side has a commit.
   */
  private async fetchRemote(src: InboxSource): Promise<boolean> {
    await this.ensureCopy(src.name);
    const have = await this.copyGit(src.name, ["rev-parse", "--verify", "-q", "refs/inbox/head"])
      .then((r) => r.stdout.trim())
      .catch(() => "");
    const file = join(resolve(this.opts.copyDir), `${src.name}.bundle`);
    const got = await downloadInboxBundle(src.source, src.token ?? "", have || undefined, file);
    if (got === "none") return have !== "";
    try {
      await this.copyGit(src.name, ["bundle", "verify", file]);
      await this.copyGit(src.name, [
        "-c",
        "protocol.file.allow=always",
        "fetch",
        "--quiet",
        "--no-tags",
        file,
        "+HEAD:refs/inbox/head",
      ]);
    } finally {
      await rm(file, { force: true });
    }
    return true;
  }

  /** Fetches the inbox's HEAD; false while it has no commit. */
  private async fetch(src: InboxSource): Promise<boolean> {
    if (isRemoteSource(src.source)) return this.fetchRemote(src);
    await this.ensureCopy(src.name);
    const source = resolve(src.source);
    if (!existsSync(join(source, ".git")) && !existsSync(join(source, "HEAD"))) {
      return false;
    }
    try {
      await this.copyGit(src.name, [
        // The inbox belongs to another user (the cloud container); this is
        // the one repository we fetch from, by name.
        "-c",
        `safe.directory=${source}`,
        "-c",
        `safe.directory=${source}/.git`,
        "-c",
        "protocol.file.allow=always",
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-recurse-submodules",
        `file://${source}`,
        "+HEAD:refs/inbox/head",
      ]);
      return true;
    } catch (err) {
      const msg = String((err as { stderr?: unknown }).stderr ?? err);
      // An inbox without a first commit has no HEAD to fetch.
      if (/couldn't find remote ref HEAD|does not appear to have|no such ref/i.test(msg)) {
        return false;
      }
      throw err;
    }
  }

  private async alreadyTaken(trailer: string): Promise<boolean> {
    const { stdout } = await run("git", ["-C", this.opts.root, "log", "-1", "--format=%H", "-F", `--grep=${trailer}`], {
      encoding: "utf8",
    });
    return stdout.trim() !== "";
  }

  private async round(src: InboxSource): Promise<TakeoverItem[]> {
    if (!(await this.fetch(src))) return [];
    const { stdout } = await this.copyGit(
      src.name,
      ["ls-tree", "-r", "-z", "--full-tree", "refs/inbox/head"],
      16 * 1024 * 1024,
    );
    const out: TakeoverItem[] = [];
    for (const entry of stdout.split("\0")) {
      const m = /^\d+ blob ([0-9a-f]{40,64})\t(.+)$/s.exec(entry);
      if (!m) continue;
      // biome-ignore lint/style/noNonNullAssertion: group 1 of the pattern is not optional, so a match always has it.
      const blob = m[1]!;
      // biome-ignore lint/style/noNonNullAssertion: group 2 of the pattern is not optional, so a match always has it.
      const path = m[2]!;
      if (!path.endsWith(".md")) continue;
      const trailer = takeoverTrailer(src.name, path, blob);
      if (await this.alreadyTaken(trailer)) continue;
      const item = await this.takeOne(src, path, blob, trailer);
      if (item.outcome !== "taken") {
        const key = `${trailer}|${item.outcome}`;
        if (!this.told.has(key)) {
          this.told.add(key);
          this.log(
            `inbox ${src.name}: ${path} not taken over (${item.outcome}` + `${item.reason ? `: ${item.reason}` : ""})`,
          );
        }
      }
      out.push(item);
    }
    return out;
  }

  private async takeOne(src: InboxSource, path: string, blob: string, trailer: string): Promise<TakeoverItem> {
    const base = { inbox: src.name, path, blob };
    const refused = (reason: string): TakeoverItem => ({
      ...base,
      outcome: "refused",
      reason,
    });
    const fs = this.opts.fs;
    const bundles = await loadBundleMap(fs);
    if (!isRemovablePath(path)) return refused("not a note in an inbox folder");
    const { stdout: size } = await this.copyGit(src.name, ["cat-file", "-s", blob]);
    if (Number(size.trim()) > (this.opts.maxBytes ?? 256 * 1024)) {
      return refused("too large");
    }
    const { stdout: md } = await this.copyGit(src.name, ["cat-file", "blob", blob], 2 * 1024 * 1024);
    let target: string | undefined;
    try {
      target = takeoverPath(path, proposedLocation(noteStateOf(parseDocument(md))), bundles);
    } catch (err) {
      return refused((err as Error).message.slice(0, 200));
    }
    if (target === undefined) {
      return refused("not in an inbox folder, or without a target and the knowledge base has no bundle `inbox`");
    }
    const wanted = target;

    const write = async (): Promise<TakeoverItem> => {
      // Quota per inbox, counted in the main repository (§3.5).
      const repo = parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH));
      const limit = repo.quarantine_quota_per_client ?? QUARANTINE_QUOTA_PER_CLIENT_DEFAULT;
      const open = (
        await enumerateQuarantined(fs, {
          ...(this.opts.directory ? { directory: this.opts.directory } : {}),
          by: src.name,
        })
      ).filter((q) => q.state.quarantine?.by === src.name).length;
      if (open >= limit) return { ...base, outcome: "over_quota" };

      const file = await freePath(fs, wanted);
      let built: { doc: ReturnType<typeof parseDocument>; note: NoteState };
      try {
        built = await this.rebuild(src.name, md, file);
      } catch (err) {
        return refused((err as Error).message.slice(0, 200));
      }
      const vocab = await loadVocabulary(fs);
      try {
        await finalizeWrite(
          fs,
          this.opts.git,
          this.opts.author,
          vocab,
          file,
          built.doc,
          built.note,
          `taflux: take over ${path} from the inbox of ${src.name}\n\n${trailer}`,
          [],
          bundles,
          {
            actor: "agent",
            previous: null,
            generatedBy: `taflux-agent/${src.name}`,
          },
        );
      } catch (err) {
        return refused((err as Error).message.slice(0, 200));
      }
      return { ...base, outcome: "taken", file };
    };
    return this.opts.lock ? this.opts.lock.run(write) : write();
  }

  /** The note written anew from what the inbox file says (see above). */
  private async rebuild(
    name: string,
    md: string,
    file: string,
  ): Promise<{ doc: ReturnType<typeof parseDocument>; note: NoteState }> {
    const fs = this.opts.fs;
    const vocab = await loadVocabulary(fs);
    const theirs = parseDocument(md);
    const theirNote = noteStateOf(theirs);
    const sections = listSections(theirs).filter((s) => s.id !== "");
    if (sections.length === 0) throw new Error("no section");
    if (sections.length > 50) throw new Error("too many sections");
    // Every section must have come in quarantine (§2.8).
    for (const s of sections) {
      if (!getSectionState(theirNote, s.id)?.quarantine) {
        throw new Error(`section ${s.id} is not in quarantine`);
      }
    }
    const fm = theirs.frontmatter;
    const type = (t: unknown): string => (typeof t === "string" && canonicalizeTerm(vocab, "type", t)) || UNKNOWN_TYPE;
    const title = typeof fm.title === "string" ? fm.title.slice(0, 300) : "";
    const proposed = proposedLocation(theirNote);
    let doc = parseForWrite(
      createFile({
        type: type(fm.type),
        ...(title ? { title } : {}),
        generated: { by: `taflux-agent/${name}`, at: nowIso() },
      }).markdown,
      file,
    );
    doc = (await withUniqueIds(fs, (ids) => normalizeIds(doc, file, ids))).doc;
    let note: NoteState = { sections: [] };
    if (proposed) note.proposed_location = proposed;
    // A proposal to an existing section (propose_change): the three header
    // values are kept when well-formed, else the note is refused.
    if (theirNote.proposal_for !== undefined) {
      if (!validProposal(theirNote)) throw new Error("malformed proposal");
      note.proposal_for = theirNote.proposal_for;
      note.proposal_base = theirNote.proposal_base;
      if (theirNote.proposal_reason) note.proposal_reason = theirNote.proposal_reason;
    }
    let after: string | undefined;
    for (const s of sections) {
      // biome-ignore lint/style/noNonNullAssertion: the loop above threw for a section without a state in quarantine.
      const theirState = getSectionState(theirNote, s.id)!;
      const into = doc;
      const afterId = after;
      const inserted = await withUniqueIds(fs, (ids) =>
        insertSection(into, { title: s.title, body: s.body, ...(afterId ? { afterId } : {}), depth: s.depth }, ids),
      );
      doc = inserted.doc;
      after = inserted.id;
      const t = type(theirState.type);
      const classification = CLASSIFICATIONS.includes(theirState.classification)
        ? theirState.classification
        : "internal";
      const token = theirState.quarantine?.token;
      const state: SectionState = {
        id: inserted.id,
        type: t,
        validity: "current",
        tier: t === UNKNOWN_TYPE ? "informational" : (defaultTierForType(vocab, t) ?? "informational"),
        classification,
        curation: "human_only",
        quarantine: {
          by: name,
          at: nowIso(),
          token: token && TOKEN_RE.test(token) ? token : `qtok-${randomSalt(9).toString("hex")}`,
        },
      };
      assertCreateInvariants(state);
      note = { ...note, sections: [...note.sections, state] };
    }
    return { doc, note };
  }
}

/** The target the note names, if it is plausible: the note comes from outside. */
function proposedLocation(note: NoteState): string | undefined {
  const at: unknown = note.proposed_location;
  return typeof at === "string" && at.length <= 300 ? at : undefined;
}

/** The path, or `<name>-2.md`, `-3`, … when it is taken in the main repository. */
async function freePath(fs: FileSystemPort, path: string): Promise<string> {
  if ((await fs.readFile(path)) === null) return path;
  const stem = path.replace(/\.md$/, "");
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem}-${n}.md`;
    if ((await fs.readFile(candidate)) === null) return candidate;
  }
  throw new Error(`no free name for ${path}`);
}
