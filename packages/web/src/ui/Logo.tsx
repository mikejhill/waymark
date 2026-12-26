/** @file Waymark's icon, drawn in a palette's colors. */

import type { ReactElement } from "react";

import { Palettes, type Palette } from "../workspace/index.ts";

/** The icon; decoration, as the name is always beside it. */
export function Logo(props: {
  readonly palette: Palette;
  readonly size: number;
}): ReactElement {
  const { ground, post, blaze } = Palettes.markOf(props.palette);
  return (
    <svg
      viewBox="0 0 64 64"
      width={props.size}
      height={props.size}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="15" fill={ground} />
      <rect x="14" y="25" width="13" height="27" rx="3.5" fill={post} />
      <rect x="36" y="12" width="13" height="21" rx="3.5" fill={blaze} />
    </svg>
  );
}
