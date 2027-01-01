import {
  readableBundlesFor,
  SectionChangedError,
  SectionNotFoundError,
  sectionChecksum,
} from "@taflux/knowledge-store";
import { z } from "zod";
import { loadBundleMap } from "../bundle-registry.js";
import { applyProposalOp, bodyHash, proposeChangeOp } from "../inbox/proposals.js";
import { fitsChecksum } from "../operations/as-read.js";
import { removeSourceOp, setSourceOp } from "../operations/sources.js";
import {
  createSectionOp,
  deleteSectionOp,
  promoteHeadingsOp,
  setHeadingOp,
  setSectionStateOp,
  type TypeDecision,
} from "../operations.js";
import { offers, PROFILES } from "../tool-registry.js";
import { baseBodyInput, checksumInput } from "./as-read-input.js";
import { askerOf, type ToolContext } from "./context.js";
import {
  checksumLine,
  fail,
  footnotesLine,
  ok,
  quarantineFor,
  type RegisterTool,
  rewrittenLinksLine,
  SOURCES_INPUT,
  safeIndex,
  WRITE_RULES_NOTE,
} from "./result.js";

/**
 * Creating sections, changing their state, deleting them and promoting
 * headings.
 */
export function registerSectionTools(reg: RegisterTool, ctx: ToolContext): void {
  // An endpoint that only takes text in has nothing to compare with, and its
  // programs never got a checksum: they say what they mean to replace.
  const reads = offers(
    { actor: ctx.actor, profile: ctx.profile ?? PROFILES.read_write, space: ctx.trustSpace },
    "read_sections",
  );
  const sent = { checksum: checksumInput(ctx), base_body: z.string() as z.ZodType<string | undefined> };
  const from = (reads ? { checksum: sent.checksum } : { base_body: sent.base_body }) as unknown as typeof sent;
  reg(
    "propose_change",
    {
      title: "Propose a change to a section",
      description:
        "Propose a new text for an existing section. Nothing in the section " +
        "changes: the proposal waits, in quarantine, until a person takes it " +
        "over or discards it in the editor. Give the section as the search " +
        "hit names it (`file`, `section_id`), the full new text (`body`), " +
        (reads
          ? "the `checksum` that came with the text when you read it"
          : "the text it is meant to replace (`base_body`)") +
        ", and why (`reason`). If the section changes before a person " +
        "decides, she sees that.",
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        body: z.string(),
        ...from,
        reason: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const q = quarantineFor(ctx);
        if (!ctx.inbox || !q) {
          // Fail closed: without an inbox repository there is nowhere for
          // a proposal to wait. Elsewhere write_section is the way.
          throw new Error(
            "propose_change needs an inbox repository (TAFLUX_INBOX_DIR); " + "at this endpoint use write_section.",
          );
        }
        const result = await proposeChangeOp(
          ctx.inbox.repo.fs,
          ctx.inbox.repo.git,
          ctx.author,
          {
            file: args.file,
            section_id: args.section_id,
            body: args.body,
            base: reads
              ? await readHere(ctx, args.file, args.section_id, args.checksum ?? "")
              : bodyHash(args.base_body ?? ""),
            ...(args.reason ? { reason: args.reason } : {}),
          },
          q,
        );
        return ok(
          `Proposed a change to ${args.file}#${args.section_id}. It waits ` +
            `for a person, who takes it over or discards it: ` +
            `${result.quarantine.editor_url}`,
          { quarantine: result.quarantine },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "apply_proposal",
    {
      title: "Take over a proposal",
      description:
        "Writes the text of a proposal (a quarantined note with " +
        "proposal_for) into the section it names and removes the proposal. " +
        "Refused when the section changed since the proposal was made. " +
        "`target_file` must be the file the proposal names.",
      inputSchema: { file: z.string(), target_file: z.string() },
    },
    async (args) => {
      try {
        const result = await applyProposalOp(ctx.fs, ctx.git, ctx.author, args.file, ctx.actor, args.target_file);
        return ok(
          `Took over the proposal into ${result.target} (commit ` +
            `${result.commit}); ${result.removed} removed. The section is ` +
            `unconfirmed now, like after every change.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "create_section",
    {
      title: "Create a section",
      description:
        "Create a new section (heading + body) in a note and commit it. New " +
        "sections are ALWAYS unconfirmed and curation: human_only; validity " +
        "defaults to current; tier defaults from the type vocabulary; the " +
        "classification is taken over from the anchor section (else the note's " +
        "highest level, else internal) — you may only raise it. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z
          .string()
          .min(1)
          .describe(
            "Repo-relative path to the target note, ending in .md " +
              "(e.g. internal/tmp/summary.md). Created if it does not exist; " +
              "then only its name counts (the folder is the inbox of " +
              "target_bundle), and a new name uses only a-z, 0-9, - and _, " +
              "starts and ends with a letter or digit, at most 60 " +
              "characters, then .md (ADR 0063). Existing notes keep their " +
              "names.",
          ),
        title: z
          .string()
          .min(1)
          .describe(
            "The section heading text. May contain any characters incl. " +
              "':' — it is stored safely, no manual escaping needed.",
          ),
        body: z
          .string()
          .min(1)
          .describe(
            "REQUIRED. The full markdown content of the section — the actual " +
              "text to store, not a summary of it. Must be non-empty; a " +
              "section with no body is rejected.",
          ),
        note_title: z
          .string()
          .optional()
          .describe(
            "REQUIRED when this call creates the note (the file does not " +
              "exist yet); without effect on an existing note. The title of " +
              "the whole document — what this file is about — not the " +
              "heading of its first section: never repeat `title` here (a " +
              'title equal to it is not stored). Give an empty text "" ' +
              "when the path already says enough. One line, at most 200 " +
              "characters. The title is shown wherever the note is listed, " +
              "also to readers who may not see every section: put nothing in " +
              "it that the least visible section must not show.",
          ),
        after_section_id: z
          .string()
          .optional()
          .describe(
            "Optional id of an existing section to insert after (behind its " +
              "subsections); appended at the end when omitted.",
          ),
        placement: z
          .enum(["sibling", "child"])
          .optional()
          .describe(
            'With after_section_id: "sibling" (default) gives the new section ' +
              'the anchor\'s heading level, "child" makes it a subsection one ' +
              "level deeper. The level is derived, never passed as a number.",
          ),
        type: z
          .string()
          .optional()
          .describe(
            "Section type; should be one of the curated vocabulary types " +
              "(e.g. guideline, principle). If omitted, the section is created " +
              'with the placeholder type "unknown_type" and flagged for human ' +
              "re-typing (human_only, informational tier).",
          ),
        classification: z
          .enum(["public", "internal", "confidential", "secret"])
          .optional()
          .describe(
            "Sensitivity level (axis 0). Optional: taken over from the anchor " +
              "section, else the note's highest level, else internal. A lower " +
              "value than that is raised to it (an agent may only raise).",
          ),
        target_bundle: z
          .string()
          .optional()
          .describe(
            "The bundle (or a folder in one) this note is MEANT for. " +
              "REQUIRED for a new file: choose one with readable: true from " +
              "list_bundles, and not the general_inbox. The new file waits " +
              "in that bundle's inbox (<bundle>/inbox/), readable by that " +
              "bundle's readers, carrying this as proposed_location; a human " +
              "files it, because the folder decides who may read the note. " +
              "Ignored when the file already exists: adding a section to a " +
              "filed note is not an act of placement.",
          ),
        validity: z
          .enum(["current", "superseded", "retired"])
          .optional()
          .describe("Lifecycle (axis 1, `validity`); defaults to current."),
        tier: z
          .enum(["binding", "recommended", "informational"])
          .optional()
          .describe("Authority weight (axis 4); defaults from the type vocabulary."),
        type_decision: z
          .object({
            kind: z.enum(["use_existing", "synonym_of", "create_new"]),
            term: z.string().optional(),
            description: z.string().optional(),
            default_tier: z.enum(["binding", "recommended", "informational"]).optional(),
            default_review_interval: z.string().optional(),
            curation_cap: z.enum(["human_only", "human_on_doubt", "ai_curated"]).optional(),
          })
          .optional()
          .describe(
            "Second half of the vocabulary protocol. When `type` is unknown " +
              "the first call writes NOTHING and returns vocabulary_proposal " +
              "with the closest curated terms; come back with the human's " +
              "answer here: use_existing (pick `term`), synonym_of (file the " +
              "written type under `term`) or create_new. The last two change " +
              "the curated vocabulary and are human-only.",
          ),
        sources: SOURCES_INPUT,
      },
    },
    async (args) => {
      try {
        // With an inbox repository (Schritt 8) the note goes there, never
        // into the main repository.
        const result = await createSectionOp(
          ctx.inbox ? ctx.inbox.repo.fs : ctx.fs,
          ctx.inbox ? ctx.inbox.repo.git : ctx.git,
          ctx.author,
          await safeIndex(ctx),
          {
            file: args.file,
            title: args.title,
            body: args.body,
            ...(args.after_section_id ? { after_section_id: args.after_section_id } : {}),
            ...(args.placement ? { placement: args.placement } : {}),
            ...(args.note_title !== undefined ? { note_title: args.note_title } : {}),
            ...(args.type ? { type: args.type } : {}),
            classification: args.classification,
            ...(args.validity ? { validity: args.validity } : {}),
            ...(args.tier ? { tier: args.tier } : {}),
            ...(args.type_decision ? { type_decision: args.type_decision as TypeDecision } : {}),
            ...(args.target_bundle ? { target_bundle: args.target_bundle } : {}),
            ...(args.sources ? { sources: args.sources } : {}),
          },
          ctx.actor,
          ctx.embedder,
          quarantineFor(ctx),
          ctx.person,
        );
        const text =
          `Created ${result.file}#${result.section_id} in commit ${result.commit}. ` +
          (result.placement?.ignored_target
            ? `target_bundle "${result.placement.ignored_target}" was NOT ` +
              `applied: the section joined a note that is already filed. ` +
              `Moving a filed note is a separate, human act. `
            : result.placement
              ? `It waits in an inbox (${result.file})` +
                (result.placement.proposed_location ? ` for "${result.placement.proposed_location}"` : "") +
                `; a human files it. `
              : "") +
          (result.note_title?.dropped
            ? `The note's title was NOT stored: it equalled the section ` +
              `heading. The note has no title; set one that names the ` +
              `whole document with set_note_title if the path does not ` +
              `say enough. `
            : "") +
          `state: ${JSON.stringify(result.state)}` +
          checksumLine(result.checksum) +
          rewrittenLinksLine(result.rewritten_links) +
          footnotesLine(result.footnotes, result.added_sources) +
          (result.review_flag ? ` — REVIEW NEEDED: ${result.review_flag.reason}. ${result.review_flag.action}` : "") +
          // The near-duplicate warning goes into the text as well, because
          // agents read the text rather than structuredContent.
          (result.staleness_proposal
            ? ` — POSSIBLE DUPLICATE: ${result.staleness_proposal.reason}. ` +
              `If you meant to replace it, do NOT create a second note: ` +
              `set the old section to superseded with superseded_by, or ` +
              `write into the existing file instead.`
            : "") +
          // The blind-write receipt: a link and the client id, both generated
          // by the server. It never contains the text, its classification or
          // index details (the section is quarantined and unindexed).
          (result.quarantine
            ? ` — QUARANTINED pending human review. Open the editor to ` +
              `free, commit, or discard it: ${result.quarantine.editor_url}` +
              (ctx.inbox
                ? `. It waits in this endpoint's inbox; when the knowledge ` +
                  `base takes it in, its file name and section id may ` +
                  `change. The link stays valid.`
                : "")
            : "");
        return ok(text, {
          file: result.file,
          section_id: result.section_id,
          commit: result.commit,
          state: result.state,
          derived: result.derived,
          body: result.body,
          ...(result.checksum ? { checksum: result.checksum } : {}),
          ...(result.rewritten_links.length ? { rewritten_links: result.rewritten_links } : {}),
          ...(result.footnotes ? { footnotes: result.footnotes } : {}),
          ...(result.added_sources ? { added_sources: result.added_sources } : {}),
          ...(result.staleness_proposal ? { staleness_proposal: result.staleness_proposal } : {}),
          ...(result.review_flag ? { review_flag: result.review_flag } : {}),
          ...(result.placement ? { placement: result.placement } : {}),
          ...(result.note_title ? { note_title: result.note_title } : {}),
          ...(result.quarantine ? { quarantine: result.quarantine } : {}),
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_section_state",
    {
      title: "Set section governance state",
      description:
        "Change a section's governance axes (classification, validity, " +
        "retention, tier, curation, superseded_by, owner, review_interval, type) " +
        "— never its body, never a confirmation. The agent may NOT lower " +
        "classification, drive current→superseded/retired (propose only), " +
        "reactivate non-current content, or move curation toward autonomy; " +
        "those are human-only. Into 'superseded' requires a valid superseded_by " +
        "(sec-… in the same file or taflux://bnd_…/sec-…). Any other key is rejected. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        // `.strict()`: an unknown key is an error, not silently dropped — a
        // caller sending `verified` must learn that it was refused, not
        // believe it was stored (Pflichtfall 10). `verified`,
        // `classification_confirmed_at`, `reopened`, `frame` and `quarantine`
        // record human acts or server runs and are in no schema.
        patch: z
          .object({
            classification: z.enum(["public", "internal", "confidential", "secret"]).optional(),
            validity: z.enum(["current", "superseded", "retired"]).optional(),
            retention: z.enum(["lesson", "history", "reference"]).optional(),
            tier: z.enum(["binding", "recommended", "informational"]).optional(),
            curation: z.enum(["human_only", "human_on_doubt", "ai_curated"]).optional(),
            superseded_by: z.string().optional(),
            owner: z.string().optional(),
            review_interval: z.string().optional(),
            // No `scope`: where a rule holds is set at its bundle only
            // (ADR 0049, point 2; set_bundle_roles). Strict: a call that
            // sends it is
            // refused, never silently ignored.
            type: z
              .string()
              .optional()
              .describe(
                "The section's curated type. A synonym is accepted and stored " +
                  "under its primary term; an unknown term returns " +
                  "vocabulary_proposal and writes nothing.",
              ),
          })
          .strict(),
        reason: z
          .string()
          .optional()
          .describe(
            "Why. Recorded on the proposal a raised classification now " + "produces, and shown to whoever answers it.",
          ),
        base: z
          .record(z.string(), z.string().nullable())
          .optional()
          .describe(
            "The values you read for the keys you change (null: unset). If " +
              "one of them differs now, nothing is written; error " +
              "section_changed.",
          ),
      },
    },
    async (args) => {
      try {
        const result = await setSectionStateOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          {
            file: args.file,
            section_id: args.section_id,
            patch: args.patch,
            ...(args.reason === undefined ? {} : { reason: args.reason }),
            ...(args.base === undefined ? {} : { base: args.base }),
          },
          ctx.embedder,
        );
        const text =
          `Set state on ${result.file}#${result.section_id} in commit ${result.commit}. ` +
          `state: ${JSON.stringify(result.state)}`;
        return ok(text, {
          file: result.file,
          section_id: result.section_id,
          commit: result.commit,
          state: result.state,
          derived: result.derived,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "delete_section",
    {
      title: "Delete a section",
      description:
        "Remove a section from the current and all future versions (Git history " +
        "is preserved). Refuses when another section's superseded_by still points " +
        "at the target, listing the referrers — resolve those first. " +
        WRITE_RULES_NOTE,
      inputSchema: { file: z.string(), section_id: z.string(), checksum: checksumInput(ctx) },
    },
    async (args) => {
      try {
        const result = await deleteSectionOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          { file: args.file, section_id: args.section_id, checksum: args.checksum },
          ctx.actor,
        );
        const text = `Deleted ${result.file}#${result.section_id} in commit ${result.commit}.`;
        return ok(text, {
          file: result.file,
          section_id: result.section_id,
          commit: result.commit,
          removed_from_index: result.removed_from_index,
        });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // split_section was removed: splitting means writing a heading, which
  // promote_heading already covers with the same rules for humans and agents.

  reg(
    "promote_heading",
    {
      title: "Promote headings in a body into notes of their own",
      description:
        "A section body may not contain markdown headings: a section IS a " +
        "heading plus its text, so a heading inside a body is a second note in " +
        "disguise. This tool takes such a body, truncates the parent at the " +
        "first heading and creates the remaining heading(s) as sections in the " +
        "SAME commit — which is why nothing is duplicated. A heading deeper " +
        "than the parent becomes its child; an equal or shallower one becomes " +
        "its sibling. The parent keeps its id, so every edge and every " +
        "superseded_by pointing at it stays valid. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        body: z.string(),
        checksum: checksumInput(ctx),
        ...baseBodyInput(ctx),
      },
    },
    async (args) => {
      try {
        const result = await promoteHeadingsOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          body: args.body,
          base_body: args.base_body,
          checksum: args.checksum,
        });
        const text =
          `Promoted ${result.promoted.length} heading(s) out of ` +
          `${result.file}#${result.section_id}: ` +
          result.promoted.map((p) => `${p.section_id} (h${p.level}) "${p.title}", checksum ${p.checksum}`).join(", ") +
          ` in commit ${result.commit}.` +
          checksumLine(result.checksum) +
          rewrittenLinksLine(result.rewritten_links);
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_heading",
    {
      title: "Change a section's heading (title and/or level)",
      description:
        "Renames a section and/or changes its heading level. The id stays, so " +
        "every edge and superseded_by stays valid. A level change moves the " +
        "section's subsections along (they keep their parent), but can give " +
        "LATER sections a new parent. So call it first WITHOUT confirm: the " +
        "result is a preview listing the moved headings, every section whose " +
        "parent changes and whether review is reopened; nothing is written. " +
        "Then call again with confirm: true to write it in one commit. A " +
        "changed title or level reopens the section for review if it was " +
        "confirmed. " +
        WRITE_RULES_NOTE,
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        title: z.string().optional().describe("New heading text, one line; inline Markdown allowed."),
        level: z.number().int().min(1).max(6).optional().describe("New heading level 1–6; the subsections move along."),
        checksum: checksumInput(ctx),
        confirm: z.boolean().optional().describe("true writes; absent or false only previews."),
        base_title: z
          .string()
          .optional()
          .describe(
            "The title as you read it. If given and the stored title " +
              "differs, nothing happens and the error is section_changed.",
          ),
        base_level: z
          .number()
          .int()
          .min(1)
          .max(6)
          .optional()
          .describe("The heading level as you read it; checked like base_title."),
      },
    },
    async (args) => {
      try {
        const result = await setHeadingOp(ctx.fs, ctx.git, ctx.author, await safeIndex(ctx), ctx.actor, {
          file: args.file,
          section_id: args.section_id,
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.level !== undefined ? { level: args.level } : {}),
          checksum: args.checksum,
          ...(args.confirm !== undefined ? { confirm: args.confirm } : {}),
          ...(args.base_title !== undefined ? { base_title: args.base_title } : {}),
          ...(args.base_level !== undefined ? { base_level: args.base_level } : {}),
        });
        const parts: string[] = [];
        if (result.title) {
          parts.push(`title "${result.title.from}" -> "${result.title.to}"`);
        }
        for (const l of result.levels) {
          parts.push(`${l.section_id} h${l.from} -> h${l.to}`);
        }
        for (const p of result.parents) {
          parts.push(
            `${p.section_id} parent ${p.from?.section_id ?? "(none)"} -> ` + `${p.to?.section_id ?? "(none)"}`,
          );
        }
        if (result.reopens.length > 0) {
          parts.push(`reopens review of ${result.reopens.join(", ")}`);
        }
        const text = result.preview
          ? `Preview, nothing written: ${parts.join("; ")}. Call again with confirm: true to write it.`
          : `Changed ${result.file}#${result.section_id}: ${parts.join("; ")} in commit ${result.commit}.` +
            checksumLine(result.checksum);
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_source",
    {
      title: "Change a source of a note",
      description:
        "Change the title and/or resource (URL or description) of one entry " +
        "in a note's sources, in one commit. Every section that cites it " +
        "with a footnote [^id] gets the new footnote definition, so its text " +
        "changes and it loses its confirmation; a section that names the " +
        "source only as where it came from is reopened for review. An agent " +
        "is refused if a citing section is maintained by humans " +
        "(curation human_only); the answer names them. Give base_fingerprint " +
        "from read_note: if the note changed since, nothing is written.",
      inputSchema: {
        file: z.string(),
        source_id: z.string(),
        title: z.string().optional().describe("New title, one line; an empty text removes the title."),
        resource: z.string().optional().describe("New resource: a URL (http/https) or a description, one line."),
        base_fingerprint: z
          .string()
          .optional()
          .describe("The note's fingerprint from read_note; if it changed since, the error is note_changed."),
      },
    },
    async (args) => {
      try {
        const result = await setSourceOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          file: args.file,
          source_id: args.source_id,
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.resource !== undefined ? { resource: args.resource } : {}),
          ...(args.base_fingerprint !== undefined ? { base_fingerprint: args.base_fingerprint } : {}),
        });
        const text =
          `Changed source ${result.source_id} of ${result.file} in commit ${result.commit}.` +
          (result.changed_sections.length
            ? ` New footnote definition, confirmation gone: ${result.changed_sections.join(", ")}.`
            : "") +
          (result.reopened_sections.length ? ` Reopened for review: ${result.reopened_sections.join(", ")}.` : "");
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "remove_source",
    {
      title: "Remove a source",
      description:
        "People only. With section_id: the source no longer counts as where " +
        "that section came from; refused while its text cites it. Without: " +
        "the entry leaves the note's sources; refused while a section names it.",
      inputSchema: {
        file: z.string(),
        source_id: z.string(),
        section_id: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await removeSourceOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          file: args.file,
          source_id: args.source_id,
          ...(args.section_id !== undefined ? { section_id: args.section_id } : {}),
        });
        return ok(
          `Removed source ${result.source_id} from ${result.file}${result.section_id ? `#${result.section_id}` : ""} in commit ${result.commit}.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/**
 * The checksum a proposal keeps, if the section is still in this endpoint's
 * database as the agent read it: a stale one is refused now, while the agent
 * can still read again. The database may itself be a moment behind; taking the
 * proposal over compares once more, with the note (`applyProposalOp`).
 *
 * A section that is not in the database is answered as by `read_sections`, whatever
 * the reason: this says nothing about what the endpoint must not have.
 */
async function readHere(ctx: ToolContext, file: string, section_id: string, checksum: string): Promise<string> {
  const index = await ctx.getIndex();
  if (!index.readSections) throw new Error("this index cannot read sections by address");
  const readable = readableBundlesFor(await loadBundleMap(ctx.fs), askerOf(ctx));
  const [section] = await index.readSections([{ file, section_id }], readable);
  if (!section) throw new SectionNotFoundError(file, section_id, []);
  if (!fitsChecksum(checksum, section)) throw new SectionChangedError(file, section_id, "checksum");
  return sectionChecksum(section.title, section.body);
}
