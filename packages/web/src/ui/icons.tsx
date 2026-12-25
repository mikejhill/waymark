/** @file The app's icons: one family of thin strokes on a 16-unit grid. */

import type { ReactElement } from "react";

const PATHS = {
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10M10.7 10.7 14 14",
  bell: "M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3zM6.8 14.5h2.4",
  plus: "M8 3v10M3 8h10",
  gear: "M2 4.5h6M12 4.5h2M2 11.5h2M8 11.5h6M10 6.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 13.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  help: "M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M6.2 6.2a1.9 1.9 0 1 1 2.6 1.9c-.6.2-.8.5-.8 1.1M8 11.6v.1",
  dots: "M3 7.5h1v1H3zM7.5 7.5h1v1h-1zM12 7.5h1v1h-1z",
  grip: "M6 3v.1M10 3v.1M6 8v.1M10 8v.1M6 13v.1M10 13v.1",
  star: "m8 1.8 1.9 4 4.3.6-3.1 3 .8 4.3L8 11.6l-3.9 2.1.8-4.3-3.1-3 4.3-.6z",
  close: "M4 4l8 8M12 4l-8 8",
  pin: "M6 2h4l-.5 5 2 2v1.5h-7V9l2-2zM8 10.5v4",
  check: "M3 8.5 6.5 12 13 4.5",
  calendar: "M3 3.5h10v10H3zM3 6.5h10M5.5 1.5v3M10.5 1.5v3",
  flag: "M4 14.5V2.5h8l-2 3 2 3H4",
  filter: "M2 3h12L9.5 8.5v5l-3-1.5V8.5z",
  folder: "M2 4h4l1.5 2H14v7H2z",
  tag: "M2.5 2.5h5l6 6-5 5-6-6zM5.4 5.4v.1",
  trash: "M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9",
  offline:
    "M5 13h7a2.7 2.7 0 0 0 1.2-5.1A4.6 4.6 0 0 0 7 4.2M4.6 6.4A3.4 3.4 0 0 0 5 13M2.5 2l11 12.5",
  left: "M10 3 5 8l5 5",
  right: "M6 3l5 5-5 5",
} as const;

/** The name of an icon. */
export type IconName = keyof typeof PATHS;

/** An icon; decoration, as what holds it has a name. */
export function Icon(props: { readonly name: IconName }): ReactElement {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[props.name]} />
    </svg>
  );
}
