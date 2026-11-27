import { test, expect } from "@playwright/test";

/**
 * Saving must not reformat what nobody touched. The editor writes Markdown
 * with the store's options (`-` lists, `_emphasis_`, …); a body in the
 * store's own normal form comes back byte for byte, apart from the edit.
 */

const CANONICAL = [
  "Absatz mit _kursiv_ und **fett**.",
  "",
  "- [ ] offen",
  "- [x] erledigt",
  "",
  "Zwischentext.",
  "",
  "- punkt",
  "- punkt 2",
  "",
  "1. eins",
  "2. zwei",
  "",
  "| A |  B  |",
  "| - | :-: |",
  "| x | `y` |",
  "",
  "> Zitat",
  "",
  "```",
  "code = 1",
  "```",
  "",
  "Ende",
].join("\n");

test("an edit at the end leaves everything else byte-identical", async ({
  page,
}) => {
  await page.goto(`/?${new URLSearchParams({ body: CANONICAL })}`);
  await expect(page.locator(".ProseMirror")).toBeVisible();
  await page.getByText("Ende", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.getByRole("button", { name: "Save section" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__calls.length))
    .toBeGreaterThan(0);
  const body = await page.evaluate(() =>
    String(window.__calls.at(-1)!.args["body"]),
  );
  // remark ends a document with a newline; the store inserts the body as a
  // syntax tree, where it makes no difference.
  expect(body.trimEnd()).toBe(`${CANONICAL}!`);
});

test("ticking a checkbox changes exactly that one character", async ({
  page,
}) => {
  await page.goto(`/?${new URLSearchParams({ body: CANONICAL })}`);
  await page.locator(".ProseMirror input[type=checkbox]").first().click();
  await page.getByRole("button", { name: "Save section" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__calls.length))
    .toBeGreaterThan(0);
  const body = await page.evaluate(() =>
    String(window.__calls.at(-1)!.args["body"]),
  );
  expect(body.trimEnd()).toBe(CANONICAL.replace("- [ ] offen", "- [x] offen"));
});
