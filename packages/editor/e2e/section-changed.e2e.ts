import { test, expect, type Page } from "@playwright/test";

/**
 * «Changed in the meantime» in the real editor (ADR 0019, 2026-11-18): the
 * part jsdom cannot reach, because there the text never counts as unsaved.
 *
 * The note view (`?view=note`) holds «Erster» in work over a fake backend
 * that refuses a save whose `base_body` is not the stored text.
 * `window.__reload(id, body)` stands for another person's save.
 */

const editor = (page: Page) => page.locator(".ProseMirror").first();
const panelTitle = "Someone else changed this section in the meantime";

const writes = (page: Page) =>
  page.evaluate(() =>
    window.__calls
      .filter((c) => c.name === "write_section")
      .map((c) => c.args),
  );

/** The note's primary save button (shown while the text is unsaved). */
const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true });

async function typeAtEnd(page: Page, text: string): Promise<void> {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}

test("someone else saves while I type: my save is refused, both versions shown, mine kept in the editor", async ({
  page,
}) => {
  await page.goto("/?view=note");
  await expect(editor(page)).toBeVisible();
  await typeAtEnd(page, " Meins.");

  await page.evaluate(() => window.__reload("sec-aaa111", "Fremder Text."));
  await saveButton(page).click();

  await expect(page.getByText(panelTitle)).toBeVisible();
  await expect(page.getByTestId("changed-stored")).toHaveText("Fremder Text.");
  await expect(page.getByTestId("changed-mine")).toContainText("Meins.");
  // Both halves: the save went out with the text I started from, and my
  // text is still in the editor, not replaced by the other one.
  expect((await writes(page))[0]).toMatchObject({ base_body: "Erster Text." });
  await expect(editor(page)).toContainText("Erster Text. Meins.");
  expect(await page.evaluate(() => window.__toasts)).toEqual([]);

  // Knowingly over the other text.
  await page.getByRole("button", { name: "Save my version" }).click();
  await expect(page.getByText(panelTitle)).toBeHidden();
  expect((await writes(page))[1]).toMatchObject({
    base_body: "Fremder Text.",
  });
});

test("«Use the saved version»: the editor shows the other text", async ({
  page,
}) => {
  await page.goto("/?view=note");
  await expect(editor(page)).toBeVisible();
  await typeAtEnd(page, " Meins.");
  await page.evaluate(() => window.__reload("sec-aaa111", "Fremder Text."));
  await saveButton(page).click();
  await expect(page.getByText(panelTitle)).toBeVisible();

  await page.getByRole("button", { name: "Use the saved version" }).click();
  await expect(page.getByText(panelTitle)).toBeHidden();
  await expect(editor(page)).toHaveText("Fremder Text.");
});

test("my own saves one after the other are never taken for someone else's change", async ({
  page,
}) => {
  // The base follows my save, also when I type on before the note reloads.
  await page.goto("/?view=note");
  await expect(editor(page)).toBeVisible();
  for (const word of [" Eins.", " Zwei.", " Drei."]) {
    await typeAtEnd(page, word);
    const before = (await writes(page)).length;
    await saveButton(page).click();
    await expect.poll(async () => (await writes(page)).length).toBe(
      before + 1,
    );
    await expect(saveButton(page)).toBeHidden();
  }
  await expect(page.getByText(panelTitle)).toBeHidden();
  const w = await writes(page);
  expect(w).toHaveLength(3);
  expect(w[2]!["base_body"]).toBe(w[1]!["body"]);
});
