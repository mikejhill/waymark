/** @file Playwright configuration: end-to-end tests against the real server serving the built web app. */

import {
  defineConfig,
  devices,
  type PlaywrightTestConfig,
} from "@playwright/test";

/** What the environment decides about a run. */
class Runs {
  /** A run on the ports, and in the browser, that were asked for. */
  static configured(env: NodeJS.ProcessEnv): PlaywrightTestConfig {
    // Another port lets two runs go side by side, each with a server and data of its own.
    const port = Number(env["WAYMARK_E2E_PORT"] ?? "8787");
    // A second server, for what has to work where plain HTTP was asked for.
    const plainPort = port + 3;
    // A third, inside what stands in for Home Assistant, which is two ports further.
    const homeAssistantPort = port + 6;
    // "chromium" is the full browser; the default headless shell always refuses notifications.
    const { WAYMARK_E2E_CHANNEL: channel = "chromium", CI: ci } = env;

    return {
      testDir: "e2e",
      fullyParallel: false,
      workers: 1,
      forbidOnly: ci !== undefined,
      retries: 0,
      reporter:
        ci === undefined ? "list" : [["list"], ["html", { open: "never" }]],
      // One server serves them all: the contract starts it fresh, and the speed tests fill it up.
      projects: [
        { name: "contract", testMatch: "workspace.spec.ts" },
        {
          name: "design",
          testMatch: ["design.spec.ts", "widths.spec.ts"],
          dependencies: ["contract"],
        },
        {
          name: "performance",
          testMatch: "performance.spec.ts",
          dependencies: ["design"],
        },
        { name: "home-assistant", testMatch: "home-assistant.spec.ts" },
      ],
      use: {
        baseURL: `https://127.0.0.1:${String(port)}`,
        // The server makes its own certificate, which no browser knows.
        ignoreHTTPSErrors: true,
        // Service workers are checked apart from pages.
        // And the microphone is one that beeps, wherever the tests run.
        launchOptions: {
          args: [
            "--ignore-certificate-errors",
            "--use-fake-device-for-media-stream",
          ],
        },
        trace: "off",
        ...devices["Desktop Chrome"],
        channel,
      },
      webServer: [
        {
          command: "node --conditions=@waymark/source e2e/serve.ts",
          url: `https://127.0.0.1:${String(port)}/api/health`,
          ignoreHTTPSErrors: true,
          env: { WAYMARK_E2E_PORT: String(port) },
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: "node --conditions=@waymark/source e2e/serve.ts",
          url: `http://127.0.0.1:${String(plainPort)}/api/health`,
          env: {
            WAYMARK_E2E_PORT: String(plainPort),
            WAYMARK_PLAIN_HTTP: "true",
          },
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: "node --conditions=@waymark/source e2e/serve.ts",
          url: `http://127.0.0.1:${String(homeAssistantPort)}/api/health`,
          env: {
            WAYMARK_E2E_PORT: String(homeAssistantPort),
            WAYMARK_PLAIN_HTTP: "true",
            WAYMARK_HOME_ASSISTANT: "127.0.0.1",
            // For programs with a token, as the app has it.
            WAYMARK_API_PORT: String(port + 9),
          },
          reuseExistingServer: false,
          timeout: 60_000,
        },
      ],
    };
  }
}

export default defineConfig(Runs.configured(process.env));
