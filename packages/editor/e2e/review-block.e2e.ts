import { test, expect, type Page } from "@playwright/test";

/**
 * Reviewing while reading (decided 2026-11-09, docs/uebergabe/2026-11-09.md#tfx-5efa8fa,
 * built 2026-11-11): what jsdom cannot show — where things are on screen
 * after a confirmation, and that a block opening above does not move the
 * text one reads.
 *
 * Harness: `?view=app&wait=many` lets every section of the long note
 * («Zusammenfassung der steuerlichen Pflichten …», eight sections of three
 * lines each) wait for review; `&contra=1` stores a contradiction between
 * «Bahnfahrten» and «Kilometerpauschale».
 */

const searchBox = (page: Page) => page.locator('.sbox input[role="combobox"]');
const card = (page: Page, id: string) => page.locator(`#sec-card-${id}`);
const P = (n: number) => `sec-e0000${n}`;
const confirms = (page: Page) =>
  page.evaluate(
    () => window.__calls.filter((c) => c.name === "confirm_section").length,
  );

async function openNote(page: Page, q: string, extra = ""): Promise<void> {
  await page.goto(`/?view=app&wait=many${extra}`);
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill(q);
  await searchBox(page).press("Enter");
  // Enter only searches (ADR 0041): the one hit is opened from the list.
  await expect(page.locator(".workbody .rlist .rrow")).toHaveCount(1);
  await page.locator(".workbody .rlist .rrow").click();
  await expect(page).toHaveURL(/#\/note\//);
}

/** Waits until the note's scrolling area rests. */
async function settled(page: Page): Promise<void> {
  const area = page.locator(".workbody.page .detail");
  let last = -1;
  for (let i = 0; i < 30; i++) {
    const now = await area.evaluate((el) => el.scrollTop);
    if (now === last) return;
    last = now;
    await page.waitForTimeout(100);
  }
}

/** The card's box against the part of the page not under the sticky head. */
async function placeOf(
  page: Page,
  id: string,
): Promise<{
  top: number;
  bottom: number;
  areaTop: number;
  areaBottom: number;
}> {
  return page.evaluate((id) => {
    const el = document
      .getElementById(`sec-card-${id}`)!
      .getBoundingClientRect();
    const sc = document
      .querySelector(".workbody.page .detail")!
      .getBoundingClientRect();
    // The whole sticky group: since 2026-11-13 the file line stays in it
    // too (was `.notebar`, the one line alone).
    const head = document.querySelector(".notehead")!.getBoundingClientRect();
    return {
      top: el.top,
      bottom: el.bottom,
      areaTop: Math.max(sc.top, head.bottom),
      areaBottom: Math.min(sc.bottom, window.innerHeight),
    };
  }, id);
}

test("five waiting sections stand open; one click confirms; the next one after it opens", async ({
  page,
}) => {
  await openNote(page, "Pflichten");
  await expect(page.locator(".nsec.rblock")).toHaveCount(5);
  await expect(card(page, P(6))).not.toHaveClass(/rblock/);
  await card(page, P(1))
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(card(page, P(1)).locator(".rdone")).toHaveText("confirmed ✓");
  await expect(card(page, P(6))).toHaveClass(/rblock/);
  await expect(page.locator(".nsec.rblock")).toHaveCount(5);
  expect(await confirms(page)).toBe(1);
});

test("after confirming, the focus is on the next block's heading, and the whole block is in view", async ({
  page,
}) => {
  await openNote(page, "Pflichten");
  await settled(page);
  await card(page, P(3))
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(card(page, P(4)).locator("h2")).toBeFocused();
  await settled(page);
  const at = await placeOf(page, P(4));
  // Heading, metadata, text and buttons: all of it on screen.
  expect(at.top).toBeGreaterThanOrEqual(at.areaTop - 1);
  expect(at.bottom).toBeLessThanOrEqual(at.areaBottom + 1);
  await expect(
    card(page, P(4)).getByRole("button", { name: "Confirm", exact: true }),
  ).toBeInViewport();
});

test("a block taller than the window: its heading stands at the top, below the line that stays", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 320 });
  await openNote(page, "Pflichten");
  await settled(page);
  const before = await placeOf(page, P(2));
  // The test means something only if the block does not fit.
  expect(before.bottom - before.top).toBeGreaterThan(
    before.areaBottom - before.areaTop,
  );
  await card(page, P(1))
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(card(page, P(2)).locator("h2")).toBeFocused();
  await settled(page);
  const h = await card(page, P(2)).locator("h2").boundingBox();
  const at = await placeOf(page, P(2));
  expect(h!.y).toBeGreaterThanOrEqual(at.areaTop - 1);
  // Near the top: within the room kept for the sticky group.
  expect(h!.y).toBeLessThan(at.areaTop + 140);
});

test("keyboard: Enter on «Confirm» confirms one section; a second Enter confirms nothing more", async ({
  page,
}) => {
  await openNote(page, "Pflichten");
  const button = card(page, P(1)).getByRole("button", {
    name: "Confirm",
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(card(page, P(2)).locator("h2")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  expect(await confirms(page)).toBe(1);
});

test("a block opening above the view does not move the text one reads", async ({
  page,
}) => {
  await openNote(page, "Pflichten");
  await settled(page);
  // «Pflicht 1» closed by the person, then read further down: «Pflicht 4»
  // at the top of the view, «Pflicht 1» above it.
  await card(page, P(2)).locator(".dtoggle").click();
  await expect(card(page, P(2))).not.toHaveClass(/rblock/);
  await card(page, P(5)).evaluate((el) =>
    el.scrollIntoView({ block: "start" }),
  );
  await settled(page);
  await expect(card(page, P(2))).not.toBeInViewport();
  const before = await card(page, P(5)).boundingBox();
  // «Pflicht 1», above the view, opens again (as the window opens a block).
  // A click by script: a real click would first scroll it into view.
  await card(page, P(2))
    .locator(".dtoggle")
    .evaluate((el) => (el as HTMLElement).click());
  await expect(card(page, P(2))).toHaveClass(/rblock/);
  await page.waitForTimeout(200);
  const after = await card(page, P(5)).boundingBox();
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(2);
});

test("an open contradiction: red «!» in the line and in the outline, «Resolve…» for «Confirm», which leads to the resolve form", async ({
  page,
}) => {
  await openNote(page, "Kilometerpauschale", "&contra=1");
  const c = card(page, "sec-a00002");
  await expect(c.locator(".dev .contra svg")).toBeVisible();
  await expect(
    c.getByRole("button", { name: "Confirm", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /^Outline/ }).click();
  await expect(
    page
      .locator(".tocrow", { hasText: "Kilometerpauschale" })
      .locator(".mark.contra svg"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await c.getByRole("button", { name: /Resolve…/ }).click();
  // Until 2026-11-13 «Resolve…» took the section into work and opened the
  // form in its context block. Now the form is a modal window over the
  // page, and the section stays read.
  const win = page.getByRole("dialog", { name: "Resolve the contradiction" });
  await expect(win).toBeVisible();
  await expect(c).not.toHaveClass(/focus/);
  const submit = win.getByRole("button", { name: "Resolve", exact: true });
  await expect(submit).toBeInViewport();
  await win.getByRole("button", { name: "Cancel" }).click();
  await expect(win).toHaveCount(0);
  await expect(c).not.toHaveClass(/focus/);
});

// ---- superseding instead of moving (2026-11-11) ------------------------------

test("a move refused for references offers superseding, with the text, inside the box", async ({
  page,
}) => {
  await page.goto("/?view=app");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("Kilometerpauschale");
  await searchBox(page).press("Enter");
  await expect(page.locator(".workbody .rlist .rrow")).toHaveCount(1);
  await page.locator(".workbody .rlist .rrow").click();
  await expect(page).toHaveURL(/#\/note\//);
  await page.getByRole("button", { name: "Move…" }).click();
  await page.getByLabel("Destination folder").fill("bundles/geheim");
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const offer = page.getByRole("group", { name: "Supersede instead" });
  await expect(offer).toBeVisible();
  await expect(offer).toContainText("fewer people may read");
  await expect(offer).toContainText("The old text stays in the git history.");
  await expect(offer).toContainText("Eine Pauschale je Kilometer.");
  // The box stays within the page's width.
  const box = await offer.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  await offer.getByRole("button", { name: "Supersede", exact: true }).click();
  const sent = await page.evaluate(() =>
    window.__calls.filter(
      (c) => c.name === "supersede_note" && !c.args["dry_run"],
    ),
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]!.args["confirm"]).toBeUndefined();
  expect(sent[0]!.args["placeholder"]).toEqual({
    title: "Moved to a protected area",
    text: "This content was moved to a bundle with a narrower reader circle.",
  });
});
