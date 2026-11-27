import { test, expect, type Page } from "@playwright/test";

/**
 * The four-eyes principle in the editor (ADR 0019, 2026-11-18): where it
 * holds, «Save and confirm» in one step is not offered — whoever saves is
 * the author, and another person confirms. The buttons appear only with
 * unsaved text, which jsdom cannot produce, hence a browser test.
 */

const editor = (page: Page) => page.locator(".ProseMirror").first();

async function typeSomething(page: Page): Promise<void> {
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Neu.");
}

test("in a four-eyes bundle: Save is offered, «Save and confirm» is not", async ({
  page,
}) => {
  await page.goto("/?view=note&fourEyes=1");
  await typeSomething(page);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save and confirm" }),
  ).toHaveCount(0);
});

test("without it, both are offered, as before", async ({ page }) => {
  await page.goto("/?view=note");
  await typeSomething(page);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save and confirm" }),
  ).toBeVisible();
});
