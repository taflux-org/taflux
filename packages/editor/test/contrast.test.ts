import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Small text needs a contrast of at least 4.5 to 1 (WCAG 2, level AA).
 * Worked out from the values in styles.css, so a lighter grey cannot come
 * back unnoticed.
 */
const css = readFileSync(join(import.meta.dirname, "../src/styles.css"), "utf8");

function channels(name: string): number[] {
  const hex = new RegExp(`${name}:\\s*#([0-9a-f]{6});`).exec(css)?.[1];
  if (!hex) throw new Error(`${name} is no plain colour in styles.css`);
  return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
}

function luminance(name: string): number {
  const [r = 0, g = 0, b = 0] = channels(name).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("the text colours are readable on every main background", () => {
  for (const text of ["--ink", "--ink-soft", "--ink-mute", "--accent", "--warn"]) {
    it(text, () => {
      for (const ground of ["--paper", "--raised", "--hover", "--row-shown"]) {
        expect(contrast(text, ground), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
