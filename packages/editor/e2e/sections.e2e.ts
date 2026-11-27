import { test, expect, type Page } from "@playwright/test";

/**
 * Adding sections, the typed-heading guard and the leave question, in the
 * real editor (Milkdown in Chromium) — the parts jsdom cannot run.
 *
 * The note view of the harness (`?view=note`) shows two sections, «Erster» in
 * work and «Zweiter» resting, over a fake backend that applies writes to the
 * stored note. `window.__reload(id, body)` changes a stored body the way a
 * write elsewhere in the same file can.
 */

const editor = (page: Page) => page.locator(".ProseMirror").first();

async function openField(page: Page, body: string): Promise<void> {
  await page.goto(`/?${new URLSearchParams({ body, level: "2" })}`);
  await expect(editor(page)).toBeVisible();
}

async function openNote(page: Page): Promise<void> {
  await page.goto("/?view=note");
  await expect(editor(page)).toBeVisible();
}

/** Puts the cursor at the end of the text and starts a new line. */
async function newLineAtEnd(page: Page): Promise<void> {
  await editor(page).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
}

const calls = (page: Page) =>
  page.evaluate(() => window.__calls.map((c) => c.name));

/** A modal now; it was an inline box that scrolled itself into view. */
const leaveQuestion = (page: Page) =>
  page.getByRole("alertdialog", { name: "Unsaved changes in “Erster”" });

// ---- the typed heading -------------------------------------------------------

test("typing `# ` makes no heading; the hint says why, and the text stays text", async ({
  page,
}) => {
  await openField(page, "Text.");
  await newLineAtEnd(page);
  await page.keyboard.type("# Titel");
  // Both halves: no heading in the editor, and the reason on screen.
  await expect(editor(page).locator("h1,h2,h3,h4,h5,h6")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    "Headings cannot be typed here",
  );
  await expect(editor(page)).toContainText("# Titel");
  // A bare body field has nowhere to add a section: no buttons in the hint.
  await expect(
    page.getByRole("status").getByRole("button", { name: /Add/ }),
  ).toHaveCount(0);

  // Saved as text: no promote step, and no line that reads as a heading.
  await page.getByRole("button", { name: "Save section" }).click();
  await expect.poll(() => calls(page)).toEqual(["write_section"]);
  const body = await page.evaluate(() =>
    String(window.__calls[0]!.args["body"]),
  );
  expect(body).not.toMatch(/^#{1,6}\s/m);
  expect(body).toContain("Titel");
});

test("every level is refused, `######` included", async ({ page }) => {
  await openField(page, "Text.");
  await newLineAtEnd(page);
  await page.keyboard.type("###### Tief");
  await expect(editor(page).locator("h1,h2,h3,h4,h5,h6")).toHaveCount(0);
});

test("the shortcut for a heading does nothing either", async ({ page }) => {
  await openField(page, "Text.");
  await editor(page).click();
  await page.keyboard.press("Control+Alt+1");
  await page.keyboard.press("Meta+Alt+1");
  await expect(editor(page).locator("h1,h2,h3,h4,h5,h6")).toHaveCount(0);
});

test("the hint can be closed", async ({ page }) => {
  await openField(page, "Text.");
  await newLineAtEnd(page);
  await page.keyboard.type("# ");
  await expect(page.getByRole("status")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss hint" }).click();
  await expect(page.locator(".md-hint")).toHaveCount(0);
});

// ---- adding a section ----------------------------------------------------------

test("the toolbar's Section menu opens the dialog, nothing is inserted", async ({
  page,
}) => {
  await openNote(page);
  await page.getByRole("button", { name: "Add a section" }).click();
  await page.getByRole("menuitem", { name: "Add subsection" }).click();
  await expect(
    page.getByRole("group", { name: "New subsection" }),
  ).toBeVisible();
  await expect(editor(page).locator("h1,h2,h3,h4,h5,h6")).toHaveCount(0);
  expect(await calls(page)).not.toContain("create_section");
});

test("a new section: form, text in the real editor, created on save, then opened", async ({
  page,
}) => {
  await openNote(page);
  await page.getByRole("button", { name: "+ Section after" }).click();
  const dialog = page.getByRole("group", { name: "New section" });
  await dialog.getByLabel("Title").fill("Dritter");
  await dialog.getByRole("button", { name: "Continue to text" }).click();

  // The text step uses Milkdown, like every other section.
  const draft = page.locator(".cs-draft");
  await expect(draft.locator(".ProseMirror")).toBeVisible();
  await draft.locator(".ProseMirror").click();
  await page.keyboard.type("Neuer **Text**.");
  expect(await calls(page)).not.toContain("create_section");
  await draft.getByRole("button", { name: "Create section" }).click();

  await expect.poll(() => calls(page)).toContain("create_section");
  const args = await page.evaluate(
    () => window.__calls.find((c) => c.name === "create_section")!.args,
  );
  expect(args).toMatchObject({
    title: "Dritter",
    after_section_id: "sec-aaa111",
    placement: "sibling",
    classification: "internal",
  });
  expect(String(args["body"])).toContain("Neuer **Text**.");
  // Opened once the reloaded note holds it.
  await expect(page.locator("#sec-card-sec-new001.focus")).toBeVisible();
});

// ---- the leave question ----------------------------------------------------------

test("unsaved text, then «+ Section after»: asked first; Save stores it, then the dialog", async ({
  page,
}) => {
  await openNote(page);
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Ergänzt.");
  await page.getByRole("button", { name: "+ Section after" }).click();

  await expect(leaveQuestion(page)).toBeVisible();
  await expect(page.getByRole("group", { name: "New section" })).toHaveCount(0);
  await leaveQuestion(page).getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("group", { name: "New section" })).toBeVisible();
  const write = await page.evaluate(
    () => window.__calls.find((c) => c.name === "write_section")!.args,
  );
  expect(String(write["body"])).toContain("Erster Text. Ergänzt.");
});

test("unsaved text, then another section: «Keep editing» stays, «Discard» goes", async ({
  page,
}) => {
  await openNote(page);
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Entwurf.");

  await page.getByRole("heading", { name: "Zweiter" }).click();
  await expect(leaveQuestion(page)).toBeVisible();
  await leaveQuestion(page)
    .getByRole("button", { name: "Keep editing" })
    .click();
  await expect(leaveQuestion(page)).toHaveCount(0);
  await expect(editor(page)).toContainText("Entwurf.");

  await page.getByRole("heading", { name: "Zweiter" }).click();
  await leaveQuestion(page).getByRole("button", { name: "Discard" }).click();
  await expect(page.locator("#sec-card-sec-bbb222.focus")).toBeVisible();
  expect(await calls(page)).not.toContain("write_section");
});

test("the hint's buttons go through the leave question too", async ({ page }) => {
  await openNote(page);
  await newLineAtEnd(page);
  await page.keyboard.type("## ");
  const hint = page.getByRole("status").filter({ hasText: "Headings" });
  await hint.getByRole("button", { name: "Add subsection" }).click();
  // The `## ` made the text unsaved: the question comes before the dialog.
  await expect(leaveQuestion(page)).toBeVisible();
});

// ---- a reload while the text is unsaved -------------------------------------------

test("a reload that changes the stored text does not replace unsaved text", async ({
  page,
}) => {
  await openNote(page);
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Ungespeichert.");

  // A write elsewhere in the file re-serialized this section's stored body.
  await page.evaluate(() =>
    window.__reload("sec-aaa111", "Erster Text, normalisiert."),
  );
  await page.waitForTimeout(300);
  await expect(editor(page)).toContainText("Erster Text. Ungespeichert.");

  // Discarded: the editor catches up with what is stored.
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(editor(page)).toHaveText("Erster Text, normalisiert.");
});

// ---- no jump back -----------------------------------------------------------

test("choosing a section far below: the question does not scroll the page back", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Ungespeichert.");

  // Far down, to the last section.
  const third = page.getByRole("heading", { name: "Dritter" });
  await third.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(400);

  await third.click();
  await expect(leaveQuestion(page)).toBeVisible();
  // Both halves: asked, and the page stayed where the click was.
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);

  await leaveQuestion(page).getByRole("button", { name: "Discard" }).click();
  await expect(page.locator("#sec-card-sec-ccc333.focus")).toBeVisible();
  await page.waitForTimeout(400);
  // Still down there, at the section that was chosen.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
  await expect(third).toBeInViewport();
});

test("«Keep editing» goes back to the unsaved text — that is where it is", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Ungespeichert.");
  const third = page.getByRole("heading", { name: "Dritter" });
  await third.scrollIntoViewIfNeeded();
  await third.click();
  await leaveQuestion(page)
    .getByRole("button", { name: "Keep editing" })
    .click();
  await expect(editor(page)).toBeInViewport();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toContainText("Ungespeichert.");
});

// ---- «Edit» next to a click, and the cursor where the click was -------------

/** Clicks the first character of `word` inside the paragraph `paragraph`. */
async function clickWord(
  page: Page,
  paragraph: string,
  word: string,
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(
    ([para, w]) => {
      const p = [...document.querySelectorAll(".resting-text p")].find(
        (el) => el.textContent === para,
      )!;
      p.scrollIntoView({ block: "center" });
      const node = p.firstChild as Text;
      const i = node.data.indexOf(w);
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + 1);
      const box = r.getBoundingClientRect();
      return { x: box.left + 1, y: box.top + box.height / 2 };
    },
    [paragraph, word] as const,
  );
  await page.mouse.click(point.x, point.y);
  return point;
}

/** The word around the cursor in the editor, and the cursor's screen y. */
const caretWord = (page: Page) =>
  page.evaluate(() => {
    const s = window.getSelection()!;
    const node = s.anchorNode as Text;
    const text = node.data ?? "";
    let a = s.anchorOffset;
    let b = s.anchorOffset;
    while (a > 0 && /[\p{L}\p{N}]/u.test(text[a - 1]!)) a--;
    while (b < text.length && /[\p{L}\p{N}]/u.test(text[b]!)) b++;
    const r = document.createRange();
    r.setStart(node, s.anchorOffset);
    r.setEnd(node, s.anchorOffset);
    const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
    return {
      word: text.slice(a, b),
      line: text,
      y: rect.top + rect.height / 2,
      inEditor: Boolean(node.parentElement?.closest(".ProseMirror")),
    };
  });

test("a click in a resting text shows «Edit»; only the button takes the section", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  await clickWord(page, "Absatz 7 mit Text.", "Text");
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  await expect(edit).toBeVisible();
  // Not taken yet: still one editor, the one of «Erster».
  await expect(page.locator(".ProseMirror")).toHaveCount(1);
  await expect(page.locator("#sec-card-sec-bbb222.focus")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
});

test("«Edit» puts the cursor at the clicked word and keeps that line where it was", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  const click = await clickWord(page, "Absatz 23 mit Text.", "mit");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.locator("#sec-card-sec-bbb222 .ProseMirror")).toBeFocused();

  await expect
    .poll(async () => (await caretWord(page)).line)
    .toBe("Absatz 23 mit Text.");
  const caret = await caretWord(page);
  expect(caret.inEditor).toBe(true);
  // Both halves: the right word (among 40 «mit Text.»), at the same height.
  expect(caret.word).toBe("mit");
  expect(Math.abs(caret.y - click.y)).toBeLessThan(12);
});

test("selecting text with the mouse shows no «Edit»", async ({ page }) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  const from = await clickWord(page, "Absatz 5 mit Text.", "Absatz");
  await page.keyboard.press("Escape");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y, { steps: 5 });
  await page.mouse.up();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
});

test("with unsaved text elsewhere, «Edit» asks first, then puts the cursor", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Ungespeichert.");

  await clickWord(page, "Absatz 30 mit Text.", "Text");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(leaveQuestion(page)).toBeVisible();
  await leaveQuestion(page).getByRole("button", { name: "Save" }).click();

  await expect(page.locator("#sec-card-sec-bbb222 .ProseMirror")).toBeFocused();
  await expect
    .poll(async () => (await caretWord(page)).line)
    .toBe("Absatz 30 mit Text.");
  expect((await caretWord(page)).word).toBe("Text");
});

// ---- heading and pen: cursor at the start; requests are used once -----------

test("the heading takes the section with the cursor at the start of its text", async ({
  page,
}) => {
  await openNote(page);
  await page.getByRole("heading", { name: "Zweiter" }).click();
  const second = page.locator("#sec-card-sec-bbb222 .ProseMirror");
  await expect(second).toBeFocused();
  await page.keyboard.type("Neu: ");
  await expect(second).toContainText("Neu: Zweiter Text.");
});

test("the pen does the same", async ({ page }) => {
  await openNote(page);
  await page
    .locator("#sec-card-sec-bbb222")
    .getByRole("button", { name: "Take this section into work" })
    .click();
  await expect(page.locator("#sec-card-sec-bbb222 .ProseMirror")).toBeFocused();
});

test("after saving, the cursor request is not carried out again", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  await clickWord(page, "Absatz 23 mit Text.", "mit");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const second = page.locator("#sec-card-sec-bbb222 .ProseMirror");
  await expect(second).toBeFocused();
  await page.keyboard.type("neu ");

  // Somewhere else on the page, then save: the rebuild after saving must not
  // put the cursor back at the old click and scroll there.
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => window.scrollY);
  await page
    .locator("#sec-card-sec-bbb222")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect.poll(() => calls(page)).toContain("write_section");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test("coming back from outside (list, search) does not focus: the request was spent", async ({
  page,
}) => {
  await openNote(page);
  await page.getByRole("heading", { name: "Zweiter" }).click();
  await expect(page.locator("#sec-card-sec-bbb222 .ProseMirror")).toBeFocused();
  // Away and back, both from outside.
  await page.evaluate(() => window.__select("sec-aaa111"));
  await expect(page.locator("#sec-card-sec-aaa111 .ProseMirror")).toBeVisible();
  await page.evaluate(() => window.__select("sec-bbb222"));
  const second = page.locator("#sec-card-sec-bbb222 .ProseMirror");
  await expect(second).toBeVisible();
  await page.waitForTimeout(300);
  await expect(second).not.toBeFocused();
});

test("«Edit» stays opaque on hover and brings no tooltip over the text", async ({
  page,
}) => {
  await page.goto("/?view=note&long=1");
  await expect(editor(page)).toBeVisible();
  await clickWord(page, "Absatz 7 mit Text.", "Text");
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  await edit.hover();
  // What held before: the hover background was --accent-soft alone (8 %
  // opaque), so the text behind showed through and the border struck it.
  const background = await edit.evaluate((el) => {
    const style = getComputedStyle(el);
    return { color: style.backgroundColor, image: style.backgroundImage };
  });
  expect(background.color).toMatch(/^rgb\(/); // no alpha: opaque
  expect(background.image).toContain("gradient"); // the tint on top
  await expect(edit).not.toHaveAttribute("title", /.+/);
});

// ---- heading sizes by level --------------------------------------------------

test("section headings show their level: h1 > h2 > h3 > h4, from h4 on bold", async ({
  page,
}) => {
  await page.goto("/?view=note&levels=1");
  await expect(editor(page)).toBeVisible();
  const look = await page.evaluate(() =>
    [1, 2, 3, 4, 5].map((n) => {
      const h = document.querySelector<HTMLElement>(
        `#sec-card-sec-lvl00${n} .shead h2`,
      )!;
      const style = getComputedStyle(h);
      return {
        size: parseFloat(style.fontSize),
        weight: Number(style.fontWeight),
        level: h.getAttribute("aria-level"),
      };
    }),
  );
  const [h1, h2, h3, h4, h5] = look as [
    (typeof look)[0],
    (typeof look)[0],
    (typeof look)[0],
    (typeof look)[0],
    (typeof look)[0],
  ];
  // What held before: every section heading was 19px, whatever its level.
  expect(h1.size).toBeGreaterThan(h2.size + 3);
  expect(h2.size).toBeGreaterThan(h3.size);
  expect(h3.size).toBeGreaterThan(h4.size);
  expect(h4.weight).toBeGreaterThanOrEqual(600);
  expect(h5.size).toBe(h4.size);
  expect(h3.weight).toBeLessThan(600);
  // The note title stays above every section heading.
  await expect(page.locator(".dhead h1")).toHaveCount(1);
  const title = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector(".dhead h1")!).fontSize),
  );
  expect(title).toBeGreaterThan(h1.size);
  // Assistive technology hears the level (the note title is level 1).
  expect(look.map((l) => l.level)).toEqual(["2", "3", "4", "5", "6"]);
});
