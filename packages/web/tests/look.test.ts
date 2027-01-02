/** @file Tests for themes and palettes: what is stored, and that every palette can be read. */

import { describe, expect, it } from "vitest";

import css from "../src/ui/styles.css?raw";
import {
  Looks,
  Palettes,
  type Palette,
  type PaletteToken,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Compares colors the way the accessibility guidelines do. */
class Colors {
  /** The paints of priorities and dates, which no palette changes. */
  static readonly #priorities = [
    ["#ab361e", "#f07a5a"],
    ["#785006", "#e3b04b"],
    ["#465d6b", "#8fa9b8"],
    ["#0b5a61", "#7ccbd2"],
  ] as const;
  /** How strong the fill is behind a selected task. */
  static readonly #selected = { cobalt: [12, 28], other: 12 } as const;

  /** Text and the surface it sits on, where contrast is below WCAG AA. */
  static tooFaint(palette: Palette, side: 0 | 1): string[] {
    const { colors } = palette;
    const of = (token: PaletteToken): string => colors[token][side];
    const inks = (["--ink", "--ink-2", "--ink-3", "--accent"] as const).map(of);
    const paints = [...inks, ...Colors.#priorities.map((paint) => paint[side])];
    const pairs = [
      ...[
        ...(["--paper", "--card", "--hover"] as const).map(of),
        ...Colors.#rows(palette, side),
      ].flatMap((surface) => paints.map((ink) => [ink, surface] as const)),
      [of("--accent-ink"), of("--accent")] as const,
    ];
    return pairs
      .filter(([ink, surface]) => Colors.#contrast(ink, surface) < 4.5)
      .map(([ink, surface]) => `${ink} on ${surface}`);
  }

  /** What a row stands on: where it is the choice that Enter takes, and where it is selected. */
  static #rows({ id, colors }: Palette, side: 0 | 1): readonly string[] {
    const paper = colors["--paper"][side];
    const isFirst = id === "cobalt";
    const fill = isFirst
      ? (["#2c46d8", "#3e5af0"] as const)[side]
      : colors["--accent"][side];
    const strong = isFirst
      ? Colors.#selected.cobalt[side]
      : Colors.#selected.other;
    return [
      Colors.#mix(colors["--ink"][side], paper, 10),
      Colors.#mix(fill, paper, strong),
    ];
  }

  /** How well the line around the row the keys are at is seen, on a plain row, a card, and a selected row. */
  static aroundRow(palette: Palette, side: 0 | 1): number {
    const { colors } = palette;
    return Math.min(
      ...[
        colors["--paper"][side],
        colors["--card"][side],
        ...Colors.#rows(palette, side),
      ].map((ground) => Colors.#contrast(colors["--ink-3"][side], ground)),
    );
  }

  /** So many percent of a color in another. */
  static #mix(color: string, ground: string, percent: number): string {
    const parts = [1, 3, 5].map((at) => {
      const [over = 0, under = 0] = [color, ground].map((hex) =>
        Number.parseInt(hex.slice(at, at + 2), 16),
      );
      return Math.round(under + ((over - under) * percent) / 100)
        .toString(16)
        .padStart(2, "0");
    });
    return `#${parts.join("")}`;
  }

  /** How well lines are seen: those between tasks, and those around fields, on each surface. */
  static lines({ colors }: Palette, side: 0 | 1): readonly [number, number] {
    const of = (token: PaletteToken): string => colors[token][side];
    return [
      Colors.#contrast(of("--rule"), of("--paper")),
      Math.min(
        ...(["--paper", "--card", "--hover"] as const).map((surface) =>
          Colors.#contrast(of("--edge"), of(surface)),
        ),
      ),
    ];
  }

  /** Text of the sidebar that is below WCAG AA on it, where it is lightest. */
  static tooFaintAside({ colors, mark }: Palette): string[] {
    return (["--ink", "--ink-2", "--ink-3", "--accent"] as const).filter(
      (token) => Colors.#contrast(colors[token][1], mark[0]) < 4.5,
    );
  }

  /** White on a fill, at rest and darkened by an eighth under the pointer. */
  static whiteOn(fill: string): readonly [number, number] {
    const darker = [1, 3, 5].map((at) =>
      Math.round(Number.parseInt(fill.slice(at, at + 2), 16) * 0.88)
        .toString(16)
        .padStart(2, "0"),
    );
    return [
      Colors.#contrast("#ffffff", fill),
      Colors.#contrast("#ffffff", `#${darker.join("")}`),
    ];
  }

  /** Relative luminance, as WCAG defines it. */
  static #luminance(hex: string): number {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
      const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }

  /** The contrast between two colors, from 1 to 21. */
  static #contrast(a: string, b: string): number {
    const [low = 0, high = 0] = [
      Colors.#luminance(a),
      Colors.#luminance(b),
    ].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  }
}

describe("palettes", () => {
  it.each(Palettes.all)("can be read in both themes: $name", (palette) => {
    expect(Colors.tooFaint(palette, 0)).toStrictEqual([]);
    expect(Colors.tooFaint(palette, 1)).toStrictEqual([]);
  });

  it.each(Palettes.all)("has lines that are seen: $name", (palette) => {
    for (const side of [0, 1] as const) {
      const [between, around] = Colors.lines(palette, side);
      // Much more than the 1.2 of a line that is only guessed at, and less than a grid.
      expect(between).toBeGreaterThanOrEqual(1.5);
      expect(around).toBeGreaterThanOrEqual(3);
      expect(Colors.aroundRow(palette, side)).toBeGreaterThanOrEqual(3);
    }
  });

  it("tints selected tasks as strongly as the tests of their text assume", () => {
    expect(css.match(/var\(--fill\) \d+%, transparent/g)).toStrictEqual(
      [12, 28, 12].map(
        (percent) => `var(--fill) ${String(percent)}%, transparent`,
      ),
    );
    expect(css).toContain("--here: color-mix(in srgb, var(--ink) 10%");
    expect(css).toContain("--here-line: var(--ink-3);");
  });

  it.each(Palettes.all)("can be read in the sidebar: $name", (palette) => {
    expect(Colors.tooFaintAside(palette)).toStrictEqual([]);
  });

  it.each(["#2c46d8", "#3e5af0", "#3450e6"])(
    "has white text that can be read on the fill %s",
    (fill) => {
      expect(css).toContain(fill);
      expect(Math.min(...Colors.whiteOn(fill))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("is darker, never paler, under the pointer", () => {
    expect(css).toContain("color-mix(in srgb, var(--fill) 88%, black)");
  });

  it("starts with the colors in the stylesheet", () => {
    for (const [token, [light, dark]] of Object.entries(
      Palettes.all[0].colors,
    )) {
      expect(css).toContain(`${token}: light-dark(${light}, ${dark});`);
    }
  });

  it("draws the icon in the palette's colors", () => {
    const lake = Palettes.of("lake");
    expect(Palettes.markSvg(lake)).toContain(lake.mark[0]);
    expect(Palettes.markSvg(lake)).toContain(lake.mark[1]);
  });

  it("falls back to the usual one", () => {
    expect(Palettes.of("no such palette").id).toBe("cobalt");
  });
});

describe("look", () => {
  it("is the usual one until something is chosen", () => {
    const ws = new Workspace();
    expect(Looks.isChosen(ws.state)).toBe(false);
    expect(Looks.of(ws.state)).toStrictEqual({
      theme: "system",
      palette: "cobalt",
    });
  });

  it("is kept in the account, one part at a time", () => {
    const ws = new Workspace();
    ws.run(Looks.set(ws.context(), { palette: "dawn" }));
    ws.run(Looks.set(ws.context(), { theme: "dark" }));
    ws.run(Looks.set(ws.context(), { palette: "lake" }));
    expect(Looks.isChosen(ws.state)).toBe(true);
    expect(Looks.of(ws.state)).toStrictEqual({
      theme: "dark",
      palette: "lake",
    });
  });

  it("survives as a line of text, whatever the line says", () => {
    const look = { theme: "light", palette: "canyon" } as const;
    expect(Looks.parse(Looks.textOf(look))).toStrictEqual(look);
    expect(Looks.parse("blinding neon")).toStrictEqual({
      theme: "system",
      palette: "cobalt",
    });
    expect(Looks.parse("")).toStrictEqual({
      theme: "system",
      palette: "cobalt",
    });
  });
});
