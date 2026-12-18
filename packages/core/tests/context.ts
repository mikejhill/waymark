/** @file Shared test fixtures: a fixed "today" and the names the parser knows. */

import type {
  LineContext,
  PlainDate,
  Project,
  Section,
  Task,
} from "../src/index.js";

/** Thursday, 17 December 2026. */
export const TODAY: PlainDate = { year: 2026, month: 12, day: 17 };

/** A line context with a fixed today, a few projects, and their sections. */
export function lineContext(overrides: Partial<LineContext> = {}): LineContext {
  return {
    today: TODAY,
    nowMinutes: 10 * 60 + 20,
    dateOrder: "mdy",
    weekStart: 1,
    projects: ["Inbox", "Home", "Home Improvement", "Work"],
    sections: new Map([
      ["home", ["Errands", "Garden"]],
      ["work", ["Meetings"]],
    ]),
    ...overrides,
  };
}

/** A task with defaults for every field. */
export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    title: "Task",
    description: "",
    projectId: "inbox",
    sectionId: null,
    parentId: null,
    order: "V",
    priority: 4,
    labels: [],
    due: null,
    deadline: null,
    durationMinutes: null,
    uncompletable: false,
    completedAt: null,
    completionCount: 0,
    collapsed: false,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}

/** A project with defaults for every field. */
export function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "inbox",
    name: "Inbox",
    description: "",
    color: "slate",
    parentId: null,
    order: "V",
    isInbox: false,
    favorite: false,
    archivedAt: null,
    collapsed: false,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}

/** A section with defaults for every field. */
export function makeSection(overrides: Partial<Section> = {}): Section {
  return {
    id: "s1",
    projectId: "home",
    name: "Errands",
    order: "V",
    archivedAt: null,
    collapsed: false,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}
