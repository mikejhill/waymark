/** @file Reminders for a phone, which sets its own alarms for them, and what is answered there. */

import { randomUUID } from "node:crypto";

import {
  InlineText,
  Dates,
  NewsText,
  TimeOfDay,
  type Notification,
  type Task,
} from "@waymark/core";
import {
  AccountSettings,
  CommandError,
  EntityActions,
  Snoozing,
  TaskActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { DueNotices } from "./due-notices.ts";
import type { ReminderService } from "./reminder-service.ts";

/** One notification, as a phone shows it. */
export interface PhoneNotice {
  readonly id: string;
  /** When it goes off, or did. */
  readonly at: string;
  readonly title: string;
  readonly body: string;
  /** The task to open when it is pressed. */
  readonly taskId: string | null;
  /**
   * How often the task was completed so far, to be sent back with `complete`; null when it cannot be
   * completed from the notification.
   */
  readonly completions: number | null;
  /** Whether it can be put off. News of what others did cannot. */
  readonly snoozable: boolean;
}

/** What a phone needs to notify on its own for a while. */
export interface PhoneNotices {
  /** Went off already, and nobody has read it. */
  readonly waiting: readonly PhoneNotice[];
  /** To go off within the time asked for, soonest first. */
  readonly coming: readonly PhoneNotice[];
}

/** What someone did with a notification on the phone. */
export type Answer =
  | { readonly action: "read" }
  | { readonly action: "complete"; readonly completions: number }
  | { readonly action: "snooze"; readonly until: Date }
  | {
      readonly action: "snooze";
      readonly phrase: string;
      /** When it was written, as it can arrive much later, and more than once; null for now. */
      readonly at: Date | null;
    };

/** Says what a phone should notify of, and takes the answers. */
export class PhoneReminders {
  static readonly #msPerHour = 3_600_000;
  /** What nobody read for longer than this is left to the list in Waymark. */
  static readonly #waitingMs = 24 * PhoneReminders.#msPerHour;

  /** How many snoozes to remember; far more than wait on phones for a connection. */
  static readonly #remembered = 1_000;

  /** The snoozes that were done, oldest first. One whose reply got lost is sent again. */
  readonly #done = new Set<string>();
  readonly #workspace: WorkspaceService;
  readonly #reminders: ReminderService;
  readonly #clock: Clock;

  constructor(
    workspace: WorkspaceService,
    reminders: ReminderService,
    clock: Clock,
  ) {
    this.#workspace = workspace;
    this.#reminders = reminders;
    this.#clock = clock;
  }

  /** What a user's phone should notify of, now and in the hours to come. */
  list(userId: string, hours: number): PhoneNotices {
    // A phone asks the moment its alarm goes off. What came due since the last check is no longer to
    // come, and would be missing from the answer.
    const now = this.#clock.now().getTime();
    this.#reminders.checkFor(userId, now);
    const state = this.#workspace.state(userId);
    const until = now + hours * PhoneReminders.#msPerHour;
    const waiting = [...state.notification.values()].filter(
      (notification) =>
        PhoneReminders.#isWaiting(state, notification) &&
        Date.parse(notification.at) > now - PhoneReminders.#waitingMs,
    );
    return {
      waiting: PhoneReminders.#inOrder(state, waiting),
      coming: PhoneReminders.#inOrder(
        state,
        PhoneReminders.#coming(state, now, until),
      ),
    };
  }

  /**
   * Do what someone chose on the phone. Sent twice, it is done once.
   * @throws HttpError when there is no such notification, or yet, or the time is not one to come.
   */
  answer(userId: string, id: string, answer: Answer): void {
    this.#reminders.checkFor(userId, this.#clock.now().getTime());
    const mark = PhoneReminders.#markOf(answer);
    const key = mark === null ? null : JSON.stringify([userId, id, mark]);
    if (key !== null && this.#done.has(key)) {
      return;
    }
    try {
      this.#workspace.act(userId, (state) => {
        const notification = state.notification.get(id);
        if (notification?.deletedAt !== null) {
          throw new HttpError(404, "notFound", "No such notification");
        }
        const context = { state, now: this.#clock.now(), newId: randomUUID };
        return PhoneReminders.#commands(context, notification, answer);
      });
    } catch (error: unknown) {
      throw error instanceof CommandError
        ? new HttpError(400, "badRequest", error.message)
        : error;
    }
    if (key !== null) {
      this.#remember(key);
    }
  }

  /** Remember a snooze, and forget the oldest when there are many. */
  #remember(key: string): void {
    this.#done.add(key);
    const [oldest] = this.#done;
    if (this.#done.size > PhoneReminders.#remembered && oldest !== undefined) {
      this.#done.delete(oldest);
    }
  }

  /** What tells a snooze from every other of the same notification; null when nothing does. */
  static #markOf(answer: Answer): string | null {
    if (answer.action !== "snooze") {
      return null;
    }
    if ("until" in answer) {
      return answer.until.toISOString();
    }
    return answer.at === null
      ? null
      : `${answer.at.toISOString()} ${answer.phrase}`;
  }

  /** The changes an answer asks for. */
  static #commands(
    context: ActionContext,
    notification: Notification,
    answer: Answer,
  ): Command[] {
    if (answer.action === "snooze") {
      return PhoneReminders.#snooze(context, notification, answer);
    }
    const read =
      notification.readAt === null
        ? [
            PhoneReminders.#change(context, notification, {
              readAt: context.now.toISOString(),
            }),
          ]
        : [];
    const task = context.state.task.get(notification.taskId ?? "");
    // Completed since, here or elsewhere: a repeating task has gone on, and must not do so again.
    return answer.action === "complete" &&
      task !== undefined &&
      PhoneReminders.#completions(task) === answer.completions
      ? [...new TaskActions(context).toggleComplete(task), ...read]
      : read;
  }

  /** The change that puts a notification off. */
  static #snooze(
    context: ActionContext,
    notification: Notification,
    answer: Extract<Answer, { action: "snooze" }>,
  ): Command[] {
    const until =
      "until" in answer
        ? answer.until
        : new Snoozing(context.state).until(
            PhoneReminders.#earlier(answer.at, context.now),
            answer.phrase,
          );
    if (until === null) {
      throw new HttpError(
        400,
        "badRequest",
        "Write a time to come, such as 2h or tomorrow 9am",
      );
    }
    const at = until.toISOString();
    if (until > context.now) {
      return [
        PhoneReminders.#change(context, notification, { snoozedUntil: at }),
      ];
    }
    // The answer is late, and that time is over. It may be back already, or someone read it or put it
    // off elsewhere since, which counts.
    const isSettled =
      Date.parse(notification.at) >= until.getTime() ||
      notification.readAt !== null ||
      notification.snoozedUntil !== null;
    return isSettled
      ? []
      : [
          PhoneReminders.#change(context, notification, {
            at,
          }),
        ];
  }

  /** When something was written: not later than now, whatever the phone's clock says. */
  static #earlier(at: Date | null, now: Date): Date {
    return at !== null && at < now ? at : now;
  }

  /** A change to a notification. */
  static #change(
    context: ActionContext,
    { id }: Notification,
    changes: Partial<Pick<Notification, "at" | "readAt" | "snoozedUntil">>,
  ): Command {
    return new EntityActions(context).update({
      kind: "notification",
      id,
      changes,
    });
  }

  /** Whether a notification went off and still asks for attention. */
  static #isWaiting(
    state: WorkspaceState,
    { taskId, readAt, snoozedUntil, deletedAt, event }: Notification,
  ): boolean {
    if (deletedAt !== null || readAt !== null || snoozedUntil !== null) {
      return false;
    }
    if (taskId === null) {
      return true;
    }
    const task = state.task.get(taskId);
    // A reminder of what is done by now has nothing left to say.
    const isOver = event === undefined && task?.completedAt !== null;
    return task?.deletedAt === null && !isOver;
  }

  /** What goes off in a span of time, as it is known now. */
  static #coming(
    state: WorkspaceState,
    after: number,
    until: number,
  ): Notification[] {
    // The daily plan counts what is due on its own day, so each one ends a span.
    const ends = [...PhoneReminders.#planTimes(state, after, until), until];
    return ends.flatMap((end, index) =>
      new DueNotices(state, { after: ends[index - 1] ?? after, until: end })
        .commands()
        .flatMap((command) => PhoneReminders.#resultOf(state, command, after)),
    );
  }

  /** The notification as a command leaves it; none for one that was due before. */
  static #resultOf(
    { notification }: WorkspaceState,
    command: Command,
    after: number,
  ): Notification[] {
    if (command.type === "put" && command.target.kind === "notification") {
      return [command.target.value];
    }
    if (command.type === "update" && command.target.kind === "notification") {
      const before = notification.get(command.target.id);
      const at = before?.snoozedUntil ?? null;
      return before === undefined || at === null || Date.parse(at) <= after
        ? []
        : [{ ...before, at }];
    }
    return [];
  }

  /** When the daily plan arrives within a span, soonest first. */
  static #planTimes(
    state: WorkspaceState,
    after: number,
    until: number,
  ): number[] {
    const settings = new AccountSettings(state);
    const time = settings.dailyPlan();
    if (time === null) {
      return [];
    }
    const zone = settings.timeZone();
    const last = zone.local(until).date;
    const times: number[] = [];
    for (
      let day = zone.local(after).date;
      Dates.compare(day, last) <= 0;
      day = Dates.addDays(day, 1)
    ) {
      times.push(zone.instant(day, TimeOfDay.parse(time)));
    }
    return times.filter((at) => at > after && at < until);
  }

  /** Notifications as the phone shows them, soonest first and each once. */
  static #inOrder(
    state: WorkspaceState,
    notifications: readonly Notification[],
  ): PhoneNotice[] {
    const each = new Map(notifications.map((one) => [one.id, one]));
    return [...each.values()]
      .map((one) => PhoneReminders.#shown(state, one))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  /** One notification as the phone shows it. */
  static #shown(
    state: WorkspaceState,
    notification: Notification,
  ): PhoneNotice {
    const { id, at, taskId, event } = notification;
    const task = state.task.get(taskId ?? "");
    const isReminder = event === undefined || event === "assigned";
    return {
      id,
      at,
      title:
        task === undefined ? notification.title : InlineText.plain(task.title),
      body:
        NewsText.of(notification) ??
        (taskId === null ? "Daily plan" : "Reminder"),
      taskId,
      completions:
        task !== undefined && isReminder
          ? PhoneReminders.#completions(task)
          : null,
      snoozable: isReminder,
    };
  }

  /** How often a task was completed; null for one that cannot be, or is already. */
  static #completions(task: Task): number | null {
    return task.uncompletable || task.completedAt !== null
      ? null
      : task.completionCount;
  }
}
