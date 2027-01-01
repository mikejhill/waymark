/** @file Waymark's icon, drawn in a palette's colors. */

import type { ReactElement } from "react";

import { Palettes, type Palette } from "../workspace/index.ts";

/** The icon; decoration, as the name is always beside it. */
export function Logo(props: {
  readonly palette: Palette;
  readonly size: number;
}): ReactElement {
  const { ground, sign, check } = Palettes.markOf(props.palette);
  return (
    <svg
      viewBox="0 0 64 64"
      width={props.size}
      height={props.size}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="14" fill={ground} />
      <path d={Palettes.signShape} fill={sign} />
      <path
        d={Palettes.checkShape}
        fill="none"
        stroke={check}
        strokeWidth="7.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
