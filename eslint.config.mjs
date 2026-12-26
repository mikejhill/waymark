/** @file ESLint configuration: strict typed rules for every source, test, script, and config file. */

import js from "@eslint/js";
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import vitest from "@vitest/eslint-plugin";
import { defineConfig } from "eslint/config";
import { importX } from "eslint-plugin-import-x";
import jsdoc from "eslint-plugin-jsdoc";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import unicorn from "eslint-plugin-unicorn";
import tseslint from "typescript-eslint";

const EXPORT = ":matches(Program, Program > ExportNamedDeclaration)";

const CLASS_FIRST = [
  {
    selector: `${EXPORT} > FunctionDeclaration, Program > ExportDefaultDeclaration > FunctionDeclaration`,
    message: "Put behavior in a class method, not a top-level function.",
  },
  {
    selector: `${EXPORT} > VariableDeclaration > VariableDeclarator > :matches(ArrowFunctionExpression, FunctionExpression)`,
    message: "Put behavior in a class method, not a top-level function.",
  },
  {
    selector: `${EXPORT} > VariableDeclaration[kind!="const"]`,
    message: "Module state is not allowed; keep state in a class instance.",
  },
  {
    selector:
      ":matches(MethodDefinition[kind!='constructor'], PropertyDefinition)[accessibility='private']",
    message: "Use a #private member instead of the private keyword.",
  },
];

const CONTROL_FLOW =
  "Program > :matches(IfStatement, ForStatement, ForOfStatement, ForInStatement, WhileStatement, DoWhileStatement, SwitchStatement, TryStatement, BlockStatement)";

const IMPORT_TIME_CALL = {
  selector: `${EXPORT} > VariableDeclaration :matches(AwaitExpression, ImportExpression, CallExpression[callee.object.name!="Object"], NewExpression[callee.name!=/^(Map|Set)$/])`,
  message:
    "Module constants hold plain data; compute values in a class, started from the entry file.",
};

const NO_IMPORT_TIME_WORK = [
  IMPORT_TIME_CALL,
  {
    selector: `${CONTROL_FLOW}, Program > ExpressionStatement`,
    message: "Modules only declare; start work from the entry file's class.",
  },
];

const ONE_START_STATEMENT = [
  IMPORT_TIME_CALL,
  {
    selector: `${CONTROL_FLOW}, Program > ExpressionStatement ~ ExpressionStatement`,
    message:
      "An entry file ends with one statement that starts its class; move other logic into the class.",
  },
];

/** How names are written. */
const NAMING = [
  {
    selector: "default",
    format: ["camelCase"],
    leadingUnderscore: "forbid",
  },
  {
    selector: "variable",
    modifiers: ["const"],
    format: ["camelCase", "UPPER_CASE", "PascalCase"],
  },
  {
    selector: "parameter",
    format: ["camelCase"],
    leadingUnderscore: "allow",
    // The lint rule for caught errors says `error_` where a component has an `error` of its own
    trailingUnderscore: "allow",
  },
  {
    selector: "objectLiteralProperty",
    format: ["camelCase", "UPPER_CASE"],
  },
  { selector: "typeLike", format: ["PascalCase"] },
  {
    selector: "interface",
    format: ["PascalCase"],
    custom: { regex: "^I[A-Z]", match: false },
  },
  { selector: "import", format: ["camelCase", "PascalCase"] },
  {
    // External contracts: environment variables, scrypt's N, and Hono's Variables
    selector: ["objectLiteralProperty", "typeProperty"],
    filter: { regex: "^(WAYMARK_[A-Z0-9_]+|N|Variables)$", match: true },
    format: null,
  },
  {
    selector: ["objectLiteralProperty", "typeProperty"],
    modifiers: ["requiresQuotes"],
    format: null,
  },
];

export default defineConfig(
  {
    ignores: [
      "**/dist/",
      "**/coverage/",
      "**/reports/",
      "**/.stryker-tmp/",
      "**/test-results/",
      "**/playwright-report/",
      "**/public/**/*.js",
    ],
  },
  {
    files: ["**/*.{ts,mts,cts,tsx,mjs}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      comments.recommended,
    ],
    plugins: { "import-x": importX, jsdoc, unicorn },
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    settings: { jsdoc: { mode: "typescript" } },
    rules: {
      // Class-first design
      "no-restricted-syntax": ["error", ...CLASS_FIRST, ...NO_IMPORT_TIME_WORK],
      "@typescript-eslint/no-extraneous-class": [
        "error",
        { allowStaticOnly: true },
      ],
      "@typescript-eslint/class-methods-use-this": [
        "error",
        {
          ignoreClassesThatImplementAnInterface: true,
          ignoreOverrideMethods: true,
        },
      ],
      "@typescript-eslint/explicit-member-accessibility": [
        "error",
        { accessibility: "no-public" },
      ],
      "@typescript-eslint/prefer-readonly": "error",

      // Correctness and API contracts
      eqeqeq: "error",
      complexity: ["error", 10],
      "max-depth": ["error", 3],
      "@typescript-eslint/max-params": ["error", { max: 4 }],
      "no-param-reassign": "error",
      "@typescript-eslint/no-shadow": "error",
      "@typescript-eslint/explicit-function-return-type": [
        "error",
        { allowExpressions: true, allowTypedFunctionExpressions: true },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/strict-boolean-expressions": [
        "error",
        {
          allowString: false,
          allowNumber: false,
          allowNullableObject: false,
        },
      ],
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/naming-convention": ["error", ...NAMING],

      // Error handling
      "@typescript-eslint/return-await": ["error", "in-try-catch"],
      "@typescript-eslint/promise-function-async": [
        "error",
        { checkMethodDeclarations: false },
      ],
      "unicorn/catch-error-name": "error",
      "unicorn/error-message": "error",
      "unicorn/no-process-exit": "error",
      "unicorn/prefer-type-error": "error",

      // Output and environment
      "no-console": "error",
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Read the environment in src/main.ts and inject settings.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "node:child_process",
              importNames: ["exec", "execSync"],
              message: "Use execFile or spawn with an argument array.",
            },
          ],
        },
      ],

      // Imports and files
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/consistent-type-exports": "error",
      "import-x/first": "error",
      "import-x/newline-after-import": "error",
      "import-x/no-default-export": "error",
      "import-x/no-duplicates": "error",
      "import-x/no-mutable-exports": "error",
      "import-x/order": [
        "error",
        {
          groups: ["builtin", "external", ["parent", "sibling", "index"]],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
      "unicorn/filename-case": ["error", { case: "kebabCase" }],
      "unicorn/prefer-node-protocol": "error",

      // Documentation and suppressions
      "@eslint-community/eslint-comments/require-description": "error",
      "jsdoc/require-file-overview": "error",
      "jsdoc/require-jsdoc": [
        "error",
        {
          publicOnly: false,
          checkConstructors: false,
          require: {
            ClassDeclaration: true,
            FunctionDeclaration: true,
            MethodDefinition: true,
          },
          contexts: [
            "TSInterfaceDeclaration",
            "TSTypeAliasDeclaration",
            "TSMethodSignature",
          ],
        },
      ],
      "jsdoc/require-description": "error",
      "jsdoc/informative-docs": "error",
      "jsdoc/check-param-names": "error",
      "jsdoc/check-tag-names": "error",
      "jsdoc/no-types": "error",
      "jsdoc/empty-tags": "error",
      "jsdoc/no-blank-block-descriptions": "error",
    },
  },
  {
    // Entry files: one statement starts one class
    files: [
      "**/src/main.ts",
      "packages/server/src/{health,reset-password}.ts",
      "**/scripts/**/*.{ts,mts}",
    ],
    rules: {
      "unicorn/no-process-exit": "off",
      "no-restricted-syntax": ["error", ...CLASS_FIRST, ...ONE_START_STATEMENT],
      "no-restricted-properties": "off",
    },
  },
  {
    // Tools load these files through their default export
    files: ["**/*.config.{ts,mjs}", "**/.dependency-cruiser.mjs"],
    rules: {
      "import-x/no-default-export": "off",
      "@typescript-eslint/naming-convention": "off",
    },
  },
  {
    // React requires function components and hooks
    files: ["packages/web/src/**/*.tsx"],
    extends: [
      reactHooks.configs.flat["recommended-latest"],
      jsxA11y.flatConfigs.strict,
    ],
    rules: {
      "no-restricted-syntax": ["error", ...NO_IMPORT_TIME_WORK],
      "unicorn/filename-case": [
        "error",
        { case: "pascalCase", checkDirectories: false },
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        ...NAMING,
        { selector: "function", format: ["camelCase", "PascalCase"] },
      ],
    },
  },
  {
    // Suites register at the top level
    files: ["**/{tests,e2e}/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...CLASS_FIRST] },
  },
  {
    files: ["**/tests/**/*.{test,bench}.{ts,tsx}"],
    extends: [vitest.configs.recommended],
    rules: {
      "vitest/consistent-test-it": ["error", { fn: "it" }],
      "vitest/expect-expect": [
        "error",
        { assertFunctionNames: ["expect", "expect*"] },
      ],
      "vitest/no-conditional-in-test": "error",
      "vitest/no-disabled-tests": "error",
      "vitest/no-focused-tests": "error",
      "vitest/prefer-strict-equal": "error",
      "vitest/require-top-level-describe": "error",
    },
  },
  {
    // Still to be moved into classes; each stage of the rewrite takes its package out of here
    files: [
      "packages/web/{src,tests,e2e}/**/*.{ts,tsx}",
      "packages/web/*.config.ts",
    ],
    rules: {
      "no-restricted-syntax": "off",
      "no-restricted-properties": "off",
      "unicorn/filename-case": "off",
      "unicorn/no-process-exit": "off",
      "@typescript-eslint/class-methods-use-this": "off",
      "@typescript-eslint/max-params": "off",
      "@typescript-eslint/no-shadow": "off",
      "@typescript-eslint/no-unsafe-type-assertion": "off",
      "@typescript-eslint/strict-boolean-expressions": "off",
      "@eslint-community/eslint-comments/require-description": "off",
      "jsdoc/check-param-names": "off",
      "jsdoc/informative-docs": "off",
      "jsdoc/require-description": "off",
      "vitest/no-conditional-in-test": "off",
      "vitest/require-top-level-describe": "off",
    },
  },
);
