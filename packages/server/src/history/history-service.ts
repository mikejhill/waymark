/** @file Reads the history of the projects and teams a person has. */

import {
  ActivityText,
  type Activity,
  type ActivityKind,
  type DayTally,
  type HistoryFilter,
  type HistoryPage,
} from "@waymark/core";

import type { ActivityRow, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";

/** Entries in one page. */
const PAGE_SIZE = 50;

const KINDS: ReadonlySet<string> = new Set<ActivityKind>([
  "task",
  "section",
  "project",
  "comment",
  "member",
]);

/** True when a stored kind is one the history writes. */
function isKind(text: string): text is ActivityKind {
  return KINDS.has(text);
}

/** Decode a stored entry, or nothing when a newer version wrote it. */
function decode(row: ActivityRow): Activity[] {
  const { event, kind } = row;
  return ActivityText.isEvent(event) && isKind(kind)
    ? [{ ...row, event, kind }]
    : [];
}

/** Serves the history. */
export class HistoryService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;

  constructor(store: SqliteStore, workspace: WorkspaceService) {
    this.#store = store;
    this.#workspace = workspace;
  }

  /** How many tasks a user completed, by day and project. */
  completions(userId: string): readonly DayTally[] {
    return this.#store.completionTallies(userId);
  }

  /** Everything a user may see, newest first. */
  all(userId: string): Activity[] {
    const entries: Activity[] = [];
    let before: number | null = null;
    for (;;) {
      const page = this.read(userId, {
        projectId: null,
        taskId: null,
        actorId: null,
        event: null,
        before,
      });
      entries.push(...page.entries);
      const last = page.entries.at(-1);
      if (!page.more || last === undefined) {
        return entries;
      }
      before = last.seq;
    }
  }

  /** One page of what a user may see: the history of every project and team they have now. */
  read(userId: string, filter: HistoryFilter): HistoryPage {
    const state = this.#workspace.state(userId);
    const visible = [...state.project.keys(), ...state.team.keys()];
    const { projectId, ...rest } = filter;
    const rows = this.#store.activity({
      ...rest,
      projectIds:
        projectId === null ? visible : visible.filter((id) => id === projectId),
      limit: PAGE_SIZE + 1,
    });
    return {
      entries: rows.slice(0, PAGE_SIZE).flatMap(decode),
      more: rows.length > PAGE_SIZE,
    };
  }
}
