/** @file Email: writes reminders and the daily plan as plain text and sends them to the account's address. */

import {
  InlineText,
  Dates,
  DateText,
  NewsText,
  TimeOfDay,
  type Notification,
  type Task,
} from "@waymark/core";
import { AccountSettings, Planner, type WorkspaceState } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Logger } from "../shared/logger.ts";
import type { WorkspaceService } from "../workspace/index.ts";

/** One plain-text message. */
export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

/** Hands messages to a mail server; rejects when that fails. */
export interface MailSender {
  /** Send one message. */
  send(mail: Mail): Promise<void>;
}

/** What `MailService` works with. */
export interface MailServiceDependencies {
  /** The mail server, or null when the owner set none up. */
  readonly sender: MailSender | null;
  /** The users' tasks and settings. */
  readonly workspace: WorkspaceService;
  /** The time source. */
  readonly clock: Clock;
  /** Where people reach this server, for links; or null to leave links out. */
  readonly publicUrl: string | null;
  /** Told why the mail server refused a message. */
  readonly onError: (message: string) => void;
}

/** Sends a user's notifications by email when the server and the account are set up for it. */
export class MailService {
  readonly #sender: MailSender | null;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;
  readonly #publicUrl: string | null;
  readonly #onError: (message: string) => void;

  constructor({
    sender,
    workspace,
    clock,
    publicUrl,
    onError,
  }: MailServiceDependencies) {
    this.#sender = sender;
    this.#workspace = workspace;
    this.#clock = clock;
    this.#publicUrl = publicUrl;
    this.#onError = onError;
  }

  /** Whether the owner set up a mail server. */
  get configured(): boolean {
    return this.#sender !== null;
  }

  /** Email a notification, if the account has an address; returns whether it was sent. */
  async deliver(userId: string, notification: Notification): Promise<boolean> {
    const state = this.#workspace.state(userId);
    const to = new AccountSettings(state).email();
    if (this.#sender === null || to === null) {
      return false;
    }
    const { prefix, text } = this.#content(state, notification);
    // Line breaks cannot appear in a subject.
    const subject = notification.title.replaceAll(/\s+/g, " ");
    return this.#send(this.#sender, {
      to,
      subject: `${prefix}${subject}`,
      text,
    });
  }

  /**
   * Email an alert about the account's security.
   * @param userId - Whose account it is.
   * @param title - What happened.
   * @param body - The rest, and what to do.
   * @param recovery - Where links that set a new password go, which is told too, or null.
   */
  async alert(
    userId: string,
    title: string,
    body: string,
    recovery: string | null = null,
  ): Promise<void> {
    const sender = this.#sender;
    const addresses = [
      ...new Set([
        new AccountSettings(this.#workspace.state(userId)).email(),
        recovery,
      ]),
    ].filter((address) => address !== null);
    if (sender === null) {
      return;
    }
    const text = this.#body([title, body], "#/settings/security");
    await Promise.all(
      addresses.map(async (to) =>
        this.#send(sender, { to, subject: title, text }),
      ),
    );
  }

  /** Whether links that set a new password can be emailed: they need this server's address. */
  get available(): boolean {
    return this.#sender !== null && this.#publicUrl !== null;
  }

  /** Send the code that shows that a recovery address is theirs. */
  async code(to: string, code: string): Promise<boolean> {
    return this.#recovery(to, `${code} is your Waymark code`, [
      `Enter ${code} in Waymark to use this address when you forget your password.`,
      "\nIf you did not ask for this, there is nothing to do.",
    ]);
  }

  /** Send a link that sets a new password. */
  async link(to: string, name: string, token: string): Promise<boolean> {
    return this.#recovery(to, "Set a new Waymark password", [
      `Someone asked for a new password for the account ${name}. To set one, open this link within 1 hour:`,
      `\n${this.#publicUrl ?? ""}/#/reset/${token}`,
      "\nIf that was not you, there is nothing to do: your password still works.",
    ]);
  }

  /** Tell an address that it no longer gets those links. */
  async replaced(to: string, name: string): Promise<boolean> {
    return this.#recovery(to, "Your Waymark recovery email was changed", [
      `This address no longer gets links that set a new password for the account ${name}.`,
      "\nIf this was not you, change your password now, and then the address, in Settings under Security.",
    ]);
  }

  /** Send a message about getting back into an account. */
  async #recovery(
    to: string,
    subject: string,
    lines: readonly string[],
  ): Promise<boolean> {
    return this.#sender === null
      ? false
      : this.#send(this.#sender, {
          to,
          subject,
          text: `${lines.join("\n")}\n`,
        });
  }

  /** How a message's subject starts, and its body. */
  #content(
    state: WorkspaceState,
    notification: Notification,
  ): { prefix: string; text: string } {
    const { taskId, projectId, title } = notification;
    const news = NewsText.of(notification);
    if (news !== null) {
      const path =
        taskId === null
          ? `#/project/${projectId ?? ""}`
          : `?task=${encodeURIComponent(taskId)}`;
      return { prefix: "", text: this.#body([title, news], path) };
    }
    return taskId === null
      ? { prefix: "", text: this.#planText(state) }
      : { prefix: "Reminder: ", text: this.#reminderText(state, taskId) };
  }

  /** Send a message; returns whether the mail server took it. */
  async #send(sender: MailSender, mail: Mail): Promise<boolean> {
    try {
      await sender.send(mail);
      return true;
    } catch (error: unknown) {
      this.#onError(Logger.textOf(error));
      return false;
    }
  }

  /**
   * Send a test message to the account's address.
   * @throws HttpError when email is not set up, or the mail server refuses.
   */
  async test(userId: string): Promise<void> {
    const to = new AccountSettings(this.#workspace.state(userId)).email();
    if (this.#sender === null || to === null) {
      throw new HttpError(409, "conflict", "Set up email first");
    }
    const sent = await this.#send(this.#sender, {
      to,
      subject: "Waymark Email Works",
      text: "Reminders and your daily plan will arrive at this address.\n",
    });
    if (!sent) {
      throw new HttpError(
        502,
        "unavailable",
        "The mail server did not accept the message; the server log says why",
      );
    }
  }

  /** The body of a reminder. */
  #reminderText(state: WorkspaceState, taskId: string): string {
    const task = state.task.get(taskId);
    if (task === undefined) {
      return "";
    }
    const due = MailService.#dueWords(task);
    const project = state.project.get(task.projectId);
    return this.#body(
      [
        InlineText.plain(task.title),
        due === "" ? null : `Due ${due}`,
        project === undefined ? null : `In ${project.name}`,
        task.description === "" ? null : `\n${task.description}`,
      ],
      `?task=${encodeURIComponent(taskId)}`,
    );
  }

  /** The body of the daily plan: what is overdue, then what is due today. */
  #planText(state: WorkspaceState): string {
    const plan = new Planner(state).plan(this.#clock.now());
    const list = (
      heading: string,
      tasks: readonly Task[],
      line: (task: Task) => string,
    ): string | null =>
      tasks.length === 0
        ? null
        : `${heading}\n${tasks.map((task) => `- ${line(task)}`).join("\n")}\n`;
    return this.#body(
      [
        list(
          "Overdue",
          plan.overdue,
          (task) =>
            `${InlineText.plain(task.title)} (${MailService.#lateWords(task)})`,
        ),
        list(
          "Today",
          plan.today,
          (task) =>
            // A time on a later day is not for today: the task is here for its deadline.
            MailService.#timeOn(Planner.dayOf(task), task) +
            InlineText.plain(task.title),
        ),
      ],
      "#/today",
    );
  }

  /** Since when a task is late: its date, or its deadline where that came first. */
  static #lateWords(task: Task): string {
    const day = Planner.dayOf(task);
    return task.due?.date === day
      ? MailService.#dueWords(task)
      : `deadline ${DateText.date(Dates.parse(day))}`;
  }

  /** The time a task has on a day, before its title; nothing without one. */
  static #timeOn(day: string, { due }: Task): string {
    return due?.date !== day || due.time === null
      ? ""
      : `${TimeOfDay.formatShort(TimeOfDay.parse(due.time))} `;
  }

  /** Join lines and add a link, when the server knows its address. */
  #body(lines: readonly (string | null)[], path: string): string {
    const link =
      this.#publicUrl === null ? null : `\nOpen: ${this.#publicUrl}/${path}`;
    return `${[...lines, link].filter((line) => line !== null).join("\n")}\n`;
  }

  /** A task's date and time in words, or an empty string without a date. */
  static #dueWords(task: Task): string {
    if (task.due === null) {
      return "";
    }
    const date = DateText.date(Dates.parse(task.due.date));
    return task.due.time === null
      ? date
      : `${date} at ${TimeOfDay.formatShort(TimeOfDay.parse(task.due.time))}`;
  }
}
