/** @file Architecture rules for every package: features are independent slices reached through their index.ts. */

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "core-is-independent",
      comment:
        "A feature's core (domain and use cases) imports only its own core and shared code.",
      severity: "error",
      from: { path: "^src/([^/]+)/core/" },
      to: { path: "^src/", pathNot: "^src/$1/core/|^src/shared/" },
    },
    {
      name: "features-through-public-surface",
      comment:
        "Code in one folder imports another feature only through that feature's index.ts, never its internals.",
      severity: "error",
      from: { path: "^src/([^/]+)/" },
      to: {
        path: "^src/[^/]+/.+",
        pathNot: "^src/$1/|^src/shared/|^src/[^/]+/index\\.tsx?$",
      },
    },
    {
      name: "adapters-are-isolated",
      comment: "An adapter never imports another adapter.",
      severity: "error",
      from: { path: "^src/([^/]+)/adapters/([^/]+)" },
      to: {
        path: "^src/[^/]+/adapters/",
        pathNot: "^src/$1/adapters/$2(/|$)",
      },
    },
    {
      name: "shared-is-a-leaf",
      comment: "Shared code imports no feature code.",
      severity: "error",
      from: { path: "^src/shared/" },
      to: { path: "^src/", pathNot: "^src/shared/" },
    },
    {
      name: "no-dev-deps-in-src",
      severity: "error",
      from: { path: "^src/" },
      to: { dependencyTypes: ["npm-dev"], dependencyTypesNot: ["type-only"] },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["@waymark/source", "import", "node", "default"],
    },
  },
};
