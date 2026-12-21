/** @file iCalendar files, whose to-dos are tasks. */

import type { Due, Priority, TimeZone } from "@waymark/core";

import {
  below,
  plainTask,
  type ForeignFile,
  type ForeignTask,
} from "./list.js";
import {
  momentText,
  readDue,
  readReminders,
  type ReadDue,
  type ReadReminders,
} from "./when.js";

/** A property's value, with what is said about it. */
interface Property {
  readonly value: string;
  /** Such as `TZID` for the time zone it is in; names are in capitals. */
  readonly about: ReadonlyMap<string, string>;
}

/** Values by property name, in the order they were written. */
type Properties = Map<string, Property[]>;

/** A file's to-dos, and the calendar's own properties. */
interface Calendar {
  readonly own: Properties;
  readonly todos: readonly Properties[];
  /** How many events and journal entries it has, which are no tasks. */
  readonly others: number;
}

/** One line: a property and its value. */
interface Line extends Property {
  readonly name: string;
}

/** Split a line at the first colon that is not in quotes. */
function lineOf(line: string): Line {
  const [before = ""] = /^(?:[^":]|"[^"]*"?)*/.exec(line) ?? [];
  const [name = "", ...rest] = before.match(/(?:[^";]|"[^"]*"?)+/g) ?? [];
  return {
    name: name.toUpperCase(),
    value: line.slice(before.length + 1).trim(),
    about: new Map(
      rest.map((part) => {
        const at = part.indexOf("=");
        return [
          part.slice(0, at).toUpperCase(),
          part.slice(at + 1).replaceAll('"', ""),
        ];
      }),
    ),
  };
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

/** Where a property goes: the calendar, the to-do, or the to-do an alarm is in; null for none. */
function targetOf(
  inside: readonly string[],
  { own, todo }: { readonly own: Properties; readonly todo: Properties },
  name: string,
): Properties | null {
  const [outer, inner] = [inside.at(-2), inside.at(-1)];
  if (inner === "VALARM") {
    // Of an alarm, only when it goes off is kept.
    return outer === "VTODO" && name === "TRIGGER" ? todo : null;
  }
  return inner === "VTODO" ? todo : inner === "VCALENDAR" ? own : null;
}

/** Add a value to a property. */
function append(target: Properties, name: string, property: Property): void {
  const values = target.get(name);
  if (values === undefined) {
    target.set(name, [property]);
  } else {
    values.push(property);
  }
}

/** Kinds of entry that are no tasks. */
const OTHERS: readonly string[] = ["VEVENT", "VJOURNAL"];

/** Read a file. */
function parse(source: string): Calendar {
  const own: Properties = new Map();
  const todos: Properties[] = [];
  const inside: string[] = [];
  let others = 0;
  // A line that starts with a space goes on from the one before.
  for (const text of source.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const { name, value, about } = lineOf(text);
    if (name === "BEGIN") {
      const what = value.toUpperCase();
      inside.push(what);
      if (what === "VTODO") {
        todos.push(new Map());
      }
      others += Number(OTHERS.includes(what));
      continue;
    }
    if (name === "END") {
      inside.pop();
      continue;
    }
    const todo: Properties = todos.at(-1) ?? new Map<string, Property[]>();
    const target = targetOf(inside, { own, todo }, name);
    if (target !== null) {
      append(target, name, { value, about });
    }
  }
  return { own, todos, others };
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

/** The first value of a property; empty when it has none. */
function firstOf(properties: Properties, name: string): string {
  return properties.get(name)?.[0]?.value ?? "";
}

/** The name of the time zone a property is in; empty when it says none. */
function zoneIn({ about }: Property): string {
  return about.get("TZID") ?? "";
}

/** The days and times in a property, in words. */
function daysIn(property: Property, zone: TimeZone): string {
  const named = zoneIn(property);
  return property.value
    .split(",")
    .map((day) => momentText(day, { zone, named }))
    .join(", ");
}

/** A line with the days in some properties; empty when there are none. */
function daysLine(
  label: string,
  properties: readonly Property[] | undefined,
  zone: TimeZone,
): string {
  return properties === undefined
    ? ""
    : `${label}: ${properties.map((property) => daysIn(property, zone)).join(", ")}`;
}

/** When a to-do is due, with what could not be said about it in words. */
function dueOf(todo: Properties, zone: TimeZone): ReadDue {
  const start = todo.get("DTSTART");
  const [at] = todo.get("DUE") ?? start ?? [];
  const rule = firstOf(todo, "RRULE");
  if (at === undefined) {
    return readDue("", { zone, rule });
  }
  const { due, unread } = readDue(at.value, { zone, named: zoneIn(at), rule });
  const starts = daysLine("Starts", start, zone);
  return {
    due,
    unread: below(unread, [
      daysLine("Except", todo.get("EXDATE"), zone),
      daysLine("Also", todo.get("RDATE"), zone),
      starts === daysLine("Starts", [at], zone) ? "" : starts,
    ]),
  };
}

/** When a to-do's alarms go off. Those that count from its start stay as text when it has one. */
function alarmsOf(todo: Properties, due: Due | null): ReadReminders {
  const triggers = todo.get("TRIGGER") ?? [];
  const fromStart = todo.has("DUE") && todo.has("DTSTART");
  const usable = ({ about }: Property): boolean =>
    due !== null && (!fromStart || about.get("RELATED") === "END");
  const { reminders, unread } = readReminders(
    triggers.filter(usable).map(({ value }) => value),
  );
  const others = triggers.filter((trigger) => !usable(trigger));
  return {
    reminders,
    unread: below(unread, [
      others.length === 0
        ? ""
        : `Alarms: ${others.map(({ value }) => value).join(", ")}`,
    ]),
  };
}

/** The to-do another is part of, or null. Other relations are not kept. */
function parentOf(todo: Properties): string | null {
  const parent = (todo.get("RELATED-TO") ?? []).find(
    ({ about }) =>
      (about.get("RELTYPE") ?? "PARENT").toUpperCase() === "PARENT",
  );
  return parent?.value ?? null;
}

/** The task a to-do is. */
function taskOf(todo: Properties, index: number, zone: TimeZone): ForeignTask {
  const get = (name: string): string => firstOf(todo, name);
  const { due, unread } = dueOf(todo, zone);
  const alarms = alarmsOf(todo, due);
  const place = unescaped(get("LOCATION"));
  const done =
    todo.has("COMPLETED") || get("STATUS").toUpperCase() === "COMPLETED";
  return {
    ...plainTask(
      todo.has("UID") ? get("UID") : `to-do ${String(index)}`,
      unescaped(get("SUMMARY")),
    ),
    parentId: parentOf(todo),
    description: below(unescaped(get("DESCRIPTION")), [
      unread,
      alarms.unread,
      place === "" ? "" : `Location: ${place}`,
      get("URL"),
    ]),
    priority: priorityOf(get("PRIORITY")),
    labels: (todo.get("CATEGORIES") ?? []).flatMap(({ value }) =>
      itemsIn(value),
    ),
    due,
    reminders: alarms.reminders,
    completedAt: done ? get("COMPLETED") : null,
  };
}

/** A calendar's to-dos as a list, or null when it has none. */
export function readCalendar(
  source: string,
  name: string,
  zone: TimeZone,
): ForeignFile | null {
  const { own, todos, others } = parse(source);
  const called = unescaped(firstOf(own, "X-WR-CALNAME"));
  return todos.length === 0
    ? null
    : {
        lists: [
          {
            name: called === "" ? name : called,
            folder: null,
            description: "",
            sections: [],
            tasks: todos.map((todo, index) => taskOf(todo, index, zone)),
          },
        ],
        skipped: others,
      };
}
