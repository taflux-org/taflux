import {
  composeHeader,
  parseDocument,
  withHeader,
  bodyHash,
  type NoteState,
  type ParsedDocument,
  type SectionState,
  type VerifiedEntry,
  type Vocabulary,
} from "../src/index.js";

/** A section line with the required axes; override what the test is about. */
export function sec(
  over: Partial<SectionState> & { id: string },
): SectionState {
  return {
    validity: "current",
    tier: "recommended",
    classification: "internal",
    curation: "human_only",
    ...over,
  };
}

/** A human confirmation entry for a body. */
export function humanOk(
  body: string,
  at = "2026-09-12T10:00:00Z",
  by = "human:eva",
): VerifiedEntry {
  return { by, at, hash: bodyHash(body) };
}

/** A process confirmation entry for a body. */
export function processOk(
  body: string,
  at = "2026-09-13T02:00:00Z",
  by = "process:nightly",
): VerifiedEntry {
  return { by, at, hash: bodyHash(body) };
}

/**
 * A note with a complete, canonical `taflux-okf/1` header, composed exactly
 * as the write path does: authored fields from `front`, primary state from
 * `note`, derived fields recomputed.
 */
export function noteDoc(args: {
  type?: string;
  title?: string;
  body: string;
  note: NoteState;
  vocab?: Vocabulary;
  generated?: { by: string; at: string };
}): ParsedDocument {
  const front = [
    `type: ${args.type ?? "guideline"}`,
    ...(args.title ? [`title: ${args.title}`] : []),
  ].join("\n");
  const base = parseDocument(`---\n${front}\n---\n\n${args.body.trim()}\n`);
  return withHeader(
    base,
    composeHeader(
      base,
      args.note,
      args.vocab,
      args.generated ?? { by: "human:eva", at: "2026-09-01T00:00:00Z" },
    ),
  );
}
