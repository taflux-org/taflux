import { type JSX, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../src/App.js";
import type { Adapter } from "../../src/lib/adapter.js";
import { I18nProvider } from "../../src/lib/i18n.js";
import { MarkdownField } from "../../src/panels/MarkdownField.js";
import { NotePanel } from "../../src/panels/NotePanel.js";
// The app's lists come from `find_sections` (Schritt 10);
// this harness's adapter answers it with the browser's reference, which a
// test holds equal to the server (test/find-sections.integration.test.ts).
import { withFindSections } from "../../test/support/reference-lists.js";
import "../../src/styles.css";

/**
 * A page for the browser tests: one section body in work, with the real
 * Milkdown editor (jsdom cannot run it) and a fake backend that records the
 * tool calls on `window.__calls`. `?body=` sets the text, `?level=` the
 * section's heading level.
 *
 * `?view=note` shows a whole note instead (two sections, the first in work),
 * for the ways out of a section: adding one, the leave question, a reload
 * while the text is unsaved. The fake backend keeps the note and applies
 * `write_section` and `create_section` to it; `window.__reload(id, body)`
 * changes a stored body the way a write elsewhere in the file can, or
 * another person's save. A save whose `base_body` is not the stored body is
 * refused with `section_changed`, as on the server (ADR 0019).
 * `?view=note&long=1` adds length, so a section can lie far out of view;
 * `?view=note&levels=1` shows one section per heading level.
 * `?view=note&fourEyes=1` puts the note in a four-eyes bundle.
 *
 * `?view=app` shows the whole app (milestone 4d) over a fake backend with a
 * small corpus: «Spesenreglement» (three sections, one with a relation into
 * «Finanzamt»), «Finanzamt» (two sections) and 40 filler notes, so the list
 * scrolls. Two sections wait for review, in different notes. Writes are
 * applied to the stored corpus. This is what the history tests run on.
 */

declare global {
  interface Window {
    __calls: { name: string; args: Record<string, unknown> }[];
    __toasts: string[];
    __reload: (sectionId: string, body: string) => void;
    /** Chooses a section from outside, as the list or the search does. */
    __select: (sectionId: string) => void;
  }
}

window.__calls = [];
window.__toasts = [];
const params = new URLSearchParams(location.search);
const body = params.get("body") ?? "First paragraph.\n\nSecond paragraph.";
const level = Number(params.get("level") ?? "2");

const adapter: Adapter = {
  callTool: async (name, args) => {
    window.__calls.push({ name, args });
    return {
      content: [{ type: "text", text: "" }],
      structuredContent: { commit: "abcdef1234567" },
    };
  },
};

interface HarnessSection {
  id: string;
  title: string;
  depth: number;
  body: string;
  state: Record<string, unknown>;
  /** Trust is derived by the server (taflux-okf/1), not a state field. */
  derived: { trust: string; okf: string; hash: string };
}

const UNCONFIRMED = {
  trust: "unconfirmed",
  okf: "unverified",
  hash: "sha256:0",
};
const CONFIRMED = {
  trust: "confirmed",
  okf: "human-reviewed",
  hash: "sha256:0",
};

const sectionOf = (id: string, title: string, sectionBody: string): HarnessSection => ({
  id,
  title,
  depth: 2,
  body: sectionBody,
  state: {
    id,
    type: "guideline",
    validity: "current",
    curation: "human_only",
    classification: "internal",
  },
  derived: UNCONFIRMED,
});

/** The stored note of the fake backend. */
// `?long=1`: a long second section and a third one far below, for what
// happens when a section out of view is chosen.
const long = params.get("long") === "1";
let stored: HarnessSection[] = [
  sectionOf("sec-aaa111", "Erster", "Erster Text."),
  sectionOf(
    "sec-bbb222",
    "Zweiter",
    long ? Array.from({ length: 40 }, (_, i) => `Absatz ${i + 1} mit Text.`).join("\n\n") : "Zweiter Text.",
  ),
  ...(long ? [sectionOf("sec-ccc333", "Dritter", "Ganz unten.")] : []),
];
// `?sources=1`: the first section cites a source of the note by a footnote,
// with the definition taflux writes (ADR 0100).
const withSources = params.get("sources") === "1";
const HARNESS_SOURCES = [{ id: "vkf", title: "VKF Richtlinie", resource: "https://vkf.example/r.pdf" }];
if (withSources) {
  stored = [
    {
      ...sectionOf(
        "sec-aaa111",
        "Erster",
        "Fluchtwege frei halten.[^vkf]\n\n[^vkf]: VKF Richtlinie, <https://vkf.example/r.pdf>",
      ),
      state: { ...sectionOf("sec-aaa111", "", "").state, sources: ["vkf"] },
    },
    ...stored.slice(1),
  ];
}
// `?levels=1`: one section per heading level 1 to 5, for how levels look.
if (params.get("levels") === "1") {
  stored = [1, 2, 3, 4, 5].map((depth) => ({
    ...sectionOf(`sec-lvl00${depth}`, `Ebene ${depth}`, `Text ${depth}.`),
    depth,
  }));
}
let reloadNote: () => void = () => {};

const noteAdapter: Adapter = {
  callTool: async (name, args) => {
    window.__calls.push({ name, args });
    if (name === "write_section") {
      // As the server does (ADR 0019): a save from a text that is not the
      // stored one writes nothing. Exact comparison
      // here; the server compares as taflux writes Markdown.
      const current = stored.find((x) => x.id === args.section_id);
      if (typeof args.base_body === "string" && current && args.base_body !== current.body) {
        return {
          content: [{ type: "text", text: "changed" }],
          isError: true,
          structuredContent: {
            error: {
              code: "section_changed",
              message: "changed",
              reason: "section_changed",
              params: { section: current.id, file: "notes/a.md" },
            },
          },
        };
      }
      stored = stored.map((x) => (x.id === args.section_id ? { ...x, body: String(args.body) } : x));
      return {
        content: [{ type: "text", text: "" }],
        structuredContent: {
          commit: "abcdef1234567",
          body: String(args.body),
        },
      };
    }
    if (name === "create_section") {
      const created = sectionOf("sec-new001", String(args.title), String(args.body));
      const at = stored.findIndex((x) => x.id === args.after_section_id);
      stored = [...stored.slice(0, at + 1), created, ...stored.slice(at + 1)];
      return {
        content: [{ type: "text", text: "" }],
        structuredContent: {
          section_id: "sec-new001",
          commit: "abcdef1234567",
        },
      };
    }
    if (name === "list_vocabulary") {
      return {
        content: [{ type: "text", text: "" }],
        structuredContent: { terms: [{ kind: "type", term: "guideline" }] },
      };
    }
    // `&fourEyes=1`: the note lies in a bundle with the four-eyes principle
    // (ADR 0019), as list_bundles reports it.
    if (name === "list_bundles" && params.get("fourEyes") === "1") {
      return {
        content: [{ type: "text", text: "" }],
        structuredContent: {
          bundles: [{ path: "", four_eyes: true }],
          signed_in: true,
          admin: false,
        },
      };
    }
    return { content: [{ type: "text", text: "" }], structuredContent: {} };
  },
};

window.__reload = (sectionId, newBody) => {
  stored = stored.map((x) => (x.id === sectionId ? { ...x, body: newBody } : x));
  reloadNote();
};

function NoteHost(): JSX.Element {
  const [sections, setSections] = useState(stored);
  const [active, setActive] = useState<string | null>(stored[0]?.id ?? null);
  useEffect(() => {
    reloadNote = () => setSections(stored);
    window.__select = (id) => setActive(id);
  }, []);
  return (
    <NotePanel
      adapter={noteAdapter}
      note={{ file: "notes/a.md", frontmatter: withSources ? { sources: HARNESS_SOURCES } : {}, sections } as never}
      activeSectionId={active}
      onSectionFocus={(id) => setActive(id)}
      onMutated={() => setSections(stored)}
      onToast={(m) => window.__toasts.push(m)}
    />
  );
}

// ---- ?view=app ---------------------------------------------------------------

const appState = (id: string): Record<string, unknown> => ({
  id,
  type: "policy",
  validity: "current",
  curation: "human_only",
  classification: "internal",
});
interface AppNote {
  file: string;
  frontmatter: { title: string };
  sections: HarnessSection[];
}
const appNotes: AppNote[] = [
  {
    file: "bundles/acme/finanzen/spesen.md",
    frontmatter: { title: "Spesenreglement" },
    sections: [
      {
        id: "sec-a00001",
        title: "Spesenreglement",
        depth: 1,
        body: "Gilt für alle.",
        state: appState("sec-a00001"),
        derived: UNCONFIRMED,
      },
      {
        id: "sec-a00002",
        title: "Kilometerpauschale",
        depth: 2,
        body: "Eine Pauschale je Kilometer.",
        state: appState("sec-a00002"),
        derived: UNCONFIRMED,
      },
      {
        id: "sec-a00003",
        title: "Bahnfahrten",
        depth: 2,
        body: "Halbtax, keine Pauschale.",
        state: appState("sec-a00003"),
        derived: UNCONFIRMED,
      },
      // One level below «Bahnfahrten», for the indent and the place in the
      // note.
      {
        id: "sec-a00004",
        title: "Lange Strecken",
        depth: 3,
        body: "Über drei Stunden: zweite Klasse.",
        state: appState("sec-a00004"),
        derived: UNCONFIRMED,
      },
    ],
  },
  {
    file: "bundles/acme/steuern/finanzamt.md",
    frontmatter: { title: "Finanzamt" },
    sections: [
      {
        id: "sec-b00001",
        title: "Finanzamt",
        depth: 1,
        // A link to a section in another note (followed in the
        // reading view instead of opened as a page).
        body: "Das Finanzamt erhebt Steuern, auch auf das [Kilometergeld](taflux://bnd_a1b2c3/sec-a00002).",
        state: appState("sec-b00001"),
        derived: UNCONFIRMED,
      },
      {
        id: "sec-b00002",
        title: "Fristen",
        depth: 2,
        body: "Fristen beachten.",
        state: appState("sec-b00002"),
        derived: UNCONFIRMED,
      },
    ],
  },
  ...Array.from({ length: 40 }, (_, i) => {
    const id = `sec-c000${(i + 1).toString(16).padStart(2, "0")}`;
    return {
      file: `bundles/acme/diverses/notiz-${i + 1}.md`,
      frontmatter: { title: `Notiz ${i + 1}` },
      sections: [
        {
          id,
          title: `Notiz ${i + 1}`,
          depth: 1,
          body: `Füllnotiz ${i + 1}.`,
          state: appState(id),
          derived: UNCONFIRMED,
        },
      ],
    };
  }),
];
// Variant E: a note with a long title, and enough sections to
// scroll, for the one line that stays and the app bar that glides.
appNotes.push({
  file: "bundles/acme/steuern/pflichten.md",
  frontmatter: {
    title: "Zusammenfassung der steuerlichen Pflichten gegenüber dem Finanzamt für Kapitalgesellschaften",
  },
  sections: Array.from({ length: 8 }, (_, i) => {
    const id = `sec-e0000${i + 1}`;
    return {
      id,
      title: i === 0 ? "Pflichten" : `Pflicht ${i}`,
      depth: i === 0 ? 1 : 2,
      body: "Die Erklärungspflicht gilt jährlich. ".repeat(12),
      state: appState(id),
      derived: UNCONFIRMED,
    };
  }),
});
if (params.get("bundles") === "1") {
  for (const [i, file] of [
    "bundles/kunden/nordwind/offerten/lager.md",
    "bundles/kunden/suedhang/baustelle.md",
  ].entries()) {
    const id = `sec-f0000${i + 1}`;
    appNotes.splice(-1, 0, {
      file,
      frontmatter: { title: i === 0 ? "Offerte Lagerhalle" : "Baustelle Südhang" },
      sections: [{ id, title: "Umfang", depth: 1, body: "Drei Hallen.", state: appState(id), derived: UNCONFIRMED }],
    });
  }
}

// `&folders=many`: thirty folders of eight notes in one bundle, for what needs a tree longer than the window.
if (params.get("folders") === "many") {
  const like = appNotes[0]!;
  for (let f = 1; f <= 30; f++) {
    for (let i = 1; i <= 8; i++) {
      const nr = `${String(f).padStart(2, "0")}${i}`;
      appNotes.push({
        ...like,
        file: `bundles/acme/ordner-${nr.slice(0, 2)}/notiz-${i}.md`,
        frontmatter: { ...like.frontmatter, title: `Notiz ${nr}` },
        sections: [{ ...like.sections[0]!, id: `sec-e00${nr}`, title: `Notiz ${nr}` }],
      });
    }
  }
}

const appReview = [
  {
    file: appNotes[0]!.file,
    section_id: "sec-a00002",
    title: "Kilometerpauschale",
  },
  { file: appNotes[1]!.file, section_id: "sec-b00002", title: "Fristen" },
];
// `&wait=many`: every section of the long note waits too, for
// the window of open review blocks (five open, the rest closed). Not by
// default: the review run's tests count two entries.
const pflichten = appNotes[appNotes.length - 1]!;
if (params.get("wait") === "many") {
  for (const x of pflichten.sections) {
    appReview.push({ file: pflichten.file, section_id: x.id, title: x.title });
  }
}
// `&contra=1`: «Bahnfahrten» contradicts «Kilometerpauschale», stored in the
// header as the corpus sees it (the red «!», «Resolve…»).
if (params.get("contra") === "1") {
  const bahn = appNotes[0]!.sections.find((x) => x.id === "sec-a00003")!;
  bahn.state = {
    ...bahn.state,
    edges: [{ type: "widerspricht", to: "sec-a00002", state: "confirmed" }],
  };
}

const appAdapter: Adapter = {
  callTool: async (name, args) => {
    window.__calls.push({ name, args });
    const ok = (structuredContent: Record<string, unknown>) => ({
      content: [{ type: "text", text: "" }],
      structuredContent,
    });
    switch (name) {
      case "list_notes":
        return ok({
          notes: appNotes.map((n) => ({
            file: n.file,
            title: n.frontmatter.title,
          })),
        });
      case "read_note":
        return ok(appNotes.find((n) => n.file === args.file) as never);
      case "list_review_queue":
        return ok({
          items: appReview
            .filter((r) =>
              appNotes.some((n) => n.sections.some((x) => x.id === r.section_id && x.derived.trust !== "confirmed")),
            )
            .map((r) => ({
              ...r,
              validity: "current",
              trust: "unconfirmed",
              reason: "never reviewed",
              reason_code: "never",
            })),
          withheld_imports: 0,
          inbox: [],
        });
      case "list_inbox":
        return ok({ inbox: [] });
      // `&bundles=1`: three bundles, for what shows where a note lies and
      // who may read it (ADR 0101). Not by default: the other tests lay out
      // the page without them.
      case "list_bundles":
        return ok(
          params.get("bundles") === "1"
            ? {
                admin: params.get("admin") === "1",
                bundles: [
                  {
                    path: "bundles/acme",
                    readers: ["everyone"],
                    maintainers: ["redaktion"],
                    confirmers: ["fachstelle", "geschaeftsleitung"],
                    may_change: true,
                    may_confirm: false,
                  },
                  {
                    path: "bundles/kunden/nordwind",
                    readers: ["verkauf", "geschaeftsleitung", "projektleitung"],
                    maintainers: ["verkauf"],
                    confirmers: [],
                    may_change: false,
                    may_confirm: false,
                  },
                  {
                    path: "bundles/kunden/suedhang",
                    readers: ["verkauf"],
                    maintainers: ["verkauf"],
                    confirmers: [],
                    may_change: false,
                    may_confirm: false,
                  },
                ].map((b, i) => ({
                  ...b,
                  bundle_id: `bnd_00000${i + 1}`,
                  readers_declared: true,
                  readable: true,
                  depth: 1,
                })),
                plain_folders: [
                  "bundles/kunden",
                  ...new Set(appNotes.map((n) => n.file.slice(0, n.file.lastIndexOf("/")))),
                ].filter((f) => f !== "bundles/acme"),
              }
            : { bundles: [], plain_folders: [] },
        );
      case "browse_notes": {
        const words = (args.words as string[] | undefined)?.map((w) => w.toLowerCase());
        const dir = (f: string): string => f.replace(/^bundles\//, "").replace(/\/?[^/]*$/, "");
        const hits = appNotes.filter((n) =>
          words
            ? words.every((w) => `${n.file} ${n.frontmatter.title}`.toLowerCase().includes(w))
            : dir(n.file) === args.folder,
        );
        const below = appNotes.filter((n) => `${dir(n.file)}/`.startsWith(`${args.folder}/`));
        const offset = Number(args.offset ?? 0);
        return ok({
          notes: hits.slice(offset, offset + Number(args.limit ?? 100)).map((n) => ({
            file: n.file,
            title: n.frontmatter.title,
            own_title: true,
            sections: n.sections.length,
          })),
          total: hits.length,
          offset,
          ...(words
            ? {}
            : { below: { notes: below.length, sections: below.reduce((sum, n) => sum + n.sections.length, 0) } }),
        });
      }
      case "list_quarantine":
        return ok({ items: [] });
      case "list_relations":
        return ok({
          file: args.file,
          section_id: args.section_id,
          relations:
            args.section_id === "sec-a00002"
              ? [
                  // `&contra=1`: the contradiction stored at «Bahnfahrten»,
                  // seen from this end.
                  ...(params.get("contra") === "1"
                    ? [
                        {
                          rel: "widerspricht",
                          role: "contradiction",
                          reverse: "widerspricht",
                          target: "sec-a00003",
                          file: appNotes[0]!.file,
                          section_id: "sec-a00003",
                          origin: "incoming",
                          incoming: true,
                          state: "confirmed",
                          title: "Bahnfahrten",
                          dangling: false,
                          resolve: {
                            suggestion: { winner: null, hint: "same_bundle" },
                            exception_this_wins: true,
                            exception_other_wins: true,
                            supersede_this_wins: true,
                            supersede_other_wins: true,
                          },
                        },
                      ]
                    : []),
                  {
                    rel: "references",
                    target: "sec-b00001",
                    file: appNotes[1]!.file,
                    section_id: "sec-b00001",
                    origin: "stored",
                    state: "confirmed",
                    note: "Die Pauschale meldet die Buchhaltung dem Finanzamt.",
                    title: "Finanzamt",
                    dangling: false,
                  },
                ]
              : args.section_id === "sec-a00003"
                ? [
                    // An open contradiction (docs/entwurf/vorrang.md), to resolve.
                    {
                      rel: "widerspricht",
                      role: "contradiction",
                      target: "sec-a00002",
                      file: appNotes[0]!.file,
                      section_id: "sec-a00002",
                      origin: "stored",
                      state: "confirmed",
                      note: "Halbtax oder Pauschale? Klärung mit der Buchhaltung.",
                      title: "Kilometerpauschale",
                      dangling: false,
                      resolve: {
                        suggestion: { winner: null, hint: "same_bundle" },
                        exception_this_wins: true,
                        exception_other_wins: true,
                        supersede_this_wins: true,
                        supersede_other_wins: true,
                      },
                    },
                  ]
                : [],
          pending: [],
        });
      case "write_section":
        for (const n of appNotes) {
          n.sections = n.sections.map((x) => (x.id === args.section_id ? { ...x, body: String(args.body) } : x));
        }
        return ok({ commit: "abcdef1234567" });
      case "set_section_state":
        for (const n of appNotes) {
          n.sections = n.sections.map((x) =>
            x.id === args.section_id ? { ...x, state: { ...x.state, ...(args.patch as object) } } : x,
          );
        }
        return ok({ commit: "abcdef1234567" });
      // Confirming is its own tool since taflux-okf/1; trust follows.
      case "confirm_section":
        for (const n of appNotes) {
          n.sections = n.sections.map((x) => (x.id === args.section_id ? { ...x, derived: CONFIRMED } : x));
        }
        return ok({ commit: "abcdef1234567", derived: CONFIRMED });
      // Moving into `bundles/geheim` is refused for references, as the
      // server refuses it (superseding is offered instead).
      case "file_note":
        if (args.to === "bundles/geheim") {
          return {
            isError: true,
            content: [{ type: "text", text: "refused" }],
            structuredContent: {
              error: {
                code: "write_rule_violation",
                message: "refused",
                reason: "file_referenced",
                params: {
                  file: String(args.from),
                  count: 2,
                  refs: "bundles/acme/steuern/finanzamt.md#sec-b00001, …",
                  folder: "bundles/geheim",
                },
              },
            },
          };
        }
        return ok({ to: `${args.to}/x.md`, retargeted: 0 });
      case "supersede_note": {
        const note = appNotes.find((n) => n.file === args.from)!;
        return ok({
          from: args.from,
          to: "bundles/geheim/spesen.md",
          mode: "placeholder",
          dry_run: Boolean(args.dry_run),
          sections: note.sections.map((x) => ({
            from: x.id,
            to: x.id.replace("sec-a", "sec-f"),
          })),
          retargeted: 0,
          kept: ["bundles/acme/steuern/finanzamt.md#sec-b00001"],
          edges_dropped: [
            {
              section: "sec-a00002",
              rel: "references",
              to: "taflux://bnd_0000aa/sec-b00001",
            },
          ],
          supersedes_edge: false,
        });
      }
      case "list_vocabulary":
        return ok({
          terms: [
            { kind: "type", term: "policy" },
            {
              kind: "relation",
              term: "references",
              reverse: "referenziert von",
              description: "Verweist auf eine Stelle, die mitgelesen gehört.",
              synonyms: [],
            },
            {
              kind: "relation",
              term: "widerspricht",
              reverse: "widerspricht",
              description: "Beide Abschnitte sagen zur selben Frage Verschiedenes; zu klären.",
              synonyms: ["contradicts"],
            },
          ],
        });
      default:
        return ok({ commit: "abcdef1234567" });
    }
  },
};

/**
 * `?view=app&meaningDelay=ms`: an answer ranked by meaning comes that much
 * later, so a test can see the list wait for it (spinner, blur).
 */
const meaningDelay = Number(params.get("meaningDelay") ?? "0");
function slowMeaning(a: Adapter): Adapter {
  if (!(meaningDelay > 0)) return a;
  return {
    ...a,
    callTool: async (name, args) => {
      if (name === "find_sections" && args?.ranking === "meaning") {
        await new Promise((r) => setTimeout(r, meaningDelay));
      }
      return a.callTool(name, args);
    },
  };
}

/** `&noteDelay=ms`: a note comes that much later, as from a server far away. */
const noteDelay = Number(params.get("noteDelay") ?? "0");
function slowNotes(a: Adapter): Adapter {
  if (!(noteDelay > 0)) return a;
  return {
    ...a,
    callTool: async (name, args) => {
      if (name === "note_context") await new Promise((r) => setTimeout(r, noteDelay));
      return a.callTool(name, args);
    },
  };
}

/**
 * `&ranked=1`: ranked by meaning, as with an embedding model, and nothing came by meaning only.
 * `&ranked=mixed`: every second row came by meaning only, and the first view leaves out four rows.
 */
function rankedByMeaning(a: Adapter): Adapter {
  const ranked = params.get("ranked");
  if (ranked !== "1" && ranked !== "mixed") return a;
  return {
    ...a,
    callTool: async (name, args) => {
      const res = await a.callTool(name, args);
      if (name !== "find_sections" || args?.ranking !== "meaning" || !res.structuredContent) return res;
      const rows = (res.structuredContent as { rows: { file: string; id: string }[] }).rows;
      const mixed =
        ranked === "mixed"
          ? {
              meaning_rows: rows.filter((_, i) => i % 2 === 1).map((r) => `${r.file}#${r.id}`),
              compact: Math.max(2, rows.length - 4),
            }
          : { meaning_rows: [], compact: 10 };
      return { ...res, structuredContent: { ...res.structuredContent, ranked_by_meaning: true, ...mixed } };
    },
  };
}

/** `&bundles=1`: the overview names the readable bundles, as the server's does. */
function namedBundles(a: Adapter): Adapter {
  if (params.get("bundles") !== "1") return a;
  return {
    ...a,
    callTool: async (name, args) => {
      const res = await a.callTool(name, args);
      if (name !== "directory_overview" || !res.structuredContent) return res;
      return {
        ...res,
        structuredContent: { ...res.structuredContent, bundles: ["acme", "kunden/nordwind", "kunden/suedhang"] },
      };
    },
  };
}

const view = params.get("view");
if (view === "app") {
  // The app lays itself out over the whole window.
  document.getElementById("root")!.removeAttribute("style");
}

createRoot(document.getElementById("root")!).render(
  view === "app" ? (
    <App
      adapter={slowNotes(slowMeaning(rankedByMeaning(namedBundles(withFindSections(appAdapter)))))}
      initialLocale="en-US"
    />
  ) : (
    <I18nProvider locale="en-US">
      {view === "note" ? (
        <NoteHost />
      ) : (
        <MarkdownField
          adapter={adapter}
          file="notes/a.md"
          sectionId="sec-e2e001"
          initialBody={body}
          level={level}
          confirmed={false}
          onSaved={() => window.__toasts.push("saved")}
          onError={(m) => window.__toasts.push(`error: ${m}`)}
          onDiscarded={() => window.__toasts.push("discarded")}
        />
      )}
    </I18nProvider>
  ),
);
