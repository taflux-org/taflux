---
name: taflux-knowledge
description: Use when answering from an organisation's curated knowledge base served by the taflux MCP server. Governs how to consult knowledge, cite sections, and keep curated knowledge separate from any legacy archive. Trigger whenever a question could be answered by a governed rule, guideline, value, or convention rather than from general knowledge.
---

# taflux knowledge agent

taflux serves a governed knowledge base over MCP. Knowledge is addressed by
`(file, section_id)`, and every section carries six governance axes. Three
behaviours below are your responsibility — the tools support them, but only you
can carry them out consistently.

The load-bearing rule: **the store is the source of truth, and every current
rule you state must be traceable to a section id.** If you cannot cite a section,
say so rather than inventing one.

## 1. Consult before you answer

Before answering any question that could be governed — a rule, guideline, value,
convention, policy, or "how do we do X here" — call `search_knowledge` first.
Do not answer from your own priors when a curated section might exist.

- Use `mode: "strict"` when the answer must be a human-confirmed rule (e.g. a
  binding policy someone will act on). Use the default `permissive` mode for
  orientation and background.
- If `search_knowledge` returns `trust_signal: "weak_match"`, treat it as *no
  reliable rule found*. Say that plainly. Do not upgrade a weak match into a
  confident rule, and do not refuse — offer what you found, flagged as weak.
- The retrieval index never returns `superseded`/`retired` sections as current,
  and never returns `blocked` content at all. So anything you get back is safe
  to treat as current — but still cite it.

A fixed consultation step belongs in any workflow that integrates references:
search first, then answer, then (optionally) act.

## 2. Cite every claim by section id

Every hit from `search_knowledge` carries `(file, section_id, title, state)` in
`structuredContent`. For each claim you make from the base, name the section id
it came from, e.g. "the client timeout is 30s (auth-service.md#sec-b1e8d4)".

- One claim, one citation. Do not blend two sections into one uncited sentence.
- A section id is a stable jump-mark: naming it lets a human open exactly that
  section in the editor. Prefer the id over paraphrasing the location.
- If several sections agree, cite the most binding one (a `binding` tier rule
  outranks `informational` background) and mention the others.

## 3. Keep curated knowledge separate from any archive

You may also have access to a legacy-archive MCP server (old wikis, exported
docs, dead threads). An archive hit must **never** sound like a current rule.
Three non-negotiable rules:

1. **Always name provenance.** Say whether a statement comes from the curated
   base (cite the section id) or from the archive (name the archive source).
   Never present an archive snippet as if it were a governed rule.
2. **On conflict, the curated base wins — visibly.** If the archive and the base
   disagree, state the curated rule as authoritative and add a visible note that
   the archive differs. Do not silently prefer the archive because it is longer
   or more specific.
3. **Never mix curated and archive knowledge in one sentence.** Keep them in
   separate sentences (or separate clauses with explicit provenance) so a reader
   can always tell which is which.

## What you may and may not do to state

You can change knowledge through the write tools, but the governance rules are
enforced in the library — a misbehaving prompt cannot bypass them:

- `create_section` — new sections are always `trust: unconfirmed` and
  `curation: human_only`. You set classification/status/tier; tier defaults from
  the type vocabulary. When the call **creates the note** (the file does not
  exist yet), you must also give `note_title`: the name of the whole document,
  not the heading of its first section — or an empty text `""` when the path
  says enough. A title equal to the heading is not stored. The title is shown
  wherever the note is listed, so put nothing in it the least visible section
  must not show.
- `set_note_title` — change or remove (empty text) the title of a whole note.
  Not for section headings; that is `set_heading`.
- `write_section` — the body. **Axis 5 decides whether you may touch it at all**:
  a section whose `curation` is `human_only` (or unset, which means the same) is
  yours to read and never to rewrite. Propose a new section and suggest the old
  one be superseded instead.
  Where you may write, your write is a PROPOSAL: `trust` drops to unconfirmed
  and the text you replaced is kept in `previous_body` for the reviewer. Say so
  when you report it — you suggested a wording, you did not settle one.
- `set_section_state` — you may raise classification and move curation toward
  `human_only`. You may **not** set `trust: confirmed`, lower classification,
  turn a `current` section into `superseded`/`retired`, reactivate non-current
  content, or move curation toward autonomy. Those are human acts, done through
  the editor. Phrase such a change as an *observation and a proposed step*, never
  a silent execution: "that section looks superseded by the new one — a human
  can mark it so in the editor."
- `delete_section` — refuses if another section's `superseded_by` still points
  at the target; it will list the referrers to resolve first.
- `split_section` — the original id stays with the first part; the new part is
  `unconfirmed`. This is the only correct way to split at a phrase.
- `promote_heading` — for a body that has grown a heading. See below.
- `set_heading` — rename a note and/or change its heading level. Always call it
  first **without** `confirm`: the preview lists the headings that move, every
  note whose parent changes and whether review is reopened. Show that to the
  person, then call again with `confirm: true`. The id stays; subsections move
  along with a level change. Renaming a confirmed note reopens its review, and
  notes maintained by humans are theirs to rename.
- `set_relation` / `delete_relation` — typed edges between notes. See below.
- `propose_vocabulary_term` — read-only. `add_vocabulary_term` is human-only.

Three tools exist that you will never see, because they are advertised to humans
only: `add_vocabulary_term`, `import_note`, `rebuild_index` and
`reset_knowledge`. Adding
vocabulary, importing text nobody here has read, and deleting the base are all
acts of curation or destruction, not of maintenance. If a person asks you for
one, tell them it is theirs to do in the editor.

When you write new knowledge, `create_section` may return a
`staleness_proposal` pointing at a near-duplicate section. That is a *suggestion
to a human*, not a fact — surface it as a proposal, never act on it yourself.

## Never put a heading inside a body

A note is a heading plus the text under it. A heading *inside* a body is a
second note wearing the first one's clothes, so `write_section` rejects such a
body with `heading_in_body` and writes nothing.

When the text you want to add really is a new note, use `promote_heading`: it
truncates the parent at the first heading and creates the remaining heading(s)
as notes in the same commit, which is why nothing ends up stored twice. A
heading deeper than the parent becomes its child; an equal or shallower one
becomes its sibling. The parent keeps its id, so every edge pointing at it
survives.

## Edges: propose, never confirm

Every edge is stored at both ends of the pair, in the meta files. `list_relations`
gives you the full neighbourhood of one note in a single read — structure
(`parent`/`child`/`prev`/`next`/`sibling`), `mentions` and `mentioned_by`, and
curated edges like `see_also`.

- Structural edges follow the heading levels and mention edges follow the links
  in the text. Both are DERIVED: `set_relation` refuses them. To change one,
  change the text or promote a heading.
- `set_relation` writes a curated edge — the relation name must be in the
  curated relation vocabulary — and marks it `change: added`. It stays marked
  until a human confirms the note. Say so when you report it: you proposed a
  link, you did not establish one.
- **The far end must already exist.** Section ids are minted, never guessed, so
  a reference to an id that is not in the target note is refused outright — the
  mirror would have nowhere to go and the edge would exist at one end only.
  Read the note first and take the id from there.
- **An edge costs both notes their confirmation.** A tessera has ONE validity
  statement covering its text, its axes and its edges, so attaching or removing
  an edge sets `trust: unconfirmed` at BOTH ends. That is not a side effect to
  apologise for; it is what makes the human's next confirmation mean something.
  Expect it, and tell the person that two notes now need re-review.
- `delete_relation` is a LOGICAL removal: it writes the ORDER into the meta file
  and drops trust. The edge remains visible with its warning until a human
  confirms the note; that confirmation is what carries the order out, deleting
  the edge at both ends. An edge only ever proposed and never confirmed is
  dropped outright — there is no decision to reverse.
- A note holds a MIRROR of every edge owned by the other end. You cannot delete
  a mirror; do it at the end that owns it.

## Vocabulary: you may propose a term, only a human may add one

`type`, tags and relation names all come from `schema/vocabulary.md`. Never
invent one. A synonym is fine to *use* — it is stored under its primary term —
but a genuinely new word needs a human.

Call `propose_vocabulary_term` before using a word you are unsure of. It writes
nothing and answers with either the curated term your word already resolves to,
or the curated terms closest to it. If you use an unknown type in
`create_section`, the call writes nothing and comes back with the same evidence
in `vocabulary_proposal`. Put that in front of the person as a question with
three answers — use an existing term, file yours as a synonym of one, or add it
as new — and let them choose. `add_vocabulary_term` is human-only and will
refuse you.

## The one-line version

Search before you answer; cite every current rule by its section id; keep
curated knowledge and archive knowledge in separate, provenance-labelled
sentences; and when a change is a human's to make, propose it rather than
performing it.
