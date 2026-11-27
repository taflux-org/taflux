import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests for what jsdom cannot run: the Milkdown editor with its
 * toolbar, task lists and tables. Separate from `pnpm test` (`test:e2e`), so
 * the fast suite stays fast.
 *
 * Browsers: `pnpm exec playwright install chromium` once. Where a Chromium is
 * already installed elsewhere, `PW_CHROMIUM_PATH=/path/to/chrome` uses it.
 */
const executablePath = process.env["PW_CHROMIUM_PATH"];

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5188",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: {
    command: "vite --config e2e/vite.config.ts --host 127.0.0.1",
    url: "http://127.0.0.1:5188",
    reuseExistingServer: !process.env["CI"],
    timeout: 60_000,
  },
});
