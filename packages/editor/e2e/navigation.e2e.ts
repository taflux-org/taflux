import { expect, type Page, test } from "@playwright/test";

/**
 * Addresses, Back/Forward and the leave question at the Back button, on the
 * whole app (milestone 4d, slice 1: today's layout, list beside the note).
 * Required cases of entwurf-seitenmodell.md §8, as far as slice 1 has them.
 *
 * The app view of the harness (`?view=app`) runs over a fake backend:
 * «Spesenreglement» (Kilometerpauschale relates to «Finanzamt»), «Finanzamt»,
 * and 40 filler notes. Two sections wait for review, in different notes.
 *
 * A note page's title, its path and its buttons sit in the two rows that
 * stay (`.notebar`), not in the note's own head (`.dhead`); the tests look
 * for them there.
 *
 * A note opens for reading: nothing is in work until the pen, the heading
 * or «Edit» takes a section (`take`). The outline button («Outline») sits
 * beside the path.
 */

const searchBox = (page: Page) => page.locator('.sbox input[role="combobox"]');
const row = (page: Page, title: string) =>
  page.locator(".rlist .rrow", {
    has: page.getByRole("heading", { name: title, exact: true }),
  });
const card = (page: Page, id: string) => page.locator(`#sec-card-${id}`);
const editor = (page: Page) => page.locator(".ProseMirror").first();
const leaveQuestion = (page: Page, title: string) =>
  page.getByRole("alertdialog", { name: `Unsaved changes in “${title}”` });
const historyLength = (page: Page) => page.evaluate(() => window.history.length);

/** Takes a section into work with its pen. */
async function take(page: Page, id: string): Promise<void> {
  await expect(card(page, id)).toBeVisible();
  if (/\bfocus\b/.test((await card(page, id).getAttribute("class")) ?? "")) {
    return;
  }
  await card(page, id).getByRole("button", { name: "Take this section into work" }).click();
  await expect(card(page, id)).toHaveClass(/focus/);
}

const backLink = (page: Page) => page.getByRole("navigation", { name: "Back" }).getByRole("button").first();

async function openApp(page: Page): Promise<void> {
  await page.goto("/?view=app");
  await expect(page.getByRole("button", { name: "All notes" })).toBeVisible();
}

/** Start page → «All notes» with a search: the results page. */
async function search(page: Page, q: string): Promise<void> {
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill(q);
  await searchBox(page).press("Enter");
  await expect(page).toHaveURL(/#\/list\/all$/);
}

/** Opens the section from the list and makes its text unsaved. */
async function dirtyIn(page: Page, title: string, id: string): Promise<void> {
  await row(page, title).click();
  await expect(page).toHaveURL(new RegExp(`#/note/${id}$`));
  await take(page, id);
  await expect(card(page, id).locator(".ProseMirror")).toBeVisible();
  await card(page, id).locator(".ProseMirror").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Entwurf.");
  // Wait until the text counts as unsaved, as a person sees it («Cancel and
  // close» shows only then): Back pressed in the same instant as the last
  // key would race the change being reported.
  await expect(card(page, id).getByRole("button", { name: "Cancel and close" })).toBeVisible();
}

test("search → hit → note → Back: text and list are back; Forward opens the note again", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  // Opened for reading.
  await expect(card(page, "sec-a00002")).toBeVisible();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(searchBox(page)).toHaveValue("pauschale");
  await expect(row(page, "Kilometerpauschale")).toBeVisible();
  await expect(page.locator("#sec-card-sec-a00002")).toHaveCount(0);

  await page.goForward();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(card(page, "sec-a00002")).toBeVisible();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
});

test("Back from the results leads to the start page, not through each keystroke", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  const before = await historyLength(page);
  // Two hits: with one, sending the search opens the note directly (§10.2).
  await searchBox(page).pressSequentially("pauschale");
  await searchBox(page).press("Enter");
  await expect(page).toHaveURL(/#\/list\/all$/);
  // One step for the results page; the typing added none.
  expect(await historyLength(page)).toBe(before + 1);
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".home")).toBeVisible();
});

test("each search on the results page is a step Back returns from, a removed filter too (ADR 0109)", async ({
  page,
}) => {
  await search(page, "pauschale");
  await expect(row(page, "Kilometerpauschale")).toBeVisible();
  const before = await historyLength(page);
  await searchBox(page).fill("");
  await searchBox(page).pressSequentially("folder:diverses ");
  // Typing is no step, and it does not change the entry of the search shown.
  expect(await historyLength(page)).toBe(before);
  await searchBox(page).press("Enter");
  await expect(row(page, "Kilometerpauschale")).toHaveCount(0);
  expect(await historyLength(page)).toBe(before + 1);
  // The same search again is no step.
  await searchBox(page).press("Enter");
  expect(await historyLength(page)).toBe(before + 1);
  await page.locator(".rplace .iconbtn").click();
  expect(await historyLength(page)).toBe(before + 2);
  await page.goBack();
  await expect(searchBox(page)).toHaveValue(/^folder:diverses/);
  await page.goBack();
  await expect(searchBox(page)).toHaveValue("pauschale");
  await expect(row(page, "Kilometerpauschale")).toBeVisible();
  await page.goForward();
  await expect(searchBox(page)).toHaveValue(/^folder:diverses/);
});

test("another context on the results page is a step Back returns from", async ({ page }) => {
  await search(page, "");
  await page.locator(".viewlink", { hasText: "To review" }).click();
  await expect(page).toHaveURL(/#\/list\/review$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(page.locator(".viewlink[aria-current]")).toContainText("All notes");
});

test("taking another section of the note adds no step", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  const before = await historyLength(page);
  await card(page, "sec-a00003").getByRole("heading", { name: "Bahnfahrten" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00003$/);
  await card(page, "sec-a00002").getByRole("heading", { name: "Kilometerpauschale" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  expect(await historyLength(page)).toBe(before);
  // Back goes to the list, not through the sections.
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
});

test("a relation into another note → Back → the previous note, at the previous section", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00002");
  await card(page, "sec-a00002").getByRole("button", { name: "Related" }).click();
  await card(page, "sec-a00002").locator(".relrow", { hasText: "Finanzamt" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-b00001$/);
  await expect(page.locator(".notehead h1")).toHaveText("Finanzamt");

  await page.goBack();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(page.locator(".notehead h1")).toHaveText("Spesenreglement");
  // At the previous section, for reading: Back restores the place, not the
  // work.
  await expect(card(page, "sec-a00002")).toBeInViewport();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
});

test("an edge: its note is shown, and a new one is set by type, title and note", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00002");
  const c = card(page, "sec-a00002");
  await c.getByRole("button", { name: "Related" }).click();
  await expect(c.getByText("Die Pauschale meldet die Buchhaltung dem Finanzamt.")).toBeVisible();

  await c.getByRole("button", { name: "+ Add relation" }).click();
  // A modal window.
  const w = page.getByRole("dialog", { name: "New relation" });
  await w.getByLabel("Kind of edge").selectOption("widerspricht");
  await expect(w.getByText(/zur selben Frage Verschiedenes/)).toBeVisible();
  await w.getByPlaceholder(/Find a section/).fill("finanzamt");
  // Every section of the note «Finanzamt» matches by the note title.
  await w
    .getByRole("option", { name: /Finanzamt/ })
    .first()
    .click();
  await w.getByPlaceholder(/Why do the two/).fill("Steht so im Merkblatt.");
  await expect(w.getByText("22 of 200 characters")).toBeVisible();
});

test("a contradiction is resolved from the related block", async ({ page }) => {
  await search(page, "");
  await row(page, "Bahnfahrten").click();
  await take(page, "sec-a00003");
  const c = card(page, "sec-a00003");
  await c.getByRole("button", { name: /Related/ }).click();
  await c.getByRole("button", { name: "Resolve…" }).click();
  // A modal window.
  const w = page.getByRole("dialog", { name: "Resolve the contradiction" });
  await expect(w.getByText(/Only the content can decide/)).toBeVisible();
  await w.getByLabel(/«Bahnfahrten» is an exception to «Kilometerpauschale»/).check();
  await w.getByPlaceholder(/management decision/).fill("Entscheid Buchhaltung");
  await w.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(w).toHaveCount(0);
});

test("no search text in the address, at any step", async ({ page }) => {
  await search(page, "pauschale geheim");
  expect(page.url()).not.toContain("pauschale");
  expect(page.url()).not.toContain("geheim");
  await searchBox(page).fill("pauschale");
  // Typed text reaches the list with Enter (ADR 0041), which also closes
  // the search field's panel.
  await searchBox(page).press("Enter");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await row(page, "Kilometerpauschale").click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  expect(page.url()).not.toContain("pauschale");
  // Nor a file path: the note is named by its opaque id only.
  expect(page.url()).not.toContain("spesen");
});

test("a reload restores the results page: context, text and scroll position", async ({ page }) => {
  await search(page, "");
  const rows = page.locator(".workbody .rlist .rows");
  await rows.evaluate((el) => (el.scrollTop = 600));
  await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);
  await searchBox(page).fill("notiz");
  await rows.evaluate((el) => (el.scrollTop = 300));
  // The scroll position is saved on the next frame.
  await page.waitForTimeout(100);
  await page.reload();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(searchBox(page)).toHaveValue("notiz");
  await expect(page.locator(".viewlink[aria-current]")).toContainText("All notes");
  await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBe(300);
  // In the session store of the tab, not in a lasting one.
  const stores = await page.evaluate(() => ({
    session: Object.keys(sessionStorage).filter((k) => k.startsWith("taflux.nav.")).length,
    local: Object.keys(localStorage).filter((k) => k.startsWith("taflux.nav.")).length,
  }));
  expect(stores).toEqual({ session: 1, local: 0 });
});

test("a reload restores the note page, and Back still leads to the results", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await page.reload();
  // For reading, as before the reload (not in work).
  await expect(card(page, "sec-a00002")).toBeVisible();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
  // The search survives the reload. The note page has no search field
  // (§4.6); the link back leads to the results.
  await expect(backLink(page)).toHaveText("← Results");
  await expect(backLink(page)).toHaveAttribute("title", "Results for “pauschale” (2 matches)");
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(searchBox(page)).toHaveValue("pauschale");
});

test("a deep link in a new tab opens the note; an unknown id says so, calmly", async ({ context }) => {
  const tab = await context.newPage();
  await tab.goto("/?view=app#/note/sec-b00002");
  // For reading.
  await expect(card(tab, "sec-b00002")).toBeInViewport();
  await expect(tab.locator(".nsec.focus")).toHaveCount(0);
  await expect(tab.locator(".notehead h1")).toHaveText("Finanzamt");

  const other = await context.newPage();
  await other.goto("/?view=app#/note/sec-ffffff");
  await expect(other.getByTestId("unknown-section")).toContainText("This section does not exist");
  await other.getByTestId("unknown-section").getByRole("button", { name: "Search", exact: true }).click();
  await expect(other).toHaveURL(/#\/list\/all$/);
  // Replaced, not pushed: Back does not lead to the dead address again.
  await other.goBack();
  await expect(other).not.toHaveURL(/sec-ffffff/);
});

test("a malformed address opens the start page", async ({ page }) => {
  await page.goto("/?view=app#/note/../../etc");
  await expect(page.locator(".home")).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
});

// ---- §3.2: the Back button with unsaved text ---------------------------------

test("Back with unsaved text: the question comes, the address stays", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await page.goBack();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(editor(page)).toContainText("Entwurf.");
});

test("«Keep editing» stays, with the text and the address", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await page.goBack();
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Keep editing" }).click();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(editor(page)).toContainText("Entwurf.");
  // And it asks again the next time: nothing was let through for later.
  await page.goBack();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
});

test("«Discard» goes exactly one step back, and asks no second time", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await page.goBack();
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator(".home")).toHaveCount(0);
  const writes = await page.evaluate(() => window.__calls.filter((c) => c.name === "write_section").length);
  expect(writes).toBe(0);
});

test("«Save» stores the text, then takes the step", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await page.goBack();
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/#\/list\/all$/);
  const body = await page.evaluate(() => window.__calls.find((c) => c.name === "write_section")?.args.body);
  expect(String(body)).toContain("Entwurf.");
});

test("Forward with unsaved text asks too; «Discard» lands on the page ahead", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00002");
  await card(page, "sec-a00002").getByRole("button", { name: "Related" }).click();
  await card(page, "sec-a00002").locator(".relrow", { hasText: "Finanzamt" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-b00001$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await take(page, "sec-a00002");
  await card(page, "sec-a00002").locator(".ProseMirror").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Entwurf.");
  await expect(card(page, "sec-a00002").getByRole("button", { name: "Cancel and close" })).toBeVisible();

  await page.goForward();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-b00001$/);
  await expect(page.locator(".notehead h1")).toHaveText("Finanzamt");
});

test("the tab's own question still guards a reload", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  let asked = false;
  page.once("dialog", async (d) => {
    asked = d.type() === "beforeunload";
    await d.dismiss();
  });
  await page.reload({ timeout: 2000 }).catch(() => {});
  expect(asked).toBe(true);
});

// ---- review on today's layout: confirm → next replaces --------------------------

test("review: «Confirm and continue» goes to the next entry in another note; Back → the list", async ({ page }) => {
  await openApp(page);
  await page
    .getByRole("button", { name: /^To review/ })
    .first()
    .click();
  await searchBox(page).press("Enter");
  await expect(page).toHaveURL(/#\/list\/review$/);
  // The first entry of the stack: «Fristen». A run ends at its last entry
  // (§4.4), so the test starts where the run starts.
  await row(page, "Fristen").click();
  await expect(page).toHaveURL(/#\/note\/sec-b00002$/);
  const before = await historyLength(page);
  await page.getByRole("button", { name: "Confirm and continue" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(page.locator(".notehead h1")).toHaveText("Spesenreglement");
  expect(await historyLength(page)).toBe(before);
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/review$/);
});

// ---- step 2: the results page ---------------------------------------------------

test("the results page is the list alone, over the whole width", async ({ page }) => {
  await search(page, "");
  await expect(page.locator(".workbody.results .rlist")).toBeVisible();
  await expect(page.locator(".workbody .detail")).toHaveCount(0);
  const width = await page.locator(".workbody.results .rlist").evaluate((el) => el.clientWidth);
  expect(width).toBeGreaterThan(page.viewportSize()!.width * 0.9);
});

test("a hit far down → note → Back: the list is back at the same scroll position", async ({ page }) => {
  await search(page, "");
  const rows = page.locator(".workbody .rlist .rows");
  await row(page, "Notiz 30").scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const at = await rows.evaluate((el) => el.scrollTop);
  expect(at).toBeGreaterThan(300);
  await row(page, "Notiz 30").click();
  await expect(page).toHaveURL(/#\/note\/sec-c0001e$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBe(at);
  await expect(row(page, "Notiz 30")).toBeInViewport();
});

test("a hit far down in a note is scrolled to at the first click, however long the note takes to come", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await page.goto("/?view=app&noteDelay=600");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("Pflicht 4");
  await searchBox(page).press("Enter");
  const landed: number[] = [];
  for (const _ of ["comes from the server", "is at hand"]) {
    await row(page, "Pflicht 4").click();
    await expect(card(page, "sec-e00005")).toHaveClass(/hitflash/);
    await settledArea(page);
    await expect(card(page, "sec-e00005")).toBeInViewport({ ratio: 1 });
    landed.push(await page.locator(".workbody.page .detail").evaluate((el) => el.scrollTop));
    await page.goBack();
    await expect(row(page, "Pflicht 4")).toBeVisible();
  }
  expect(landed[0]).toBeGreaterThan(300);
  expect(landed[0]).toBe(landed[1]);
});

test("the address of a section leads to it, opened directly and after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await page.goto("/?view=app&noteDelay=600#/note/sec-e00005");
  for (const again of [true, false]) {
    await expect(card(page, "sec-e00005")).toHaveClass(/hitflash/);
    await settledArea(page);
    await expect(card(page, "sec-e00005")).toBeInViewport({ ratio: 1 });
    if (again) await page.reload();
  }
});

test("the note title in the list opens the note at its first hit", async ({ page }) => {
  await search(page, "pauschale");
  await page.locator(".grp-t", { hasText: "Spesenreglement" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
});

test("the window title names the view, not the search", async ({ page }) => {
  await search(page, "pauschale geheim");
  await expect(page).toHaveTitle("All notes — Results — taflux");
});

// ---- step 3: the note page -------------------------------------------------------

test("the note page is the note alone; the link back leads to the results", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await expect(page.locator(".workbody.page .detail")).toBeVisible();
  await expect(page.locator(".rlist")).toHaveCount(0);
  await expect(searchBox(page)).toHaveCount(0);
  await expect(backLink(page)).toHaveText("← Results");
  await expect(backLink(page)).toHaveAttribute("title", "Results for “pauschale” (2 matches)");
  // §7: the note's heading has the focus, and the title does not name it.
  await expect(page.locator(".notehead h1")).toBeFocused();
  await expect(page).toHaveTitle("Note — taflux");
});

test("the link back is the Back button: same step, same leave question", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await backLink(page).click();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/#\/list\/all$/);
});

test("after a relation, the link back leads to the previous note", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00002");
  await card(page, "sec-a00002").getByRole("button", { name: "Related" }).click();
  await card(page, "sec-a00002").locator(".relrow", { hasText: "Finanzamt" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-b00001$/);
  await expect(backLink(page)).toHaveText("← Previous note");
  await backLink(page).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(backLink(page)).toHaveText("← All notes");
});

// ---- before step 4: Escape, ⌘K, arrow keys ---------------------------------------

test("Escape leaves the text: the focus is out of the editor, the text stays", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(page)).not.toBeFocused();
  await expect(card(page, "sec-a00002").locator(".md-host")).toBeFocused();
  await expect(editor(page)).toContainText("Entwurf.");
  // Still unsaved, so leaving still asks.
  await page.goBack();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
});

test("⌘K in the editor of a note: to the search, open, with the text", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00002");
  await card(page, "sec-a00002").locator(".ProseMirror").click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(searchBox(page)).toBeFocused();
  await expect(searchBox(page)).toHaveValue("pauschale");
});

test("the arrow keys reach the panel's preview with an empty field", async ({ page }) => {
  // The first ↓ reaches the preview (no recent searches here). For a while
  // (idea A) four views came first; they moved to command mode («/»).
  await search(page, "");
  await searchBox(page).click();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".prev.cur")).toHaveCount(1);
  await expect(page.locator(".prev.cur.viewrow")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/note\//);
});

// ---- step 4: the match bar --------------------------------------------------------

test("the match bar: ↓ scrolls to the next hit and marks it, without taking it", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  const bar = page.getByRole("region", { name: "Matches in this note" });
  await expect(bar).toContainText("Match 1 of 2 in this note");
  // §8: ↑↓ add no history entries.
  const before = await historyLength(page);
  await bar.getByRole("button", { name: "Next match" }).click();
  await expect(bar).toContainText("Match 2 of 2");
  await expect(card(page, "sec-a00003")).toHaveClass(/hitflash/);
  await expect(card(page, "sec-a00003")).toBeInViewport();
  await expect(card(page, "sec-a00003")).not.toHaveClass(/focus/);
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  expect(await historyLength(page)).toBe(before);
});

test("a search with one hit, sent: the list shows it; the panel opens it", async ({ page }) => {
  // Enter always searches (ADR 0041); a hit opens by
  // choosing it in the search panel.
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("kilometerpauschale");
  await searchBox(page).press("Enter");
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(row(page, "Kilometerpauschale")).toBeVisible();
  await searchBox(page).click();
  await searchBox(page).fill("finanzamt");
  await page.locator("[data-hit]").first().click();
  await expect(page).toHaveURL(/#\/note\/sec-b00001$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(searchBox(page)).toHaveValue("finanzamt");
  await expect(row(page, "Finanzamt")).toBeVisible();
});

test("typing leaves the list as it was, blurred; Enter shows a spinner, then the list", async ({ page }) => {
  await page.goto("/?view=app&meaningDelay=800");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("pauschale");
  await searchBox(page).press("Enter");
  await expect(row(page, "Kilometerpauschale")).toBeVisible();
  const list = page.locator(".workbody .rlist");
  await expect(list).not.toHaveClass(/waiting/);
  await searchBox(page).fill("finanzamt");
  // Both halves: the old rows stay, and they are blurred.
  await expect(list).toHaveClass(/waiting/);
  await expect(list.locator(".rrow h4", { hasText: "Kilometerpauschale" })).toHaveCount(1);
  await searchBox(page).press("Enter");
  await expect(page.getByTestId("searching")).toBeVisible();
  await expect(page.getByTestId("searching")).toBeHidden();
  await expect(row(page, "Finanzamt")).toBeVisible();
  await expect(list).not.toHaveClass(/waiting/);
});

// ---- idea A and §10.1 --------------------------------------------------------------

test("⌘K, «/rev», Enter: from a note to «To review» without the mouse", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(searchBox(page)).toBeFocused();
  await searchBox(page).fill("");
  await page.keyboard.type("/rev");
  await expect(page.locator(".viewrow .t")).toHaveText(["To review"]);
  await expect(page.locator(".viewrow .n")).toHaveText("2");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/list\/review$/);
  await expect(searchBox(page)).toHaveValue("");
});

test("Alt+↓ moves the match bar on the page, not in the editor", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  const bar = page.getByRole("region", { name: "Matches in this note" });
  await expect(bar).toContainText("Match 1 of 2");
  // In the text: the key is the editor's.
  await take(page, "sec-a00002");
  await card(page, "sec-a00002").locator(".ProseMirror").click();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(bar).toContainText("Match 1 of 2");
  // Escape leaves the text; now the key is the page's.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(bar).toContainText("Match 2 of 2");
  await expect(card(page, "sec-a00003")).toBeInViewport();
});

test("hover, then ↓: one row is lit, not two", async ({ page }) => {
  await search(page, "");
  await searchBox(page).click();
  const rows = page.locator('[role="listbox"] [role="option"]');
  await rows.nth(1).hover();
  await page.keyboard.press("ArrowDown");
  // Counted by what is drawn: rows whose background is the highlight colour.
  const lit = await rows.evaluateAll(
    (els) => els.filter((e) => getComputedStyle(e).backgroundColor === "rgb(242, 238, 226)").length,
  );
  expect(lit).toBe(1);
});

// ---- the mouse chooses nothing for Enter (ADR 0043) -------------------------------
// Only ↑/↓ choose the row Enter runs. A real mouse move only points at a
// row and takes the keys' choice away. If the mouse chose like the keys
// (onMouseEnter), a row that appears under a resting pointer would be taken
// by Enter — «/rev» + Enter would start the review run.

const panelRows = (page: Page) => page.locator('[role="listbox"] [role="option"]');
const chosen = (page: Page) => page.locator('[role="listbox"] [role="option"][aria-selected="true"]');

test("a resting mouse chooses nothing: a row that appears under it is not Enter's", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await page.keyboard.press("ControlOrMeta+k");
  await searchBox(page).fill("");
  await page.keyboard.type("/rev");
  const action = page.locator(".cmdlist .actionrow", {
    hasText: "Start the review run",
  });
  const box = (await action.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // The pointer goes where that row will be, then the row appears anew under
  // it, in one step as after fast typing.
  await searchBox(page).fill("");
  await page.mouse.move(x, y);
  await searchBox(page).fill("/rev");
  await expect(action).toBeVisible();
  // What the browser does by itself after a change of layout, at a moment
  // that depends on timing: it reports the pointer once more, at the same
  // place, now over the new row. Sent here directly, so the test does not
  // depend on that moment. (A second page.mouse.move to the same place sends
  // nothing of the kind: 8 of 8 green with the mouse choosing.)
  await page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px!, py!)!;
      const init = { bubbles: true, clientX: px, clientY: py };
      el.dispatchEvent(new MouseEvent("mouseover", init));
      el.dispatchEvent(new MouseEvent("mousemove", init));
    },
    [x, y],
  );
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/list\/review$/);
});

test("a real mouse move takes the ↓ choice away; Enter then starts the search", async ({ page }) => {
  await search(page, "");
  await searchBox(page).click();
  await page.keyboard.press("ArrowDown");
  await expect(panelRows(page).nth(0)).toHaveAttribute("aria-selected", "true");
  await panelRows(page).nth(2).hover();
  // Both halves: the row is pointed at, and nothing is chosen.
  await expect(panelRows(page).nth(2)).toHaveClass(/\bhov\b/);
  await expect(chosen(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/list\/all$/);
  await expect(panelRows(page)).toHaveCount(0);
});

test("command mode: Enter's row is marked; after a real mouse move Enter runs nothing", async ({ page }) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await page.keyboard.press("ControlOrMeta+k");
  await searchBox(page).fill("");
  await page.keyboard.type("/rev");
  const view = page.locator(".cmdlist .viewrow", { hasText: "To review" });
  const action = page.locator(".cmdlist .actionrow", {
    hasText: "Start the review run",
  });
  // Without the mouse, the row Enter runs is marked: the first.
  await expect(view).toHaveClass(/\bcur\b/);
  await action.hover();
  await expect(chosen(page)).toHaveCount(0);
  // ⌘K on a note page goes back to the results (the note page has no
  // search field): the page before Enter is the list, not the note.
  const before = page.url();
  await page.keyboard.press("Enter");
  // Nothing ran: the panel and the text are still there, the page the same.
  // (If the mouse chose, Enter would start the review run here.)
  await expect(view).toBeVisible();
  await expect(searchBox(page)).toHaveValue("/rev");
  await expect(page).toHaveURL(before);
  // The keys go on from the row under the mouse: ↑ is the row above it.
  await page.keyboard.press("ArrowUp");
  await expect(view).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/list\/review$/);
});

// ---- step 5: the review run ---------------------------------------------------------

test("review run: → moves on without confirming; confirming the last ends at the list", async ({ page }) => {
  await openApp(page);
  await page
    .getByRole("button", { name: /^To review/ })
    .first()
    .click();
  await searchBox(page).press("Enter");
  await row(page, "Fristen").click();
  const bar = page.getByRole("region", { name: "Review run" });
  await expect(bar).toContainText("Review 1 of 2");
  await bar.getByRole("button", { name: "Next entry, without confirming" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(bar).toContainText("Review 2 of 2");
  await page.getByRole("button", { name: "Confirm and continue" }).click();
  await expect(page).toHaveURL(/#\/list\/review$/);
  await expect(page.getByTestId("run-end")).toHaveText("1 reviewed, 1 skipped");
});

test("review run: the pen of another entry puts the cursor into its text, not on its heading", async ({ page }) => {
  // In a run, taking another section with its pen makes it the run's entry
  // too. The entry's heading takes the focus at each step (NotePanel,
  // `revealBlock`); the pen asks for the cursor in the text. The pen wins:
  // the person wants to write. Both halves: the cursor is in the text, and
  // it stays there once the page has settled (the reveal comes in a timer).
  await page.goto("/?view=app&wait=many");
  await page
    .getByRole("button", { name: /^To review/ })
    .first()
    .click();
  await searchBox(page).press("Enter");
  await row(page, "Pflichten").click();
  const run = page.getByRole("region", { name: "Review run" });
  await expect(run).toContainText(/Review \d+ of \d+/);
  for (const id of ["sec-e00002", "sec-e00001", "sec-e00003"]) {
    await card(page, id).getByRole("button", { name: "Take this section into work" }).click();
    await expect(page).toHaveURL(new RegExp(`#/note/${id}$`));
    const text = card(page, id).locator(".ProseMirror");
    await expect(text).toBeFocused();
    await settledArea(page);
    await expect(text).toBeFocused();
    await expect(card(page, id).locator(".shead h2")).not.toBeFocused();
  }
});

test("the search field does not move while one types", async ({ page }) => {
  // Measured on the visible frame: the input inside it narrows by the «×»
  // that appears with text, which is not a jump.
  await search(page, "");
  const frame = page.locator(".sbox").first();
  const before = await frame.boundingBox();
  await searchBox(page).fill("pauschale");
  // The panel shows the hits as one types; the list waits for Enter.
  await expect(page.locator("[data-hit]")).toHaveCount(2);
  const after = await frame.boundingBox();
  expect(after!.x).toBe(before!.x);
  expect(after!.width).toBe(before!.width);
});

// ---- step 6: the table of contents ------------------------------------------------

test("contents: Alt+I opens it, unsaved text is marked •, a click scrolls and closes", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  // In the text Alt+I is the editor's; Escape leaves the text first.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+KeyI");
  const toc = page.getByRole("group", { name: "Outline of this note" });
  await expect(toc).toBeVisible();
  const rowOf = (title: string) => toc.locator(".tocrow", { hasText: title });
  await expect(rowOf("Kilometerpauschale").locator(".dot")).toHaveText(/•/);
  await expect(rowOf("Bahnfahrten").locator(".dot")).toHaveCount(0);
  await rowOf("Bahnfahrten").click();
  await expect(toc).toHaveCount(0);
  await expect(card(page, "sec-a00003")).toBeInViewport();
  await expect(card(page, "sec-a00003")).not.toHaveClass(/focus/);
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  // The text is still there, unsaved.
  await expect(editor(page)).toContainText("Entwurf.");
});

// The button sits at the right end of the head's row, where the run's
// buttons are: beside the path the user did not find it on a small screen.
test("outline: the button sits at the right end of the head, and covers nothing", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await settledArea(page);
  const button = page.locator(".notehead .nb-toc").getByRole("button", { name: /^Outline/ });
  await expect(button).toBeVisible();
  await expect(page.locator(".note-file").getByRole("button", { name: /^Outline/ })).toHaveCount(0);
  const own = await button.boundingBox();
  const move = await page.locator(".note-file").getByRole("button", { name: /^Move/ }).boundingBox();
  // In the row above the title and its buttons.
  expect(own!.y + own!.height).toBeLessThanOrEqual(move!.y);
  // The review reminder bottom right and the button do not overlap.
  const reminder = await page.locator(".recall").boundingBox();
  if (reminder && own) {
    const apart =
      own.x + own.width <= reminder.x ||
      reminder.x + reminder.width <= own.x ||
      own.y + own.height <= reminder.y ||
      reminder.y + reminder.height <= own.y;
    expect(apart).toBe(true);
  }
});

// ---- step 7: clean-up ---------------------------------------------------------------

test("on a narrow screen the results list fills the page", async ({ page }) => {
  // A rule from the old layout (list above the note on small screens) capped
  // the list at 40% of the height; with the results page alone it left most
  // of a phone screen empty.
  await page.setViewportSize({ width: 390, height: 800 });
  await search(page, "");
  const list = await page.locator(".workbody .rlist").boundingBox();
  const body = await page.locator(".workbody").boundingBox();
  expect(list!.height).toBeGreaterThan(body!.height * 0.9);
});

test("contents: Escape closes it, nothing taken into work (§8)", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await page
    .locator(".notehead .nb-toc")
    .getByRole("button", { name: /^Outline/ })
    .click();
  const toc = page.getByRole("group", { name: "Outline of this note" });
  await expect(toc).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toc).toHaveCount(0);
  // Still for reading.
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
});

test("⌘K with unsaved text: the leave question first, the text stays on «Keep editing»", async ({ page }) => {
  // An App way out that is not the history (`guard` around the ⌘K step).
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(editor(page)).toContainText("Entwurf.");
});

// ---- variant E: one line stays, the app bar glides ----------------

const LONG = "#/note/sec-e00001";
/** Waits until the note's scrolling area has stopped moving. */
async function settledArea(page: Page): Promise<void> {
  const area = page.locator(".workbody.page .detail");
  await area.waitFor();
  let last = -1;
  for (let i = 0; i < 30; i++) {
    const now = await area.evaluate((el) => el.scrollTop);
    if (now === last) return;
    last = now;
    await page.waitForTimeout(100);
  }
}
const scroller = (page: Page) => page.locator(".workbody.page .detail");
async function shown(page: Page): Promise<{ bar: number; top: number }> {
  return page.evaluate(() => {
    const sc = document.querySelector(".workbody.page .detail")!;
    // The head of a note page; since B2 one row without an app
    // bar above it.
    const bar = document.querySelector(".notehead")!.getBoundingClientRect();
    const top = sc.getBoundingClientRect().top;
    return {
      bar: Math.max(0, Math.round(bar.bottom - top)),
      top: Math.round(sc.scrollTop),
    };
  });
}

// The app bar does not scroll away, so the gap under the head does not
// depend on how one got there. Asserted the other way round.
// B2: no app bar above a note; its buttons stand at the end
// of the head's one row, and the head stays.
test("E: on a note page the head stays while scrolling: two rows, the app's buttons at the end of the first", async ({
  page,
}) => {
  await page.goto(`/?view=app${LONG}`);
  await expect(page.locator(".notehead h1")).toBeAttached();
  await expect(page.locator(".notehead .qbar")).toHaveCount(0);
  await expect(page.locator(".notehead .nb-act").getByRole("button", { name: "Settings" })).toBeVisible();
  const before = await shown(page);
  expect(before.bar).toBeGreaterThan(40);
  await scroller(page).hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(async () => (await shown(page)).top).toBeGreaterThan(300);
  expect((await shown(page)).bar).toBe(before.bar);
  // The head's height reaches CSS: a jump lands just below it.
  const headH = await scroller(page).evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--head-h")));
  const head = await page.locator(".notehead").boundingBox();
  expect(Math.abs(headH - head!.height)).toBeLessThan(2);
});

// Two rows above one line: the ways on, then what one reads.
test("E: below the link back stands the title, large, then its two buttons, the path and the readers", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("pauschale");
  await searchBox(page).press("Enter");
  await row(page, "Kilometerpauschale").click();
  const head = page.locator(".notehead");
  await expect(head.locator("h1")).toHaveCount(1);
  const title = head.locator("h1.nf-title");
  await expect(title).toHaveText("Spesenreglement");
  const box = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!;
  const back = await box(backLink(page));
  const h1 = await box(title);
  expect(h1.y).toBeGreaterThanOrEqual(back.y + back.height);
  expect(Math.abs(h1.x - back.x)).toBeLessThan(3);
  // From left to right, in one row.
  const parts = [
    title,
    head.getByRole("button", { name: "File settings…" }),
    head.getByRole("button", { name: "Move…" }),
    head.locator(".npath"),
    head.getByRole("button", { name: /^Read:/ }),
  ];
  const boxes = [];
  for (const p of parts) boxes.push(await box(p));
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x + boxes[i - 1]!.width);
    expect(boxes[i]!.y).toBeLessThan(h1.y + h1.height);
  }
  // One line only, below both rows.
  const lines = await head.evaluate((el) =>
    [...el.querySelectorAll("*")]
      .filter((x) => x.clientWidth > 600 && parseFloat(getComputedStyle(x).borderBottomWidth) > 0)
      .map((x) => x.getBoundingClientRect().bottom),
  );
  expect(lines).toHaveLength(1);
  expect(lines[0]).toBeGreaterThan(h1.y + h1.height);
  // Larger than every section heading.
  const size = (l: ReturnType<Page["locator"]>) => l.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(await size(title)).toBeGreaterThanOrEqual(await size(page.locator(".nsec h2").first()));
});

test("E: no explorer button above a note, from the results or by its address; its key and the path open it", async ({
  page,
}) => {
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  await expect(page.locator(".notehead h1")).toBeVisible();
  await expect(page.locator(".explorer-btn")).toHaveCount(0);
  await page.goto(`/?view=app&bundles=1${LONG}`);
  await expect(page.locator(".notehead h1")).toBeVisible();
  await expect(page.locator(".explorer-btn")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+e");
  await expect(page.getByTestId("explorer")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(".notehead .npath button").first().click();
  await expect(page.getByTestId("explorer")).toBeVisible();
});

test("E: a long title wraps on a narrow screen, whole; opened from the start, no way back but the brand", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/?view=app${LONG}`);
  const title = page.locator(".notehead h1.nf-title");
  await expect(title).toHaveText(
    "Zusammenfassung der steuerlichen Pflichten gegenüber dem Finanzamt für Kapitalgesellschaften",
  );
  const box = await title.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  // Opened from the start: no «← Start», the brand leads home.
  await expect(page.locator(".notebar .backlink")).toHaveCount(0);
  await expect(page.locator(".notehead .nb-home .brand")).toBeVisible();
});

test("E: the way back is a sign on a narrow screen, its full name for screen readers", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  const back = backLink(page);
  await expect(back).toHaveAccessibleName(/All notes/);
  const box = await back.boundingBox();
  expect(box!.width).toBeLessThan(44);
});

test("E: the results page keeps its app bar above, outside any note", async ({ page }) => {
  await search(page, "");
  await expect(page.locator(".app > .qbar")).toHaveCount(1);
  await expect(page.locator(".notehead")).toHaveCount(0);
});

// The app bar stays; one rule covers every jump.
test("E: a jump leaves the app bar where it is", async ({ page }) => {
  await page.goto(`/?view=app${LONG}`);
  await settledArea(page);
  const before = (await shown(page)).bar;
  await page.getByRole("button", { name: /^Outline/ }).click();
  await page.getByRole("group", { name: "Outline of this note" }).locator(".tocrow", { hasText: "Pflicht 6" }).click();
  await settledArea(page);
  expect((await shown(page)).top).toBeGreaterThan(200);
  expect((await shown(page)).bar).toBe(before);
  await expect(card(page, "sec-e00007")).toBeInViewport();
});

test("E: the navigation buttons stay at the same height, jump after jump", async ({ page }) => {
  // Match bar: open a note with two hits, then ↓ ↑ ↓.
  await search(page, "pauschale");
  await row(page, "Kilometerpauschale").click();
  const bar = page.getByRole("region", { name: "Matches in this note" });
  await expect(bar).toContainText("Match 1 of 2");
  await settledArea(page);
  const next = bar.getByRole("button", { name: "Next match" });
  const prev = bar.getByRole("button", { name: "Previous match" });
  const at = async (): Promise<number> => Math.round((await next.boundingBox())!.y);
  const first = await at();
  for (const button of [next, prev, next]) {
    await button.click();
    await settledArea(page);
    expect(await at()).toBe(first);
    // The app bar stays (it was away after a jump before).
    expect((await shown(page)).bar).toBeGreaterThan(40);
  }
});

test("E: in a review run ‹ › keep the buttons at the same height", async ({ page }) => {
  await openApp(page);
  await page
    .getByRole("button", { name: /^To review/ })
    .first()
    .click();
  await searchBox(page).press("Enter");
  await row(page, "Fristen").click();
  const run = page.getByRole("region", { name: "Review run" });
  await expect(run).toContainText("Review 1 of 2");
  await settledArea(page);
  const nextBtn = run.getByRole("button", {
    name: "Next entry, without confirming",
  });
  const first = Math.round((await nextBtn.boundingBox())!.y);
  await nextBtn.click();
  await expect(run).toContainText("Review 2 of 2");
  await settledArea(page);
  const prevBtn = run.getByRole("button", {
    name: "Previous entry, without confirming",
  });
  expect(Math.round((await prevBtn.boundingBox())!.y)).toBe(first);
  expect((await shown(page)).bar).toBeGreaterThan(40);
});

// ---- reading, levels, outline ------------------------------------

test("reading: a note opens with nothing in work; the pen takes a section, «Close» gives it back", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await expect(card(page, "sec-a00002")).toBeVisible();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
  await expect(page.locator(".ProseMirror")).toHaveCount(0);

  await take(page, "sec-a00004");
  const c = card(page, "sec-a00004");
  // Where it sits, above its heading: note › parent ›
  // Shown without its name; a screen reader reads the name first.
  await expect(c.locator(".crumbs .crumbs-path")).toHaveText("Spesenreglement › Bahnfahrten ›");
  await expect(c.locator(".crumbs .sr-only")).toHaveText("Place in the note");
  await c.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
  // Taking a section adds no step for Back, and nor does giving it back.
  await page.goBack();
  await expect(page).toHaveURL(/#\/list\/all$/);
});

test("reading: Escape leaves the text first, a second Escape gives the section back", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00003");
  await card(page, "sec-a00003").locator(".ProseMirror").click();
  await page.keyboard.press("Escape");
  await expect(card(page, "sec-a00003")).toHaveClass(/focus/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
});

// «Close» beside Save is there only without unsaved text; with it, the way
// out there is «Cancel and close». The quiet × top right asks.
test("reading: with unsaved text, the × asks first", async ({ page }) => {
  await search(page, "");
  await dirtyIn(page, "Kilometerpauschale", "sec-a00002");
  const c = card(page, "sec-a00002");
  await expect(c.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  await c.getByRole("button", { name: "Stop editing" }).click();
  await expect(leaveQuestion(page, "Kilometerpauschale")).toBeVisible();
  await leaveQuestion(page, "Kilometerpauschale").getByRole("button", { name: "Keep editing" }).click();
  await expect(card(page, "sec-a00002")).toHaveClass(/focus/);
  await expect(editor(page)).toContainText("Entwurf.");
});

// A run opens its entry for reading, as the one open review block, with
// the focus on its heading; «Edit» leads to work, and from there «Close»
// back, as anywhere.
test("review: the entry opens for reading, as the one open review block; «Edit» takes it into work", async ({
  page,
}) => {
  await openApp(page);
  await page
    .getByRole("button", { name: /^To review/ })
    .first()
    .click();
  await searchBox(page).press("Enter");
  await row(page, "Fristen").click();
  const c = card(page, "sec-b00002");
  await expect(c).toHaveClass(/rblock/);
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
  await expect(page.locator(".nsec.rblock")).toHaveCount(1);
  await expect(c.locator("h2")).toBeFocused();
  await expect(c.getByRole("button", { name: "Confirm and continue" })).toBeVisible();
  await c.getByRole("button", { name: "Edit" }).click();
  await expect(c).toHaveClass(/focus/);
  await c.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
});

// A section one level down is not indented and has no guide line; the
// heading sizes say the level. Asserted the other way round so an indent
// does not come back unnoticed.
test("levels: a section one level down is not indented and has no guide line", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  const upper = await card(page, "sec-a00003").boundingBox();
  const lower = await card(page, "sec-a00004").boundingBox();
  expect(Math.abs(lower!.x - upper!.x)).toBeLessThan(1);
  const line = await card(page, "sec-a00004")
    .locator("xpath=..")
    .evaluate((el) => getComputedStyle(el).borderLeftWidth);
  expect(parseFloat(line)).toBe(0);
  // The level still shows in the heading's size: h3 smaller than h2.
  const size = (id: string) =>
    card(page, id)
      .locator(".shead h2")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(await size("sec-a00004")).toBeLessThan(await size("sec-a00003"));
});

test("outline: on a wide screen it is a column beside the note; a click scrolls there", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto(`/?view=app${LONG}`);
  const side = page.getByRole("navigation", { name: "Outline of this note" });
  await expect(side).toBeVisible();
  // The button is not needed beside it.
  await expect(page.locator(".tocbtn")).toHaveCount(0);
  const column = await side.boundingBox();
  const text = await card(page, "sec-e00001").boundingBox();
  expect(column!.x + column!.width).toBeLessThanOrEqual(text!.x);
  // It starts level with the note's first line (it began lower
  // before, at a fixed distance from the top). The head spans both columns
  // and starts at the outline's edge.
  const label = await side.locator(".psec").boundingBox();
  const first = await page.locator(".dwrap > :not(.toc-side)").first().boundingBox();
  expect(Math.abs(label!.y - first!.y)).toBeLessThan(4);
  const file = await page.locator(".notehead h1").boundingBox();
  expect(Math.abs(file!.x - label!.x)).toBeLessThan(14);
  await side.locator(".tocrow", { hasText: "Pflicht 6" }).click();
  await expect(card(page, "sec-e00007")).toBeInViewport();
  // It stays in view while the note scrolls.
  await expect(side).toBeInViewport();
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
});

test("outline: below 1400 px there is no column, only the button, at the head's right end", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/?view=app${LONG}`);
  // At the right end of the head's row, as tall as the run's buttons.
  const button = page.locator(".notehead .nb-toc .tocbtn");
  await expect(button).toBeVisible();
  // Right before the app's buttons (B2: they joined the row's
  // end; before, the outline button was the last in the row).
  const box = await button.boundingBox();
  const act = await page.locator(".notehead .nb-act").boundingBox();
  expect(act!.x).toBeGreaterThanOrEqual(box!.x + box!.width);
  expect(act!.x - (box!.x + box!.width)).toBeLessThan(60);
  expect(box!.height).toBeGreaterThanOrEqual(34);
  await expect(page.locator(".toc-side")).toHaveCount(0);
});

test("outline: opened far down with Alt+I, the note stays where it was", async ({ page }) => {
  // The button sits beside the path and scrolls away; the box must not pull
  // the note back to the top when the focus goes in.
  await page.goto(`/?view=app${LONG}`);
  await settledArea(page);
  await scroller(page).hover();
  await page.mouse.wheel(0, 3000);
  await settledArea(page);
  const before = (await shown(page)).top;
  expect(before).toBeGreaterThan(300);
  await page.keyboard.press("Alt+KeyI");
  const box = page.getByRole("group", { name: "Outline of this note" });
  await expect(box).toBeInViewport();
  await settledArea(page);
  expect((await shown(page)).top).toBe(before);
});

// One step: the waiting section is an open review block, «Confirm» in it.
test("reading: one click on «Confirm» in the review block confirms, without taking the section into work", async ({
  page,
}) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  // «Kilometerpauschale» waits for review in the harness.
  const c = card(page, "sec-a00002");
  await expect(c.getByRole("button", { name: "Review" })).toHaveCount(0);
  await c.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(c.locator(".rdone")).toHaveText("confirmed ✓");
  await expect(c).not.toHaveClass(/rblock/);
  await expect(page.locator(".nsec.focus")).toHaveCount(0);
  const confirms = await page.evaluate(() => window.__calls.filter((x) => x.name === "confirm_section"));
  expect(confirms).toEqual([
    {
      name: "confirm_section",
      args: {
        file: "bundles/acme/finanzen/spesen.md",
        section_id: "sec-a00002",
        seen_classification: "internal",
      },
    },
  ]);
});

test("the pen's tooltip comes after half a second", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  // Hover once the page rests (see above: the open review block makes the
  // scroll on opening longer; the pen moved away under the pointer).
  await settledArea(page);
  const pen = card(page, "sec-a00003").getByRole("button", {
    name: "Take this section into work",
  });
  await pen.hover();
  await page.waitForTimeout(250);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(page.locator(".tip")).toHaveText("Take this section into work", {
    timeout: 900,
  });
});

test("every tooltip comes after half a second, also those set as `title`", async ({ page }) => {
  await search(page, "");
  await row(page, "Kilometerpauschale").click();
  await take(page, "sec-a00002");
  const bold = card(page, "sec-a00002").getByRole("button", { name: /^Bold/ });
  // Taking the section scrolls it into place; a scroll hides any tooltip.
  await settledArea(page);
  await bold.hover();
  // Taken over at once: the browser has no title left to show late.
  await expect(bold).not.toHaveAttribute("title");
  await expect(page.locator(".tip")).toHaveText(/^Bold/, { timeout: 900 });
});

test("a link to a section in a text being read shows that section", async ({ page }) => {
  await page.goto(`/?view=app#/note/sec-b00001`);
  // «Finanzamt» links to «Kilometerpauschale» as «Kilometergeld» (harness).
  await page.locator(".resting-text a.seclink", { hasText: "Kilometergeld" }).click();
  await expect(page).toHaveURL(/#\/note\/sec-a00002$/);
  await expect(page.locator(".notehead h1")).toHaveText("Spesenreglement");
});

// The test in sections.e2e.ts sees the note panel alone; the app brings a
// chosen section into view, and moved the clicked line away.
test("«Edit» at a click in the text: the clicked line stays where it was, the section is marked", async ({ page }) => {
  await page.goto(`/?view=app${LONG}`);
  const section = card(page, "sec-e00005");
  await section.waitFor();
  await settledArea(page);
  // Low in the window: centring the section would move it far up.
  await section.evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
  await settledArea(page);
  const text = (await section.locator(".resting-text p").boundingBox())!;
  const y = text.y + text.height / 2;
  await page.mouse.click(text.x + 150, y);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(section.locator(".ProseMirror")).toBeFocused();
  await expect(section).toHaveClass(/hitflash/);
  await settledArea(page);
  const caret = await page.evaluate(() => {
    const at = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
    return at.top + at.height / 2;
  });
  expect(Math.abs(caret - y)).toBeLessThan(16);
});
