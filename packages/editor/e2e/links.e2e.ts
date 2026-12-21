import { test, expect, type Page } from "@playwright/test";

/**
 * Links in the section text. Milkdown shows a link as
 * underlined text and offers no way to change or take it out; the link bar
 * appears while the cursor is in a link. What is checked is the Markdown
 * that reaches `write_section`.
 */

async function open(page: Page, body: string): Promise<void> {
  const q = new URLSearchParams({ level: "2", body });
  await page.goto(`/?${q}`);
  await expect(page.locator(".ProseMirror")).toBeVisible();
}

async function savedBody(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Save section" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__calls.length))
    .toBeGreaterThan(0);
  return page.evaluate(() => String(window.__calls.at(-1)!.args["body"]));
}

const BODY = "Siehe [Bahnregel](bnd_f0a001:sec-85877d) heute.";
const bar = (page: Page) => page.getByRole("group", { name: "Link" });

test("the bar shows where a link points, only while the cursor is in it", async ({
  page,
}) => {
  await open(page, BODY);
  await expect(bar(page)).toHaveCount(0);
  await page.locator(".ProseMirror a", { hasText: "Bahnregel" }).click();
  await expect(bar(page)).toContainText("bnd_f0a001:sec-85877d");
  // When the editor gets the focus (here: the click), ProseMirror checks the
  // page's selection 20 ms later and writes its own back if they differ
  // (prosemirror-view, handlers.focus). End pressed before that timer ran
  // moves the cursor, the timer puts it back into the link, and the bar
  // stays (red in about 1 run in 25). Nobody types 20 ms after a click; a
  // 20 ms timer started now, after the focus, runs after ProseMirror's.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 20)));
  await page.keyboard.press("End");
  await expect(bar(page)).toHaveCount(0);
});

test("«Remove link» keeps the text, without the link", async ({ page }) => {
  await open(page, BODY);
  await page.locator(".ProseMirror a", { hasText: "Bahnregel" }).click();
  await bar(page).getByRole("button", { name: "Remove link" }).click();
  await expect(page.locator(".ProseMirror a")).toHaveCount(0);
  expect((await savedBody(page)).trim()).toBe("Siehe Bahnregel heute.");
});

test("«Change target…» points the link elsewhere", async ({ page }) => {
  await open(page, BODY);
  await page.locator(".ProseMirror a", { hasText: "Bahnregel" }).click();
  await bar(page).getByRole("button", { name: "Change target…" }).click();
  const field = bar(page).getByLabel("Link target");
  await field.fill("reisen.md#sec-7eab5e");
  await field.press("Enter");
  expect((await savedBody(page)).trim()).toBe(
    "Siehe [Bahnregel](reisen.md#sec-7eab5e) heute.",
  );
});
