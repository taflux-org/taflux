import { test, expect, type Page } from "@playwright/test";

/** Checkboxes for GFM task items in the real editor. */

async function open(page: Page, body: string): Promise<void> {
  await page.goto(`/?${new URLSearchParams({ body })}`);
  await expect(page.locator(".ProseMirror")).toBeVisible();
}

async function savedBody(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Save section" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__calls.length))
    .toBeGreaterThan(0);
  return page.evaluate(() => String(window.__calls.at(-1)!.args["body"]));
}

const boxes = (page: Page) => page.locator(".ProseMirror input[type=checkbox]");

test("task items show real checkboxes, ordinary items none", async ({
  page,
}) => {
  await open(page, "- [ ] open\n- [x] done\n\n- plain");
  await expect(boxes(page)).toHaveCount(2);
  await expect(boxes(page).nth(0)).not.toBeChecked();
  await expect(boxes(page).nth(1)).toBeChecked();
  await expect(boxes(page).nth(0)).toHaveAttribute("aria-label", "Done");
});

test("clicking a box ticks it, marks the text changed, and is saved", async ({
  page,
}) => {
  await open(page, "- [ ] open\n- [x] done");
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
  await boxes(page).nth(0).click();
  await expect(boxes(page).nth(0)).toBeChecked();
  await boxes(page).nth(1).click();
  await expect(boxes(page).nth(1)).not.toBeChecked();
  const body = await savedBody(page);
  expect(body).toMatch(/^[*-] \[x\] open$/m);
  expect(body).toMatch(/^[*-] \[ \] done$/m);
});

test("a tick is one undo step", async ({ page }) => {
  await open(page, "- [ ] open");
  await boxes(page).first().click();
  await expect(boxes(page).first()).toBeChecked();
  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Undo", exact: true })
    .click();
  await expect(boxes(page).first()).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
});

test("Mod-Enter ticks the task under the cursor", async ({ page }) => {
  await open(page, "- [ ] first\n- [ ] second");
  await page.getByText("second").click();
  await expect(page.locator(".ProseMirror")).toBeFocused();
  // Diagnostic, on purpose without retry (2026-11-14): this test failed
  // rarely in the full run, and it was unclear whether the click had not
  // placed the cursor yet (test) or Mod-Enter ran before the selection
  // (product). This one-shot probe decides it on the next failure: if the
  // cursor is not in "second" here, the click lost the race; if it is and
  // the wrong box ticks, the product did. Do not wrap it in a poll — that
  // would absorb exactly the race it is meant to expose.
  const anchorText = await page.evaluate(
    () => getSelection()?.anchorNode?.textContent ?? "<no selection>",
  );
  expect(anchorText).toContain("second");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(boxes(page).nth(1)).toBeChecked();
  await expect(boxes(page).nth(0)).not.toBeChecked();
  // Outside a task item the key does nothing to lists.
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(boxes(page).nth(1)).not.toBeChecked();
});

test("the Checklist button turns a list into tasks, with boxes", async ({
  page,
}) => {
  await open(page, "- a\n- b");
  await page.getByText("a", { exact: true }).click();
  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Checklist", exact: true })
    .click();
  await expect(boxes(page)).toHaveCount(2);
  expect(await savedBody(page)).toMatch(/^[*-] \[ \] a\n[*-] \[ \] b/m);
});

test("typing inside a task item still edits its text", async ({ page }) => {
  await open(page, "- [ ] buy milk");
  await page.getByText("buy milk").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and bread");
  await expect(boxes(page)).toHaveCount(1);
  expect(await savedBody(page)).toMatch(/\[ \] buy milk and bread/);
});
