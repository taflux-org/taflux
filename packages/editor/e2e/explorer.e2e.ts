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
  await page.keyboard.press("Control+e");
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
  await page.keyboard.press("Control+e");
  await actionsOf(page, "acme");
  await expect(page.getByRole("menuitem", { name: "Select notes" })).toBeVisible();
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
  await page.keyboard.press("Control+e");
  await expect(drawer(page)).toBeVisible();
  // It slides in: where it comes to rest counts.
  await expect.poll(async () => (await drawer(page).boundingBox())?.x).toBe(0);
  expect((await drawer(page).boundingBox())!.width).toBeLessThanOrEqual(400);
});

test("selecting notes: a tick shows at once, a click on the name ticks instead of opening", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Control+e");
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
  await page.keyboard.press("Control+e");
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
  await page.keyboard.press("Control+e");
  await page.getByRole("region", { name: "Favourites" }).locator(".ex-fav").click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/note\//);
});

test("the list view by keyboard alone: into a folder, up again, open a note", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Control+e");
  await page.getByRole("button", { name: "Show as a list, one folder at a time" }).click();
  await field(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".ex-list [data-row]").first()).toBeFocused();
  await page.keyboard.press("Enter");
  // Inside «acme» the focus stands on the way up.
  await expect(page.locator(".ex-up")).toBeFocused();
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

test("docked beside the list in S and M where the window is wide; the page stands next to it (ADR 0107)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openApp(page);
  await page.getByRole("button", { name: "All notes" }).click();
  await page.locator(".sbox input").fill("hallen");
  await page.locator(".sbox input").press("Enter");
  await expect(page.locator(".grp")).toHaveCount(2);
  await page.keyboard.press("Control+e");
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
  await entry.hover({ force: true });
  await expect(page.locator(".tip")).toContainText("You do not have permission for this.");
  await page.keyboard.press("Escape");
  await drawer(page).locator(".ftv-name").getByText("nordwind", { exact: true }).hover();
  await drawer(page).getByRole("button", { name: "Search in: nordwind" }).click();
  await expect(page.locator(".rplace")).toContainText("nordwind");
  await expect(drawer(page)).toBeVisible();
  // Not in L, not on a note, not in a smaller window; back where there is room.
  const step = (name: RegExp) => page.locator(".detailswitch-i").filter({ hasText: name });
  await step(/Detailed/).click();
  await expect(drawer(page)).toHaveCount(0);
  await step(/Focused/).click();
  await expect(drawer(page)).toBeVisible();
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
