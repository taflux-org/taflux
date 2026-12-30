import { expect, type Page, test } from "@playwright/test";

/**
 * «New note» in windows of different height (ADR 0124): the text gives way
 * first, so «Create» stays in sight without scrolling. Only the browser lays
 * this out; jsdom cannot.
 */

async function open(page: Page, height: number): Promise<{ scrolls: boolean; text: number }> {
  await page.setViewportSize({ width: 1280, height });
  await page.goto("/?view=app&bundles=1");
  await page.getByRole("button", { name: "New note…" }).click();
  await expect(page.locator(".new-note select").first()).toBeVisible();
  const box = await page.locator(".new-note textarea").boundingBox();
  const scrolls = await page.locator(".action-modal").evaluate((m) => m.scrollHeight > m.clientHeight + 1);
  return { scrolls, text: box?.height ?? 0 };
}

const create = (page: Page) => page.locator(".new-note").getByRole("button", { name: "Create", exact: true });

test("in a low window the text is lower, and «Create» is in sight without scrolling", async ({ page }) => {
  const high = await open(page, 1000);
  expect(high.scrolls).toBe(false);
  const low = await open(page, 640);
  expect(low.scrolls).toBe(false);
  expect(low.text).toBeLessThan(high.text);
  // Still about four lines to write in.
  expect(low.text).toBeGreaterThan(80);
  await expect(create(page)).toBeInViewport({ ratio: 1 });
});

test("in a very low window it scrolls, and nothing covers anything", async ({ page }) => {
  const { scrolls, text } = await open(page, 420);
  expect(scrolls).toBe(true);
  expect(text).toBeGreaterThan(80);
  await create(page).scrollIntoViewIfNeeded();
  await expect(create(page)).toBeInViewport({ ratio: 1 });
  const area = await page.locator(".new-note textarea").boundingBox();
  const next = await page.locator(".new-note select").last().boundingBox();
  expect(next!.y).toBeGreaterThanOrEqual(area!.y + area!.height);
});
