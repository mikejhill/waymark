/** @file Vitest configuration: test discovery, isolation, and the coverage floor. */

import { defineConfig } from "vitest/config";

const conditions = ["@waymark/source"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    include: ["tests/**/*.test.ts"],
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    sequence: { shuffle: true },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "src/main.ts",
        "src/health.ts",
        "src/home-assistant.ts",
        "src/index.ts",
        "src/**/index.ts",
      ],
      reporter: ["text-summary", "lcov"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
