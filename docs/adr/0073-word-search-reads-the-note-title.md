# ADR 0073 — The word search reads the title of the note too, at a lower weight than the section's own title

## Status

Accepted, 2026-12-11, decided by the user after a test in the demo
«Ingenieurbüro» (mini company).

## Context

The search index holds sections, not notes (ADR 0004). Its full-text search
(BM25, pg_search) read the title of a section, its id and its text, but not
the title of the note the section stands in.

In the demo, the word «Sonnenhalde» stood in the folder `projekte/sonnenhalde`
only in the titles of two notes («Planstandard Sonnenhalde», «Wohnüberbauung
Sonnenhalde, Winterthur»), never in a section. A person allowed to read the
folder searched for «Sonnenhalde» and found nothing in it.

The literal list of the editor (without ranking by meaning) already searches
the note's title; the list ranked by meaning did not. Depending on the list,
the same word found a note or not.

The title of a note applies to every section of the note. Counted as much as a
section's own title (weight 5), every section of a note with the word in its
title would rank above every section that has the word in its own title or
text.

### Out of Scope

- The vectors. Their input stays the section's title and text
  (`sectionEmbeddingInput`).
- The literal list of the editor, which reads the directory, not this index.

## Decision

1. **The search table gets the column `note_title`**: the note's own title
   from its header, trimmed; empty when the note has none. The path shown in
   place of a missing title is not used.
2. **The BM25 index covers `note_title`**, with the same tokenizer as title
   and text when stopwords or a stemmer are set.
3. **Weight 2**: the section's own title and id count 5, the note's title 2,
   the text 1.
4. **The schema version of the search database goes up to 6.** The index
   service drops the search databases at its next start and builds them anew
   from git; the vectors come from the vector cache.

## Considered Options

**The note's title in the vector as well.** The vector cache is keyed by the
model's input; a new input would compute every vector again, hours without a
GPU. Rejected.

**Weight 5, like the section's own title.** Every section of a note with the
word in its title would rank above sections that name the word themselves.
Rejected.

**Searching the directory for note titles and adding its hits to the list.**
Two sources for one list, ranked differently. Rejected.

## Consequences

- A word that stands only in a note's title finds all sections of that note.
- All sections of such a note score alike on that word; their own titles and
  texts decide their order among each other.
- The omission checker of a filtering space uses the same word search
  (`countWithheld`). A request that matches a note's title now also touches
  the sections of that note the space withholds, and counts them.
- Upgrading rebuilds the search databases (as in ADR 0071); until the full
  pass has committed, the search finds nothing.

## References

- Code: `packages/retrieval/src/postgres-index.ts` (`initSchema`,
  `bm25Keys`, `DOC_COLS`), `packages/retrieval/src/entries.ts`
  (`entriesForNote`), `packages/knowledge-store/src/index-port.ts`
  (`IndexEntry.note_title`)
- Test: `packages/retrieval/test/note-title-search.test.ts`
