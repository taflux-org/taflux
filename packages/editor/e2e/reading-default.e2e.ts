import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * Reading is where a note rests: editing only on a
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
  await expect(c.getByRole("button", { name: "Cancel and close" })).toBeVisible();
}

/**
 * Switches how much the list shows, and waits until it has settled: a frame
 * after the switch the list scrolls so that its top row stays where it was.
 * A test that scrolls before that frame is moved by it.
 */
async function pickDetail(page: Page, step: RegExp): Promise<void> {
  await page.locator(".detailswitch-i").filter({ hasText: step }).click();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

test("«Save» stores the text and goes back to reading, details closed", async ({ page }) => {
  await openBahn(page);
  await editViaDetails(page, "sec-a00003");
  await card(page, "sec-a00003").getByRole("button", { name: "Save", exact: true }).click();
  await expect(inWork(page)).toHaveCount(0);
  const c = card(page, "sec-a00003");
  await expect(c).toContainText("Neu.");
  await expect(c.locator(".rdetails")).toHaveCount(0);
  await expect(c.getByRole("button", { name: /^Details/ })).toHaveAttribute("aria-expanded", "false");
  const writes = await page.evaluate(() => window.__calls.filter((x) => x.name === "write_section").length);
  expect(writes).toBe(1);
});

// «Cancel and close», beside Save.
test("«Cancel and close» goes back to reading, without the text and without a question", async ({ page }) => {
  await openBahn(page);
  await editViaDetails(page, "sec-a00003");
  await card(page, "sec-a00003").getByRole("button", { name: "Cancel and close" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(inWork(page)).toHaveCount(0);
  await expect(card(page, "sec-a00003")).not.toContainText("Neu.");
  await expect(card(page, "sec-a00003").locator(".rdetails")).toHaveCount(0);
  await expect(page.getByText("Changes discarded")).toBeVisible();
});

test("«Details» of another section ends the work here; unsaved text is asked about first", async ({ page }) => {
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
  await card(page, "sec-a00003").getByRole("button", { name: "Save", exact: true }).click();
  await expect(inWork(page)).toHaveCount(0);
  await card(page, "sec-a00003").getByRole("button", { name: "Take this section into work" }).click();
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
  expect(await h1.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
});

test("the file line stays in view while scrolling; the outline opens from there", async ({ page }) => {
  await page.goto("/?view=app#/note/sec-e00001");
  const line = page.locator(".notehead .note-file");
  await expect(line).toBeVisible();
  await page.locator(".workbody.page .detail").hover();
  await page.mouse.wheel(0, 2500);
  await page.waitForTimeout(400);
  await expect(line).toBeInViewport();
  await page.getByRole("button", { name: /^Outline/ }).click();
  await expect(page.getByRole("group", { name: "Outline of this note" })).toBeVisible();
});

test("the boxes of the note page are modal windows: heading, new section, defaults", async ({ page }) => {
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

test("the results page: brand and search in one row, the views below; the page as light as the start page", async ({
  page,
}) => {
  await search(page, "");
  const bar = page.locator(".app > .qbar");
  const brand = await bar.locator(".brand").boundingBox();
  const view = await page.locator(".viewlinks").boundingBox();
  const field = await searchBox(page).boundingBox();
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  expect(Math.abs(mid(brand!) - mid(field!))).toBeLessThan(6);
  expect(view!.y).toBeGreaterThan(field!.y + field!.height);
  const colours = await page.evaluate(() => {
    const bg = (sel: string) => getComputedStyle(document.querySelector(sel)!).backgroundColor;
    const probe = document.createElement("div");
    probe.style.color = "var(--raised)";
    document.body.append(probe);
    const raised = getComputedStyle(probe).color;
    probe.remove();
    return { body: bg(".workbody.results"), raised };
  });
  expect(colours.body).toBe(colours.raised);
});

test("the results page: the count, the views, the notes' names and the titles start on one line, inside the field or under the brand", async ({
  page,
}) => {
  await search(page, "pauschale");
  /** Where the letters start, not the box around them. */
  const letters = (sel: string): Promise<number> =>
    page.evaluate((s) => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(s)!);
      return range.getBoundingClientRect().left;
    }, sel);
  // A wide window: the column as wide as the field. A
  // smaller one: under the brand, for the room a long path needs.
  for (const [width, above] of [
    [1800, "field"],
    [1280, "field"],
    [1100, "brand"],
    [900, "brand"],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    const start =
      above === "brand" ? await letters(".qbar .brand") : (await page.locator(".sbox").boundingBox())!.x + 13;
    for (const sel of [".viewlink", ".rcount", ".grp-t b", ".rrow h4"]) {
      await expect.poll(async () => Math.abs((await letters(sel)) - start), `${sel} at ${width}`).toBeLessThan(1.5);
    }
    // The line before the name is on the page, not cut off at its edge.
    expect((await page.locator(".grp").first().boundingBox())!.x).toBeGreaterThanOrEqual(0);
    if (above === "field") {
      const field = (await page.locator(".sbox").boundingBox())!;
      const line = (await page.locator(".rrow").first().boundingBox())!;
      expect(Math.abs(line.x - field.x)).toBeLessThan(1.5);
      expect(Math.abs(line.x + line.width - field.x - field.width)).toBeLessThan(1.5);
    }
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => letters(".rrow h4")).toBeLessThan(32);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a view chosen on the start page: the field is ready to type, the panel does not cover the views", async ({
  page,
}) => {
  await page.goto("/?view=app");
  await page.locator(".viewlink", { hasText: "Current notes" }).click();
  await expect(page.locator(".viewlink[aria-current]")).toHaveText(/Current notes/);
  await expect(searchBox(page)).toBeFocused();
  await expect(page.locator(".pop")).toHaveCount(0);
  await searchBox(page).click();
  await expect(page.locator(".pop")).toBeVisible();
});

test("the list in S, M and L: readers in one column; in S they show for the line of the note, and nothing moves", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).press("Enter");
  const heads = page.locator(".grpwrap");
  const right = async (i: number) => {
    const b = (await heads.nth(i).locator(".access").boundingBox())!;
    return b.x + b.width;
  };
  const step = (name: RegExp) => page.locator(".detailswitch-i").filter({ hasText: name });
  const height = async () => (await heads.first().boundingBox())!.height;
  // M first: the readers end at the same place whatever the path.
  expect(Math.abs((await right(0)) - (await right(1)))).toBeLessThan(1.5);
  const m = await height();
  await step(/Detailed/).click();
  await expect.poll(height).toBeGreaterThan(m);
  expect(Math.abs((await right(0)) - (await right(1)))).toBeLessThan(1.5);

  await step(/Focused/).click();
  await expect.poll(height).toBe(m);
  const path = heads.nth(1).locator(".npath");
  await expect(path).toHaveCSS("opacity", "0");
  const title = heads.nth(1).locator(".rrow h4").first();
  const before = await title.boundingBox();
  // Over a section one reads that section: nothing lights up above it.
  await title.hover();
  await expect(path).toHaveCSS("opacity", "0");
  await heads.nth(1).locator(".grp-t").hover();
  await expect(path).toHaveCSS("opacity", "1");
  // The way to the button at the far end stays in the line.
  await heads.nth(1).locator(".access").hover();
  await expect(path).toHaveCSS("opacity", "1");
  expect(await title.boundingBox()).toEqual(before);
  // By keyboard as well.
  await page.mouse.move(5, 5);
  await expect(path).toHaveCSS("opacity", "0");
  await heads.nth(1).locator(".grp-t").focus();
  await expect(path).toHaveCSS("opacity", "1");
  // Kept for the next visit.
  await page.reload();
  await expect(page.locator(".rlist")).toHaveClass(/bare/);
});

test("a search without the two headings: the head of a note does not cover the title below it", async ({ page }) => {
  // The heads once stuck below the heading of their block; without one they
  // stuck there all the same and lay over the first title.
  await page.goto("/?view=app&bundles=1&ranked=1");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("hallen");
  await searchBox(page).press("Enter");
  await expect(page.locator(".rblock")).toHaveCount(1);
  await expect(page.locator(".rblock-h")).toHaveCount(0);
  for (const step of [/Focused/, /Normal/, /Detailed/]) {
    await pickDetail(page, step);
    const head = (await page.locator(".grp").first().boundingBox())!;
    const title = (await page.locator(".rrow h4").first().boundingBox())!;
    expect(title.y, String(step)).toBeGreaterThanOrEqual(head.y + head.height - 1);
  }
});

test("scrolling: views and switch stay on the bar's ground, everything found goes along, in S, M and L", async ({
  page,
}) => {
  await search(page, "pauschale");
  // Few rows: a low window makes them scroll.
  await page.setViewportSize({ width: 1280, height: 200 });
  const rows = page.locator(".workbody .rlist .rows");
  const ground = (sel: string) =>
    page.evaluate((s) => getComputedStyle(document.querySelector(s)!).backgroundColor, sel);
  expect(await ground(".viewbar")).toBe(await ground(".app > .qbar"));
  expect(await ground(".viewbar")).not.toBe(await ground(".workbody.results"));
  // One edge between what one operates and what was found.
  await expect(page.locator(".app > .qbar")).toHaveCSS("border-bottom-style", "none");
  await expect(page.locator(".viewbar")).toHaveCSS("border-bottom-style", "solid");
  const top = async (sel: string) => (await page.locator(sel).first().boundingBox())!.y;
  for (const step of [/Focused/, /Normal/, /Detailed/]) {
    await pickDetail(page, step);
    await rows.evaluate((el) => (el.scrollTop = 0));
    const before = { views: await top(".viewlinks"), count: await top(".rcount"), name: await top(".grp") };
    await rows.evaluate((el) => (el.scrollTop = 12));
    expect(await top(".viewlinks"), String(step)).toBe(before.views);
    expect(before.count - (await top(".rcount")), String(step)).toBeCloseTo(12, 0);
    expect(before.name - (await top(".grp")), String(step)).toBeCloseTo(12, 0);
  }
});

test("above the heading of a search the line on the list stays with it, and nothing moves up first", async ({
  page,
}) => {
  await page.goto("/?view=app&ranked=mixed");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).fill("e");
  await searchBox(page).press("Enter");
  const rows = page.locator(".workbody .rlist .rows");
  const words = page.locator("#rblock-words .rblock-h");
  const meaning = page.locator("#rblock-similar .rblock-h");
  const place = page.locator(".rows .rplace");
  const top = async (l: Locator) => (await l.boundingBox())!.y;
  await expect(page.getByRole("button", { name: /^Show all/ }).first()).toBeVisible();
  for (const step of [/Focused/, /Normal/, /Detailed/]) {
    await pickDetail(page, step);
    await rows.evaluate((el) => (el.scrollTop = 0));
    const before = { place: await top(place), heading: await top(words) };
    for (const by of [5, 60]) {
      await rows.evaluate((el, y) => (el.scrollTop = y), by);
      expect(Math.abs((await top(place)) - before.place), `${step} ${by}`).toBeLessThan(1);
      expect(Math.abs((await top(words)) - before.heading), `${step} ${by}`).toBeLessThan(1);
    }
    // The way to the other search ends where the first heading stood.
    await words.getByRole("button").click();
    await expect.poll(async () => Math.abs((await top(meaning)) - before.heading), String(step)).toBeLessThan(1);
    expect(Math.abs((await top(place)) - before.place), String(step)).toBeLessThan(1);
  }
  // No room for both on a small screen: only the heading stays.
  await page.setViewportSize({ width: 390, height: 700 });
  await rows.evaluate((el) => (el.scrollTop = 0));
  const edge = await top(rows);
  await rows.evaluate((el) => (el.scrollTop = 200));
  expect(await top(place)).toBeLessThan(edge);
  expect(Math.abs((await top(words)) - edge)).toBeLessThan(1);
});

test("the mark of a note lines up with the search field, nothing stands out to its left", async ({ page }) => {
  await search(page, "");
  for (const [width, frame] of [
    [1280, ".sbox"],
    [390, ".rrow"],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => {
        // The drawing, not the box around it.
        const mark = (await page.locator(".grp-t svg path").first().boundingBox())!;
        return Math.abs(mark.x - (await page.locator(frame).first().boundingBox())!.x);
      }, `at ${width}`)
      .toBeLessThan(1.5);
  }
});

test("a contradiction: said once behind the title in M, and all of the section opens it", async ({ page }) => {
  await page.goto("/?view=app&contra=1");
  await page.getByRole("button", { name: "All notes" }).click();
  await searchBox(page).press("Enter");
  const section = page.locator(".rsec", { has: page.locator("h4", { hasText: "Bahnfahrten" }) });
  await expect(section.locator(".pl")).toContainText("Kilometerpauschale");
  await expect(section.locator(".marker", { hasText: "Contradiction" })).toHaveCount(0);
  const middle = async (sel: string) => {
    const b = (await section.locator(sel).boundingBox())!;
    return b.y + b.height / 2;
  };
  expect(Math.abs((await middle("h4")) - (await middle(".pl")))).toBeLessThan(6);
  // In L as before: marked at the edge, named below.
  await page
    .locator(".detailswitch-i")
    .filter({ hasText: /Detailed/ })
    .click();
  await expect(section.locator(".marker", { hasText: "Contradiction" })).toHaveCount(1);
  expect((await middle(".pl")) - (await middle("h4"))).toBeGreaterThan(12);
  // The words are no hole in the section: pointed at, all of it is marked, and a click opens it.
  const words = (await section.locator(".prec").boundingBox())!;
  await page.mouse.click(words.x + words.width - 30, words.y + 6);
  await expect(page).toHaveURL(/#\/note\/sec-a00003$/);
});

test("changing how much the list shows keeps the place in it", async ({ page }) => {
  await search(page, "");
  const rows = page.locator(".workbody .rlist .rows");
  await rows.evaluate((el) => (el.scrollTop = 900));
  const top = () =>
    page.evaluate(() => {
      const edge = document.querySelector(".rows")!.getBoundingClientRect().top + 40;
      return [...document.querySelectorAll(".rrow")].find((r) => r.getBoundingClientRect().bottom > edge)?.id;
    });
  const first = await top();
  await page
    .locator(".detailswitch-i")
    .filter({ hasText: /Detailed/ })
    .click();
  await expect(page.locator(".rlist")).not.toHaveClass(/dense/);
  await expect.poll(top).toBe(first);
});

test("the note's end: one line, not a dashed and a solid one; the head's buttons not in monospace", async ({
  page,
}) => {
  await openBahn(page);
  const last = page.locator(".sec-wrap").last().locator(".nsec");
  expect(await last.evaluate((el) => getComputedStyle(el).borderBottomStyle)).toBe("none");
  await expect(page.locator(".dwrap hr.hairline")).toHaveCount(1);
  const font = await page
    .getByRole("button", { name: "File settings…" })
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).not.toMatch(/mono/i);
});
