import { test, expect, type Page } from "@playwright/test";

/**
 * Reading is where a note rests (decided 2026-11-13): editing only on a
 * button, and every way out of it — «Save», «Save and confirm», «Discard
 * changes», opening the details of another section — leads back to reading,
 * with the details closed again. Also from that day: the mark after a jump
 * (a stripe that lights up, no focus ring), the file line staying in view
 * with the title small after the path, and the boxes of the note page as
 * modal windows.
 *
 * Harness: `?view=app` (packages/editor/e2e/harness).
 */

const searchBox = (page: Page) => page.locator('.sbox input[role="combobox"]');
const row = (page: Page, title: string) =>
  page.locator(".rlist .rrow", {
    has: page.getByRole("heading", { name: title, exact: true }),
  });
const card = (page: Page, id: string) => page.locator(`#sec-card-${id}`);
const inWork = (page: Page) => page.locator(".nsec.focus");

async function search(page: Page, q: string): Promise<void> {
  await page.goto("/?view=app");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill(q);
  await searchBox(page).press("Enter");
}

/** «Bahnfahrten»: a section that does not wait, so «Details» is closed. */
async function openBahn(page: Page): Promise<void> {
  await search(page, "");
  await row(page, "Bahnfahrten").click();
  await expect(page).toHaveURL(/#\/note\/sec-a00003$/);
}

/** Opens the details of a section, then «Edit» there, and types. */
async function editViaDetails(page: Page, id: string): Promise<void> {
  const c = card(page, id);
  await c.getByRole("button", { name: /^Details/ }).click();
  await expect(c.locator(".rdetails")).toBeVisible();
  await c.getByRole("button", { name: "Take this section into work" }).click();
  await expect(c).toHaveClass(/focus/);
  await c.locator(".ProseMirror").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Neu.");
  await expect(
    c.getByRole("button", { name: "Cancel and close" }),
  ).toBeVisible();
}

test("«Save» stores the text and goes back to reading, details closed", async ({
  page,
}) => {
  await openBahn(page);
  await editViaDetails(page, "sec-a00003");
  await card(page, "sec-a00003")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(inWork(page)).toHaveCount(0);
  const c = card(page, "sec-a00003");
  await expect(c).toContainText("Neu.");
  await expect(c.locator(".rdetails")).toHaveCount(0);
  await expect(c.getByRole("button", { name: /^Details/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  const writes = await page.evaluate(
    () => window.__calls.filter((x) => x.name === "write_section").length,
  );
  expect(writes).toBe(1);
});

// «Discard changes» until 2026-11-14; now «Cancel and close», beside Save.
test("«Cancel and close» goes back to reading, without the text and without a question", async ({
  page,
}) => {
  await openBahn(page);
  await editViaDetails(page, "sec-a00003");
  await card(page, "sec-a00003")
    .getByRole("button", { name: "Cancel and close" })
    .click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(inWork(page)).toHaveCount(0);
  await expect(card(page, "sec-a00003")).not.toContainText("Neu.");
  await expect(card(page, "sec-a00003").locator(".rdetails")).toHaveCount(0);
  await expect(page.getByText("Changes discarded")).toBeVisible();
});

test("«Details» of another section ends the work here; unsaved text is asked about first", async ({
  page,
}) => {
  await openBahn(page);
  await editViaDetails(page, "sec-a00003");
  // Unsaved: the leave question comes first; «Keep editing» changes nothing.
  await card(page, "sec-a00004")
    .getByRole("button", { name: /^Details/ })
    .click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(card(page, "sec-a00003")).toHaveClass(/focus/);
  await expect(card(page, "sec-a00004").locator(".rdetails")).toHaveCount(0);
  // Saved: the details open, and the section in work goes back to reading.
  await card(page, "sec-a00003")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(inWork(page)).toHaveCount(0);
  await card(page, "sec-a00003")
    .getByRole("button", { name: "Take this section into work" })
    .click();
  await expect(card(page, "sec-a00003")).toHaveClass(/focus/);
  await card(page, "sec-a00004")
    .getByRole("button", { name: /^Details/ })
    .click();
  await expect(inWork(page)).toHaveCount(0);
  await expect(card(page, "sec-a00004").locator(".rdetails")).toBeVisible();
});

test("a hit opened from the results is marked by a stripe that fades; its heading shows no focus ring", async ({
  page,
}) => {
  await search(page, "");
  await row(page, "Bahnfahrten").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/note\/sec-a00003$/);
  const c = card(page, "sec-a00003");
  await expect(c).toHaveClass(/hitflash/);
  const stripe = await c.evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return { content: s.content, width: s.width, color: s.backgroundColor };
  });
  expect(stripe.content).not.toBe("none");
  expect(parseFloat(stripe.width)).toBeGreaterThan(0);
  // The accent, not red (red marks a contradiction).
  const accent = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--accent)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(stripe.color).toBe(accent);
  // Gone after the animation.
  await expect(c).not.toHaveClass(/hitflash/, { timeout: 3000 });
  // The page's heading has the focus (§7), without a ring.
  const h1 = page.locator(".notehead h1");
  await expect(h1).toBeFocused();
  expect(await h1.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe(
    "none",
  );
});

test("the file line stays in view while scrolling; the outline opens from there", async ({
  page,
}) => {
  await page.goto("/?view=app#/note/sec-e00001");
  const line = page.locator(".notehead .note-file");
  await expect(line).toBeVisible();
  await page.locator(".workbody.page .detail").hover();
  await page.mouse.wheel(0, 2500);
  await page.waitForTimeout(400);
  await expect(line).toBeInViewport();
  await page.getByRole("button", { name: /^Outline/ }).click();
  await expect(
    page.getByRole("group", { name: "Outline of this note" }),
  ).toBeVisible();
});

test("the boxes of the note page are modal windows: heading, new section, defaults", async ({
  page,
}) => {
  await openBahn(page);
  const c = card(page, "sec-a00003");
  await c.getByRole("button", { name: "Take this section into work" }).click();
  await expect(c).toHaveClass(/focus/);

  await c.getByRole("button", { name: "Edit heading" }).click();
  const heading = page.getByRole("dialog", { name: "Edit heading" });
  await expect(heading).toBeVisible();
  await expect(heading.getByLabel("Title")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(heading).toHaveCount(0);

  await c.getByRole("button", { name: "+ Section after" }).click();
  const created = page.getByRole("dialog", { name: "New section" });
  await expect(created).toBeVisible();
  // It says where the section lands, since the page is behind it.
  await expect(created.getByText(/After “Bahnfahrten”/)).toBeVisible();
  await created.getByRole("button", { name: "Cancel" }).click();
  await expect(created).toHaveCount(0);

  await page.getByRole("button", { name: "File settings…" }).click();
  const defaults = page.getByRole("dialog", {
    name: "This file: title and defaults",
  });
  await expect(defaults).toBeVisible();
  // Not closed by a click beside it: a half-typed form would be lost.
  await page.mouse.click(5, 5);
  await expect(defaults).toBeVisible();
  await defaults.getByRole("button", { name: "Cancel" }).click();
  await expect(defaults).toHaveCount(0);
});

test("the results page: brand, view and search in one row; the page as light as the start page", async ({
  page,
}) => {
  await search(page, "");
  const bar = page.locator(".app > .qbar");
  const brand = await bar.locator(".brand").boundingBox();
  const view = await bar.locator(".viewbtn").boundingBox();
  const field = await searchBox(page).boundingBox();
  // One row (2026-11-13; view and search had a row of their own below).
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  expect(Math.abs(mid(brand!) - mid(view!))).toBeLessThan(6);
  expect(Math.abs(mid(view!) - mid(field!))).toBeLessThan(6);
  const colours = await page.evaluate(() => {
    const bg = (sel: string) =>
      getComputedStyle(document.querySelector(sel)!).backgroundColor;
    const probe = document.createElement("div");
    probe.style.color = "var(--raised)";
    document.body.append(probe);
    const raised = getComputedStyle(probe).color;
    probe.remove();
    return { body: bg(".workbody.results"), raised };
  });
  expect(colours.body).toBe(colours.raised);
});

test("the note's end: one line, not a dashed and a solid one; the head's buttons not in monospace", async ({
  page,
}) => {
  await openBahn(page);
  const last = page.locator(".sec-wrap").last().locator(".nsec");
  expect(
    await last.evaluate((el) => getComputedStyle(el).borderBottomStyle),
  ).toBe("none");
  await expect(page.locator(".dwrap hr.hairline")).toHaveCount(1);
  const font = await page
    .getByRole("button", { name: "File settings…" })
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).not.toMatch(/mono/i);
});
