import { expect, type Page, test } from "@playwright/test";

/**
 * Footnotes in the real editor (ADR 0100; docs/graveyard/entwurf/fussnoten-je-abschnitt.md,
 * section «Editor»). The note view of the harness with `?sources=1`: the
 * first section cites the note's source `vkf` by a footnote, with the
 * definition taflux writes.
 *
 *  - The definition never shows in the editor, and a freshly opened section
 *    does not count as changed.
 *  - Saving sends the reference without a definition (the server writes it).
 *  - «Cite a source» creates a source with two fields and sends it along.
 */

const editor = (page: Page) => page.locator(".ProseMirror").first();
const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true });
const lastWrite = (page: Page) =>
  page.evaluate(() => window.__calls.filter((c) => c.name === "write_section").at(-1)?.args ?? null);

async function open(page: Page): Promise<void> {
  await page.goto("/?view=note&sources=1");
  await expect(editor(page)).toBeVisible();
}

test("the definition is not shown, the reference is, and nothing counts as changed", async ({ page }) => {
  await open(page);
  await expect(editor(page).locator('sup[data-type="footnote_reference"]')).toHaveText("vkf");
  await expect(editor(page).locator('dl[data-type="footnote_definition"]')).toHaveCount(0);
  await expect(editor(page)).not.toContainText("vkf.example");
  // Nothing unsaved: the section offers no «Save».
  await expect(saveButton(page)).toHaveCount(0);
  // The source is named below the section, as cited.
  await expect(page.locator(".sec-sources")).toContainText("VKF Richtlinie");
  await expect(page.locator(".sec-sources")).toContainText("cited");
});

/** The cursor at the start of the text: at its end it could land on the reference. */
async function cursorAtStart(page: Page): Promise<void> {
  await editor(page)
    .locator("p")
    .first()
    .click({ position: { x: 3, y: 8 } });
}

test("an edit is saved with the reference and without a definition", async ({ page }) => {
  await open(page);
  await cursorAtStart(page);
  await page.keyboard.type("Wichtig: ");
  await saveButton(page).click();
  await expect.poll(() => lastWrite(page)).not.toBeNull();
  const args = await lastWrite(page);
  expect(String(args?.body).trimEnd()).toBe("Wichtig: Fluchtwege frei halten.[^vkf]");
  expect(args?.sources).toBeUndefined();
});

test("«Cite a source» creates a source and sends it with the save", async ({ page }) => {
  await open(page);
  await cursorAtStart(page);
  await page.getByRole("button", { name: "Cite a source", exact: true }).click();
  const picker = page.locator(".src-picker");
  await picker.getByRole("button", { name: "New source" }).click();
  await picker.getByLabel("Title").fill("SIA 118 Norm");
  await picker.getByLabel("URL or description").fill("https://sia.example/118");
  await picker.getByRole("button", { name: "Add and cite" }).click();
  await expect(editor(page).locator('sup[data-type="footnote_reference"]')).toHaveCount(2);
  await saveButton(page).click();
  await expect.poll(() => lastWrite(page)).not.toBeNull();
  const args = await lastWrite(page);
  expect(String(args?.body).trimEnd()).toBe("[^sia-118-norm]Fluchtwege frei halten.[^vkf]");
  expect(args?.sources).toEqual([{ id: "sia-118-norm", title: "SIA 118 Norm", resource: "https://sia.example/118" }]);
});

test("a selected reference stays when another is cited; the bar names its source", async ({ page }) => {
  await open(page);
  await editor(page).locator('sup[data-type="footnote_reference"]').click();
  await expect(page.getByRole("group", { name: "Source" })).toContainText("VKF Richtlinie");
  await page.getByRole("button", { name: "Cite a source", exact: true }).click();
  const picker = page.locator(".src-picker");
  await picker.getByRole("button", { name: "New source" }).click();
  await picker.getByLabel("URL or description").fill("Müller 2019, S. 12");
  await picker.getByRole("button", { name: "Add and cite" }).click();
  await expect(editor(page).locator('sup[data-type="footnote_reference"]')).toHaveCount(2);
  await saveButton(page).click();
  await expect.poll(() => lastWrite(page)).not.toBeNull();
  const args = await lastWrite(page);
  expect(String(args?.body).trimEnd()).toBe("Fluchtwege frei halten.[^vkf][^muller-2019-s-12]");
});

test("a click after a line that ends with a reference puts the cursor behind it, without selecting it", async ({
  page,
}) => {
  await open(page);
  // Right of the reference, on its line (the centre of the paragraph would
  // hit the reference itself).
  const sup = (await editor(page).locator('sup[data-type="footnote_reference"]').boundingBox()) ?? {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  };
  await page.mouse.click(sup.x + sup.width + 40, sup.y + sup.height / 2);
  await expect(editor(page).locator(".ProseMirror-selectednode")).toHaveCount(0);
  await page.keyboard.type(" Immer.");
  await saveButton(page).click();
  await expect.poll(() => lastWrite(page)).not.toBeNull();
  expect(String((await lastWrite(page))?.body).trimEnd()).toBe("Fluchtwege frei halten.[^vkf] Immer.");
});

test("typing while a reference is selected writes behind it; the reference stays", async ({ page }) => {
  await open(page);
  await editor(page).locator('sup[data-type="footnote_reference"]').click();
  await expect(editor(page).locator(".ProseMirror-selectednode")).toHaveCount(1);
  await page.keyboard.type(" Immer.");
  await saveButton(page).click();
  await expect.poll(() => lastWrite(page)).not.toBeNull();
  expect(String((await lastWrite(page))?.body).trimEnd()).toBe("Fluchtwege frei halten.[^vkf] Immer.");
});
