/** @file The color schemes a person can choose, each with a light and a dark side (docs/design/design-guide.md). */

/** One color of a palette. */
export type PaletteToken = (typeof Palettes.tokens)[number];

/** A color scheme: grays with a trace of one hue, and an accent. */
export interface Palette {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  /** The logo's ground and its blaze. */
  readonly mark: readonly [string, string];
  /** Each color in the light and in the dark theme. */
  readonly colors: Readonly<Record<PaletteToken, readonly [string, string]>>;
}

/** The icon's colors: its ground, the post, and the blaze. */
export interface MarkColors {
  readonly ground: string;
  readonly post: string;
  readonly blaze: string;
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
  /** Every palette. The first one is for anyone who has not chosen, and is also in styles.css. */
  static readonly all: readonly [Palette, ...Palette[]] = [
    {
      id: "forest",
      name: "Forest",
      note: "Pine green",
      mark: ["#17342c", "#5fdc7a"],
      colors: {
        "--paper": ["#ffffff", "#131614"],
        "--card": ["#ffffff", "#1c1f1d"],
        "--ink": ["#1a1e1b", "#e9ecea"],
        "--ink-2": ["#525753", "#abafac"],
        "--ink-3": ["#686d6a", "#8f9390"],
        "--rule": ["#e6e9e7", "#272b28"],
        "--edge": ["#cfd2cf", "#3f4440"],
        "--hover": ["#f1f4f2", "#202421"],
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
        "--paper": ["#ffffff", "#131518"],
        "--card": ["#ffffff", "#1c1e21"],
        "--ink": ["#1a1d21", "#e9ebee"],
        "--ink-2": ["#52565a", "#abaeb2"],
        "--ink-3": ["#686c70", "#8f9296"],
        "--rule": ["#e6e8ea", "#272a2e"],
        "--edge": ["#cfd1d4", "#3f4347"],
        "--hover": ["#f1f4f6", "#202326"],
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
        "--paper": ["#ffffff", "#151418"],
        "--card": ["#ffffff", "#1e1d21"],
        "--ink": ["#1d1c20", "#ebebee"],
        "--ink-2": ["#555459", "#aeadb1"],
        "--ink-3": ["#6c6b70", "#929195"],
        "--rule": ["#e8e7ea", "#2a292d"],
        "--edge": ["#d1d0d4", "#424246"],
        "--hover": ["#f3f3f6", "#232226"],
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
        "--paper": ["#ffffff", "#171415"],
        "--card": ["#ffffff", "#211d1e"],
        "--ink": ["#201b1d", "#edeaeb"],
        "--ink-2": ["#595356", "#b1acae"],
        "--ink-3": ["#706a6c", "#959193"],
        "--rule": ["#eae7e8", "#2d292b"],
        "--edge": ["#d4d0d1", "#464143"],
        "--hover": ["#f6f2f4", "#262123"],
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
        "--paper": ["#ffffff", "#171412"],
        "--card": ["#ffffff", "#211d1b"],
        "--ink": ["#201c19", "#edeae8"],
        "--ink-2": ["#595451", "#b1adaa"],
        "--ink-3": ["#6f6b67", "#95918f"],
        "--rule": ["#eae7e5", "#2d2927"],
        "--edge": ["#d3d0ce", "#46413e"],
        "--hover": ["#f5f3f1", "#26221f"],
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
        "--paper": ["#ffffff", "#151515"],
        "--card": ["#ffffff", "#1e1e1e"],
        "--ink": ["#1d1d1d", "#ebebeb"],
        "--ink-2": ["#555555", "#aeaeae"],
        "--ink-3": ["#6c6c6c", "#929292"],
        "--rule": ["#e8e8e8", "#2a2a2a"],
        "--edge": ["#d1d1d1", "#424242"],
        "--hover": ["#f3f3f3", "#232323"],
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
  static markOf({ mark: [ground, blaze] }: Palette): MarkColors {
    return { ground, post: "#f2ead3", blaze };
  }

  /** The icon as an SVG file, for the browser tab. */
  static markSvg(palette: Palette): string {
    const { ground, post, blaze } = Palettes.markOf(palette);
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
      `<rect width="64" height="64" rx="15" fill="${ground}"/>`,
      `<rect x="14" y="25" width="13" height="27" rx="3.5" fill="${post}"/>`,
      `<rect x="36" y="12" width="13" height="21" rx="3.5" fill="${blaze}"/>`,
      "</svg>",
    ].join("");
  }
}
