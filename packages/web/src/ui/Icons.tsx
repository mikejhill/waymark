/** @file The app's icons: one family of thin strokes on a 16-unit grid. */

import type { ReactElement } from "react";

const PATHS = {
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10M10.7 10.7 14 14",
  bell: "M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3zM6.8 14.5h2.4",
  microphone:
    "M8 10a2 2 0 0 0 2-2V4a2 2 0 0 0-4 0v4a2 2 0 0 0 2 2M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5",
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
  bold: "M4.5 2.5h4.2a2.7 2.7 0 0 1 0 5.4H4.5zM4.5 7.9h5a2.8 2.8 0 0 1 0 5.6h-5z",
  italic: "M6.5 2.5h5M4.5 13.5h5M9.5 2.5l-3 11",
  bullets: "M6 4h8M6 8h8M6 12h8M2.5 4v.1M2.5 8v.1M2.5 12v.1",
  numbers: "M7 4h7M7 8h7M7 12h7M2 3l1.2-.8V6M2 10.3a1 1 0 1 1 1.7.8L2 13.5h2",
  checks: "M8.5 4H14M8.5 12H14M2 3.5l1.3 1.3L6 2.2M2 9.7h4v4H2z",
  link: "M6.7 9.3a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-1 1M9.3 6.7a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l1-1",
  up: "M3 10l5-5 5 5",
  down: "M3 6l5 5 5-5",
  inbox: "M2.5 9 4.5 3h7l2 6v4.5h-11zM2.5 9h3.2a2.4 2.4 0 0 0 4.6 0h3.2",
  sun: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1",
  rows: "M2.5 3h11v3.5h-11zM2.5 10h11M2.5 13h7",
  person:
    "M8 8a2.7 2.7 0 1 0 0-5.4A2.7 2.7 0 0 0 8 8M2.8 14a5.2 5.2 0 0 1 10.4 0",
  people:
    "M6 8a2.4 2.4 0 1 0 0-4.8A2.4 2.4 0 0 0 6 8M1.5 13.5a4.5 4.5 0 0 1 9 0M10.5 3.4a2.4 2.4 0 0 1 0 4.4M12.3 9.6a4.5 4.5 0 0 1 2.2 3.9",
  clip: "M12.5 7.5 7.6 12.4a2.9 2.9 0 0 1-4.1-4.1l5.3-5.3a1.9 1.9 0 0 1 2.7 2.7l-5.2 5.2a1 1 0 0 1-1.4-1.4l4.6-4.6",
  comment: "M2.5 3h11v8h-6l-3 2.7V11h-2z",
  hourglass: "M4 2h8M4 14h8M5 2v2.5L8 8l3-3.5V2M5 14v-2.5L8 8l3 3.5V14",
  repeat:
    "M3 7.5A4.5 4.5 0 0 1 11 5l1.5 1.5M12.5 3v3.5H9M13 8.5A4.5 4.5 0 0 1 5 11L3.5 9.5M3.5 13V9.5H7",
  clock: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12M8 4.8V8l2.3 1.5",
  steps:
    "M3 2v9a1.5 1.5 0 0 0 1.5 1.5H9M3 5.5h6M9 3.5h4.5v4H9zM9 10.5h4.5v4H9z",
  done: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12M5.3 8.2l1.9 1.9 3.6-3.8",
  chart: "M3 13.5V9M6.5 13.5V5M10 13.5v-6M13.5 13.5V3",
  copy: "M5.5 5.5h8v8h-8zM3.5 10.5h-1v-8h8v1",
  text: "M3 3.5h10M8 3.5v9M5.5 12.5h5",
  pencil: "m3 13 .7-2.8 7-7 2.1 2.1-7 7z",
  undo: "m5.5 3-3 3 3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6.5",
  redo: "m10.5 3 3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h3.5",
  out: "M9 2.5H3v11h6M7 8h7M11.5 5.5 14 8l-2.5 2.5",
  target:
    "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M8 8v.1",
  skip: "M3 3.5 9 8l-6 4.5zM12.5 3.5v9",
  shield: "M8 1.8 13 3.5v4c0 3.2-2 5.4-5 6.7-3-1.3-5-3.5-5-6.7v-4z",
  rotate: "M13 8a5 5 0 1 1-1.6-3.7M13.2 2v2.9h-2.9",
  keyboard: "M1.5 4.5h13v7h-13zM4 7v.1M6.7 7v.1M9.3 7v.1M12 7v.1M5 9.5h6",
  board: "M2.5 3h3v10h-3zM6.5 3h3v7h-3zM10.5 3h3v5h-3z",
} as const;

/** What can be drawn. */
export type IconName = keyof typeof PATHS;

/** An icon; decoration, as what holds it has a name. */
export function Icon(props: { readonly name: IconName }): ReactElement {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[props.name]} />
    </svg>
  );
}

/** The mark that says whether what is under a heading shows. */
export function FoldMark(props: { readonly folded: boolean }): ReactElement {
  return (
    <span
      className={`fold-mark${props.folded ? " folded" : ""}`}
      aria-hidden="true"
    />
  );
}
