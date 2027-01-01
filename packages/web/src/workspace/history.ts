/** @file How the history reads: entries by day, in sentences, and as Markdown to take along. */

import {
  ActivityText,
  Dates,
  type Activity,
  type ActivityEvent,
  type Member,
  type PlainDate,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import type { DateText } from "./date-text.ts";

/** One entry in words, around the title it is about. */
export interface HistoryLine {
  readonly entry: Activity;
  readonly time: string;
  readonly who: string;
  readonly before: string;
  readonly after: string;
}

/** The entries of one day. */
export interface HistoryDay {
  readonly key: string;
  readonly title: string;
  readonly lines: readonly HistoryLine[];
}

/** Writes the history for reading. */
export class HistoryText {
  /** What people can narrow the history to, and what each is called. */
  static readonly eventNames: readonly (readonly [ActivityEvent, string])[] = [
    ["completed", "Completed"],
    ["added", "Added"],
    ["changed", "Changed"],
    ["moved", "Moved"],
    ["commented", "Commented"],
    ["reopened", "Reopened"],
    ["archived", "Archived"],
    ["unarchived", "Unarchived"],
    ["deleted", "Deleted"],
    ["restored", "Restored"],
    ["joined", "Joined"],
    ["left", "Left"],
  ];

  /** Group entries, newest first, by the day they happened where the account is. */
  static days(
    entries: readonly Activity[],
    userId: string | null,
    today: PlainDate,
    dates: DateText,
  ): HistoryDay[] {
    const days = new Map<string, HistoryLine[]>();
    for (const entry of entries) {
      const at = new Date(entry.at);
      // Only a day, when nobody knows the time. It is the same day for everyone.
      const isDayOnly = !entry.at.includes("T");
      const key = isDayOnly ? entry.at : Dates.format(dates.dayOf(at));
      const line: HistoryLine = {
        entry,
        time: isDayOnly ? "" : dates.time(at),
        who: entry.actorId === userId ? "You" : entry.actor,
        ...ActivityText.phrase({
          ...entry,
          detail: HistoryText.#detailOf(entry, dates),
        }),
      };
      days.set(key, [...(days.get(key) ?? []), line]);
    }
    // A day without a time can come after an instant that was already the day before, here.
    const newestFirst = [...days].sort(([a], [b]) => (a < b ? 1 : -1));
    return newestFirst.map(([key, lines]) => ({
      key,
      title: dates.heading(Dates.parse(key), today),
      lines,
    }));
  }

  /** The history as a Markdown document. */
  static markdown(
    title: string,
    days: readonly HistoryDay[],
    state: WorkspaceState,
  ): string {
    const lineOf = ({
      time,
      who,
      before,
      after,
      entry,
    }: HistoryLine): string => {
      const project = state.project.get(entry.projectId)?.name;
      const where =
        project === undefined || project === entry.title
          ? ""
          : ` (${HistoryText.#plain(project)})`;
      return `- ${time === "" ? "" : `${time}: `}${HistoryText.#plain(who)} ${HistoryText.#plain(before)} **${HistoryText.#plain(entry.title)}**${HistoryText.#plain(after)}${where}`;
    };
    return `${[
      `# ${HistoryText.#plain(title)}`,
      ...days.map((day) =>
        [`## ${day.title}`, "", ...day.lines.map(lineOf)].join("\n"),
      ),
    ].join("\n\n")}\n`;
  }

  /** Everyone the user shares something with, themselves included, by name. */
  static peopleIn(
    state: WorkspaceState,
    user: { readonly id: string; readonly name: string },
  ): Pick<Member, "userId" | "name">[] {
    const people = new Map([[user.id, user.name]]);
    for (const { userId, name } of state.member.values()) {
      people.set(userId, name);
    }
    return [...people]
      .map(([userId, name]) => ({ userId, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** What there is to say about an entry; the day a task was done as the account writes dates, with its year when that was another. */
  static #detailOf({ event, detail, at }: Activity, dates: DateText): string {
    return event === "completed" && detail !== ""
      ? dates.weekday(Dates.parse(detail), dates.dayOf(new Date(at)).year)
      : detail;
  }

  /** Keep text from being read as Markdown. */
  static #plain(text: string): string {
    return text.replaceAll(/[\\`*_[\]<>#|]/g, "\\$&");
  }
}
