import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { OPERATIONAL_NOTICES, type OperationalNoticeReason, WriteRuleError } from "@taflux/knowledge-store";
import { z } from "zod";
import {
  markOperationalNoticeDone,
  type OperationalNoticeSummary,
  readOperationalNotices,
} from "../operational-notices.js";
import { readerView } from "../reader-groups.js";
import { SERVER_VERSION } from "../version.js";
import { askerOf, type ToolContext } from "./context.js";
import { fail, ok, type RegisterTool } from "./result.js";

/**
 * Operational notices for the admins (ADR 0065):
 * what the server and the index service noticed, summed per notice, and a
 * report for the developers that the admin reads and passes on himself —
 * by e-mail, phone or however he reaches them. The
 * server sends nothing anywhere.
 *
 * Paths: a notice may name a file (a path not in NFC, say). It is shown only
 * where the admin may read the file's bundle: an admin sees every bundle,
 * not its content (ADR 0014), and a file name can tell content. In the
 * report only with `with_paths`, and then by the same rule.
 */

/** One line per notice for the report, in English: it goes to developers. */
const REPORT_TEXT: Record<OperationalNoticeReason, string> = {
  ops_tree_refused:
    "git refused a tree taflux built; this repository commits through git's index until the server restarts",
  ops_check_differs: "the rolling check found the search index or the directory differing from git",
  ops_full_pass_stopped:
    "a full pass of the index service stopped because the directory could not be written; the search shows the old state until a pass succeeds",
  ops_delivery_log_failed:
    "the encrypted log of the sections agents received could not be written ({code}); the answers went out unrecorded",
  ops_delivery_log_kept: "old files of the encrypted log could not be deleted ({code}); they stay beyond their period",
  ops_commit_hook: "commits go through git's index because a commit hook is installed",
  ops_commit_gpgsign: "commits go through git's index because commit.gpgSign is set",
  ops_commit_cleanup: "commits go through git's index because commit.cleanup has its own value",
  ops_commit_encoding: "commits go through git's index because i18n.commitEncoding has its own value",
  ops_git_unchecked_trees: "commits go through git's index because this git does not check the trees taflux builds",
  ops_object_format: "commits go through git's index because of the repository's object format",
  ops_path_not_nfc: "commits go through git's index because a path is not in Unicode form NFC",
  ops_name_case_only: "a commit went through git's index because a new name differs from an existing one only in case",
  ops_doubled_id: "a section id appears twice in a note (an error in the knowledge base)",
  ops_related_term_missing:
    "no term of the vocabulary has the role related, so no edge can be set between two bundles with scope local",
};

const execFileP = promisify(execFile);

export function registerOperationalNoticeTools(reg: RegisterTool, ctx: ToolContext): void {
  const rootOf = (): string => {
    if (!ctx.bundleRoot) throw new Error("no repository folder at this endpoint");
    return ctx.bundleRoot;
  };

  reg(
    "list_operational_notices",
    {
      title: "Operational notices and a report for the developers",
      description:
        "For the admin (ADR 0065): what the server and the index service " +
        "noticed in the last 90 days, per notice with its severity (error " +
        "in taflux, hint, error in the knowledge base), first and last seen, " +
        "how often, up to five examples, and whether an admin marked it " +
        "done. `report` is a text for the developers to pass on by hand; " +
        "nothing is sent. Paths appear only where you may read them, in " +
        "the report only with `with_paths`. Read-only. Human-only.",
      inputSchema: {
        with_paths: z.boolean().optional().describe("Put the paths you may read into the report; default no"),
      },
    },
    async (args) => {
      try {
        const root = rootOf();
        const reader = await readerView(ctx.fs, askerOf(ctx));
        const shown = (await readOperationalNotices(root)).map(
          (n): OperationalNoticeSummary => ({
            ...n,
            examples: n.examples.map((e) => {
              if (e.path === undefined || reader.mayReadFile(e.path)) return e;
              const { path: _hidden, ...rest } = e;
              return rest;
            }),
          }),
        );
        const open = shown.filter((n) => n.open);
        const report = await reportText(shown, args.with_paths === true);
        return ok(
          shown.length === 0
            ? "No operational notices in the last 90 days."
            : `${open.length} open of ${shown.length} notice(s):\n` +
                shown
                  .map(
                    (n) =>
                      `- ${n.reason} (${n.severity}${n.open ? "" : ", done"}): ${n.count} time(s), ` +
                      `last ${n.last_at.slice(0, 16)}`,
                  )
                  .join("\n"),
          { notices: shown, open: open.length, report },
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  reg(
    "mark_operational_notice_done",
    {
      title: "Mark an operational notice done",
      description:
        "For the admin (ADR 0065): the notice is marked done now; it is " +
        "open again as soon as it comes again. Records the time only, no " +
        "person. Human-only.",
      inputSchema: {
        reason: z.string().describe("The notice's identifier, as list_operational_notices names it"),
      },
    },
    async (args) => {
      try {
        if (!(args.reason in OPERATIONAL_NOTICES)) {
          throw new WriteRuleError(`"${args.reason}" is no operational notice`, {
            reason: "operational_notice_unknown",
            params: { reason: String(args.reason) },
          });
        }
        const at = new Date().toISOString();
        await markOperationalNoticeDone(rootOf(), args.reason as OperationalNoticeReason, at);
        return ok(`${args.reason} marked done at ${at}.`, { reason: args.reason, done_at: at });
      } catch (err) {
        return fail(err);
      }
    },
  );
}

/**
 * The report for the developers: versions, then per notice what, how often,
 * when, and the latest examples. Plain text, English, ready to paste into
 * an e-mail. Paths only with `withPaths`, and only those already left in
 * (readable for the asker).
 */
async function reportText(notices: OperationalNoticeSummary[], withPaths: boolean): Promise<string> {
  let git = "unknown";
  try {
    git = (await execFileP("git", ["--version"])).stdout.trim().replace(/^git version /, "");
  } catch {
    // unknown
  }
  const lines = [
    "taflux operations report",
    `generated: ${new Date().toISOString()}`,
    `taflux server ${SERVER_VERSION}; node ${process.version}; ${process.platform} ${process.arch}; git ${git}`,
    "",
  ];
  if (notices.length === 0) lines.push("No operational notices in the last 90 days.");
  for (const n of notices) {
    lines.push(
      // biome-ignore lint/style/noNonNullAssertion: a notice that is not open was marked done, so it has done_at.
      `${n.reason} [${n.severity}${n.open ? "" : `, marked done ${n.done_at!.slice(0, 16)}`}]`,
      `  ${REPORT_TEXT[n.reason]}`,
      `  ${n.count} time(s), first ${n.first_at.slice(0, 16)}, last ${n.last_at.slice(0, 16)}`,
    );
    for (const e of n.examples) {
      const params = Object.entries(e.params)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      const path = withPaths && e.path !== undefined ? `; path ${e.path}` : "";
      lines.push(`  - ${e.at.slice(0, 16)}: ${e.count} time(s)${params ? `; ${params}` : ""}${path}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
