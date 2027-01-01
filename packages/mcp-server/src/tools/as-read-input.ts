import { z } from "zod";
import type { ToolContext } from "./context.js";

/**
 * What a caller says about the section it read before it changes it (ADR
 * 0132). An agent must send the checksum it got with the text; the schema
 * says so, because a model keeps to `required` better than to a sentence. A
 * person's client may leave it out: the editor sends its old text instead.
 */
export function checksumInput(ctx: ToolContext): z.ZodType<string | undefined> {
  const input = z
    .string({
      error:
        "checksum is missing: read the section first, with read_sections, and send the checksum that came with it. " +
        "An excerpt has none.",
    })
    .min(1);
  return (ctx.actor === "human" ? input.optional() : input).describe(
    "The checksum of the section as you read it: read_sections gives it with every whole text, and every change " +
      "returns the new one. Copy it exactly. If the section has changed since, nothing is written and the error is " +
      "section_changed: read again and redo your change on the new text.",
  );
}

/** The old text as the editor sends it; not offered to an agent, which sends the checksum instead. */
export function baseBodyInput(ctx: ToolContext): { base_body: z.ZodType<string | undefined> } {
  if (ctx.actor !== "human") return {} as { base_body: z.ZodType<string | undefined> };
  return {
    base_body: z
      .string()
      .optional()
      .describe(
        "The section body as you read it, before your change. If given and the stored body differs (someone saved " +
          "in between), nothing is written and the error is section_changed: read again and redo your change on the " +
          "new text.",
      ),
  };
}
