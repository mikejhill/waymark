/** @file Reads a file from another task manager, whichever kind it is. */

import {
  ValidationError,
  type LineContext,
  type TimeZone,
} from "@waymark/core";

import { CalendarReader } from "./calendar.ts";
import { DocumentReader } from "./documents.ts";
import type { ForeignFile } from "./list.ts";
import { TableReader } from "./table.ts";

/** What reading a file needs from its surroundings. */
export interface ForeignContext {
  /** What dates in words are read in. */
  readonly line: LineContext;
  /** The account's time zone. */
  readonly zone: TimeZone;
}

/** Reads other apps' files, whatever their format. */
export class ForeignReader {
  /**
   * Read a file from another task manager.
   * @param path - The file's name, which names the list when nothing in the file does.
   * @param source - The file.
   * @param context - The account's surroundings.
   * @throws {ValidationError} When it is not a kind Waymark can read.
   */
  static read(
    path: string,
    source: string,
    context: ForeignContext,
  ): ForeignFile {
    const { line, zone } = context;
    const text = source.replace(/^\uFEFF/, "");
    const start = text.trimStart();
    const name = ForeignReader.#listName(path);
    if (start.startsWith("{") || start.startsWith("[")) {
      const lists = new DocumentReader(zone).read(text, name);
      if (lists === null) {
        throw new ValidationError(
          "That JSON file is damaged, or from an app Waymark does not know",
        );
      }
      return { lists, skipped: 0 };
    }
    if (start.toUpperCase().startsWith("BEGIN:VCALENDAR")) {
      const file = new CalendarReader(zone).read(text, name);
      if (file === null) {
        throw new ValidationError("That calendar has no to-dos, only events");
      }
      return file;
    }
    return new TableReader(zone).read(text, name, line);
  }

  /** A file's name without its folder, its extension, and a number in brackets that some apps add. */
  static #listName(path: string): string {
    const file = path.slice(path.lastIndexOf("/") + 1);
    const dot = file.lastIndexOf(".");
    const name = (dot > 0 ? file.slice(0, dot) : file).trim();
    const bracket = name.lastIndexOf(" [");
    const numbered = bracket > 0 && /^ \[\w+\]$/.test(name.slice(bracket));
    return numbered ? name.slice(0, bracket) : name;
  }
}
