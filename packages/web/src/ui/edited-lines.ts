/** @file The lines of a text that is edited. */

import type { KeyboardEvent } from "react";

import {
  ListMarkup,
  type LineProblem,
  type ListEdit,
} from "../workspace/index.ts";

/** What saving a text would do, and what keeps it from being saved. */
export interface Review {
  readonly edits: readonly ListEdit[];
  readonly problems: readonly LineProblem[];
}

/** Text and what is selected in it. */
export interface Selected {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Moves and indents the lines of a text. */
export class EditedLines {
  /** How many changes are listed before the rest is only counted. */
  static readonly listed = 12;

  /** Nothing to say about a text whose changes are not listed. */
  static problemsOf(text: string): Review {
    return { edits: [], problems: ListMarkup.read(text).problems };
  }

  /** Tab moves the lines in or out, and Alt with an arrow moves them up or down. */
  static handle(
    event: KeyboardEvent<HTMLTextAreaElement>,
    setText: (text: string) => void,
  ): void {
    const { key, altKey, shiftKey, currentTarget: area } = event;
    const isMove = altKey && (key === "ArrowUp" || key === "ArrowDown");
    if (key !== "Tab" && !isMove) {
      return;
    }
    event.preventDefault();
    const from = {
      text: area.value,
      start: area.selectionStart,
      end: area.selectionEnd,
    };
    const next = isMove
      ? EditedLines.#move(from, key === "ArrowUp")
      : EditedLines.#indent(from, shiftKey);
    setText(next.text);
    requestAnimationFrame(() => {
      area.setSelectionRange(next.start, next.end);
    });
  }

  /** Where the lines under a selection begin and end. */
  static #linesAt({ text, start, end }: Selected): readonly [number, number] {
    // A selection that ends in front of a line does not hold it.
    const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
    const stop = text.indexOf("\n", last);
    return [
      start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1,
      stop === -1 ? text.length : stop,
    ];
  }

  /** Indent the lines under the selection by one level, or outdent them. */
  static #indent(from: Selected, outdent: boolean): Selected {
    const { text, start, end } = from;
    const [top, bottom] = EditedLines.#linesAt(from);
    const lines = text.slice(top, bottom).split("\n");
    const moved = lines.map((line) =>
      outdent ? line.replace(/^ {1,2}|^\t/, "") : `  ${line}`,
    );
    // Where a place in the text goes: with its line, but not in front of it.
    const placed = (at: number): number => {
      let before = top;
      let after = top;
      for (const [index, line] of lines.entries()) {
        const now = moved[index] ?? line;
        if (at <= before + line.length) {
          return after + Math.max(0, at - before + now.length - line.length);
        }
        before += line.length + 1;
        after += now.length + 1;
      }
      return after + at - before;
    };
    return {
      text: text.slice(0, top) + moved.join("\n") + text.slice(bottom),
      start: placed(start),
      end: placed(end),
    };
  }

  /** Swap the lines under the selection with the one above or below. */
  static #move(from: Selected, up: boolean): Selected {
    const { text, start, end } = from;
    const [top, bottom] = EditedLines.#linesAt(from);
    if (up ? top === 0 : bottom === text.length) {
      return from;
    }
    const block = text.slice(top, bottom);
    if (up) {
      const above = text.lastIndexOf("\n", top - 2) + 1;
      const shift = top - above;
      return {
        text: `${text.slice(0, above)}${block}\n${text.slice(above, top - 1)}${text.slice(bottom)}`,
        start: start - shift,
        end: end - shift,
      };
    }
    const next = text.indexOf("\n", bottom + 1);
    const below = next === -1 ? text.length : next;
    const shift = below - bottom;
    return {
      text: `${text.slice(0, top)}${text.slice(bottom + 1, below)}\n${block}${text.slice(below)}`,
      start: start + shift,
      end: end + shift,
    };
  }
}
