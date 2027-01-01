/** @file Writes down when a task was done before it was in Waymark, which changes nothing but the history. */

import { Dates, type Task, type TimeZone } from "@waymark/core";
import { Access, AccountSettings, type WorkspaceState } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { ActivityRow, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";

/** One time a task was done: on a day, or at an instant where that is known. */
export interface PastCompletion {
  readonly on?: string | undefined;
  readonly at?: string | undefined;
  /** Who did it; the one who says so when left out. */
  readonly by?: string | undefined;
}

/** What came of it. */
export interface PastResult {
  readonly recorded: number;
  /** Those that were there already. */
  readonly skipped: number;
}

/** When something was done, as the history keeps it. */
type Moment = Pick<ActivityRow, "at" | "actorId" | "detail">;

/**
 * Adds past completions to the history and to the count behind Progress. It moves no due date,
 * completes nothing, and tells nobody: no notification, no reminder, and no webhook.
 */
export class PastCompletions {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;

  constructor(store: SqliteStore, workspace: WorkspaceService, clock: Clock) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
  }

  /** Write down all of them or none. Those that are there already are passed over, so it can be sent again. */
  record(
    userId: string,
    task: Task,
    completions: readonly PastCompletion[],
  ): PastResult {
    const state = this.#workspace.state(userId);
    const people = PastCompletions.#peopleOf(state, task);
    const zone = new AccountSettings(state).timeZone();
    return this.#workspace.transactions.run(() => {
      const { activity } = this.#store;
      const known = new Set([
        ...activity
          .completionsOf(task.id)
          .flatMap((row) => PastCompletions.#keysOf(row, zone)),
        // The days as they were counted: the account may have been in another time zone.
        ...activity
          .daysOf(task.id)
          .map(({ userId: by, day }) => `${by} ${day}`),
      ]);
      let recorded = 0;
      // Instants first: a day that one of them is on says nothing more, in whatever order they came.
      const ordered = completions.toSorted(
        (a, b) => Number(a.at === undefined) - Number(b.at === undefined),
      );
      for (const { on, at, by = userId } of ordered) {
        if (!people.has(by)) {
          throw new HttpError(
            400,
            "badRequest",
            `by: nobody in this project has the id ${by}`,
          );
        }
        const moment = this.#momentOf({ on, at }, by, zone);
        const keys = PastCompletions.#keysOf(moment, zone);
        // A day without a time is known by any completion on it; an instant only by itself.
        const key = (on === undefined ? keys[0] : keys[1]) ?? "";
        if (known.has(key)) {
          continue;
        }
        for (const each of keys) {
          known.add(each);
        }
        this.#write(task, moment, zone);
        recorded += 1;
      }
      return { recorded, skipped: completions.length - recorded };
    });
  }

  /** Who can have done it: the people of the project, for someone who may change what is in it. */
  static #peopleOf(state: WorkspaceState, task: Task): ReadonlySet<string> {
    const access = new Access(state);
    const role = access.roleOf(task.projectId, state.userId);
    if (role === "viewer" || role === "commenter") {
      throw new HttpError(
        403,
        "forbidden",
        "You can see this task, but not change it",
      );
    }
    return new Set([
      state.userId,
      ...access.membersOf(task.projectId).map((member) => member.userId),
    ]);
  }

  /** When it was: a day alone is kept as that, as no instant is on the same day everywhere. */
  #momentOf(
    { on, at }: Pick<PastCompletion, "on" | "at">,
    actorId: string,
    zone: TimeZone,
  ): Moment {
    const now = this.#clock.now().getTime();
    const isLate =
      on === undefined
        ? Date.parse(at ?? "") > now
        : on > Dates.format(zone.local(now).date);
    if (isLate) {
      throw new HttpError(
        400,
        "badRequest",
        `${on ?? at ?? ""} is still to come`,
      );
    }
    return {
      at: on ?? new Date(at ?? "").toISOString(),
      actorId,
      detail: "",
    };
  }

  /** What a completion is known by: its instant, and its day, each with who did it. */
  static #keysOf({ at, actorId, detail }: Moment, zone: TimeZone): string[] {
    const day = PastCompletions.#dayOf({ at, detail }, zone);
    return [`${actorId} ${at}`, `${actorId} ${day}`];
  }

  /** The day of a completion: the one that was given, or that of its instant. */
  static #dayOf(
    { at, detail }: Pick<Moment, "at" | "detail">,
    zone: TimeZone,
  ): string {
    if (detail !== "") {
      return detail;
    }
    return at.includes("T")
      ? Dates.format(zone.local(Date.parse(at)).date)
      : at;
  }

  /** Keep one, in the history and in the count. */
  #write(task: Task, moment: Moment, zone: TimeZone): void {
    const { actorId } = moment;
    this.#store.activity.insert({
      ...moment,
      actor: this.#store.users.find({ id: actorId })?.name ?? "",
      event: "completed",
      kind: "task",
      entityId: task.id,
      projectId: task.projectId,
      taskId: task.id,
      title: task.title,
    });
    this.#store.activity.insertCompletion(
      { userId: actorId, day: PastCompletions.#dayOf(moment, zone) },
      task.id,
      task.projectId,
      true,
    );
  }
}
