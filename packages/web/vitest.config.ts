/** @file Vitest configuration for the web app's logic, with a page for what works on one (components are covered by Playwright). */

import { defineConfig } from "vitest/config";

const conditions = ["@waymark/source"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "logic",
          benchmark: { include: ["tests/performance/**/*.bench.ts"] },
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/{push,ui}/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "page",
          benchmark: { include: [] },
          environment: "jsdom",
          include: ["tests/{push,ui}/**/*.test.ts"],
          setupFiles: ["tests/ui/setup.ts"],
        },
      },
    ],
    // Read the real stylesheets, so tests can look at what is in them.
    css: { include: [/\.css/] },
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    sequence: { shuffle: true },
    coverage: {
      provider: "v8",
      include: [
        "src/push/**/*.ts",
        "src/service-worker/**/*.ts",
        "src/sync/**/*.ts",
        "src/ui/**/*.ts",
        "src/workspace/**/*.ts",
      ],
      exclude: [
        "src/**/index.ts",
        "src/service-worker/main.ts",
        "src/sync/idb-storage.ts",
      ],
      reporter: ["text-summary", "lcov"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
