/** @file Types for Vite-specific imports such as stylesheets, and what the build defines. */

/// <reference types="vite/client" />

/** What vite.config.ts adds to the environment. */
interface ImportMetaEnv {
  /** The version in package.json. */
  // eslint-disable-next-line @typescript-eslint/naming-convention -- Vite names its variables this way
  readonly APP_VERSION: string;
}
