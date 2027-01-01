/** @file The parsing and query context for the current user, built from the workspace state. */

import {
  DatePattern,
  type LineContext,
  type PlainDate,
  type QueryContext,
} from "@waymark/core";

import { Access } from "../access.ts";
import { FocusMarks } from "../focus.ts";
import { AccountSettings } from "../settings.ts";
import type { WorkspaceState } from "../state.ts";
import { Lookup } from "./entities.ts";

/** Gives parsers the names and dates of a workspace. */
export class ReadingContexts {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The calendar date of a moment where the account is, whatever device it is read on. */
  localDate(at: Date): PlainDate {
    return new AccountSettings(this.#state).timeZone().local(at.getTime()).date;
  }

  /** Minutes since midnight of a moment where the account is. */
  localMinutes(at: Date): number {
    return new AccountSettings(this.#state).timeZone().local(at.getTime())
      .minutes;
  }

  /** The context the task line parser needs; `/section` alone looks in the default project, else the Inbox. */
  forLine(
    now: Date,
    disabled: readonly number[] = [],
    defaultProjectId: string | null = null,
    atHand: string | null = defaultProjectId,
  ): LineContext {
    const meant = this.#meantProjects(atHand);
    const format = new AccountSettings(this.#state).dateFormat();
    return {
      today: this.localDate(now),
      nowMinutes: this.localMinutes(now),
      dateOrder: new AccountSettings(this.#state).dateOrder(),
      datePattern: format instanceof DatePattern ? format : undefined,
      weekStart: new AccountSettings(this.#state).weekStart(),
      disabled,
      ...this.#names(defaultProjectId, meant),
      people: this.#peopleNames(defaultProjectId, meant),
      labels: [...this.#state.label.values()].flatMap(({ name, deletedAt }) =>
        deletedAt === null ? [name] : [],
      ),
      teams: [...this.#state.team.values()].map(({ name }) => name),
    };
  }

  /** The context queries are evaluated in. */
  forQuery(now: Date): QueryContext {
    return {
      today: this.localDate(now),
      zone: new AccountSettings(this.#state).timeZone(),
      projects: this.#state.project,
      sections: this.#state.section,
      teams: new Map([...this.#state.team.values()].map((t) => [t.id, t.name])),
      focus: new FocusMarks(this.#state, this.localDate(now)).ids(),
      comments: this.#commentTextByTask(),
      userId: this.#state.userId,
      people: new Map(
        [...this.#state.member.values()].map(({ userId, name }) => [
          userId,
          name,
        ]),
      ),
    };
  }

  /** Live (not trashed or archived) project names, and section names by lowercase project name; "" holds the default project's. */
  #names(
    defaultProjectId: string | null,
    meant: ReadonlySet<string>,
  ): Pick<LineContext, "projects" | "sections"> {
    const projects = [...this.#state.project.values()].filter(
      (p) => p.deletedAt === null && p.archivedAt === null,
    );
    const sections = new Map<string, string[]>();
    for (const section of this.#state.section.values()) {
      const project = this.#state.project.get(section.projectId);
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
      Lookup.live(this.#state.section)
        .filter((section) => section.projectId === fallback?.id)
        .map((section) => section.name),
    );
    return { projects: projects.map((p) => p.name), sections };
  }

  /** Names `+` can give tasks to, by lowercase project name; "" holds the default project's. */
  #peopleNames(
    defaultProjectId: string | null,
    meant: ReadonlySet<string>,
  ): ReadonlyMap<string, readonly string[]> {
    const people = new Map<string, readonly string[]>();
    for (const project of this.#state.project.values()) {
      const names = new Access(this.#state)
        .membersOf(project.id)
        .map(({ name }) => name);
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
  #meantProjects(atHand: string | null): ReadonlySet<string> {
    const names = new Set(
      Lookup.live(this.#state.project).map(({ name }) => name.toLowerCase()),
    );
    return new Set(
      [...names].flatMap(
        (name) => new Lookup(this.#state).projectNamed(name, atHand)?.id ?? [],
      ),
    );
  }

  /** The text of each task's live comments, for search. */
  #commentTextByTask(): ReadonlyMap<string, string> {
    const texts = new Map<string, string>();
    for (const comment of this.#state.comment.values()) {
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
}
