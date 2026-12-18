/** @file Playwright configuration: end-to-end tests against the real server serving the built web app. */

import { defineConfig, devices } from "@playwright/test";

const port = 8787;
// "chromium" is the full browser; the default headless shell always refuses notifications.
const { WAYMARK_E2E_CHANNEL: channel = "chromium", CI: ci } = process.env;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci !== undefined,
  retries: 0,
  reporter: ci === undefined ? "list" : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${String(port)}`,
    trace: "off",
    ...devices["Desktop Chrome"],
    channel,
  },
  webServer: {
    command: "tsx --conditions=@waymark/source e2e/serve.ts",
    url: `http://127.0.0.1:${String(port)}/api/health`,
    env: { WAYMARK_E2E_PORT: String(port) },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
