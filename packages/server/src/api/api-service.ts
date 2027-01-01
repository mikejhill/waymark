/** @file What the public API does: the same actions as the app, for one user at a time. */

import {
  AccountSettings,
  EntityActions,
  LabelActions,
  WorkspaceStates,
} from "@waymark/sync";

import type { FileService } from "../files/index.ts";
import {
  PastCompletions,
  type PastCompletion,
  type PastResult,
} from "../history/index.ts";
import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { CommentApi } from "./comment-api.ts";
import { Edits } from "./edits.ts";
import { FileApi } from "./file-api.ts";
import { Finder, type Kind } from "./finder.ts";
import { LabelApi } from "./label-api.ts";
import { ProjectApi } from "./project-api.ts";
import { SectionApi } from "./section-api.ts";
import { TaskApi } from "./task-api.ts";

/** What `ApiService` works with. */
export interface ApiServiceDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly files: FileService;
  readonly clock: Clock;
}

/** Runs the API's operations. */
export class ApiService {
  readonly tasks: TaskApi;
  readonly projects: ProjectApi;
  readonly sections: SectionApi;
  readonly labels: LabelApi;
  readonly comments: CommentApi;
  readonly files: FileApi;

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #edits: Edits;
  readonly #past: PastCompletions;

  constructor({ store, workspace, files, clock }: ApiServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    const edits = new Edits(workspace, clock);
    this.#edits = edits;
    this.#past = new PastCompletions(store, workspace, clock);
    this.tasks = new TaskApi(workspace, edits);
    this.projects = new ProjectApi(workspace, edits);
    this.sections = new SectionApi(workspace, edits);
    this.labels = new LabelApi(workspace, edits);
    this.files = new FileApi(workspace, files);
    this.comments = new CommentApi(workspace, edits, this.files, (id) =>
      this.#nameOf(id),
    );
  }

  /** Move something to the trash, where it stays for 30 days. */
  remove(userId: string, kind: Kind, id: string): void {
    this.#edits.act(userId, (context) => {
      new Finder(context.state).find(kind, id);
      const label = kind === "label" ? context.state.label.get(id) : undefined;
      return label === undefined
        ? new EntityActions(context).trash(kind, id)
        : new LabelActions(context).delete(label);
    });
  }

  /** Write down when a task was done before, which changes only its history. */
  recordPast(
    userId: string,
    taskId: string,
    completions: readonly PastCompletion[],
  ): PastResult & { readonly id: string } {
    const task = new Finder(this.#workspace.state(userId)).find("task", taskId);
    return { id: taskId, ...this.#past.record(userId, task, completions) };
  }

  /** What a user is called. */
  #nameOf(userId: string): string | null {
    return this.#store.users.find({ id: userId })?.name ?? null;
  }

  /** Who the token stands for. */
  user(userId: string): object {
    const state = this.#workspace.state(userId);
    return {
      id: userId,
      name: this.#nameOf(userId) ?? "",
      timeZone: new AccountSettings(state).timeZoneName() ?? "UTC",
      inboxId: WorkspaceStates.inboxOf(state)?.id ?? "",
    };
  }
}
