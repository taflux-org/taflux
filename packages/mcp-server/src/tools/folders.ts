import { z } from "zod";

import { deleteBundleOp, deleteMyAreaOp, renameBundleFolderOp } from "../operations/bundle-folders.js";
import { moveNotesOp } from "../operations/move-notes.js";
import type { ToolContext } from "./context.js";
import { fail, ok, type RegisterTool } from "./result.js";

/**
 * Managing folders and bundles in the settings (ADR 0088): moving notes
 * within a bundle, renaming a bundle and deleting an empty one, and deleting
 * one's own area (ADR 0124). People only; who acts and when is the server's, in no input schema.
 */
export function registerFolderTools(reg: RegisterTool, ctx: ToolContext): void {
  reg(
    "move_notes",
    {
      title: "Move notes to other folders of their bundle",
      description:
        "Moves several notes to other folders of the SAME bundle, in one " +
        "commit, all or nothing: if one cannot move, none does. A folder " +
        "that does not exist yet is created; a folder left without a file " +
        "no longer exists. Links to the notes get the new address in the " +
        "same commit. The file name stays; only the folder changes. Not " +
        "into or out of an inbox (that is file_note), not into another " +
        "bundle (that is supersede_note, one note at a time). `dry_run` " +
        "writes nothing and reports what would happen and what would refuse " +
        "it, per note. Human-only.",
      inputSchema: {
        moves: z
          .array(
            z.object({
              from: z.string().describe("Path of the note now"),
              to: z
                .string()
                .describe(
                  "Its new path, same file name, same bundle. A new folder " +
                    "uses only a-z, 0-9, - and _ (ADR 0063).",
                ),
              base_fingerprint: z
                .string()
                .optional()
                .describe("The `fingerprint` read_note gave; if the note changed since, nothing moves"),
            }),
          )
          .min(1),
        dry_run: z.boolean().optional().describe("Only report; default false"),
      },
    },
    async (args) => {
      try {
        const result = await moveNotesOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          moves: args.moves.map((m) => ({
            from: m.from,
            to: m.to,
            ...(m.base_fingerprint !== undefined ? { base_fingerprint: m.base_fingerprint } : {}),
          })),
          ...(args.dry_run ? { dry_run: true } : {}),
        });
        return ok(
          result.dry_run
            ? `Preview: ${result.moved.length} note(s) would move, ${result.problems.length} problem(s).`
            : `Moved ${result.moved.length} note(s) (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "rename_bundle_folder",
    {
      title: "Give a bundle, or a folder of bundles, a new path",
      description:
        "Moves a bundle, or a folder outside every bundle that holds " +
        "bundles, to a new path in one commit. Each bundle keeps its id, so " +
        "edges and links stay valid; notes waiting in an inbox that propose " +
        "a place under the old path get the new one. Refused for the " +
        "general inbox and the personal areas, into a bundle, and onto a " +
        "path that exists. A folder inside a bundle is renamed by moving " +
        "its notes (move_notes). `dry_run` only reports. Human-only, admins.",
      inputSchema: {
        from: z.string().describe("The bundle's or folder's path now"),
        to: z.string().describe("The new path (a-z, 0-9, - and _ for new folders, ADR 0063)"),
        dry_run: z.boolean().optional().describe("Only report; default false"),
      },
    },
    async (args) => {
      try {
        const result = await renameBundleFolderOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          from: args.from,
          to: args.to,
          ...(args.dry_run ? { dry_run: true } : {}),
        });
        return ok(
          result.dry_run
            ? `Preview: ${result.bundles.length} bundle(s), ${result.files} file(s) would move.`
            : `Moved ${args.from} → ${args.to} (commit ${result.commit}).`,
          { ...result },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "delete_bundle",
    {
      title: "Delete an empty bundle",
      description:
        "Deletes a bundle that holds no note, not even in its inbox: its " +
        "manifest and derived files, in one commit, and its entries in the " +
        "lists of the policy of edge suggestions. A bundle with notes is " +
        "refused; move them first. The history stays in git. Human-only, " +
        "admins.",
      inputSchema: {
        bundle_id: z.string().describe("The bundle's id, bnd_…"),
      },
    },
    async (args) => {
      try {
        const result = await deleteBundleOp(ctx.fs, ctx.git, ctx.author, ctx.actor, {
          bundle_id: args.bundle_id,
        });
        return ok(`Deleted ${result.path} (commit ${result.commit}).`, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "delete_my_area",
    {
      title: "Delete my own area with its notes",
      description:
        "Deletes the asker's personal area (ADR 0124) with every note in " +
        "it, its inbox included, in one commit. Only her own; no admin role " +
        "needed. `notes` is the number of notes she was shown: refused when " +
        "the area holds another number now. Refused while a section outside " +
        "the area points into it. The text stays in git's history. She may " +
        "make a new, empty area afterwards. Human-only.",
      inputSchema: {
        notes: z.number().int().min(0).describe("How many notes she was told would be deleted"),
      },
    },
    async (args) => {
      try {
        const result = await deleteMyAreaOp(ctx.fs, ctx.git, ctx.author, ctx.actor, ctx.person, { notes: args.notes });
        return ok(`Deleted your area with ${result.notes} note(s) (commit ${result.commit}).`, { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
