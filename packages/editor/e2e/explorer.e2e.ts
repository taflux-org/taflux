import { expect, type Page, test } from "@playwright/test";

/**
 * The explorer in a real browser (ADR 0101, ADR 0102): which key opens it where, what
 * Escape closes, and that the drawer leaves the page as it was. jsdom has
 * neither a focus order nor the text editor that keeps the same key.
 */

const drawer = (page: Page) => page.getByTestId("explorer");
const field = (page: Page) => page.getByRole("combobox", { name: "Find a bundle, folder or file" });

/** Opens the «…» of a row; it is there once one points at the row. */
async function actionsOf(page: Page, name: string): Promise<void> {
  await drawer(page).locator(".ftv-name").getByText(name, { exact: true }).hover();
  await drawer(page)
    .getByRole("button", { name: `Actions for “${name}”` })
    .click();
}

async function openApp(page: Page): Promise<void> {
  await page.goto("/?view=app&bundles=1");
  await expect(page.getByTestId("home-bundles")).toBeVisible();
}

test("Ctrl+E opens the drawer with the focus in its search; typing and Enter opens the note", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("ControlOrMeta+e");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("lager");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/note\/sec-f00001$/);
});

test("Escape empties the search first, then closes; the focus goes back to where it was", async ({ page }) => {
  await openApp(page);
  const button = page.getByRole("button", { name: "All folders" });
  await button.click();
  await field(page).fill("fin");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("Escape closes an open menu, not the drawer below it; the magnifier puts the folder into the search", async ({
  page,
}) => {
  await openApp(page);
  await page.keyboard.press("ControlOrMeta+e");
  await actionsOf(page, "acme");
  await expect(page.getByRole("menuitem", { name: "Select notes" })).toBeVisible();
  // It takes the focus a frame after it is drawn.
  await expect(page.getByRole("menu")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(drawer(page)).toBeVisible();
  await page.getByRole("button", { name: "Search in: acme" }).click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.locator(".sbox input")).toHaveValue(/^folder:acme\s*$/);
});

// Both systems on every machine: which keys count follows `navigator.platform`,
// in the explorer and in the text editor alike.
for (const [system, platform, mod] of [
  ["Windows", "Win32", "Control"],
  ["Mac", "MacIntel", "Meta"],
] as const) {
  test(`${system}: in a section's text ${mod}+E stays «code»; outside it opens the drawer, and the draft is kept`, async ({
    page,
  }) => {
    await page.addInitScript((p) => Object.defineProperty(navigator, "platform", { get: () => p }), platform);
    await openApp(page);
    await page.keyboard.press(`${mod}+e`);
    await field(page).fill("spesen.md");
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    const card = page.locator("#sec-card-sec-a00001");
    await card.getByRole("button", { name: "Take this section into work" }).click();
    const text = card.locator(".ProseMirror");
    await text.click();
    await page.keyboard.type("Entwurf ");
    await page.keyboard.press(`${mod}+a`);
    if (system === "Mac") {
      // In a text Ctrl+E is the system's (end of the line): neither of the two.
      await page.keyboard.press("Control+e");
      await expect(text.locator("code")).toHaveCount(0);
      await expect(drawer(page)).toHaveCount(0);
      await page.keyboard.press(`${mod}+a`);
    }
    await page.keyboard.press(`${mod}+e`);
    await expect(text.locator("code")).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);

    await page.getByRole("button", { name: /^Read:/ }).focus();
    await page.keyboard.press(`${mod}+e`);
    await expect(drawer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(text).toContainText("Entwurf");
  });
}

test("the path above a note leads into the explorer, at that folder", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("home-bundles").getByRole("button", { name: "kunden/nordwind" }).click();
  await expect(drawer(page).getByRole("region", { name: /./ })).toContainText("verkauf, geschaeftsleitung");
  await page.getByRole("button", { name: "Open “offerten”", exact: true }).click();
  await page.getByRole("button", { name: "Offerte Lagerhalle", exact: true }).click();
  await expect(drawer(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Show “offerten” in the explorer" }).click();
  await expect(drawer(page).locator('[aria-current="page"]')).toContainText("Offerte Lagerhalle");
});

test("on a narrow page the list still names bundle and folder, and nothing sticks out", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("hallen");
  await page.locator(".sbox input").press("Enter");
  await expect(page.getByRole("button", { name: "Show “nordwind” in the explorer" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page)).toBeVisible();
  // It slides in: where it comes to rest counts.
  await expect.poll(async () => (await drawer(page).boundingBox())?.x).toBe(0);
  expect((await drawer(page).boundingBox())!.width).toBeLessThanOrEqual(400);
});

test("selecting notes: a tick shows at once, a click on the name ticks instead of opening", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("ControlOrMeta+e");
  await actionsOf(page, "acme");
  await page.getByRole("menuitem", { name: "Select notes" }).click();
  await page.getByRole("button", { name: "Open “steuern”", exact: true }).click();
  const box = page.getByRole("checkbox", { name: /Finanzamt”?$/ });
  await box.click();
  await expect(box).toBeChecked();
  await expect(drawer(page)).toContainText("1 note selected");
  await page.getByRole("button", { name: "Finanzamt", exact: true }).click();
  await expect(box).not.toBeChecked();
  await expect(drawer(page)).toBeVisible();
});

test("favourites: added at a note, still there after a reload, lead to the note", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("ControlOrMeta+e");
  await page.getByRole("button", { name: "Open “acme”", exact: true }).click();
  await page.getByRole("button", { name: "Open “steuern”", exact: true }).click();
  await page.getByRole("button", { name: "Finanzamt", exact: true }).hover();
  await page.getByRole("button", { name: "Add “Finanzamt” to favourites" }).click();
  // The click opened no note.
  await expect(drawer(page)).toBeVisible();
  const favs = page.getByRole("region", { name: "Favourites" });
  await expect(favs).toContainText("Finanzamt");
  // The menu of a favourite is seen whole, though the favourites scroll in themselves.
  await drawer(page).locator(".ftv-name").getByText("acme", { exact: true }).hover();
  await page.getByRole("button", { name: "Add “acme” to favourites" }).click();
  await favs.getByText("acme", { exact: true }).hover();
  await favs.getByRole("button", { name: "Actions for “acme”" }).click();
  for (const entry of await page.getByRole("menuitem").all()) await entry.click({ trial: true });
  await page.keyboard.press("Escape");
  await favs.getByText("acme", { exact: true }).hover();
  await favs.getByRole("button", { name: "Remove “acme” from favourites" }).click();
  await expect(favs.locator(".ex-fav")).toHaveCount(1);
  await page.reload();
  await expect(page.getByTestId("home-bundles")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+e");
  await page.getByRole("region", { name: "Favourites" }).locator(".ex-fav").click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/note\//);
});

test("the list view by keyboard alone: into a folder, up again, open a note", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("ControlOrMeta+e");
  await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
  await field(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".ex-list [data-row]").first()).toBeFocused();
  await page.keyboard.press("Enter");
  // Inside «acme» the focus stands on the folder itself.
  await expect(page.locator(".ex-here [data-row]")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('.ex-list [title="acme"]')).toBeFocused();
  // To the symbols of the row and back, without moving in the list.
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("button", { name: "Search in: acme" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator('.ex-list [title="acme"]')).toBeFocused();
  await expect(drawer(page)).toBeVisible();
  await page.locator('.ex-list [title="acme"]').click();
  await page.locator('.ex-list [title="acme/steuern"]').click();
  await page.getByRole("button", { name: "Finanzamt", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/note\//);
});

test("the symbol opens the tree; the choice waits for Enter; the list says where it searched", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  const input = page.locator(".sbox input");
  await input.fill("hallen");
  await input.press("Enter");
  await expect(page.locator(".grp")).toHaveCount(2);
  await expect(page.locator(".rplace")).toContainText("everywhere");
  await page.getByRole("button", { name: "Search in: everywhere" }).click();
  // The focus is in the tree: its first letters find the bundle.
  const tree = page.locator(".ptree").getByRole("tree", { name: "Folders" });
  await expect(tree.locator(":focus")).toHaveCount(1);
  await tree.getByRole("button", { name: "Open “kunden”", exact: true }).click();
  await tree.getByText("nordwind").click();
  await expect(input).toHaveValue(/folder:kunden\/nordwind/);
  await expect(input).toBeFocused();
  // Not searched yet: a further filter can be set first.
  await expect(page.locator(".grp")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(page.locator(".grp")).toHaveCount(1);
  await expect(page.locator(".rplace")).toContainText("nordwind");
  // The place stands above the list once, not as a filter to remove as well.
  await expect(page.locator(".tok")).toHaveCount(0);
  // × goes up one folder at a time: from the bundle to the folder it lies in.
  await page.getByRole("button", { name: "Remove “nordwind” and search in “kunden”" }).click();
  await expect(input).toHaveValue(/folder:kunden(\s|$)/);
  await page.getByRole("button", { name: "Search everywhere" }).click();
  await expect(page.locator(".grp")).toHaveCount(2);
  await expect(input).toHaveValue(/^hallen\s*$/);
});

test("the text in the search field stays where it is, whatever is typed", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  const input = page.locator(".sbox input");
  const left = async (): Promise<number> => (await input.boundingBox())?.x ?? -1;
  await input.fill("");
  const start = await left();
  for (const text of ["folder:", "folder:nord", "folder:kunden/nordwind", "folder:kunden/nordwind hallen", "/", "?"]) {
    await input.fill(text);
    expect(await left(), text).toBe(start);
  }
});

test("long folder paths stay inside the panel", async ({ page }) => {
  await page.setViewportSize({ width: 560, height: 800 });
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("folder:n");
  await expect(page.getByRole("option").first()).toBeVisible();
  const over = await page.evaluate(() => {
    const pop = document.querySelector(".pop") as HTMLElement;
    const edge = pop.getBoundingClientRect().right;
    return [...pop.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > edge + 0.5).length;
  });
  expect(over).toBe(0);
});

test("settings: the roles of a bundle open below its row; Escape closes the form, not the settings", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1&admin=1");
  await page.getByRole("button", { name: "Settings" }).first().click();
  await page.getByRole("button", { name: "Actions for “bundles/kunden/suedhang”" }).click();
  // The last row's menu is whole and can be clicked.
  await page.getByRole("menuitem", { name: "Roles…" }).click();
  const form = page.getByRole("group", { name: "Roles of bundles/kunden/suedhang" });
  await expect(form).toBeVisible();
  await form.getByRole("textbox").first().click();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
});

test("a folder of the line above the list is shown in the explorer, with rows below it in view (ADR 0107)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/?view=app&bundles=1&folders=many");
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("folder:acme/ordner-22");
  await page.locator(".sbox input").press("Enter");
  await expect(page.locator(".rplace")).toContainText("8 matches");
  await page.locator(".rplace-part.here").click();
  const row = drawer(page).locator(".ftv-row.shown");
  await expect(row).toContainText("ordner-22");
  // Its five notes and the link are the six rows below it.
  await expect(drawer(page).getByRole("button", { name: "Show 3 more" })).toBeInViewport();
  const seen = async (): Promise<boolean> => {
    const area = (await drawer(page).locator(".ex-tree").boundingBox())!;
    const [top, last] = [
      (await row.boundingBox())!,
      (await drawer(page).getByRole("button", { name: "Show 3 more" }).boundingBox())!,
    ];
    return top.y >= area.y && last.y + last.height <= area.y + area.height;
  };
  await expect.poll(seen).toBe(true);
});

test("docked beside the list in S, M and L where the window is wide; the page stands next to it (ADR 0107, 0119)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("hallen");
  await page.locator(".sbox input").press("Enter");
  await expect(page.locator(".grp")).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+e");
  await page.getByRole("button", { name: "Dock the explorer beside the matches" }).click();
  await expect(page.locator(".ex-scrim")).toHaveCount(0);
  await expect(drawer(page)).toBeVisible();
  // The field keeps its full width, the list still lines up with it.
  const edge = (await drawer(page).boundingBox())!;
  // The button of the explorer is at the very left of the page.
  const button = (await page.locator(".explorer-btn").boundingBox())!;
  expect(button.x - edge.width).toBeLessThan(20);
  const field = (await page.locator(".sbox").boundingBox())!;
  expect(field.x).toBeGreaterThan(edge.x + edge.width);
  await expect.poll(async () => Math.round((await page.locator(".rrow").first().boundingBox())!.x - field.x)).toBe(0);
  expect(field.width).toBeGreaterThan(800);
  // Searching from it leaves it there.
  await drawer(page).getByRole("button", { name: "Open “kunden”", exact: true }).click();
  await actionsOf(page, "nordwind");
  // One may only read here: the entries are there and say why they do nothing.
  const entry = page.getByRole("menuitem", { name: "New note here…" });
  await expect(entry).toBeDisabled();
  // Drawn first, put in its place a frame later.
  await expect(entry).toBeInViewport({ ratio: 1 });
  await entry.hover({ force: true });
  await expect(page.locator(".tip")).toContainText("You do not have permission for this.");
  await page.keyboard.press("Escape");
  await drawer(page).locator(".ftv-name").getByText("nordwind", { exact: true }).hover();
  await drawer(page).getByRole("button", { name: "Search in: nordwind" }).click();
  await expect(page.locator(".rplace")).toContainText("nordwind");
  await expect(drawer(page)).toBeVisible();
  // In L the list keeps its full width beside it, and no row runs out of the page.
  const step = (name: RegExp) => page.locator(".detailswitch-i").filter({ hasText: name });
  await step(/Detailed/).click();
  await expect(page.locator(".rrow .s").first()).toBeVisible();
  await expect(drawer(page)).toBeVisible();
  const row = (await page.locator(".rrow").first().boundingBox())!;
  expect(row.x).toBeGreaterThan(edge.x + edge.width);
  expect(row.width).toBeGreaterThan(800);
  expect(row.x + row.width).toBeLessThanOrEqual(1600);
  await step(/Focused/).click();
  await expect(drawer(page)).toBeVisible();
  // Not on a note, not in a smaller window; back where there is room.
  await page.setViewportSize({ width: 1500, height: 900 });
  await expect(drawer(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(drawer(page)).toBeVisible();
  await page.locator(".rrow").first().click();
  await expect(page).toHaveURL(/#\/note\//);
  await expect(drawer(page)).toHaveCount(0);
  await page.goBack();
  await expect(drawer(page)).toBeVisible();
  // Taken off it is a drawer again; closed, it stays closed.
  await page.getByRole("button", { name: "Undock the explorer" }).click();
  await expect(page.locator(".ex-scrim")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
});

test("by keyboard alone: find a bundle by name, open its menu, search in it, in the tree and in the list (ADR 0108)", async ({
  page,
}) => {
  await openApp(page);
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page).locator(".ftv-row").first()).toBeVisible();
  for (const view of ["tree", "list"]) {
    if (view === "list") {
      await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
      await field(page).click();
    }
    await page.keyboard.type("acme");
    await expect(page.getByRole("option").first()).toBeVisible();
    await page.keyboard.press("Enter");
    const row = drawer(page).locator(view === "tree" ? ".ftv-row.shown" : ".ex-here [data-row]");
    await expect(row).toBeFocused();
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Actions for “acme”" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "New subfolder…" })).toBeVisible();
    // It takes the focus a frame after it is drawn.
    await expect(page.getByRole("menu")).toBeFocused();
    // Back step by step: the menu, the row; the explorer stays open.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Actions for “acme”" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    await expect(drawer(page)).toBeVisible();
  }
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.locator(".rplace")).toContainText("acme");
});

test("Back goes through the folders found in the explorer, and closes it before the first (ADR 0109)", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1&folders=many");
  await page.getByRole("button", { name: "All notes" }).click();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page).locator(".ftv-row").first()).toBeVisible();
  const marked = drawer(page).locator(".ftv-row.shown");
  for (const name of ["ordner-05", "ordner-22"]) {
    await field(page).fill(name);
    await expect(page.getByRole("option").first()).toContainText(name);
    await field(page).press("Enter");
    await expect(marked).toContainText(name);
  }
  await page.goBack();
  await expect(marked).toContainText("ordner-05");
  await expect(marked).toBeFocused();
  await page.goForward();
  await expect(marked).toContainText("ordner-22");
  // Searching from it closes it; Back opens it where one was.
  await drawer(page).getByRole("button", { name: "Search in: ordner-22" }).click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.locator(".rplace")).toContainText("ordner-22");
  await page.goBack();
  await expect(marked).toContainText("ordner-22");
  await page.goBack();
  await page.goBack();
  await expect(drawer(page)).toHaveCount(0);
  // Opened on the start page, which is where Back ends.
  await expect(page).toHaveURL(/#\/$/);
});

test("opened at a bundle ↑ and ↓ go on from there; one frame at a time, whole at every side (ADR 0108)", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1&folders=many");
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("folder:acme/ordner-22");
  await page.locator(".sbox input").press("Enter");
  await page.locator(".rplace-part.here").click();
  const marked = drawer(page).locator(".ftv-row.shown");
  await expect(marked).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const now = drawer(page).locator(".ftv-row:focus");
  await expect(now).toContainText("Notiz 221");
  // The folder keeps its ground, but no frame.
  expect(await marked.evaluate((el) => [getComputedStyle(el).boxShadow, getComputedStyle(el).outlineStyle])).toEqual([
    "none",
    "none",
  ]);
  // The drawer slides in: measured once it stands.
  await drawer(page).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  // The symbols stay inside the 2 px of the frame.
  const [row, acts] = [
    (await now.boundingBox())!,
    (await drawer(page).locator(".ftv-line:focus-within .ex-acts").boundingBox())!,
  ];
  expect(acts.y - row.y).toBeGreaterThanOrEqual(2);
  expect(row.y + row.height - acts.y - acts.height).toBeGreaterThanOrEqual(2);
  expect(row.x + row.width - acts.x - acts.width).toBeGreaterThanOrEqual(2);
  // «Show 3 more» by keyboard: the focus goes to the last note, ↓ goes on.
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  await expect(now).toContainText("Show 3 more");
  await page.keyboard.press("Enter");
  await expect(now).toContainText("Notiz 228");
  await page.keyboard.press("ArrowDown");
  await expect(now).toContainText("ordner-23");
});

test("in the list too: the focus where one is, one whole frame, and rows as tall as their symbols need (ADR 0108)", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1&folders=many");
  await page.getByRole("button", { name: "All notes" }).click();
  await page.keyboard.press("ControlOrMeta+e");
  await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
  await page.keyboard.press("Escape");
  await page.locator(".sbox input").fill("folder:acme/ordner-22");
  await page.locator(".sbox input").press("Enter");
  await page.locator(".rplace-part.here").click();
  const now = drawer(page).locator(".ex-list [data-row]:focus");
  const air = async (): Promise<number> => {
    const row = (await now.boundingBox())!;
    const line = page.locator(".ex-list .ftv-line:focus-within");
    const sides: number[] = [row.width - (await line.boundingBox())!.width];
    for (const b of await line.locator(".ex-acts button").all()) {
      const at = (await b.boundingBox())!;
      sides.push(at.y - row.y - 2, row.y + row.height - at.y - at.height - 2, row.x + row.width - at.x - at.width - 2);
    }
    return Math.min(...sides);
  };
  // Opened at the folder: on the folder, with the magnifier, heart and menu inside its frame.
  await expect(now).toContainText("ordner-22");
  await expect.poll(air).toBeGreaterThanOrEqual(0);
  // It is open: → and Enter lead to the first entry in it.
  await page.keyboard.press("Enter");
  await expect(now).toContainText("Notiz 221");
  await page.keyboard.press("ArrowUp");
  await expect(now).toContainText("ordner-22");
  await page.keyboard.press("ArrowRight");
  await expect(now).toContainText("Notiz 221");
  await expect.poll(air).toBeGreaterThanOrEqual(0);
  // To the heart of a note and back.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Add “Notiz 221” to favourites" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(now).toContainText("Notiz 221");
  // More notes: on the last one, and ↑ goes on from there.
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  await expect(now).toContainText("Show 3 more");
  await page.keyboard.press("Enter");
  await expect(now).toContainText("Notiz 228");
  await page.keyboard.press("ArrowUp");
  await expect(now).toContainText("Notiz 227");
  // Out of the folder: on its row in the folder above.
  await page.keyboard.press("ArrowLeft");
  await expect(now).toContainText("ordner-22");
  await page.keyboard.press("ArrowDown");
  await expect(now).toContainText("ordner-23");
  // Found by name twice: Back leads to the first, and the focus is there.
  for (const name of ["ordner-05", "ordner-09"]) {
    await field(page).fill(name);
    await expect(page.getByRole("option").first()).toContainText(name);
    await field(page).press("Enter");
    await expect(now).toContainText(name);
  }
  await page.goBack();
  await expect(now).toContainText("ordner-05");
  await page.keyboard.press("ArrowDown");
  await expect(now).toContainText("Notiz 051");
  // From the tree, scrolled far down, to the list: it starts at its top.
  await page.getByRole("button", { name: /^Show as a tree/ }).click();
  await field(page).fill("ordner-22");
  await expect(page.getByRole("option").first()).toContainText("ordner-22");
  await field(page).press("Enter");
  await expect(drawer(page).locator(".ftv-row.shown")).toBeFocused();
  expect(
    await drawer(page)
      .locator(".ex-tree")
      .evaluate((el) => el.scrollTop),
  ).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
  await expect(drawer(page).locator(".ex-up")).toBeInViewport();
});

for (const view of ["tree", "list"] as const) {
  test(`opened at a note page the focus is on its section, in the ${view}; a letter goes into the search (ADR 0108)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 520 });
    await page.goto("/?view=app&bundles=1&noteDelay=100#/note/sec-e00005");
    await expect(page.locator("#sec-card-sec-e00005")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+e");
    if (view === "list") {
      await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
      await page.keyboard.press("Escape");
      await expect(drawer(page)).toHaveCount(0);
      await page.keyboard.press("ControlOrMeta+e");
    }
    const now = drawer(page).locator(".ex-tree :focus");
    await expect(now).toContainText("Pflicht 4");
    await expect(now).toBeInViewport({ ratio: 1 });
    // Its frame is as wide as the row, however far in the text stands.
    if (view === "list") {
      const line = (await drawer(page).locator(".ex-list .ftv-line:focus-within").boundingBox())!;
      expect((await now.boundingBox())!.width).toBeCloseTo(line.width, 0);
    }
    await page.keyboard.press("ArrowDown");
    await expect(now).toContainText("Pflicht 5");
    // Enter leads there, and the next time the focus is on that one.
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#\/note\/sec-e00006$/);
    await page.keyboard.press("ControlOrMeta+e");
    await expect(now).toContainText("Pflicht 5");
    await page.keyboard.type("steu");
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue("steu");
  });
}

test("the key of the search leads into the explorer's search while the drawer is open, also on a note page (ADR 0108)", async ({
  page,
}) => {
  await page.goto("/?view=app&bundles=1#/note/sec-e00005");
  await expect(page.locator("#sec-card-sec-e00005")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page).locator(".ex-tree :focus")).toContainText("Pflicht 4");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("steu");
  // What stands there is marked, so the next word replaces it.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("fin");
  await expect(field(page)).toHaveValue("fin");
  await expect(page).toHaveURL(/#\/note\/sec-e00005$/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  // Closed, it is the page's again.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".sbox input")).toBeFocused();
});

test("docked, the key of the search belongs to the side the focus is on; once more, and it is the page's (ADR 0108)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("hallen");
  await page.locator(".sbox input").press("Enter");
  await expect(page.locator(".grp")).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+e");
  await page.getByRole("button", { name: "Dock the explorer beside the matches" }).click();
  await expect(page.locator(".ex-scrim")).toHaveCount(0);
  const search = page.locator(".sbox input");
  await page.locator("body").click({ position: { x: 1590, y: 890 } });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeFocused();
  // From the open search over to the explorer, onto a row, and back.
  await page.keyboard.press("ControlOrMeta+e");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(drawer(page).locator(".ex-tree :focus")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeFocused();
});

test("the frame is drawn also after a click on the hit, and changing the view keeps the section (ADR 0108)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("Pflicht 6");
  await page.locator(".sbox input").press("Enter");
  await page.locator(".rrow", { hasText: "Pflicht 6" }).first().click();
  await expect(page.locator("#sec-card-sec-e00007")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+e");
  const now = drawer(page).locator(".ex-tree :focus");
  const framed = async (): Promise<void> => {
    await expect(now).toContainText("Pflicht 6");
    await expect(now).toBeInViewport({ ratio: 1 });
    await expect(now).toHaveCSS("outline-style", "solid");
    await expect(now).toHaveCSS("outline-width", "2px");
  };
  await framed();
  await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
  await expect(drawer(page).locator(".ex-list")).toBeVisible();
  await framed();
  // Opened in the list, after a click on the page.
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await page.locator("#sec-card-sec-e00007").click({ position: { x: 300, y: 5 } });
  await page.keyboard.press("ControlOrMeta+e");
  await framed();
  await page.getByRole("button", { name: /^Show as a tree/ }).click();
  await expect(drawer(page).locator(".ex-list")).toHaveCount(0);
  await framed();
  // Into a folder of the list by mouse: the frame is on it, and only there.
  await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
  await framed();
  await drawer(page).locator(".ex-up").click();
  await expect(now).toContainText("steuern");
  await expect(now).toHaveCSS("outline-style", "solid");
  await now.click();
  await expect(drawer(page).locator(".ex-here")).toContainText("steuern");
  await expect(now).toContainText("steuern");
  await expect(now).toHaveCSS("outline-style", "solid");
  const frames = await drawer(page)
    .locator(".ftv-row, [data-row]")
    .evaluateAll((all) => all.filter((el) => getComputedStyle(el).outlineStyle !== "none").length);
  expect(frames).toBe(1);
});

test("the page behind does not take the focus while one types: the drawer closed before hands it back late", async ({
  page,
}) => {
  // A closing drawer hands the focus back in a timer. On a busy machine it
  // runs when the next drawer is open already: here it is held until then.
  await page.addInitScript(() => {
    const w = window as unknown as { hold: boolean; release: () => void };
    const start = window.setTimeout.bind(window);
    const held: (() => void)[] = [];
    w.hold = false;
    w.release = () => {
      w.hold = false;
      for (const run of held.splice(0)) run();
    };
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
      if (!w.hold || ms) return start(run, ms, ...rest);
      held.push(run);
      return 0;
    }) as typeof window.setTimeout;
  });
  await page.goto("/?view=app&bundles=1#/note/sec-e00005");
  await expect(page.locator("#sec-card-sec-e00005")).toBeVisible();
  // Without a next drawer the focus goes back to where it was.
  await expect(page.locator(".notehead h1")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page).locator(".ex-tree :focus")).toContainText("Pflicht 4");
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.locator(".notehead h1")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page).locator(".ex-tree :focus")).toContainText("Pflicht 4");
  await page.evaluate(() => {
    (window as unknown as { hold: boolean }).hold = true;
  });
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+e");
  await expect(drawer(page).locator(".ex-tree :focus")).toContainText("Pflicht 4");
  await page.keyboard.type("st");
  await page.evaluate(() => (window as unknown as { release: () => void }).release());
  await page.keyboard.type("eu");
  await expect(field(page)).toHaveValue("steu");
});

test("the page behind does not take the focus while one types: its note comes late", async ({ page }) => {
  await page.goto("/?view=app&bundles=1&noteDelay=1500#/note/sec-e00005");
  await expect(page.locator("#sec-card-sec-e00005")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+e");
  await field(page).fill("zusammenfassung");
  await page.getByRole("option").filter({ hasText: "pflichten.md" }).click();
  await expect(drawer(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+e");
  await field(page).focus();
  await page.keyboard.type("st");
  await expect(page.locator("#sec-card-sec-e00001")).toBeVisible();
  // The heading would take the focus just after the note is drawn.
  await page.waitForTimeout(100);
  await page.keyboard.type("eu");
  await expect(field(page)).toHaveValue("steu");
});
