/** @file Says in words what someone else did, the same in the app, on a device, and in email. */

import type { NewsEvent, Notification } from "../model/index.ts";

/** Puts notifications into words. */
export class NewsText {
  /** The sentence for each event. */
  static readonly #sentences: Readonly<
    Record<NewsEvent, (actor: string, text: string) => string>
  > = {
    assigned: (actor) => `${actor} gave you this task`,
    completed: (actor) => `${actor} completed this task`,
    commented: (actor, text) => `${actor} commented: ${text}`,
    mentioned: (actor, text) => `${actor} mentioned you: ${text}`,
    shared: (actor) => `${actor} shared this project with you`,
  };

  /** What a notification says someone did, or null for a reminder or the daily plan. */
  static of(notification: Notification): string | null {
    const { event, actor = "Someone", text = "", teamId = null } = notification;
    if (event === "shared" && teamId !== null) {
      return `${actor} added you to this team`;
    }
    return event === undefined ? null : NewsText.#sentences[event](actor, text);
  }
}
