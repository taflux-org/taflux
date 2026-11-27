import { test, expect, type Page } from "@playwright/test";

/** GFM tables in the real editor: insert, edit, rows/columns, alignment. */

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

async function tableMenu(
  page: Page,
  item: string,
  role: "menuitem" | "menuitemradio" = "menuitem",
): Promise<void> {
  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Table", exact: true })
    .click();
  await page.getByRole(role, { name: item }).click();
  // Focus goes back into the text once the menu is gone.
  await expect(page.locator(".ProseMirror")).toBeFocused();
}

const cells = (page: Page) => page.locator(".ProseMirror th, .ProseMirror td");

test("insert a table, fill it with Tab, save as GFM", async ({ page }) => {
  await open(page, "Vorher.");
  await page.getByText("Vorher.").click();
  await expect(page.locator(".ProseMirror")).toBeFocused();
  await tableMenu(page, "Insert table (3 × 3)");
  await expect(page.locator(".ProseMirror table")).toHaveCount(1);
  await expect(cells(page)).toHaveCount(9);
  // The cursor is in the first header cell; Tab moves on.
  await page.keyboard.type("Stelle");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Wert");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Notiz");
  await page.keyboard.press("Tab");
  await page.keyboard.type("x");
  const body = await savedBody(page);
  // No alignment unless chosen (`| --- |`), and empty cells stay empty
  // (not `<br />`).
  expect(body).not.toContain("<br");
  expect(body).not.toMatch(/\| :-/);
  expect(body).toMatch(
    /^Vorher\.\n\n\| Stelle \| Wert \| Notiz \|\n\| -+ \| -+ \| -+ \|\n\| x +\| +\| +\|/m,
  );
});

test("row and column operations, header stays first", async ({ page }) => {
  await open(page, "| A | B |\n| - | - |\n| a | b |");
  await page.locator(".ProseMirror td").first().click();
  await tableMenu(page, "Row below");
  await tableMenu(page, "Column right");
  await expect(page.locator(".ProseMirror tr")).toHaveCount(3);
  await expect(
    page.locator(".ProseMirror tr").first().locator("th"),
  ).toHaveCount(3);

  // In the header row, «row above» and «delete row» are not possible.
  await page.locator(".ProseMirror th").first().click();
  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Table", exact: true })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Row above" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("menuitem", { name: "Delete row" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
});

test("alignment is per column and saved as :-: / -:", async ({ page }) => {
  await open(page, "| A | B |\n| - | - |\n| a | b |");
  await page.locator(".ProseMirror td").nth(1).click();
  await tableMenu(page, "Center column", "menuitemradio");
  await page.locator(".ProseMirror td").first().click();
  await tableMenu(page, "Align column right", "menuitemradio");
  const body = await savedBody(page);
  expect(body).toMatch(/\|\s*-*:\s*\|\s*:-*:\s*\|/);

  // The menu shows the current alignment.
  await page.locator(".ProseMirror td").nth(1).click();
  await page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Table", exact: true })
    .click();
  await expect(
    page.getByRole("menuitemradio", { name: "Center column" }),
  ).toHaveAttribute("aria-checked", "true");
});

test("delete a column and the whole table", async ({ page }) => {
  await open(page, "Text.\n\n| A | B |\n| - | - |\n| a | b |");
  await page.locator(".ProseMirror td").first().click();
  await tableMenu(page, "Delete column");
  await expect(page.locator(".ProseMirror th")).toHaveCount(1);
  await page.locator(".ProseMirror td").first().click();
  await tableMenu(page, "Delete table");
  await expect(page.locator(".ProseMirror table")).toHaveCount(0);
  expect((await savedBody(page)).trim()).toBe("Text.");
});

test("the table button shows when the cursor is in a table", async ({
  page,
}) => {
  await open(page, "Text.\n\n| A |\n| - |\n| a |");
  const btn = page
    .getByRole("toolbar", { name: "Formatting" })
    .getByRole("button", { name: "Table", exact: true });
  await page.getByText("Text.").click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
  await page.locator(".ProseMirror td").first().click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
});

test("an empty paragraph is saved as nothing, not as <br />", async ({
  page,
}) => {
  await open(page, "eins\n\nzwei");
  await page.getByText("eins").click();
  await expect(page.locator(".ProseMirror")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const body = await savedBody(page);
  expect(body).not.toContain("<br");
  // Extra blank lines are Markdown-equivalent (they collapse on parsing).
  expect(body.replace(/\n{3,}/g, "\n\n").trim()).toBe("eins\n\nzwei");
});
