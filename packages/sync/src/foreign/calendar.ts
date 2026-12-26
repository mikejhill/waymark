/** @file iCalendar files, whose to-dos are tasks. */

import type { Due, Priority, TimeZone } from "@waymark/core";

import { ForeignTasks, type ForeignFile, type ForeignTask } from "./list.ts";
import { ReminderReader } from "./reminder-reader.ts";
import { DueReader, type ReadDue, type ReadReminders } from "./when.ts";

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

/** Reads calendar files as lists. */
export class CalendarReader {
  /** Kinds of entry that are no tasks. */
  static readonly #others: readonly string[] = ["VEVENT", "VJOURNAL"];

  readonly #zone: TimeZone;

  constructor(zone: TimeZone) {
    this.#zone = zone;
  }

  /** A calendar's to-dos as a list, or null when it has none. */
  read(source: string, name: string): ForeignFile | null {
    const { own, todos, others } = CalendarReader.#parse(source);
    const called = CalendarReader.#unescaped(
      CalendarReader.#firstOf(own, "X-WR-CALNAME"),
    );
    return todos.length === 0
      ? null
      : {
          lists: [
            {
              name: called === "" ? name : called,
              folder: null,
              description: "",
              sections: [],
              tasks: todos.map((todo, index) => this.#taskOf(todo, index)),
            },
          ],
          skipped: others,
        };
  }

  /** Split a line at the first colon that is not in quotes. */
  static #lineOf(line: string): Line {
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
  static #unescaped(value: string): string {
    return value.replace(/\\(.)/g, (_, escaped: string) =>
      escaped.toLowerCase() === "n" ? "\n" : escaped,
    );
  }

  /** A list whose items are split by commas that are not escaped. */
  static #itemsIn(value: string): string[] {
    return (value.match(/(?:\\.|[^,\\])+/g) ?? []).map((item) =>
      CalendarReader.#unescaped(item),
    );
  }

  /** Where a property goes: the calendar, the to-do, or the to-do an alarm is in; null for none. */
  static #targetOf(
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
  static #append(target: Properties, name: string, property: Property): void {
    const values = target.get(name);
    if (values === undefined) {
      target.set(name, [property]);
    } else {
      values.push(property);
    }
  }

  /** Read a file. */
  static #parse(source: string): Calendar {
    const own: Properties = new Map();
    const todos: Properties[] = [];
    const inside: string[] = [];
    let others = 0;
    // A line that starts with a space goes on from the one before.
    for (const text of source.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
      const { name, value, about } = CalendarReader.#lineOf(text);
      if (name === "BEGIN") {
        const what = value.toUpperCase();
        inside.push(what);
        if (what === "VTODO") {
          todos.push(new Map());
        }
        others += Number(CalendarReader.#others.includes(what));
        continue;
      }
      if (name === "END") {
        inside.pop();
        continue;
      }
      const todo: Properties = todos.at(-1) ?? new Map<string, Property[]>();
      const target = CalendarReader.#targetOf(inside, { own, todo }, name);
      if (target !== null) {
        CalendarReader.#append(target, name, { value, about });
      }
    }
    return { own, todos, others };
  }

  /** A priority from 1 to 9, where 0 is none, as one of Waymark's. */
  static #priorityOf(value: string): Priority {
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
  static #firstOf(properties: Properties, name: string): string {
    return properties.get(name)?.[0]?.value ?? "";
  }

  /** The name of the time zone a property is in; empty when it says none. */
  static #zoneIn({ about }: Property): string {
    return about.get("TZID") ?? "";
  }

  /** The days and times in a property, in words. */
  #daysIn(property: Property): string {
    const named = CalendarReader.#zoneIn(property);
    return property.value
      .split(",")
      .map((day) => DueReader.momentText(day, { zone: this.#zone, named }))
      .join(", ");
  }

  /** A line with the days in some properties; empty when there are none. */
  #daysLine(
    label: string,
    properties: readonly Property[] | undefined,
  ): string {
    return properties === undefined
      ? ""
      : `${label}: ${properties.map((property) => this.#daysIn(property)).join(", ")}`;
  }

  /** When a to-do is due, with what could not be said about it in words. */
  #dueOf(todo: Properties): ReadDue {
    const start = todo.get("DTSTART");
    const [at] = todo.get("DUE") ?? start ?? [];
    const rule = CalendarReader.#firstOf(todo, "RRULE");
    if (at === undefined) {
      return DueReader.read("", { zone: this.#zone, rule });
    }
    const { due, unread } = DueReader.read(at.value, {
      zone: this.#zone,
      named: CalendarReader.#zoneIn(at),
      rule,
    });
    const starts = this.#daysLine("Starts", start);
    return {
      due,
      unread: ForeignTasks.below(unread, [
        this.#daysLine("Except", todo.get("EXDATE")),
        this.#daysLine("Also", todo.get("RDATE")),
        starts === this.#daysLine("Starts", [at]) ? "" : starts,
      ]),
    };
  }

  /** When a to-do's alarms go off. Those that count from its start stay as text when it has one. */
  static #alarmsOf(todo: Properties, due: Due | null): ReadReminders {
    const triggers = todo.get("TRIGGER") ?? [];
    const fromStart = todo.has("DUE") && todo.has("DTSTART");
    const usable = ({ about }: Property): boolean =>
      due !== null && (!fromStart || about.get("RELATED") === "END");
    const { reminders, unread } = ReminderReader.read(
      triggers.filter(usable).map(({ value }) => value),
    );
    const others = triggers.filter((trigger) => !usable(trigger));
    return {
      reminders,
      unread: ForeignTasks.below(unread, [
        others.length === 0
          ? ""
          : `Alarms: ${others.map(({ value }) => value).join(", ")}`,
      ]),
    };
  }

  /** The to-do another is part of, or null. Other relations are not kept. */
  static #parentOf(todo: Properties): string | null {
    const parent = (todo.get("RELATED-TO") ?? []).find(
      ({ about }) =>
        (about.get("RELTYPE") ?? "PARENT").toUpperCase() === "PARENT",
    );
    return parent?.value ?? null;
  }

  /** The task a to-do is. */
  #taskOf(todo: Properties, index: number): ForeignTask {
    const get = (name: string): string => CalendarReader.#firstOf(todo, name);
    const { due, unread } = this.#dueOf(todo);
    const alarms = CalendarReader.#alarmsOf(todo, due);
    const place = CalendarReader.#unescaped(get("LOCATION"));
    const done =
      todo.has("COMPLETED") || get("STATUS").toUpperCase() === "COMPLETED";
    return {
      ...ForeignTasks.plain(
        todo.has("UID") ? get("UID") : `to-do ${String(index)}`,
        CalendarReader.#unescaped(get("SUMMARY")),
      ),
      parentId: CalendarReader.#parentOf(todo),
      description: ForeignTasks.below(
        CalendarReader.#unescaped(get("DESCRIPTION")),
        [
          unread,
          alarms.unread,
          place === "" ? "" : `Location: ${place}`,
          get("URL"),
        ],
      ),
      priority: CalendarReader.#priorityOf(get("PRIORITY")),
      labels: (todo.get("CATEGORIES") ?? []).flatMap(({ value }) =>
        CalendarReader.#itemsIn(value),
      ),
      due,
      reminders: alarms.reminders,
      completedAt: done ? get("COMPLETED") : null,
    };
  }
}
