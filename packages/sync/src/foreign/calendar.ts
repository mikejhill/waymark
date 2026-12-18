/** @file iCalendar files, whose to-dos are tasks. */

import type { Priority, TimeZone } from "@waymark/core";

import {
  below,
  plainTask,
  type ForeignList,
  type ForeignTask,
} from "./list.js";
import { readDue } from "./when.js";

/** Values by property name, as written; the first one counts. */
type Properties = Map<string, string>;

/** A file's to-dos, and the calendar's own properties. */
interface Calendar {
  readonly own: Properties;
  readonly todos: readonly Properties[];
}

/** One line: a property and its value. */
interface Line {
  readonly name: string;
  readonly value: string;
}

/** Split a line at the first colon that is not in quotes. */
function lineOf(line: string): Line {
  let quoted = false;
  let at = 0;
  while (at < line.length && (quoted || line[at] !== ":")) {
    quoted = line[at] === '"' ? !quoted : quoted;
    at++;
  }
  const [name = ""] = line.slice(0, at).split(";");
  return { name: name.toUpperCase(), value: line.slice(at + 1).trim() };
}

/** Text as it was before it was escaped. */
function unescaped(value: string): string {
  return value.replace(/\\(.)/g, (_, escaped: string) =>
    escaped.toLowerCase() === "n" ? "\n" : escaped,
  );
}

/** A list whose items are split by commas that are not escaped. */
function itemsIn(value: string): string[] {
  return (value.match(/(?:\\.|[^,\\])+/g) ?? []).map(unescaped);
}

/** Read a file. */
function parse(source: string): Calendar {
  const own: Properties = new Map();
  const todos: Properties[] = [];
  const inside: string[] = [];
  // A line that starts with a space goes on from the one before.
  for (const text of source.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const { name, value } = lineOf(text);
    if (name === "BEGIN") {
      inside.push(value.toUpperCase());
      if (value.toUpperCase() === "VTODO") {
        todos.push(new Map());
      }
      continue;
    }
    if (name === "END") {
      inside.pop();
      continue;
    }
    // Alarms and the like have properties of their own, which are left out.
    const targets = new Map([
      ["VCALENDAR", own],
      ["VTODO", todos.at(-1)],
    ]);
    const target = targets.get(inside.at(-1) ?? "");
    if (target?.has(name) === false) {
      target.set(name, value);
    }
  }
  return { own, todos };
}

/** A priority from 1 to 9, where 0 is none, as one of Waymark's. */
function priorityOf(value: string): Priority {
  const number = Number(value);
  if (!(number >= 1 && number <= 9)) {
    return 4;
  }
  if (number < 5) {
    return 1;
  }
  return number === 5 ? 2 : 3;
}

/** The task a to-do is. */
function taskOf(todo: Properties, index: number, zone: TimeZone): ForeignTask {
  const get = (name: string): string => todo.get(name) ?? "";
  const { due, unread } = readDue(todo.get("DUE") ?? get("DTSTART"), {
    zone,
    rule: get("RRULE"),
  });
  const done =
    todo.has("COMPLETED") || get("STATUS").toUpperCase() === "COMPLETED";
  return {
    ...plainTask(
      todo.get("UID") ?? `to-do ${String(index)}`,
      unescaped(get("SUMMARY")),
    ),
    parentId: todo.get("RELATED-TO") ?? null,
    description: below(unescaped(get("DESCRIPTION")), [unread, get("URL")]),
    priority: priorityOf(get("PRIORITY")),
    labels: itemsIn(get("CATEGORIES")),
    due,
    completedAt: done ? get("COMPLETED") : null,
  };
}

/** A calendar's to-dos as a list, or null when it has none. */
export function readCalendar(
  source: string,
  name: string,
  zone: TimeZone,
): ForeignList | null {
  const { own, todos } = parse(source);
  const called = own.get("X-WR-CALNAME");
  return todos.length === 0
    ? null
    : {
        name: called === undefined ? name : unescaped(called),
        folder: null,
        description: "",
        sections: [],
        tasks: todos.map((todo, index) => taskOf(todo, index, zone)),
      };
}
