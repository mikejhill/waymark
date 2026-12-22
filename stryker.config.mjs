/**
 * @file Mutation testing: changes the code in small ways, and lists the changes no test notices.
 * Run it from a package, as `pnpm mutation` does.
 */

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  mutate: ["src/**/*.ts", "!src/**/index.ts"],
  coverageAnalysis: "perTest",
  // What a message says is not a rule, and the tests do not repeat every word.
  mutator: { excludedMutations: ["StringLiteral"] },
  // Constants are worked out once, before the first test, so a change there cannot be tried alone.
  ignoreStatic: true,
  reporters: ["clear-text", "json", "html"],
  clearTextReporter: { allowColor: false, logTests: false, reportTests: false },
  jsonReporter: { fileName: "reports/mutation.json" },
  htmlReporter: { fileName: "reports/mutation.html" },
  tempDirName: ".stryker-tmp",
};
