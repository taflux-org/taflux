import { describe, expect, it } from "vitest";
import { listSections, parseDocument, parseVocabulary, planImport } from "../src/index.js";

const VOCAB = parseVocabulary("---\ntype: schema\nvocabulary:\n  types:\n    - type: guideline\n---\n");
const plan = (body: string) =>
  planImport({ markdown: `---\ntype: guideline\ntitle: Setup\n---\n\n${body}`, vocabulary: VOCAB });
const titles = (markdown: string): string[] => listSections(parseDocument(markdown)).map((s) => s.title);

/** Where the text before the first heading ends (`planImport`). */
describe("the first heading of an imported file", () => {
  it("a `#` line in a code block is none: the block arrives exactly as written", () => {
    const code = "```bash\nsource env.sh\n# install\npnpm install\n```";
    const p = plan(`Run this:\n\n${code}\n\n## Next\n\nText.\n`);
    expect(p.markdown).toContain(code);
    expect(p.wrappedPreamble).toBe(true);
    expect(titles(p.markdown)).toEqual(["Setup", "Next"]);
  });

  it("the same without any heading in the file", () => {
    const code = "~~~\n# only a comment\n~~~";
    const p = plan(`${code}\n`);
    expect(p.markdown).toContain(code);
    expect(titles(p.markdown)).toEqual(["Setup"]);
  });

  it("a real one is still found: with `#`, and underlined", () => {
    const hash = plan("## First\n\nText.\n");
    expect(hash.wrappedPreamble).toBe(false);
    expect(titles(hash.markdown)).toEqual(["First"]);
    const underlined = plan("First\n=====\n\nText.\n\n## Second\n\nMore.\n");
    expect(underlined.wrappedPreamble).toBe(false);
    expect(titles(underlined.markdown)).toEqual(["First", "Second"]);
  });
});
