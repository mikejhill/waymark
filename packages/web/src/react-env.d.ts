/** @file Lets a style set the variables that the stylesheets read. */

import "react";

declare module "react" {
  /** A style with variables such as `--indent`. */
  // eslint-disable-next-line @typescript-eslint/consistent-indexed-object-style -- only an interface adds to React's own
  interface CSSProperties {
    readonly [variable: `--${string}`]: string | number | undefined;
  }
}
