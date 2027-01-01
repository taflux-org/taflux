# ADR 0134 — A search follows the edges of its first hits itself and brings their whole texts

## Status

Accepted and decided by the user, 2026-12-31. Changes point 3 of
[ADR 0131](0131-a-search-returns-excerpts-and-at-most-one-whole-text.md) (at most one whole
text) for endpoints that do not set `excerpt`.

## Context

Since ADR 0131, a search returns excerpts, and the agent reads what it needs with a
second call. We measured this with a small local model (Gemma, 26B) and nine questions
about the demo knowledge base:

- **It often does not read on.** It answered straight from the excerpts, whatever the
  instructions and the end of the answer told it. It even named sections as sources it had
  never seen whole.
- **It does not learn what else a note contains.** The question about unpaid invoices never
  got the second half of the rule, which stands in the next section.
- **It does not notice that there is nothing.** Every search returns hits. Asked about
  something the knowledge base does not have, it called tools up to ten times.

Naming the other sections of the best notes, as titles, solved the second problem and
made others worse: the model read titles of the wrong note instead of the hits.

### Out of Scope

- Which sections a search finds, and in which order.
- `read_sections` stays as it is. It is still there for what did not come along.
- The search in the editor, the suggester and the hint at similar sections get no texts,
  as before.

## Decision

1. **`TAFLUX_SEARCH_DETAIL` says per endpoint how much a search brings along:**

   | Value | Whole texts |
   | --- | --- |
   | `excerpt` | at most the first hit, as in ADR 0131 |
   | `text` | the first three sections of the word search and the first three of the search by meaning |
   | `edges` (default) | those, and the sections directly connected to them |

   *Why a setting and not an input of the tool:* the model that needs it most would not
   choose well.
2. **From both searches, not from the common list.** *Why:* a section that only one of them
   finds can be the right one, and the common list may put it further down.
3. **The order:** first the hits; then exceptions, contradictions and refinements; then
   the parent, the children and the neighbours in the note; then the other edges;
   suggestions and mere mentions last. Only one step far.
4. **At most `TAFLUX_SEARCH_CHARS` characters of whole texts (10,000).** A text is never cut.
   One that does not fit is named with its title, and a shorter one may still come.
5. **Nothing new becomes visible.** The texts come from the endpoint's own search index, only
   from readable bundles and only if they are valid; with `mode: strict` only confirmed ones.
   What lies in a bundle the person may not read, or in quarantine, is not there and is not
   reported as missing here. A text that came along because of an edge is
   treated like a hit: it names its own exceptions, has its checksum, and counts as text
   in the [encrypted log](0113-encrypted-log-of-the-sections-an-agent-received.md).
6. **The answer names the words of the query that stand in no section searched**
   (`words_nowhere`), with the word stems and beginnings of the word search. Only sections the
   person may read count. A word that stands only in a hidden section is reported like one
   that does not exist.
7. **Each answer ends with the next step that fits it**, for example «answer from the whole
   texts above». A hit also names the headings above it (`under`).

## Considered Options

- **Better instructions only.** Tried. The model does not follow them reliably.
- **Titles of the other sections of the best notes.** Tried and removed, see above. Edges also
  reach an exception in another note; a table of contents does not.
- **Whole texts without edges (`text`).** Measured: hardly more of the needed sections than
  with excerpts. It stays as a setting for short answers.
- **Let the agent follow the edges.** That was the plan before, because taflux does not know
  which edge matters for a question. With short sections this weighs little: a section with
  all its neighbours has less than 1,000 characters in half of the cases.
- **Follow edges more than one step.** Rejected: the amount grows quickly, and what is
  further away rarely belongs to the question.

## Consequences

- Most questions need one call. In one run per mode with Gemma, `edges` brought 23 of 23 needed
  sections, `excerpt` 16, in the same time.
- This was confirmed with three runs per model on 1 January 2027: with `edges`, every model got all
  needed sections every time. How good the answer is then depends on the model: Qwen3.5 35B
  named every expected fact and needed 19 seconds per question, Gemma 26B 27 seconds, with one answer that
  never came. The results and the weaknesses of each model are in
  [Local models, measured](../technical/quality/local-models.md).
- An answer has up to about 15,000 characters instead of 6,000. A model that reads slowly or
  has a small context may be better off with `excerpt`.
- With long sections, fewer texts fit. How well this works in a knowledge base with long
  notes is not measured.
- A search asks the database more often: for the edges of up to six hits, and for the
  precedence of every text that comes along.
- A model gets texts it did not ask for and may use what does not belong to the question.

## References

- Code: `packages/mcp-server/src/operations/search-texts.ts`,
  `packages/mcp-server/src/agent-limits.ts`,
  `packages/mcp-server/src/tools/notes.ts`,
  `packages/mcp-server/src/tools/result.ts` (`renderSearch`, `nextStep`),
  `packages/retrieval/src/postgres-index.ts` (`wordsNowhere`, `headingsAbove`)
- Tests: `packages/mcp-server/test/search-texts.test.ts`,
  `packages/mcp-server/test/search-excerpts.test.ts`,
  `packages/mcp-server/test/quarantine-agent.test.ts`,
  `packages/mcp-server/test/precedence.test.ts`,
  `packages/retrieval/test/search-context.test.ts`
- [Plan](../further_dev/suche-und-lesen-fuer-agenten.md) (in German)
- [ADR 0076](0076-word-search-finds-word-beginnings.md),
  [ADR 0130](0130-agents-read-several-sections-with-their-edges-in-one-call-from-the-search-index.md)
