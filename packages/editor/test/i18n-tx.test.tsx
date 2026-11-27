import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { MARKUP, makeI18n, type RichValue } from "../src/lib/i18n.js";

/**
 * `tx` is `t` for text with inline markup around a placeholder value. The
 * markup comes from the code, never from a locale file, and only from a short
 * list; everything else is refused. The `@ts-expect-error` lines are checked
 * by `pnpm typecheck`.
 */

afterEach(cleanup);

const en = makeI18n("en-US");
const de = makeI18n("de-CH");
const fr = makeI18n("fr-CH");

function html(node: ReactNode): string {
  return render(<p>{node}</p>).container.firstElementChild!.innerHTML;
}

describe("tx", () => {
  it("puts a value into one of the listed elements", () => {
    expect(
      html(en.tx("bt.noBundlesWhere", { path: { code: "bundles/" } })),
    ).toBe(
      "Put it under <code>bundles/</code> — the repository itself is a container and never a bundle.",
    );
  });

  it("fills several placeholders, in the order the language puts them", () => {
    const out = html(
      de.tx("ba.revertFoot", {
        range2: { code: "HEAD~2..HEAD" },
        base: { code: "HEAD~2" },
        range3: { code: "HEAD~3..HEAD" },
      }),
    );
    expect(out).toMatch(
      /^<code>HEAD~2\.\.HEAD<\/code> umfasst .* lässt <code>HEAD~2<\/code> selbst stehen — für drei nimmt man <code>HEAD~3\.\.HEAD<\/code>\./,
    );
  });

  it("takes plain text and numbers like t does", () => {
    expect(html(en.tx("ax.curateBtn", { term: "policy" }))).toBe(
      'Curate "policy" and use it',
    );
    expect(html(en.tx("ax.curateBtn", { term: 7 }))).toBe(
      'Curate "7" and use it',
    );
  });

  it("chooses the plural form by count and marks up the rest", () => {
    expect(
      html(de.tx("vp.sitesTitle", { count: 1, term: { em: "Weisung" } })),
    ).toBe("«<em>Weisung</em>» wird noch an 1 Stelle verwendet");
    expect(
      html(de.tx("vp.sitesTitle", { count: 3, term: { em: "Weisung" } })),
    ).toBe("«<em>Weisung</em>» wird noch an 3 Stellen verwendet");
  });

  it("takes a translated text as a value, which is all the nesting there is", () => {
    // A key inside a locale file pointing at another key would be a template
    // language; passing `t(...)` in from the code gives the same result.
    expect(
      html(fr.tx("ba.revertLead", { button: { strong: fr.t("ba.rebuild") } })),
    ).toContain("puis appuie sur <strong>Reconstruire l’index</strong>.");
  });

  it("allows exactly strong, em, code, kbd and mark", () => {
    expect([...MARKUP]).toEqual(["strong", "em", "code", "kbd", "mark"]);
    for (const tag of MARKUP) {
      const value = { [tag]: "x" } as unknown as RichValue;
      expect(html(en.tx("ax.curateBtn", { term: value }))).toBe(
        `Curate "<${tag}>x</${tag}>" and use it`,
      );
    }
  });

  it("escapes markup that arrives as text", () => {
    expect(
      html(en.tx("ax.curateBtn", { term: { strong: "<a href=x>y</a>" } })),
    ).toBe('Curate "<strong>&lt;a href=x&gt;y&lt;/a&gt;</strong>" and use it');
    expect(html(en.tx("ax.curateBtn", { term: "<script>" }))).toBe(
      'Curate "&lt;script&gt;" and use it',
    );
  });

  it("refuses any other element at run time, also when the type is cast away", () => {
    for (const bad of [
      { a: "x" },
      { script: "x" },
      { pre: "x" },
      { strong: "x", em: "y" },
      {},
    ]) {
      expect(() =>
        en.tx("ax.curateBtn", { term: bad as unknown as RichValue }),
      ).toThrow(/markup must be one of strong, em, code, kbd, mark/);
    }
  });

  it("is checked by the compiler like t", () => {
    // @ts-expect-error an element that is not on the list
    expect(() => en.tx("ax.curateBtn", { term: { a: "x" } })).toThrow();
    // @ts-expect-error pre is a block and not on the list
    expect(() => en.tx("ax.curateBtn", { term: { pre: "x" } })).toThrow();
    // @ts-expect-error two elements for one value
    const two: RichValue = { strong: "x", em: "y" };
    expect(() => en.tx("ax.curateBtn", { term: two })).toThrow();
    // @ts-expect-error a required placeholder is missing
    en.tx("vp.dropSynTitle", { syn: { code: "a" } });
    // @ts-expect-error the plural count stays a plain number
    en.tx("home.inbox", { count: { strong: "3" } });
    // @ts-expect-error a key without placeholders takes none
    en.tx("md.save", { term: "x" });
    expect(html(en.tx("md.save"))).toBe("Save section");
  });
});
