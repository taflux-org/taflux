import { z } from "zod";
import {
  confirmSectionOp,
  freeSectionOp,
  requestReviewOp,
  setFileDefaultsOp,
  setNoteTitleOp,
  adoptUnaddressedSectionsOp,
  OUTSIDE_WRITE_PATH,
  listQuarantineOp,
} from "../operations.js";
import { askerOf, type ToolContext } from "./context.js";
import { ok, fail, safeIndex, type RegisterTool } from "./result.js";
import { readerView } from "../reader-circle.js";

/** Human confirmation and the quarantine exits (E5-a §3.4, §3.6). */
export function registerConfirmationTools(
  reg: RegisterTool,
  ctx: ToolContext,
): void {
  // The only way to add a human `verified` entry and to set
  // `classification_confirmed_at`, without which new knowledge never reaches
  // a filtering trust space. No field of the schema records the human act
  // itself: actor, instant and hash are set by the server.
  reg(
    "confirm_section",
    {
      title: "Confirm a section",
      description:
        "Record that a person has reviewed this section as it is now: the " +
        "text (a verified entry with the text's hash) and, when " +
        "`seen_classification` equals the stored level, the level too. A " +
        "later change of the text or the level makes the respective " +
        "confirmation stop counting by itself. Human-authenticated clients only.",
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
        // The level the person saw. Not a value to write: a mismatch with the
        // stored level just leaves the level unconfirmed.
        seen_classification: z
          .enum(["public", "internal", "confidential", "secret"])
          .optional(),
      },
    },
    async (args) => {
      try {
        const result = await confirmSectionOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          args,
        );
        if (result.left_quarantine) {
          // §3.6: the "commit" exit, a full confirmation that releases the
          // section from quarantine.
          await ctx.audit?.append({
            kind: "quarantine",
            at: new Date().toISOString(),
            transition: "commit",
            file: result.file,
            section_id: result.section_id,
            by: ctx.actor,
          });
        }
        return ok(
          `Confirmed ${result.section_id} in ${result.file} as it is now` +
            (result.classification_confirmed_at
              ? `, including its level (${result.state.classification}).`
              : `; the level was not confirmed (not seen as stored).`) +
            ` Changing the text or the level revokes the respective ` +
            `confirmation by itself.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  // The "free" exit from quarantine (Befreien ≠ Bestätigen; the interface says
  // «Release» / «Freigeben», glossar-de-en.md, I-25): the section enters
  // the ordinary review cycle unconfirmed. A separate tool from confirm_section
  // because freeing vouches for nothing, while confirming vouches fully.
  reg(
    "free_section",
    {
      title: "Free a section from quarantine",
      description:
        "Take a blind-written, quarantined section OUT of quarantine and " +
        "into the normal review cycle. Its trust stays `unconfirmed` — this " +
        "is NOT a confirmation. Use it when you have read the text in the " +
        "editor and judged it neither an attack nor junk, but are not yet " +
        "vouching for it. To vouch for it in the same act, use confirm_section " +
        "instead. Human-authenticated clients only.",
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await freeSectionOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          args,
        );
        // §3.6: the "free" exit line, matching the "enter" line written when
        // the section was created.
        await ctx.audit?.append({
          kind: "quarantine",
          at: new Date().toISOString(),
          transition: "free",
          file: result.file,
          section_id: result.section_id,
          by: ctx.actor,
        });
        return ok(
          `Freed ${result.section_id} in ${result.file} from quarantine. ` +
            `It is now an ordinary unconfirmed section in the review cycle — ` +
            `not confirmed. It will appear in retrieval at its level like any ` +
            `unconfirmed section.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  // A person asks for a fresh review of a confirmed section (for instance by
  // someone else). The only human path to `reopened`; every other reason is
  // written by an internal run.
  reg(
    "request_review",
    {
      title: "Ask for a fresh review of a section",
      description:
        "Mark a confirmed section as needing review again, for instance so " +
        "that someone else confirms it. It counts as unconfirmed until it is " +
        "confirmed again and leaves filtering trust spaces until then; the " +
        "earlier confirmations stay as history. The request is attributed to " +
        "the operator. Human-authenticated clients only.",
      inputSchema: {
        file: z.string(),
        section_id: z.string(),
      },
    },
    async (args) => {
      try {
        const result = await requestReviewOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          args,
        );
        return ok(
          `${result.section_id} in ${result.file} is waiting for a review ` +
            `again. It counts as unconfirmed until somebody confirms it.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  // File defaults: owner, review interval and ceiling for machine care, for
  // sections of one file without their own value.
  reg(
    "set_file_defaults",
    {
      title: "Set the defaults of a file",
      description:
        "Set or remove values that apply to every section of one file that " +
        "has none of its own: `owner` (who answers for the content), " +
        "`review_interval` (how long a confirmation lasts: 14D, 2W, 3M, 1Y) " +
        "and `curation_cap` (the most autonomy machine care may get here). " +
        "Read order: the section's own value, then this default, then the " +
        "default of the section's type. `null` or an empty text removes a " +
        "value. Never a classification or a confirmation. " +
        "Human-authenticated clients only.",
      inputSchema: {
        file: z.string(),
        defaults: z
          .object({
            owner: z.string().nullable().optional(),
            review_interval: z.string().nullable().optional(),
            curation_cap: z
              .enum(["human_only", "human_on_doubt", "ai_curated"])
              .nullable()
              .optional(),
          })
          .strict(),
      },
    },
    async (args) => {
      try {
        const result = await setFileDefaultsOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          args as never,
        );
        return ok(
          result.defaults
            ? `Defaults of ${result.file}: ` +
                Object.entries(result.defaults)
                  .map(([k, v]) => `${k} ${String(v)}`)
                  .join(", ") +
                `.`
            : `${result.file} has no defaults any more.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "set_note_title",
    {
      title: "Set the title of a note",
      description:
        "Set or remove the title of a note: the name of the whole document " +
        "(the OKF `title` in its header), not the heading of a section — " +
        "use set_heading for that. An empty text removes the title. One " +
        "line, at most 200 characters. A title equal to the note's first " +
        "heading is not stored (the page would say it twice); the result " +
        "says so. The title is shown wherever the note is listed, also to " +
        "readers who may not see every section: put nothing in it that the " +
        "least visible section must not show. Changes no section and " +
        "reopens no review.",
      inputSchema: {
        file: z.string(),
        title: z.string().nullable(),
        base_title: z
          .string()
          .nullable()
          .optional()
          .describe(
            "The title as you read it (null: none). If given and the stored " +
              "title differs, nothing is written; error note_title_changed.",
          ),
      },
    },
    async (args) => {
      try {
        const result = await setNoteTitleOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          args as never,
        );
        const text = result.dropped
          ? `The title was NOT stored: it equals the first heading of ` +
            `${result.file}. The note has no title.`
          : result.commit === undefined
            ? `${result.file}: the title is unchanged.`
            : result.title
              ? `Title of ${result.file}: "${result.title}".`
              : `${result.file} has no title any more.`;
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // Adopts text written outside taflux: assigns ids and quarantines the
  // sections in one commit, after which the usual quarantine exits apply.
  reg(
    "adopt_unaddressed_sections",
    {
      title: "Take text written past taflux into quarantine",
      description:
        "A section without a stored id was written past taflux (by hand, by " +
        "a merge) and is invisible to every read and refused by every write. " +
        "This assigns ids to all such sections of ONE file and puts each into " +
        "quarantine, unconfirmed — it does not vouch for anything. A human then " +
        "frees, confirms or discards them like any quarantined section. " +
        "Human-authenticated clients only.",
      inputSchema: { file: z.string() },
    },
    async (args) => {
      try {
        const result = await adoptUnaddressedSectionsOp(
          ctx.fs,
          ctx.git,
          ctx.author,
          await safeIndex(ctx),
          ctx.actor, // server-set; the client can never choose its actor
          args,
        );
        // One "enter" line per section, as for a blind write, without a
        // producing client.
        for (const id of result.section_ids) {
          await ctx.audit?.append({
            kind: "quarantine",
            at: new Date().toISOString(),
            transition: "enter",
            file: result.file,
            section_id: id,
            client: OUTSIDE_WRITE_PATH,
            by: ctx.actor,
          });
        }
        return ok(
          `Took ${result.section_ids.length} section(s) of ${result.file} into ` +
            `quarantine: ${result.section_ids.join(", ")}. They are in no index; ` +
            `free, confirm or discard them in the editor.`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  // The editor's quarantine view: the one place blind-written text is meant to
  // be read, by a person and without an agent.
  reg(
    "list_quarantine",
    {
      title: "List quarantined sections",
      description:
        "Every section currently in quarantine — blind-written text awaiting " +
        "human review. Read it here, then free_section (into the normal " +
        "cycle), confirm_section (vouch for it), or delete_section (discard). " +
        "Filters: `token` resolves a blind-write receipt to its one section; " +
        "`client_id` narrows to one write-only client; `file` to one note. " +
        "Human-authenticated clients only.",
      inputSchema: {
        token: z.string().optional(),
        client_id: z.string().optional(),
        file: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const listed = await listQuarantineOp(
          ctx.fs,
          {
            ...(args.token ? { token: args.token } : {}),
            ...(args.client_id ? { client_id: args.client_id } : {}),
            ...(args.file ? { file: args.file } : {}),
          },
          ctx.directory,
        );
        // Only what the asker may read (reader circle).
        const reader = await readerView(ctx.fs, askerOf(ctx));
        const result = {
          ...listed,
          items: listed.items
            .filter((i) => reader.mayReadFile(i.file))
            .map((i) => {
              // A proposal names a section in another note: its text only
              // for a reader of that note (Schritt 9). Fail closed.
              if (!i.proposal_for) return i;
              // biome-ignore lint/style/noNonNullAssertion: split always returns at least one part.
              const target = i.proposal_for.split("#")[0]!;
              if (reader.mayReadFile(target)) return i;
              const { target_body: _hidden, ...rest } = i;
              return rest;
            }),
        };
        const text = result.items.length
          ? result.items
              .map(
                (i) =>
                  `- ${i.file}#${i.section_id} “${i.title}”` +
                  (i.quarantined_by ? ` (from ${i.quarantined_by})` : ""),
              )
              .join("\n")
          : "(nothing in quarantine)";
        return ok(text, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
