/**
 * The language of a demo scenario: who acts, the steps of the story, and
 * the scenario itself. Read by the generator (generate.ts); the one
 * scenario is in fixture-ingenieurbuero.ts.
 */

/** Who acts. `blind` is a write-only endpoint (quarantine). */
export type As = "agent" | "human" | "blind";

import type { Classification } from "@taflux/knowledge-store";
import type { FachwissenArticle } from "./fachwissen.js";

/**
 * One step of the story. Sections are named by a key; `{{key}}` in a body is
 * replaced by the section's stable address `taflux://bnd_…/sec-…` when it is written.
 */
export type Step =
  | { kind: "clock"; at: string }
  | {
      kind: "note";
      key: string;
      as: As;
      /** The final path; the note lands in the inbox and is filed there. */
      file: string;
      type: string;
      /**
       * The title of the whole note: decided when the note is
       * created, `""` for none. Not the heading of its first section, or the
       * demo would show both alike («Stand» above «Stand»).
       */
      note_title: string;
      title: string;
      body: string;
      classification?: Classification;
      /** Leave it in the inbox (not filed). */
      stay_in_inbox?: boolean;
      /** The person who writes it, or on whose behalf (Scenario.people). */
      by?: string;
    }
  | {
      kind: "section";
      key: string;
      as: As;
      note: string;
      after?: string;
      placement?: "sibling" | "child";
      type?: string;
      title: string;
      body: string;
      classification?: Classification;
      by?: string;
    }
  | {
      kind: "import";
      key: string;
      file: string;
      markdown: string;
      document_id: string;
      revision: string;
      classification: Classification;
      /** Keys for the imported sections, in heading order. */
      section_keys: string[];
    }
  | {
      kind: "state";
      as: As;
      key: string;
      patch: Record<string, unknown>;
      reason?: string;
    }
  | { kind: "confirm"; key: string; level?: boolean; by?: string }
  | { kind: "write"; as: As; key: string; body: string; by?: string }
  | {
      kind: "relate";
      as: As;
      key: string;
      rel: string;
      to: string;
      /** Why the two belong together (stored with the edge). */
      note?: string;
      /** The person who sets the edge; without it the demo author. */
      by?: string;
    }
  /** A note added to or changed on an existing edge (`set_relation_note`). */
  | {
      kind: "edge-note";
      key: string;
      rel: string;
      to: string;
      note: string;
      reopen: boolean;
    }
  | { kind: "process"; key: string; by: string }
  | {
      kind: "reopen";
      key: string;
      reason: "source" | "hint" | "neighbor";
      by: string;
    }
  | { kind: "cycle"; cap: number }
  /** A person sets the defaults of a file (`set_file_defaults`). */
  | { kind: "defaults"; note: string; owner: string }
  /** A person resolves a contradiction (`resolve_contradiction`). */
  | {
      kind: "resolve";
      key: string;
      other: string;
      outcome: "exception" | "supersede" | "drop" | "parallel";
      winner?: "this" | "other";
      note?: string;
      /** The person who resolves; without it the demo author. */
      by?: string;
    }
  /**
   * The validity of a bundle changes (`scope` in its manifest, ADR 0036):
   * an operator edits the manifest file and commits it. Used to show a
   * contradiction from before two projects became local (scenario 12).
   */
  | { kind: "scope"; bundle: string; scope: "local" | "shared" }
  /**
   * A person writes and confirms articles into a bundle, all in one commit
   * (fachwissen.ts; docs/graveyard/entwurf/demo-ausbau.md#tfx-18da7e3). She must hold
   * both roles there.
   */
  | {
      kind: "articles";
      by: string;
      bundle: string;
      articles: readonly FachwissenArticle[];
      /** How many articles get a text link, how many edges; for tests and the medium size. */
      textLinks?: number;
      edgeArticles?: number;
    }
  /** A person asks for a fresh review (`request_review`, human only). */
  | { kind: "request"; key: string }
  | {
      kind: "research";
      key: string;
      id: string;
      resource: string;
      title: string;
      query: string;
    };

/**
 * A scenario for the generator (generate.ts): its bundles, the files written
 * before any knowledge, the story, and who acts. The one demo is
 * «Ingenieurbüro» (fixture-ingenieurbuero.ts, docs/graveyard/entwurf/demo-ingenieurbuero.md).
 */
export interface Scenario {
  name: string;
  bundles: Readonly<Record<string, { path: string; id: string }>>;
  scaffold: Readonly<Record<string, string>>;
  steps: readonly Step[];
  author: { name: string; email: string };
  seed: string;
  start: string;
  blindClient: string;
  /**
   * Persons who may act in a step (`by`), with the names git shows. A step
   * without `by` is written by the demo author; a confirmation needs `by`
   * (ADR 0014: only a signed-in person confirms).
   */
  people: Readonly<Record<string, { name: string; groups: string[] }>>;
  /**
   * The identifier each person gets in the repository (`human:<id>`), when
   * the demo is shown with an identity provider that chooses its own
   * (person-ids.ts). Without it a person's identifier is her key in
   * `people`.
   */
  personIds?: Readonly<Record<string, string>>;
}
