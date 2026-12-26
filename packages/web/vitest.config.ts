/** @file Vitest configuration for the web app's logic (components are covered by Playwright). */

import { defineConfig } from "vitest/config";

const conditions = ["@waymark/source"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    // Read the real stylesheet, so tests can compare palettes with it.
    css: { include: [/styles\.css/] },
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    sequence: { shuffle: true },
    coverage: {
      provider: "v8",
      include: [
        "src/service-worker/**/*.ts",
        "src/sync/**/*.ts",
        "src/workspace/**/*.ts",
      ],
      exclude: [
        "src/**/index.ts",
        "src/service-worker/main.ts",
        "src/sync/idb-storage.ts",
        "src/sync/http-transport.ts",
      ],
      reporter: ["text-summary", "lcov"],
      thresholds: { lines: 90, branches: 85, functions: 90, statements: 90 },
    },
  },
});
