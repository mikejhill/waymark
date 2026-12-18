/** @file Reads a file from another task manager, whichever kind it is. */

import {
  ValidationError,
  type LineContext,
  type TimeZone,
} from "@waymark/core";

import { readCalendar } from "./calendar.js";
import { readDocument } from "./documents.js";
import type { ForeignFile } from "./list.js";
import { readTable } from "./table.js";

/** What reading a file needs from its surroundings. */
export interface ForeignContext {
  /** What dates in words are read in. */
  readonly line: LineContext;
  /** The account's time zone. */
  readonly zone: TimeZone;
}

/** A file's name without its folder, its extension, and a number in brackets that some apps add. */
function listName(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const dot = file.lastIndexOf(".");
  const name = (dot > 0 ? file.slice(0, dot) : file).trim();
  const bracket = name.lastIndexOf(" [");
  const numbered = bracket > 0 && /^ \[\w+\]$/.test(name.slice(bracket));
  return numbered ? name.slice(0, bracket) : name;
}

/**
 * Read a file from another task manager.
 * @param path - The file's name, which names the list when nothing in the file does.
 * @param source - The file.
 * @param context - The account's surroundings.
 * @throws {ValidationError} When it is not a kind Waymark can read.
 */
export function readForeign(
  path: string,
  source: string,
  context: ForeignContext,
): ForeignFile {
  const { line, zone } = context;
  const text = source.replace(/^\uFEFF/, "");
  const start = text.trimStart();
  const name = listName(path);
  if (start.startsWith("{") || start.startsWith("[")) {
    const lists = readDocument(text, name, zone);
    if (lists === null) {
      throw new ValidationError(
        "That JSON file is damaged, or from an app Waymark does not know",
      );
    }
    return { lists, skipped: 0 };
  }
  if (start.toUpperCase().startsWith("BEGIN:VCALENDAR")) {
    const list = readCalendar(text, name, zone);
    if (list === null) {
      throw new ValidationError("That calendar has no to-dos, only events");
    }
    return { lists: [list], skipped: 0 };
  }
  return readTable(text, name, line, zone);
}
