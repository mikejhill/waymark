/** @file The color schemes a person can choose, each with a light and a dark side (docs/design/design-guide.md). */

/** One color of a palette. */
export type PaletteToken = (typeof Palettes.tokens)[number];

/** A color scheme: grays with a trace of one hue, and an accent. */
export interface Palette {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  /** The logo's ground, its sign, and its check when that is not the color of the ground. */
  readonly mark: readonly [ground: string, sign: string, check?: string];
  /** Each color in the light and in the dark theme. */
  readonly colors: Readonly<Record<PaletteToken, readonly [string, string]>>;
}

/** The icon's colors: its ground, the trail sign, and the check on it. */
export interface MarkColors {
  readonly ground: string;
  readonly sign: string;
  readonly check: string;
}

/** The colors to choose from. */
export class Palettes {
  /** The custom properties a palette sets; priorities and spacing stay the same in all of them. */
  static readonly tokens = [
    "--paper",
    "--card",
    "--ink",
    "--ink-2",
    "--ink-3",
    "--rule",
    "--edge",
    "--hover",
    "--accent",
    "--accent-ink",
  ] as const;
  /** The icon's trail sign, which comes in from the left edge, in a square of 64. */
  static readonly signShape =
    "M0 11H37Q40.5 11 42.8 13.6L57 29.5Q59 32 57 34.5L42.8 50.4Q40.5 53 37 53H0Z";
  /** The line of the check on the sign. */
  static readonly checkShape = "M12 32.5L22 42.5L40 22.5";
  /** Every palette. The first one is for anyone who has not chosen, and is also in styles.css. */
  static readonly all: readonly [Palette, ...Palette[]] = [
    {
      id: "cobalt",
      name: "Cobalt",
      note: "Deep blue",
      mark: ["#131a3a", "#4a64f2", "#ffffff"],
      colors: {
        "--paper": ["#fcfcfe", "#14161e"],
        "--card": ["#ffffff", "#20232f"],
        "--ink": ["#14182b", "#eceef4"],
        "--ink-2": ["#484e68", "#c1c6d5"],
        "--ink-3": ["#5b617b", "#9fa5b9"],
        "--rule": ["#c9ccda", "#414655"],
        "--edge": ["#81879d", "#71768a"],
        "--hover": ["#ebedf6", "#2b2d34"],
        "--accent": ["#2c46d8", "#a3b3ff"],
        "--accent-ink": ["#ffffff", "#10131f"],
      },
    },
    {
      id: "forest",
      name: "Forest",
      note: "Pine green",
      mark: ["#17342c", "#5fdc7a"],
      colors: {
        "--paper": ["#fafbfa", "#171a18"],
        "--card": ["#ffffff", "#242725"],
        "--ink": ["#1a1e1b", "#f0f2f0"],
        "--ink-2": ["#4a4f4b", "#c6cac7"],
        "--ink-3": ["#5e625f", "#a5a9a6"],
        "--rule": ["#c9ccca", "#454946"],
        "--edge": ["#848784", "#757a76"],
        "--hover": ["#e9ecea", "#2d302e"],
        "--accent": ["#0f6c36", "#66d98f"],
        "--accent-ink": ["#ffffff", "#111512"],
      },
    },
    {
      id: "lake",
      name: "Lake",
      note: "Clear blue",
      mark: ["#1c3249", "#76b6f7"],
      colors: {
        "--paper": ["#fafbfc", "#17191c"],
        "--card": ["#ffffff", "#242629"],
        "--ink": ["#1a1d21", "#eff1f2"],
        "--ink-2": ["#4b4e52", "#c6c8cb"],
        "--ink-3": ["#5e6165", "#a5a8ab"],
        "--rule": ["#cacccf", "#45484b"],
        "--edge": ["#84868a", "#75797c"],
        "--hover": ["#e9ecee", "#2d2f31"],
        "--accent": ["#0961bb", "#76b6f7"],
        "--accent-ink": ["#ffffff", "#111417"],
      },
    },
    {
      id: "heather",
      name: "Heather",
      note: "Soft violet",
      mark: ["#322b47", "#bfa8f8"],
      colors: {
        "--paper": ["#fbfbfc", "#19181c"],
        "--card": ["#ffffff", "#262529"],
        "--ink": ["#1d1c20", "#f0f0f1"],
        "--ink-2": ["#4f4e52", "#c7c7ca"],
        "--ink-3": ["#626166", "#a7a7aa"],
        "--rule": ["#cccbcf", "#47474a"],
        "--edge": ["#87868b", "#78787b"],
        "--hover": ["#ececef", "#2e2e31"],
        "--accent": ["#6949ba", "#bfa8f8"],
        "--accent-ink": ["#ffffff", "#141317"],
      },
    },
    {
      id: "dawn",
      name: "Dawn",
      note: "Warm pink",
      mark: ["#432534", "#f29bc5"],
      colors: {
        "--paper": ["#fcfafb", "#1b1819"],
        "--card": ["#ffffff", "#292526"],
        "--ink": ["#201b1d", "#f2f0f0"],
        "--ink-2": ["#524c4f", "#cbc7c8"],
        "--ink-3": ["#655f61", "#aaa6a8"],
        "--rule": ["#cecacc", "#4b4749"],
        "--edge": ["#8a8486", "#7b7779"],
        "--hover": ["#eeeaec", "#302e2e"],
        "--accent": ["#a13170", "#f29bc5"],
        "--accent-ink": ["#ffffff", "#171214"],
      },
    },
    {
      id: "canyon",
      name: "Canyon",
      note: "Copper",
      mark: ["#432a15", "#f1ae6b"],
      colors: {
        "--paper": ["#fcfbfa", "#1b1816"],
        "--card": ["#ffffff", "#292523"],
        "--ink": ["#201c19", "#f1f0ee"],
        "--ink-2": ["#524d4a", "#cac7c4"],
        "--ink-3": ["#65615e", "#aaa6a4"],
        "--rule": ["#cfcbc9", "#4b4745"],
        "--edge": ["#8a8684", "#7c7774"],
        "--hover": ["#eeecea", "#302e2c"],
        "--accent": ["#944e12", "#f1ae6b"],
        "--accent-ink": ["#ffffff", "#171310"],
      },
    },
    {
      id: "granite",
      name: "Granite",
      note: "No color at all",
      mark: ["#2f3032", "#dcdee1"],
      colors: {
        "--paper": ["#fbfbfb", "#191919"],
        "--card": ["#ffffff", "#262626"],
        "--ink": ["#1d1d1d", "#f1f1f1"],
        "--ink-2": ["#4e4e4e", "#c8c8c8"],
        "--ink-3": ["#616161", "#a8a8a8"],
        "--rule": ["#cccccc", "#484848"],
        "--edge": ["#868686", "#797979"],
        "--hover": ["#ececec", "#2f2f2f"],
        "--accent": ["#33353a", "#dcdee1"],
        "--accent-ink": ["#ffffff", "#141414"],
      },
    },
  ];

  /** The palette with an id, or the usual one when there is none. */
  static of(id: string): Palette {
    return Palettes.all.find((palette) => palette.id === id) ?? Palettes.all[0];
  }

  /** The icon in a palette's colors; the same in both themes, as it sits on either. */
  static markOf({ mark: [ground, sign, check = ground] }: Palette): MarkColors {
    return { ground, sign, check };
  }

  /** The icon as an SVG file, for the browser tab. */
  static markSvg(palette: Palette): string {
    const { ground, sign, check } = Palettes.markOf(palette);
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
      `<rect width="64" height="64" rx="14" fill="${ground}"/>`,
      `<path d="${Palettes.signShape}" fill="${sign}"/>`,
      `<path d="${Palettes.checkShape}" fill="none" stroke="${check}" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>`,
      "</svg>",
    ].join("");
  }
}
