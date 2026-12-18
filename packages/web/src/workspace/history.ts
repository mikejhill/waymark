/** @file How the history reads: entries by day, in sentences, and as Markdown to take along. */

import {
  activityPhrase,
  formatIsoDate,
  formatTimeShort,
  parseIsoDate,
  type Activity,
  type ActivityEvent,
  type Member,
  type PlainDate,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { localDate, localMinutes } from "./context.js";
import { dayHeading } from "./display.js";

/** What people can narrow the history to, and what each is called. */
export const EVENT_NAMES: readonly (readonly [ActivityEvent, string])[] = [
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

/** Group entries, newest first, by the local day they happened. */
export function historyDays(
  entries: readonly Activity[],
  userId: string | null,
  today: PlainDate,
): HistoryDay[] {
  const days = new Map<string, HistoryLine[]>();
  for (const entry of entries) {
    const at = new Date(entry.at);
    const key = formatIsoDate(localDate(at));
    const line: HistoryLine = {
      entry,
      time: formatTimeShort(localMinutes(at)),
      who: entry.actorId === userId ? "You" : entry.actor,
      ...activityPhrase(entry),
    };
    days.set(key, [...(days.get(key) ?? []), line]);
  }
  return [...days].map(([key, lines]) => ({
    key,
    title: dayHeading(parseIsoDate(key), today),
    lines,
  }));
}

/** Keep text from being read as Markdown. */
function plain(text: string): string {
  return text.replaceAll(/[\\`*_[\]<>#|]/g, "\\$&");
}

/** The history as a Markdown document. */
export function historyMarkdown(
  title: string,
  days: readonly HistoryDay[],
  state: WorkspaceState,
): string {
  const lineOf = ({ time, who, before, after, entry }: HistoryLine): string => {
    const project = state.project.get(entry.projectId)?.name;
    const where =
      project === undefined || project === entry.title
        ? ""
        : ` (${plain(project)})`;
    return `- ${time}: ${plain(who)} ${plain(before)} **${plain(entry.title)}**${plain(after)}${where}`;
  };
  return `${[
    `# ${plain(title)}`,
    ...days.map((day) =>
      [`## ${day.title}`, "", ...day.lines.map(lineOf)].join("\n"),
    ),
  ].join("\n\n")}\n`;
}

/** Everyone the user shares something with, themselves included, by name. */
export function peopleIn(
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
