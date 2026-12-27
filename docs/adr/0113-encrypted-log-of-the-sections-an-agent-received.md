# ADR 0113 — An encrypted log records which sections an agent received; taflux can write it but not read it

## Status

Accepted and decided by the user, 2026-12-26.

## Context

An agent at the local endpoint may read secret sections too. If a hidden
command in a text (prompt injection) makes it collect and pass on what it
reads, the company asks: **what went out, and when?** taflux has no answer:
it records no searches and no reading
([ADR 0112](0112-the-audit-log-records-no-searches-and-nothing-git-already-holds.md)).

What shapes the choice:

- **Such a log is about people.** It shows who worked on what, and when. In
  plain text, every administrator could watch the staff with it.
- **It is needed rarely, and then for the past.** What was not recorded is
  missing after an incident.
- **Sections reach an agent in several ways.** Three tools return text:
  `search_knowledge`, `read_note` and `read_section`. Others return only
  titles of sections: `list_relations`, `list_review_queue`, `set_heading`
  (its preview) and `create_section` (its hint at a similar section). A
  search also returns titles beside its hits. A title alone can be secret.
- **The normal backup keeps snapshots of the whole knowledge base folder.**
  Taking single files out of old snapshots is delicate.

### Out of Scope

- What a language model at a provider receives from taflux itself
  (reranker, edge suggestions; ADR 0111) is not recorded here.
- What people read in the editor is not recorded.
- Who in the company keeps the private key, and who may open the log, is not
  decided by taflux.
- Whether recording is lawful in a given company is not decided here.

## Decision

1. **Only the local endpoint records**, that is the agent endpoint of the most
   closed trust space.
   *Why:* only there can an agent receive something secret. The cloud endpoint
   cannot deliver it, and its folder is not backed up. If the log is switched
   on at any other endpoint, that endpoint does not start; otherwise somebody
   would believe that it records.
2. **Off by default.** Without a public key nothing is recorded.
   *Why:* the log holds personal data. A company has to decide on it and
   inform its staff first.
3. **Encrypted with `age`**, a widespread format for encrypted files, through
   the npm package `age-encryption`. taflux knows only the public key. The
   key pair is made outside taflux with `age-keygen`. Several public keys are
   possible; each private key then opens the log alone.
   *Why:* the program `age` opens the log without taflux, also in years. What
   taflux cannot read, an administrator of taflux cannot read either. A spare
   key protects against losing the first one. If somebody enters the private
   key by mistake, taflux does not start, and does not repeat the key in its
   message.
4. **One line per answer**, with:

   | Field | Content |
   | --- | --- |
   | `at` | time |
   | `endpoint` | name of the trust space |
   | `client`, `client_by` | the program, and who says so: `idp` (named in the token of the identity provider) or `self` (its own statement, no proof) |
   | `person` | ID of the person on whose behalf the agent acts |
   | `text` | IDs of the sections whose text or summary was in the answer |
   | `title` | IDs of the sections of which only the title was in the answer |

   *Why titles too:* a title alone can be secret («Dismissal of Ms Smith»). *Why
   apart:* after an incident it matters whether a text went out or only its
   name. *Why only IDs:* they are unique in the whole knowledge base (ADR
   0098), and Git shows what a section said at that time. Texts, titles, paths
   and the query are never recorded. taflux does not learn which language
   model is behind the program, so the line cannot say it.

   An answer without sections writes no line. A refused call writes one only if
   its message names the title of a section. `list_notes` is not recorded: it
   names notes, not sections.
5. **Every tool says what it delivers**, in a required field of the table of
   tools (`tool-registry.ts`), as for the reader groups. Only tools for people
   do without it.
   *Why:* a list beside the table would be forgotten with the next tool, and
   nobody would notice that something goes out unrecorded. With the field, a
   new tool that does not say it does not compile. A test calls every tool an
   agent may use and looks for the words of the sections in the answer.
6. **One file per day, one encrypted message per line** (base64). The line is
   written before the answer goes out.
   *Why:* an `age` file cannot be continued after a restart. With one message
   per line, a damaged line does not cost the others, and a file per day can
   be deleted as a whole.
7. **If writing fails, the answer still goes out**, and the administrators see
   an operational notice in the editor.
   *Why:* otherwise a full disk would stop every agent. The notice is often on
   the same full disk. taflux therefore keeps it in memory, tries again every
   minute, and reports the error in the log of the container at once.
   **An invalid key, a missing folder or a folder without the right to write
   stops the start:** these are mistakes in the settings, and nobody is
   working yet.
8. **The settings are in `.env`, not in the knowledge base:** public keys and
   period (`TAFLUX_DELIVERY_LOG_KEYS`, `TAFLUX_DELIVERY_LOG_DAYS`, default 90).
   *Why:* whoever can change the key can read everything that follows, by
   entering a key of his own. In `.env`, neither an administrator of the
   knowledge base nor an agent can do that. The price: nobody sees in the
   editor that recording is on. The company must say so itself.
9. **A folder of its own, outside the knowledge base**
   (`TAFLUX_DELIVERY_LOG_DIR`). With Docker Compose it is a volume of its own,
   which nobody has to set up. A folder inside the knowledge base stops the
   start.
   *Why:* the normal backup takes the whole knowledge base, and would keep the
   log longer than its period. *Why a volume:* taflux does not run as root, and
   on Linux it could not write into a folder that Docker creates beside
   `compose.yaml`; the endpoint would then not start.
10. **taflux deletes a day file when the period is over**, at the start and
    once a day, also when nothing is recorded any more. If that fails, the
    administrators see a notice.
    *Why:* switching the log off must not mean that the old files stay for
    ever.
11. **A backup of its own with the same period.** Every hour, the service
    `backup` puts each day file that has changed into a restic repository of
    its own, one snapshot per file, marked with its day. When the period of
    that day is over, all its snapshots are deleted.
    *Why a backup:* after an attack on the server, the log would perhaps be
    lost just when it is needed. For the same reason the older snapshots of a
    day stay: if somebody deletes lines, they are still there. *Why by the day
    and not by the age of the snapshot:* a file backed up late, because the
    computer was off, would otherwise be kept longer than its period. *Why
    only changed files:* the whole folder in every snapshot would keep a line
    for up to twice the period.
12. **Opening needs only `age`.** A short script in `scripts/` opens all day
    files on a computer outside the server.
    *Why no command of taflux:* it would tempt people to bring the private key
    to the server.

## Considered Options

- **The cloud endpoint records too.** Rejected for now; to be looked at again
  when that endpoint is made ready for searching.
- **Encrypt with what Node brings along, in a format of our own.** Rejected:
  no new package, but nobody could open the log without taflux.
- **One encrypted file per day instead of one message per line.** Rejected, see
  point 6.
- **Record only delivered text, not titles.** Simpler, but a list of secret
  titles that went out would stay invisible.
- **The key in `schema/repo.md`.** Git would show who changed it, and everybody
  could see the setting in the editor. Rejected, see point 8.
- **No answer to the agent if writing fails.** Rejected, see point 7.
- **A list of the recorded tools beside the table.** Rejected, see point 5.
- **One snapshot per hour with the files of today and yesterday, deleted by its
  age.** Rejected: if the computer is off for a day, the end of the last day
  is never backed up.
- **The log in the normal backup.** Rejected: its snapshots are kept by other
  rules, and single files cannot be taken out simply.
- **No backup for now.** Less to build. Rejected, see point 11.

## Consequences

- After an incident, the company can say which sections went out, when, to
  which program and on whose behalf, as far back as the period.
- **Encrypted is not anonymous.** The staff must be told, and an expert must
  check it.
- **Some things stay visible without the key:** the day in the file name, and
  how many answers with sections there were. From the length of a line, the
  number of sections can be estimated.
- **The log is no proof.** Whoever controls the server can delete lines, write
  false ones with the public key, or read along from then on. The hourly
  backup helps only against later deletion.
- It says what taflux sent, not what the program did with it, and not which
  language model is behind the program.
- It detects no attack.
- If every private key is lost, the log is worthless.
- Each answer with sections costs about 2 ms more. A line takes about 0.5
  to 0.8 KB, with a key that is also safe against quantum computers about
  2.5 KB (measured in a container with 1 to 10 sections).
- taflux gets one more package, with five packages of the same field below it.
- To be decided again when the cloud endpoint may search.

## References

- Code: `packages/mcp-server/src/delivery-log.ts`,
  `packages/mcp-server/src/delivered-sections.ts`,
  `packages/mcp-server/src/tool-registry.ts`,
  `packages/mcp-server/src/tools.ts`, `packages/mcp-server/src/server.ts`,
  `packages/mcp-server/src/operational-notices.ts`,
  `docker/backup/delivery-log.sh`, `scripts/open-delivery-log.sh`.
- Tests: `packages/mcp-server/test/delivery-log.test.ts`,
  `packages/mcp-server/test/open-delivery-log.test.ts`,
  `packages/mcp-server/test/operational-notices.test.ts`.
- Plan: [`further_dev/audit-verschluesselt-protokollieren.md`](../further_dev/audit-verschluesselt-protokollieren.md)
- Concept: [Das Ladeprotokoll](../taflux-konzept_verbessert.md#das-ladeprotokoll-verschlüsselt-was-ein-agent-bekommen-hat)
- `age`: <https://age-encryption.org>; package:
  <https://github.com/FiloSottile/typage>
- ADR 0011, ADR 0065, ADR 0098, ADR 0111, ADR 0112.
