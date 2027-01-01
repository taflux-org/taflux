import { readableBundlesFor } from "@taflux/knowledge-store";
import { z } from "zod";
import { agentLimits, READ_CHARS_MIN } from "../agent-limits.js";
import { loadBundleMap } from "../bundle-registry.js";
import { readSectionsOp, renderSections } from "../operations/read-sections.js";
import { loadVocabulary } from "../operations/write-path.js";
import { askerOf, type ToolContext } from "./context.js";
import { notHereAt } from "./delivery-finding.js";
import { fail, ok, type RegisterTool } from "./result.js";

/** `read_sections`, at every endpoint that reads (ADR 0130). The editor does not call it. */
export function registerReadSections(reg: RegisterTool, ctx: ToolContext): void {
  const limits = agentLimits();
  reg(
    "read_sections",
    {
      title: "Read several sections with their connections",
      description:
        "Read the full text of up to " +
        `${limits.readSections} sections in ONE call. Name every section you ` +
        "need at once, as search_knowledge gives them (file, section_id), " +
        "instead of calling once per section. Each comes with its state, " +
        "with what decides whether it applies (exceptions, contradictions, " +
        "refinements: `precedence`, as in search_knowledge), and with its " +
        "other edges: kind, remark, and title and address of the other side. " +
        "Follow an edge only if something is still missing, and then read all " +
        "the targets you want in one more call. The answer has a maximum " +
        "length: sections that do not fit are named in `left_out`, never cut " +
        "in silence. If a single section is longer than that, only its " +
        "beginning comes, with `truncated`. What this endpoint does not have " +
        "is in `not_found`. Read-only.",
      inputSchema: {
        sections: z
          .array(z.object({ file: z.string().min(1), section_id: z.string().min(1) }))
          .min(1)
          .max(limits.readSections)
          .describe("The sections, the most important first: the answer keeps to this order."),
        max_chars: z
          .number()
          .int()
          .min(READ_CHARS_MIN)
          .max(limits.readCharsMax)
          .optional()
          .describe(
            `Maximum length of the answer in characters; ${limits.readChars} if not given, at most ` +
              `${limits.readCharsMax}.`,
          ),
      },
    },
    async (args) => {
      try {
        const index = await ctx.getIndex();
        // Resolved from the manifests on every call, never cached, as in
        // search_knowledge. The tool filters by itself: one section that may
        // not be read must not hold up the others.
        const bundles = await loadBundleMap(ctx.fs);
        const result = await readSectionsOp(
          {
            index,
            bundles,
            readable: readableBundlesFor(bundles, askerOf(ctx)),
            vocab: await loadVocabulary(ctx.fs),
            notHere: (sections) => notHereAt(ctx, index, sections),
            ...(ctx.editorBaseUrl ? { editorBaseUrl: ctx.editorBaseUrl } : {}),
          },
          args.sections,
          { chars: args.max_chars ?? limits.readChars, edges: limits.readEdges },
        );
        return ok(renderSections(result), { ...result });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
