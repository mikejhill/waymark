/** @file Templates as text. */

import { Dates, type TemplateRow } from "@waymark/core";
import {
  Commands,
  ReadingContexts,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { ListMarkup } from "./list-lines.ts";

/** Reads and writes templates as text. */
export class TemplateText {
  /** A template's rows as list text. */
  static write(rows: readonly TemplateRow[]): string {
    return ListMarkup.write(
      rows.map((row) =>
        row.kind === "section" ? row : { ...row, text: row.line },
      ),
    );
  }

  /** Rows from list text, which says all there is to say. */
  static read(text: string): TemplateRow[] {
    return ListMarkup.read(text).lines.map((line): TemplateRow =>
      line.kind === "section"
        ? { kind: "section", name: line.name }
        : {
            kind: "task",
            depth: line.depth,
            line: line.text,
            description: line.description,
          },
    );
  }

  /** Why the server would turn commands down, such as a template that is too long; null when it would not. */
  static problemWith(commands: readonly Command[]): string | null {
    for (const command of commands) {
      const decoded = Commands.decode(command);
      if (!decoded.ok) {
        return decoded.error;
      }
    }
    return null;
  }

  /** The first day a template starts on unless the user picks another: tomorrow. */
  static usualStart({
    state,
    now,
  }: Pick<ActionContext, "state" | "now">): string {
    return Dates.format(
      Dates.addDays(new ReadingContexts(state).localDate(now), 1),
    );
  }
}
