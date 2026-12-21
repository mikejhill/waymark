/** @file The parsing and query context for the current user, built from the workspace state. */

import {
  DatePattern,
  type LineContext,
  type PlainDate,
  type QueryContext,
  type TimeZone,
} from "@waymark/core";

import { membersOf } from "../access.js";
import { dateFormatOf, dateOrderOf, weekStartOf } from "../settings.js";
import type { WorkspaceState } from "../state.js";
import { live, projectNamed } from "./entities.js";

/** The calendar date of an instant in a time zone; the device's when none is given. */
export function localDate(now: Date, zone?: TimeZone): PlainDate {
  return zone === undefined
    ? {
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        day: now.getDate(),
      }
    : zone.local(now.getTime()).date;
}

/** Minutes since midnight in a time zone; the device's when none is given. */
export function localMinutes(now: Date, zone?: TimeZone): number {
  return zone === undefined
    ? now.getHours() * 60 + now.getMinutes()
    : zone.local(now.getTime()).minutes;
}

/** Live (not trashed or archived) project names, and section names by lowercase project name; "" holds the default project's. */
function names(
  state: WorkspaceState,
  defaultProjectId: string | null,
  meant: ReadonlySet<string>,
): Pick<LineContext, "projects" | "sections"> {
  const projects = [...state.project.values()].filter(
    (p) => p.deletedAt === null && p.archivedAt === null,
  );
  const sections = new Map<string, string[]>();
  for (const section of state.section.values()) {
    const project = state.project.get(section.projectId);
    const isMeant = meant.has(section.projectId);
    if (project !== undefined && isMeant && section.deletedAt === null) {
      const key = project.name.toLowerCase();
      sections.set(key, [...(sections.get(key) ?? []), section.name]);
    }
  }
  const fallback =
    projects.find((p) => p.id === defaultProjectId) ??
    projects.find((p) => p.isInbox);
  sections.set(
    "",
    live(state.section)
      .filter((section) => section.projectId === fallback?.id)
      .map((section) => section.name),
  );
  return { projects: projects.map((p) => p.name), sections };
}

/** Names `+` can give tasks to, by lowercase project name; "" holds the default project's. */
function peopleNames(
  state: WorkspaceState,
  defaultProjectId: string | null,
  meant: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const people = new Map<string, readonly string[]>();
  for (const project of state.project.values()) {
    const names = membersOf(state, project.id).map(({ name }) => name);
    if (project.deletedAt === null && names.length > 0) {
      if (meant.has(project.id)) {
        people.set(project.name.toLowerCase(), [...names, "me"]);
      }
      if (project.id === defaultProjectId) {
        people.set("", [...names, "me"]);
      }
    }
  }
  return people;
}

/** The project each name stands for, where several have the same one. */
function meantProjects(
  state: WorkspaceState,
  atHand: string | null,
): ReadonlySet<string> {
  const names = new Set(
    live(state.project).map(({ name }) => name.toLowerCase()),
  );
  return new Set(
    [...names].flatMap((name) => projectNamed(state, name, atHand)?.id ?? []),
  );
}

/** The context the task line parser needs; `/section` alone looks in the default project, else the Inbox. */
export function lineContextFor(
  state: WorkspaceState,
  now: Date,
  disabled: readonly number[] = [],
  defaultProjectId: string | null = null,
  zone?: TimeZone,
  atHand: string | null = defaultProjectId,
): LineContext {
  const meant = meantProjects(state, atHand);
  const format = dateFormatOf(state);
  return {
    today: localDate(now, zone),
    nowMinutes: localMinutes(now, zone),
    dateOrder: dateOrderOf(state),
    datePattern: format instanceof DatePattern ? format : undefined,
    weekStart: weekStartOf(state),
    disabled,
    ...names(state, defaultProjectId, meant),
    people: peopleNames(state, defaultProjectId, meant),
    labels: [...state.label.values()].flatMap(({ name, deletedAt }) =>
      deletedAt === null ? [name] : [],
    ),
  };
}

/** The context queries are evaluated in. */
export function queryContextFor(
  state: WorkspaceState,
  now: Date,
  zone?: TimeZone,
): QueryContext {
  return {
    today: localDate(now, zone),
    projects: state.project,
    sections: state.section,
    teams: new Map([...state.team.values()].map((t) => [t.id, t.name])),
    comments: commentTextByTask(state),
    userId: state.userId,
    people: new Map(
      [...state.member.values()].map(({ userId, name }) => [userId, name]),
    ),
  };
}

/** The text of each task's live comments, for search. */
export function commentTextByTask(
  state: WorkspaceState,
): ReadonlyMap<string, string> {
  const texts = new Map<string, string>();
  for (const comment of state.comment.values()) {
    if (comment.deletedAt === null && comment.taskId !== null) {
      const names = comment.attachments.map((file) => file.name).join("\n");
      const previous = texts.get(comment.taskId);
      const text = `${comment.body}\n${names}`;
      texts.set(
        comment.taskId,
        previous === undefined ? text : `${previous}\n${text}`,
      );
    }
  }
  return texts;
}
