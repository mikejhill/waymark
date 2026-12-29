/** @file Changes to notifications, and to when they come. */

import type { NewsEvent, Notification } from "@waymark/core";
import {
  AccountSettings,
  EntityActions,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { SettingActions } from "./settings.ts";

/** Changes notifications, and when they come. */
export class NotificationChanges {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** True for text that looks like one email address. */
  static isEmailAddress(text: string): boolean {
    return /^[^\s@<>(),:;"]+@[^\s@<>(),:;"]+\.[^\s@<>(),:;".]+$/.test(text);
  }

  /** Commands marking notifications as read; read ones are left alone. */
  markRead(notifications: readonly Notification[]): Command[] {
    return notifications
      .filter((notification) => notification.readAt === null)
      .map((notification) =>
        new EntityActions(this.#context).update({
          kind: "notification",
          id: notification.id,
          changes: { readAt: this.#context.now.toISOString() },
        }),
      );
  }

  /** Commands hiding a notification until a moment, when it comes back unread. */
  snooze(notification: Notification, until: Date): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind: "notification",
        id: notification.id,
        changes: { snoozedUntil: until.toISOString() },
      }),
    ];
  }

  /** Commands choosing the automatic reminder: minutes before the due time, or `off`. */
  setAutoReminder(value: string): Command[] {
    return new SettingActions(this.#context).set("autoReminder", value);
  }

  /** Commands setting the account's time zone, which decides when reminders go off. */
  setTimeZone(name: string): Command[] {
    return new SettingActions(this.#context).set("timeZone", name);
  }

  /** Commands choosing when the daily plan arrives: `HH:MM`, or an empty string for never. */
  setDailyPlan(time: string): Command[] {
    return new SettingActions(this.#context).set("dailyPlan", time);
  }

  /** Commands choosing whether the user is told about a kind of news. */
  setNewsWanted(event: NewsEvent, wanted: boolean): Command[] {
    const others = [
      ...new AccountSettings(this.#context.state).mutedNews(),
    ].filter((muted) => muted !== event && muted !== "");
    const muted = wanted ? others : [...others, event];
    return new SettingActions(this.#context).set("mutedNews", muted.join(","));
  }

  /** Commands choosing where reminders are emailed; an empty string turns email off. */
  setEmail(address: string): Command[] {
    return new SettingActions(this.#context).set("email", address);
  }
}
