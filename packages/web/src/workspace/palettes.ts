/** @file The color schemes a person can choose, each with a light and a dark side (docs/design/visual-language.md). */

/** The custom properties a palette sets; priorities and spacing stay the same in all of them. */
export const PALETTE_TOKENS = [
  "--paper",
  "--card",
  "--ink",
  "--ink-2",
  "--ink-3",
  "--rule",
  "--edge",
  "--hover",
  "--legend",
  "--legend-ink",
  "--legend-muted",
  "--accent",
  "--accent-ink",
] as const;

/** One color of a palette. */
export type PaletteToken = (typeof PALETTE_TOKENS)[number];

/** A color scheme. */
export interface Palette {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  /** Each color in the light and in the dark theme. */
  readonly colors: Readonly<Record<PaletteToken, readonly [string, string]>>;
}

/** The palette of styles.css, for anyone who has not chosen. */
const FOREST: Palette = {
  id: "forest",
  name: "Forest",
  note: "Paper and pine",
  colors: {
    "--paper": ["#f6f2e7", "#101917"],
    "--card": ["#fffcf4", "#182421"],
    "--ink": ["#1e2a24", "#eef1ea"],
    "--ink-2": ["#56635b", "#adbab4"],
    "--ink-3": ["#5f6b65", "#8b9a93"],
    "--rule": ["#ddd6c4", "#293a35"],
    "--edge": ["#c9c0aa", "#3b504a"],
    "--hover": ["#eee8d9", "#1f2e2a"],
    "--legend": ["#17342c", "#0b1311"],
    "--legend-ink": ["#e9e4d4", "#dde4de"],
    "--legend-muted": ["#a9b8ae", "#8fa098"],
    "--accent": ["#14773c", "#5fdc7a"],
    "--accent-ink": ["#ffffff", "#07210f"],
  },
};

/** Every palette, the usual one first. */
export const PALETTES: readonly [Palette, ...Palette[]] = [
  FOREST,
  {
    id: "lake",
    name: "Lake",
    note: "Clear water and slate",
    colors: {
      "--paper": ["#ecf3f8", "#0e181f"],
      "--card": ["#f9fcfe", "#18232a"],
      "--ink": ["#22282b", "#ecf0f3"],
      "--ink-2": ["#5a6064", "#abb8c2"],
      "--ink-3": ["#62696d", "#8b98a1"],
      "--rule": ["#cdd8e0", "#2a3842"],
      "--edge": ["#b5c3cc", "#3c4d5a"],
      "--hover": ["#e1eaf0", "#212c33"],
      "--legend": ["#133047", "#091219"],
      "--legend-ink": ["#dee5ea", "#d7e4ee"],
      "--legend-muted": ["#aeb5b9", "#919da7"],
      "--accent": ["#006094", "#68cbfb"],
      "--accent-ink": ["#ffffff", "#061821"],
    },
  },
  {
    id: "heather",
    name: "Heather",
    note: "Moorland in bloom",
    colors: {
      "--paper": ["#f5f0f8", "#181520"],
      "--card": ["#fdfbfe", "#231f2a"],
      "--ink": ["#29252b", "#f0eff4"],
      "--ink-2": ["#615d64", "#b8b4c3"],
      "--ink-3": ["#6a666d", "#9893a2"],
      "--rule": ["#dad3e0", "#383343"],
      "--edge": ["#c5bdcd", "#4d475a"],
      "--hover": ["#ece6f0", "#2c2834"],
      "--legend": ["#312347", "#130f19"],
      "--legend-ink": ["#e6e2ea", "#e4dfef"],
      "--legend-muted": ["#b6b2b9", "#9d99a7"],
      "--accent": ["#6b3ca8", "#cdabfb"],
      "--accent-ink": ["#ffffff", "#191321"],
    },
  },
  {
    id: "dawn",
    name: "Dawn",
    note: "First light on the ridge",
    colors: {
      "--paper": ["#fbefee", "#1e1417"],
      "--card": ["#fefbfb", "#281e21"],
      "--ink": ["#2d2424", "#f3eef0"],
      "--ink-2": ["#675d5c", "#c1b2b7"],
      "--ink-3": ["#6f6565", "#a09296"],
      "--rule": ["#e4d1d1", "#403136"],
      "--edge": ["#d1baba", "#57454b"],
      "--hover": ["#f4e4e4", "#32272b"],
      "--legend": ["#411e2f", "#180e11"],
      "--legend-ink": ["#ede1e0", "#ecdde2"],
      "--legend-muted": ["#bcb0b0", "#a5979c"],
      "--accent": ["#a0255d", "#fe9bbd"],
      "--accent-ink": ["#ffffff", "#211016"],
    },
  },
  {
    id: "canyon",
    name: "Canyon",
    note: "Sandstone and turquoise",
    colors: {
      "--paper": ["#feefe2", "#1d1511"],
      "--card": ["#fffbf7", "#281f1b"],
      "--ink": ["#2f251a", "#f3efed"],
      "--ink-2": ["#695d51", "#c0b3ae"],
      "--ink-3": ["#72655a", "#9f938e"],
      "--rule": ["#e9d2bd", "#3f332d"],
      "--edge": ["#d7bba1", "#564740"],
      "--hover": ["#f8e5d3", "#312824"],
      "--legend": ["#43291d", "#170f0b"],
      "--legend-ink": ["#f0e1d4", "#ecdfd9"],
      "--legend-muted": ["#bfb1a4", "#a49893"],
      "--accent": ["#006666", "#60dbd4"],
      "--accent-ink": ["#ffffff", "#031a19"],
    },
  },
  {
    id: "granite",
    name: "Granite",
    note: "Quiet grays",
    colors: {
      "--paper": ["#f1f2f4", "#15171a"],
      "--card": ["#fbfcfd", "#1f2124"],
      "--ink": ["#262728", "#eff0f1"],
      "--ink-2": ["#5e5f61", "#b4b7ba"],
      "--ink-3": ["#666869", "#93969a"],
      "--rule": ["#d4d7d9", "#33363a"],
      "--edge": ["#bec1c4", "#484b50"],
      "--hover": ["#e6e9eb", "#282b2d"],
      "--legend": ["#23272c", "#0f1114"],
      "--legend-ink": ["#e2e4e6", "#dfe2e6"],
      "--legend-muted": ["#b2b4b5", "#999b9f"],
      "--accent": ["#394049", "#d2d8df"],
      "--accent-ink": ["#ffffff", "#13161a"],
    },
  },
];

/** The palette with an id, or the usual one when there is none. */
export function paletteOf(id: string): Palette {
  return PALETTES.find((palette) => palette.id === id) ?? FOREST;
}

/** The icon's colors: its ground, the post, and the blaze. */
export interface MarkColors {
  readonly ground: string;
  readonly post: string;
  readonly blaze: string;
}

/** The icon in a palette's colors; the same in both themes, as it sits on either. */
export function markOf({ colors }: Palette): MarkColors {
  return {
    ground: colors["--legend"][0],
    post: "#f2ead3",
    blaze: colors["--accent"][1],
  };
}

/** The icon as an SVG file, for the browser tab. */
export function markSvg(palette: Palette): string {
  const { ground, post, blaze } = markOf(palette);
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    `<rect width="64" height="64" rx="15" fill="${ground}"/>`,
    `<rect x="14" y="25" width="13" height="27" rx="3.5" fill="${post}"/>`,
    `<rect x="36" y="12" width="13" height="21" rx="3.5" fill="${blaze}"/>`,
    "</svg>",
  ].join("");
}
