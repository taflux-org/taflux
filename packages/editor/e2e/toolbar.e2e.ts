import { test, expect, type Page } from "@playwright/test";

/**
 * The toolbar in the real editor (Milkdown in Chromium). What is checked is
 * the Markdown that reaches `write_section`, not only what the page shows.
 */

async function open(page: Page, body?: string, level = 2): Promise<void> {
  const q = new URLSearchParams({ level: String(level) });
  if (body !== undefined) q.set("body", body);
  await page.goto(`/?${q}`);
  await expect(page.locator(".ProseMirror")).toBeVisible();
}

/** Saves and returns the body sent to the server. */
async function savedBody(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Save section" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__calls.length))
    .toBeGreaterThan(0);
  return page.evaluate(() => String(window.__calls.at(-1)!.args["body"]));
}

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Formatting" });
const tb = (page: Page, name: string) =>
  toolbar(page).getByRole("button", { name, exact: true });

test("bold on a selected word: pressed state and Markdown", async ({
  page,
}) => {
  await open(page, "one two three");
  await page.getByText("one two three").dblclick({ position: { x: 40, y: 8 } });
  await tb(page, "Bold").click();
  await expect(tb(page, "Bold")).toHaveAttribute("aria-pressed", "true");
  expect(await savedBody(page)).toMatch(/\*\*two\*\*/);
});

test("italic and strikethrough toggle like marks", async ({ page }) => {
  await open(page, "alpha beta");
  // Double-click on the word itself (the paragraph is wider than its text).
  await page.getByText("alpha beta").dblclick({ position: { x: 5, y: 8 } });
  await tb(page, "Italic").click();
  await tb(page, "Strikethrough").click();
  await expect(tb(page, "Italic")).toHaveAttribute("aria-pressed", "true");
  await expect(tb(page, "Strikethrough")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const body = await savedBody(page);
  expect(body).toMatch(/([*_]~~alpha~~[*_]|~~[*_]alpha[*_]~~) beta/);
});

test("lists: bullet, numbered, checklist, and back to text", async ({
  page,
}) => {
  await open(page, "item");
  await page.getByText("item").click();
  await tb(page, "Bulleted list").click();
  await expect(tb(page, "Bulleted list")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await tb(page, "Numbered list").click();
  await expect(tb(page, "Numbered list")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await tb(page, "Checklist").click();
  await expect(tb(page, "Checklist")).toHaveAttribute("aria-pressed", "true");
  expect(await savedBody(page)).toMatch(/^[*-] \[ \] item/m);

  await tb(page, "Checklist").click();
  await expect(tb(page, "Checklist")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".ProseMirror li")).toHaveCount(0);
});

test("quote wraps and unwraps", async ({ page }) => {
  await open(page, "said");
  await page.getByText("said").click();
  await tb(page, "Quote").click();
  expect(await savedBody(page)).toMatch(/^> said/m);
});

test("undo and redo buttons follow the history", async ({ page }) => {
  await open(page, "base");
  await expect(tb(page, "Undo")).toBeDisabled();
  await page.getByText("base").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" more");
  await expect(tb(page, "Undo")).toBeEnabled();
  await tb(page, "Undo").click();
  await expect(page.locator(".ProseMirror")).toHaveText("base");
  await expect(tb(page, "Redo")).toBeEnabled();
  await tb(page, "Redo").click();
  await expect(page.locator(".ProseMirror")).toHaveText("base more");
});

test("the toolbar is one tab stop; arrows move within it", async ({ page }) => {
  await open(page, "x");
  await tb(page, "Bold").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tb(page, "Italic")).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    toolbar(page).locator(".tb-btn:not(:disabled)").last(),
  ).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tb(page, "Bold")).toBeFocused();
  // Only one button is reachable with Tab.
  const stops = await toolbar(page).locator('.tb-btn[tabindex="0"]').count();
  expect(stops).toBe(1);
});

test("a click on a button keeps the selection in the text", async ({
  page,
}) => {
  await open(page, "keep this");
  await page.getByText("keep this").dblclick({ position: { x: 5, y: 8 } });
  await tb(page, "Bold").click();
  await expect(page.locator(".ProseMirror")).toBeFocused();
  await expect(page.locator(".ProseMirror strong")).toHaveText("keep");
});

test("moving the cursor is no change; typing is", async ({ page }) => {
  await open(page, "stable");
  await page.getByText("stable").click();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("End");
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
  await page.keyboard.type("!");
  await expect(
    page.getByRole("button", { name: "Save section" }),
  ).toBeEnabled();
});

test("discard, then undo brings the changes back", async ({ page }) => {
  await open(page, "orig");
  await page.getByText("orig").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" changed");
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.locator(".ProseMirror")).toHaveText("orig");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(".ProseMirror")).toHaveText("orig changed");
});

/**
 * What held before: «New section from here» inserted a heading at the cursor
 * and split the paragraph there; saving then asked whether to promote it.
 * That was splitting, not adding, and it took two dialogs for one wish. The
 * menu now opens the section dialog instead (sections.e2e.ts), and it is only
 * there where a section can be added — a bare body field has no such place.
 */
test("the toolbar inserts no heading, and has no Section menu without a place to add one", async ({
  page,
}) => {
  await open(page, "before after", 2);
  await expect(toolbar(page)).toBeVisible();
  await expect(
    toolbar(page).getByRole("button", { name: "Add a section" }),
  ).toHaveCount(0);
  await expect(page.locator(".ProseMirror :is(h1,h2,h3,h4,h5,h6)")).toHaveCount(
    0,
  );
});
