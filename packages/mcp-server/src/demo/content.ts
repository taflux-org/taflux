/**
 * Reads the text of the large demo (docs/entwurf/demo-ausbau.md#tfx-b9aaa0d,
 * point 1): one Markdown file per note under `packages/mcp-server/demo/gross/`,
 * at the path the note gets in the demo.
 *
 *     ---
 *     key: bs.fluchtwege          # name for edges and tests
 *     by: thomas.wyss             # who wrote it (a person of the scenario)
 *     type: policy
 *     classification: internal    # optional, default internal
 *     created: 2024-03-11
 *     as: agent                   # optional: an agent on behalf of `by`;
 *                                 # `blind`: a portal without a person,
 *                                 # then no `by` (quarantine, ADR 0013)
 *     inbox: true                 # optional: stays in the inbox, unfiled
 *     confirmed: andrea.keller 2024-04-02   # optional, see below
 *     ---
 *     # Fluchtwege                (the note title)
 *
 *     ## Länge der Fluchtwege     (first section, key = note key)
 *     <!-- confirmed: andrea.keller 2024-04-02 -->
 *     Text …
 *
 *     ### Messung in Tiefgaragen  (a subsection)
 *     <!-- key: bs.fluchtwege-tg; created: 2025-02-03; confirmed: andrea.keller 2025-02-20, martin.graf 2026-03-02 -->
 *     Text …
 *
 * The comment line under a heading is optional and holds what differs for
 * that section: `key` (default `<note key>.<n>`), `by`, `created`, `type`,
 * `classification`, `as`, `confirmed: <person> <date>` (several, separated
 * by commas: a section is confirmed again when its review is due). A
 * `confirmed` in the frontmatter holds for every section that names none
 * of its own, with the entries from the day the section was written on; `confirmed: none` under a heading leaves that section
 * unconfirmed. A section without either stays unconfirmed.
 *
 * The parser fails loudly with file and line: a demo that silently drops
 * a section would show something else than its description says.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

import type { As, Scenario, Step } from "./scenario.js";

type Level = "public" | "internal" | "confidential" | "secret";
const LEVELS: readonly Level[] = ["public", "internal", "confidential", "secret"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface ContentSection {
  key: string;
  title: string;
  /** 2 for `##`, 3 for `###`. */
  depth: 2 | 3;
  body: string;
  by: string;
  as: As;
  created: string;
  type: string;
  classification: Level;
  confirmed: { by: string; at: string }[];
  line: number;
}

export interface ContentNote {
  /** Path in the demo repository, e.g. `brandschutz/fluchtwege.md`. */
  file: string;
  /** Stays in the inbox of its bundle (or, blind, the general one). */
  inbox: boolean;
  key: string;
  noteTitle: string;
  sections: ContentSection[];
}

export class DemoContentError extends Error {}

function fail(file: string, line: number, msg: string): never {
  throw new DemoContentError(`${file}:${line}: ${msg}`);
}

function asOf(v: unknown, file: string, line: number): As {
  if (v === undefined) return "human";
  if (v === "human" || v === "agent" || v === "blind") return v;
  return fail(file, line, `as is "human", "agent" or "blind", not ${JSON.stringify(v)}`);
}

function dateOf(v: unknown, file: string, line: number, what: string): string {
  // YAML reads 2024-03-11 as a Date; the comment line gives a string.
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "");
  if (!DATE.test(s)) fail(file, line, `${what} is a date YYYY-MM-DD, not "${s}"`);
  return s;
}

function levelOf(v: unknown, file: string, line: number): Level {
  if (v === undefined) return "internal";
  if (LEVELS.includes(v as Level)) return v as Level;
  return fail(file, line, `classification ${JSON.stringify(v)} is unknown`);
}

/** `<!-- key: a; by: b -->` → { key: "a", by: "b" }. */
function commentFields(
  line: string,
  file: string,
  n: number,
): Record<string, string> {
  const m = /^<!--(.*)-->$/.exec(line.trim());
  if (!m) return {};
  const out: Record<string, string> = {};
  // biome-ignore lint/style/noNonNullAssertion: group 1 of the comment pattern is not optional, so a match always has it.
  for (const part of m[1]!.split(";")) {
    if (!part.trim()) continue;
    const i = part.indexOf(":");
    if (i < 0) fail(file, n, `"${part.trim()}" is not "name: value"`);
    const k = part.slice(0, i).trim();
    if (!["key", "by", "created", "type", "classification", "as", "confirmed"].includes(k)) {
      fail(file, n, `unknown field "${k}" in the section comment`);
    }
    out[k] = part.slice(i + 1).trim();
  }
  return out;
}

/** Parses one note file; `file` is its path in the demo repository. */
export function parseDemoNote(text: string, file: string): ContentNote {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") fail(file, 1, "the file starts with frontmatter (---)");
  const end = lines.indexOf("---", 1);
  if (end < 0) fail(file, 1, "the frontmatter has no closing ---");
  const front = (parseYaml(lines.slice(1, end).join("\n")) ?? {}) as Record<
    string,
    unknown
  >;
  for (const k of Object.keys(front)) {
    if (!["key", "by", "type", "classification", "created", "as", "confirmed", "inbox"].includes(k)) {
      fail(file, 1, `unknown field "${k}" in the frontmatter`);
    }
  }
  const key = String(front.key ?? "");
  const by = String(front.by ?? "");
  const type = String(front.type ?? "");
  if (!key) fail(file, 1, "the frontmatter needs key");
  const blind = front.as === "blind";
  if (!by && !blind) fail(file, 1, "the frontmatter needs by");
  if (by && blind) fail(file, 1, "a blind note has no by: no person writes it");
  if (front.inbox !== undefined && typeof front.inbox !== "boolean") {
    fail(file, 1, "inbox is true or false");
  }
  if (blind && front.inbox !== true) {
    fail(file, 1, "a blind note stays in the inbox (inbox: true)");
  }
  if (!type) fail(file, 1, "the frontmatter needs type");
  const created = dateOf(front.created, file, 1, "created");
  const noteAs = asOf(front.as, file, 1);
  const noteLevel = levelOf(front.classification, file, 1);

  let noteTitle: string | undefined;
  const sections: ContentSection[] = [];
  let cur: (ContentSection & { lines: string[] }) | undefined;
  const close = () => {
    if (!cur) return;
    const body = cur.lines.join("\n").trim();
    if (!body) fail(file, cur.line, `section "${cur.title}" has no text`);
    const { lines: _drop, ...rest } = cur;
    sections.push({ ...rest, body });
    cur = undefined;
  };

  for (let i = end + 1; i < lines.length; i++) {
    // biome-ignore lint/style/noNonNullAssertion: i < lines.length.
    const line = lines[i]!;
    const n = i + 1;
    const h = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (!h) {
      if (cur) cur.lines.push(line);
      else if (line.trim()) fail(file, n, "text before the first section");
      continue;
    }
    // biome-ignore lint/style/noNonNullAssertion: group 1 of the heading pattern is not optional, so a match always has it.
    const depth = h[1]!.length;
    if (depth === 1) {
      if (noteTitle !== undefined || sections.length || cur) {
        fail(file, n, "the note title (#) comes once, before the sections");
      }
      // biome-ignore lint/style/noNonNullAssertion: group 2 of the heading pattern is not optional, so a match always has it.
      noteTitle = h[2]!;
      continue;
    }
    if (depth > 3) fail(file, n, "only ## and ### are sections");
    close();
    if (depth === 3 && sections.length === 0) {
      fail(file, n, "a ### needs a ## before it");
    }
    // The optional comment directly under the heading.
    let j = i + 1;
    while (lines[j]?.trim() === "") j++;
    const next = lines[j];
    const fields =
      next?.trim().startsWith("<!--")
        ? commentFields(next, file, j + 1)
        : {};
    if (Object.keys(fields).length) i = j;
    const confirmed: ContentSection["confirmed"] = [];
    const ownConfirmed = fields.confirmed !== undefined;
    const confirmedText =
      fields.confirmed === "none"
        ? ""
        : (fields.confirmed ?? String(front.confirmed ?? ""));
    for (const c of confirmedText.split(",")) {
      if (!c.trim()) continue;
      const [cby, cat, ...more] = c.trim().split(/\s+/);
      if (more.length) fail(file, n, `confirmed: "${c.trim()}" is "<person> <date>"`);
      confirmed.push({ by: cby ?? "", at: dateOf(cat, file, n, "confirmed") });
    }
    for (let k = 1; k < confirmed.length; k++) {
      // biome-ignore lint/style/noNonNullAssertion: 1 <= k < confirmed.length.
      if (confirmed[k]!.at < confirmed[k - 1]!.at) {
        fail(file, n, "confirmations go from old to new");
      }
    }
    const section: ContentSection & { lines: string[] } = {
      key:
        fields.key ??
        (sections.length === 0 ? key : `${key}.${sections.length + 1}`),
      // biome-ignore lint/style/noNonNullAssertion: group 2 of the heading pattern is not optional, so a match always has it.
      title: h[2]!,
      depth: depth as 2 | 3,
      body: "",
      by: fields.by ?? by,
      as: fields.as !== undefined ? asOf(fields.as, file, n) : noteAs,
      created:
        fields.created !== undefined
          ? dateOf(fields.created, file, n, "created")
          : created,
      type: fields.type ?? type,
      classification:
        fields.classification !== undefined
          ? levelOf(fields.classification, file, n)
          : noteLevel,
      confirmed,
      line: n,
      lines: [],
    };
    cur = section;
    // A confirmation from the frontmatter holds for a section from the day
    // the section exists; one written later is confirmed by the later
    // entries only. Its own comment line is taken as written (and checked).
    if (!ownConfirmed) {
      section.confirmed = section.confirmed.filter((c) => c.at >= section.created);
    }
  }
  close();
  if (noteTitle === undefined) fail(file, end + 2, "the note has no title (#)");
  const first = sections[0];
  if (first === undefined) fail(file, end + 2, "the note has no section (##)");
  if (first.depth !== 2) fail(file, first.line, "the first section is a ##");
  if (first.created !== created) {
    fail(file, first.line, "the first section is created with the note");
  }
  for (let k = 1; k < sections.length; k++) {
    // Sections are written in file order; a later one written earlier
    // would need a place that does not exist yet.
    // biome-ignore lint/style/noNonNullAssertion: 1 <= k < sections.length.
    if (sections[k]!.created < sections[k - 1]!.created) {
      // biome-ignore lint/style/noNonNullAssertion: k < sections.length.
      fail(file, sections[k]!.line, "created earlier than the section before it");
    }
  }
  for (const s of sections) {
    if (s.confirmed.some((c) => c.at < s.created)) {
      fail(file, s.line, "confirmed before it was written");
    }
  }
  const second = sections[1];
  if (blind && second !== undefined) {
    fail(file, second.line, "a blind note has one section");
  }
  if (blind && first.confirmed.length) {
    fail(file, first.line, "a blind note is not confirmed");
  }
  return { file, key, noteTitle, sections, inbox: front.inbox === true };
}

/** All note files below `dir`, in path order. */
export function readDemoContent(dir: string): ContentNote[] {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".md")) files.push(p);
    }
  };
  walk(dir);
  return files.map((p) =>
    parseDemoNote(readFileSync(p, "utf8"), relative(dir, p).split(sep).join("/")),
  );
}

/**
 * Where the text lies: `demo/gross` in the package `@taflux/mcp-server`,
 * found upwards from this module. The module runs from `src/demo/` (tests)
 * and from the bundle in `dist/bin/` (the command), so a fixed relative path
 * would hold for one of them only by chance.
 */
export function grossContentDir(): string {
  let d = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(d, "demo", "gross");
    if (existsSync(join(d, "package.json")) && existsSync(candidate)) {
      return candidate;
    }
    const up = dirname(d);
    if (up === d) throw new Error("demo text (demo/gross) not found");
    d = up;
  }
}

/** A step with its moment, before the generator gets them in order. */
export interface DatedStep {
  /** `YYYY-MM-DD` or a full ISO time. */
  at: string;
  step: Step;
}

/**
 * The moment of a dated step. A day alone: notes in the morning, the story
 * (edges, resolutions) at noon, confirmations in the afternoon, so a
 * confirmation on the same day sees the edges of that day.
 */
export function moment(at: string, part: "write" | "story" | "confirm"): string {
  if (!DATE.test(at)) return new Date(at).toISOString();
  const hour = { write: "08", story: "12", confirm: "16" }[part];
  return `${at}T${hour}:00:00.000Z`;
}

/** The steps that write the notes and their confirmations. */
export function contentSteps(
  notes: readonly ContentNote[],
  people: Scenario["people"],
): { at: string; step: Step }[] {
  const out: { at: string; step: Step }[] = [];
  const keys = new Set<string>();
  for (const note of notes) {
    note.sections.forEach((s, i) => {
      if (keys.has(s.key)) fail(note.file, s.line, `key "${s.key}" twice`);
      keys.add(s.key);
      if (s.as !== "blind" && !people[s.by]) {
        fail(note.file, s.line, `unknown person "${s.by}"`);
      }
      for (const c of s.confirmed) {
        if (!people[c.by]) fail(note.file, s.line, `unknown person "${c.by}"`);
      }
      if (i === 0) {
        out.push({
          at: moment(s.created, "write"),
          step: {
            kind: "note",
            key: s.key,
            as: s.as,
            ...(s.as === "blind" ? {} : { by: s.by }),
            ...(note.inbox ? { stay_in_inbox: true } : {}),
            file: note.file,
            type: s.type,
            note_title: note.noteTitle,
            title: s.title,
            body: s.body,
            classification: s.classification,
          },
        });
      } else {
        // The place: a ### goes under the ## before it, or after the ###
        // before it; a ## goes after the ## before it.
        // biome-ignore lint/style/noNonNullAssertion: i > 0 here (i === 0 is the branch above).
        const prev = note.sections[i - 1]!;
        let after: string;
        let placement: "sibling" | "child";
        if (s.depth === 3 && prev.depth === 2) {
          after = prev.key;
          placement = "child";
        } else if (s.depth === 3) {
          after = prev.key;
          placement = "sibling";
        } else {
          // biome-ignore lint/style/noNonNullAssertion: parseDemoNote makes the first section a ##, and it lies before i > 0.
          after = [...note.sections.slice(0, i)]
            .reverse()
            .find((p) => p.depth === 2)!.key;
          placement = "sibling";
        }
        out.push({
          at: moment(s.created, "write"),
          step: {
            kind: "section",
            key: s.key,
            as: s.as,
            by: s.by,
            note: note.key,
            after,
            placement,
            title: s.title,
            body: s.body,
            // biome-ignore lint/style/noNonNullAssertion: s is one of note.sections, so there is a first one.
            ...(s.type !== note.sections[0]!.type ? { type: s.type } : {}),
            classification: s.classification,
          },
        });
      }
      for (const c of s.confirmed) {
        out.push({
          at: moment(c.at, "confirm"),
          step: { kind: "confirm", key: s.key, by: c.by, level: true },
        });
      }
    });
  }
  return out;
}

/**
 * Notes, confirmations and story in the order of their moment, with a clock
 * step wherever the moment changes. Equal moments keep their order (the
 * sort is stable): notes in path order, the story in its own order.
 */
export function assembleSteps(
  content: readonly { at: string; step: Step }[],
  story: readonly DatedStep[],
): Step[] {
  const all = [
    ...content,
    ...story.map((s) => ({ at: moment(s.at, "story"), step: s.step })),
  ];
  all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const out: Step[] = [];
  let last = "";
  for (const { at, step } of all) {
    if (at !== last) {
      out.push({ kind: "clock", at });
      last = at;
    }
    out.push(step);
  }
  return out;
}
