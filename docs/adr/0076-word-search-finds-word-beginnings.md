# ADR 0076 — The word search finds word beginnings, weighted below an exact hit

## Status

Accepted and decided by the user 2026-12-11

## Context

German joins words: «Absturzsicherung», «Brandschutzpläne». The word search
(BM25, pg_search) compares whole words after the stemmer (ADR 0073 lists what
it reads). The stemmer cuts endings such as «-es» or «-en»; it does not split
compounds. In the demo «Ingenieurbüro», «absturz ordner:arbeitssicherheit»
found nothing by words, although the heading of `arbeitssicherheit/absturz.md`
is «Absturzsicherung»; only the search by meaning brought it.

The editor's search panel, which matches parts of words while the person
types, did find it; after Enter the list did not.

pg_search can look up the words of its index that begin with a given
beginning (a regular expression `word.*` over the words of the index,
`pdb.regex`).

### Out of Scope

- Parts in the middle or at the end of a word («sicherung» in
  «Absturzsicherung»): that needs splitting compounds with a dictionary, or
  n-grams, each with more noise and a larger index.
- Tolerance for typos (`fuzzy(1)` and more).
- The counts per trust space (`classify`, the count of withheld sections):
  they stay with exact words.

## Decision

1. In a search for a person (search_knowledge, the editor's search, the
   arms of the mixed list), every word of the request with **5 letters or
   more** also counts as a word beginning (`wordBeginnings`).
2. The beginnings are further conditions of the same BM25 query, one
   `pdb.regex('word.*')` per word (at most 8 words), **weighted below an
   exact hit in the same field**: heading 2 (exact 5), title of the note 1
   (exact 2), text 0.5 (exact 1). The section id gets none. The words hold
   only letters and digits and go in as parameters, so no pattern syntax can
   come in. `fuzzy(0, t)` (prefix at edit distance 0), tried first, found no
   longer word: pg_search treats distance 0 as an exact word.


## Considered Options

- **Word beginnings, 5 letters or more (chosen):** covers the common German
  case, the searched word at the start of the compound; no new index.
- **From 4 letters:** «bau» and «haus» are excluded either way; «haus» would
  take in «Hausordnung», «Hausarzt», «Haushalt». Too much noise for little.
- **N-grams on headings and titles:** also finds parts in the middle, but a
  new field, a larger index and a measurement first.
- **Splitting compounds with a dictionary** (as Lucene's decompounder): the
  best quality; needs a word list (licence) and a step in the index service.

## Consequences

- «absturz» finds «Absturzsicherung», «brandschutz» finds «Brandschutzpläne»,
  in the block «Wortsuche» of the editor and in an agent's search.
- More hits for long words; an exact hit in the same field stays ahead.
- The help «Wie man sucht» says it in four languages: word forms and, from 5
  letters, word beginnings yes; parts inside a word no.
- The search costs a little more per long word (pg_search looks up every
  word in the index that begins with it).

## References

- [ADR 0004](0004-hybride-suche-pg-search-und-pgvector.md) (hybrid search),
  [ADR 0073](0073-word-search-reads-the-note-title.md) (what the word search
  reads)
- pg_search: regular expressions over the words of the index (`pdb.regex`), fuzzy prefix (`fuzzy(n, t)`), <https://docs.paradedb.com/documentation/full-text/fuzzy>
