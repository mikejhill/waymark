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
        "--paper": ["#fcfcfe", "#171923"],
        "--card": ["#ffffff", "#20232f"],
        "--ink": ["#14182b", "#e4e6ef"],
        "--ink-2": ["#4d546f", "#b0b5c8"],
        "--ink-3": ["#5f6680", "#999fb5"],
        "--rule": ["#e3e6f0", "#2d3140"],
        "--edge": ["#cdd1e0", "#474c60"],
        "--hover": ["#eff1fa", "#252937"],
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
        "--paper": ["#fafbfa", "#1b1e1c"],
        "--card": ["#ffffff", "#242725"],
        "--ink": ["#1a1e1b", "#e2e5e3"],
        "--ink-2": ["#525753", "#b1b5b2"],
        "--ink-3": ["#626764", "#9a9e9b"],
        "--rule": ["#e1e4e2", "#323633"],
        "--edge": ["#cccfcc", "#4a4f4b"],
        "--hover": ["#edf0ee", "#292d2a"],
        "--accent": ["#12773d", "#66d98f"],
        "--accent-ink": ["#ffffff", "#111512"],
      },
    },
    {
      id: "lake",
      name: "Lake",
      note: "Clear blue",
      mark: ["#1c3249", "#76b6f7"],
      colors: {
        "--paper": ["#fafbfc", "#1b1d20"],
        "--card": ["#ffffff", "#242629"],
        "--ink": ["#1a1d21", "#e2e4e7"],
        "--ink-2": ["#52565a", "#b1b4b8"],
        "--ink-3": ["#62666a", "#9a9da1"],
        "--rule": ["#e1e3e5", "#323539"],
        "--edge": ["#ccced1", "#4a4e52"],
        "--hover": ["#edf0f2", "#292c2f"],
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
        "--paper": ["#fbfbfc", "#1d1c20"],
        "--card": ["#ffffff", "#262529"],
        "--ink": ["#1d1c20", "#e4e4e7"],
        "--ink-2": ["#555459", "#b4b3b7"],
        "--ink-3": ["#66656a", "#9d9ca0"],
        "--rule": ["#e3e2e5", "#353438"],
        "--edge": ["#cecdd1", "#4d4d51"],
        "--hover": ["#efeff2", "#2c2b2f"],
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
        "--paper": ["#fcfafb", "#1f1c1d"],
        "--card": ["#ffffff", "#292526"],
        "--ink": ["#201b1d", "#e6e3e4"],
        "--ink-2": ["#595356", "#b7b2b4"],
        "--ink-3": ["#6a6466", "#a09c9e"],
        "--rule": ["#e5e2e3", "#383436"],
        "--edge": ["#d1cdce", "#514c4e"],
        "--hover": ["#f2eef0", "#2f2a2c"],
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
        "--paper": ["#fcfbfa", "#1f1c1a"],
        "--card": ["#ffffff", "#292523"],
        "--ink": ["#201c19", "#e6e3e1"],
        "--ink-2": ["#595451", "#b7b3b0"],
        "--ink-3": ["#696561", "#a09c9a"],
        "--rule": ["#e5e2e0", "#383432"],
        "--edge": ["#d0cdcb", "#514c49"],
        "--hover": ["#f1efed", "#2f2b28"],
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
        "--paper": ["#fbfbfb", "#1d1d1d"],
        "--card": ["#ffffff", "#262626"],
        "--ink": ["#1d1d1d", "#e4e4e4"],
        "--ink-2": ["#555555", "#b4b4b4"],
        "--ink-3": ["#666666", "#9d9d9d"],
        "--rule": ["#e3e3e3", "#353535"],
        "--edge": ["#cecece", "#4d4d4d"],
        "--hover": ["#efefef", "#2c2c2c"],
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
