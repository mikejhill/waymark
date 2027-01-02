/** @file The keys and buttons of a box of Markdown. */

import type { KeyboardEvent } from "react";

import {
  MarkdownLists,
  MarkdownMarks,
  type Selection,
  type TextChange,
} from "../workspace/index.ts";
import type { IconName } from "./Icons.tsx";

/** What a button or key of the box does to the text. */
export type Edit = (selection: Selection) => TextChange;

/** Makes the changes that keys and buttons ask for in a box of Markdown. */
export class MarkdownKeys {
  static readonly #bold: Edit = (selection) =>
    MarkdownMarks.toggle(selection, "**");
  static readonly #italic: Edit = (selection) =>
    MarkdownMarks.toggle(selection, "*");
  /** The marks that Ctrl puts around words with a letter. */
  static readonly #markKeys: ReadonlyMap<string, Edit> = new Map([
    ["b", MarkdownKeys.#bold],
    ["i", MarkdownKeys.#italic],
  ]);
  /** The buttons, which a finger needs as it has no Ctrl. */
  static readonly tools: readonly {
    readonly icon: IconName;
    readonly name: string;
    readonly tip: string;
    readonly edit: Edit;
  }[] = [
    {
      icon: "bold",
      name: "Bold",
      tip: "Bold (Ctrl B)",
      edit: MarkdownKeys.#bold,
    },
    {
      icon: "italic",
      name: "Italic",
      tip: "Italic (Ctrl I)",
      edit: MarkdownKeys.#italic,
    },
    {
      icon: "bullets",
      name: "List",
      tip: "List: type - first",
      edit: (selection) => MarkdownLists.toggle(selection, "bullets"),
    },
    {
      icon: "numbers",
      name: "Numbered List",
      tip: "Numbered list: type 1. first",
      edit: (selection) => MarkdownLists.toggle(selection, "numbers"),
    },
    {
      icon: "checks",
      name: "Checklist",
      tip: "Checklist: type - [ ] first",
      edit: (selection) => MarkdownLists.toggle(selection, "checks"),
    },
    {
      icon: "link",
      name: "Link",
      tip: "Link: or paste an address over the words",
      edit: (selection) => MarkdownMarks.linkTo(selection, null),
    },
  ];

  /** What is in a field, with its selection. */
  static selectionIn(field: HTMLTextAreaElement): Selection {
    return {
      text: field.value,
      start: field.selectionStart,
      end: field.selectionEnd,
    };
  }

  /** Make a change as if it was typed, so that the browser's own undo takes it back. */
  static make(field: HTMLTextAreaElement, change: TextChange): void {
    field.focus();
    field.setSelectionRange(change.from, change.to);
    const command = change.words === "" ? "delete" : "insertText";
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- The only way to change a field that its undo knows of
    const done = document.execCommand(command, false, change.words);
    if (!done && (change.from !== change.to || change.words !== "")) {
      field.setRangeText(change.words, change.from, change.to);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    field.setSelectionRange(change.start, change.end);
  }

  /** The change a key makes, or null when it only types. */
  static changeFor(
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): TextChange | null {
    const selection = MarkdownKeys.selectionIn(event.currentTarget);
    const { key, shiftKey } = event;
    const held = (["Control", "Meta", "Alt", "Shift"] as const).filter((each) =>
      event.getModifierState(each),
    );
    if (held.some((each) => each !== "Shift")) {
      // A capital without Shift is Caps Lock's.
      const isAlone = held.length === 1 && held[0] !== "Alt";
      return (
        (isAlone
          ? MarkdownKeys.#markKeys.get(key.toLowerCase())?.(selection)
          : null) ?? null
      );
    }
    if (key === "Enter") {
      return shiftKey ? null : MarkdownLists.next(selection);
    }
    // Outside a list, Tab goes to the next field, as everywhere.
    return key === "Tab" && MarkdownLists.holds(selection)
      ? MarkdownLists.indent(selection, shiftKey)
      : null;
  }
}
