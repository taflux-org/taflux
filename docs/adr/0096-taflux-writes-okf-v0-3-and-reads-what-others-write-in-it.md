# ADR 0096 — taflux writes OKF v0.3 and reads what others write in it: single values as lists, bundle metadata admitted, import keeps description and resource

## Status

Accepted, 2026-12-18; E6 decided by the user. E5 (footnotes and foreign
sources) is decided by
[ADR 0100](0100-a-footnote-cites-a-source-entry-and-taflux-writes-its-definition-in-the-section.md).
Design:
[`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-773bb6e) (packages B, C
and D, decisions E5 and E6). Supersedes in ADR 0068 the sentence «Jede
`.md` ist jederzeit ein vollständiges OKF-v0.2-Konzept» (Consequences):
the version is v0.3.
How taflux reads a link without `/` in a section text (Out of Scope,
last point; Consequences, first point) is decided by
[ADR 0098](0098-links-follow-okf-v0-3-taflux-uri-unique-section-ids-export-for-in-house-use.md): from the file's directory, as OKF v0.3 says.

## Context

OKF v0.3 ([`okf/okf-v0.3.md`](../okf/okf-v0.3.md)) makes v0.2 precise.
Beside the rule on current verifications (ADR 0095), these parts concern
taflux:

- §6, §6.2: a path without a leading `/` resolves from the **directory of
  the file** that contains it; with `/` from the bundle root. taflux reads
  a link in a section text without `/` as a path from the repository root
  (`relations.ts`, `parseRef`), and agents write links that way, because
  the tools hand them such paths. taflux's own example bundle
  (`fixtures/okf-example`) was written that way too.
- §11.2: where a field is a list, a single item is a list of one. `tags:
  x` is one tag, not split at commas. taflux dropped such values silently,
  in `readHeader` and in the import.
- §8.1: a bundle-root `index.md` may carry `title`, `description`,
  `license` and keys starting with `x-` beside `okf_version`. taflux's gate
  refused every key but `okf_version`.
- §4: producers SHOULD quote values that look like numbers or booleans.
  taflux decided «safe to write unquoted» by YAML 1.2 only; `yes` stayed
  unquoted, which a YAML 1.1 reader (PyYAML, for example) reads as `true`.
- §4.1: `resource` names the asset a concept describes. taflux's header had
  no such key.
- §5.1: `sources` entries carry `author`, `usage_count`, `last_modified`;
  a claim in the body cites a source by a footnote `[^id]`. taflux keeps
  sources per section, not per claim, and its editor cannot insert or
  show footnotes as such.

What an import must not do stays as it is: nothing imported is reviewed
(`import.ts`), and a `human:` entry arises only from a confirmation
(ADR 0068, point 16).

### Out of Scope

- Importing a whole foreign bundle in one step.
- Writing `title`, `description` or `license` into the bundle-root
  `index.md` (taflux has no such data yet).
- A tool to set `resource` on a note.
- The names of taflux's own keys (ADR 0097).
- How taflux reads a link without `/` in a section text: it keeps reading
  it from the repository root, a deviation from §11.2 («MUST resolve both
  in-bundle forms»). Reading it from the file's directory would lose the
  links agents write today; the way out, links made unambiguous on write,
  is a separate decision
  ([`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-a1f6978), E7).

## Decision

1. **taflux declares `okf_version: "0.3"`** in every bundle-root
   `index.md`.
2. **taflux keeps writing links between notes with `/`** (from the bundle
   root), a form every OKF version reads the same. The example bundle is
   written that way.
3. **A single value counts as a list of one** for `tags` and `sources`,
   when reading a header and in the import. A text under `tags` is one tag.
4. **The gate admits `title`, `description`, `license` and keys starting
   with `x-` in a bundle-root `index.md`**, beside `okf_version`. Any other
   key is still refused, and a subdirectory's `index.md` still carries no
   frontmatter.
5. **A scalar is quoted when a YAML 1.1 parser would read it differently
   from YAML 1.2.** Instants stay unquoted: §5 requires readers to accept
   both forms, and quoting them would rewrite the header of every file.
6. **`resource` is a file-level key**, after `description` in the canonical
   order. A write keeps it from the stored header, like `description`.
7. **The import keeps `description` and `resource`.** It does not take
   over the foreign `sources`: their footnotes `[^id]` stand in the text,
   which taflux cannot yet tie to a section
   ([`graveyard/entwurf/fussnoten-je-abschnitt.md`](../graveyard/entwurf/fussnoten-je-abschnitt.md)).
8. **The import never takes over trust or lifecycle:** `generated`,
   `verified`, `status`, `stale_after`, `superseded_by`. It names what it
   dropped (these, `sources`, `usage_window`) and every unknown key in its
   answer (`dropped_fields`).

## Considered Options

**Write links relative to the file (`../x.md#sec-…`) instead of with `/`.**
Both forms are valid in v0.3. Rejected: a link with `/` survives a move of
the linking note within its bundle unchanged.

**Read links without `/` from the file's directory at once.** Rejected for
now: the search index takes the path of a link as the place of its target
(`resolveEdges`), so every link an agent wrote from the repository root
would lose its edge (design, E7).

**Take over foreign `verified` entries as provenance.** `human:` is an
assertion in OKF; anyone can write it. Rejected: a taflux reader would see
a person's name next to text nobody here has read. Named in the answer
instead.

**Take over the foreign `sources` and tie each section to the sources of
its footnotes.** Put back by the user: footnotes in taflux need a concept
of their own, per section (`graveyard/entwurf/fussnoten-je-abschnitt.md`).

**Quote instants too.** Rejected (point 5).

## Consequences

- A link `glossary.md#sec-…` written by another OKF tool from a directory
  other than the root points at nothing in taflux (§6.1: a reader must
  accept broken links), until E7 is decided otherwise.
- The answer of `import_note` gets a new field `dropped_fields`; the
  input of the tool does not change.
- Existing `index.md` files declare `0.2` until `rebuild_derived` runs or
  the bundle is written.
- To revisit when taflux gets bundle descriptions
  ([`further_dev/okf-bundle-metadaten.md`](../further_dev/okf-bundle-metadaten.md)).

## References

- Design: [`entwurf/okf-v0.3.md`](../entwurf/okf-v0.3.md#tfx-773bb6e)
- Specification: [`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §4, §4.1, §5.1,
  §6, §8.1, §11.2
- Code: `packages/knowledge-store/src/relations.ts`, `header.ts`,
  `import.ts`, `gate.ts`, `bundles.ts`;
  `packages/mcp-server/src/operations/import-note.ts`
- ADR 0068, ADR 0095, ADR 0097
