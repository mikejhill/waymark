/** @file Says in words what someone else did, the same in the app, on a device, and in email. */

import type { NewsEvent, Notification } from "../model/index.js";

/** The sentence for each event. */
const SENTENCES: Readonly<
  Record<NewsEvent, (actor: string, text: string) => string>
> = {
  assigned: (actor) => `${actor} gave you this task`,
  completed: (actor) => `${actor} completed this task`,
  commented: (actor, text) => `${actor} commented: ${text}`,
  mentioned: (actor, text) => `${actor} mentioned you: ${text}`,
  shared: (actor) => `${actor} shared this project with you`,
};

/** What a notification says someone did, or null for a reminder or the daily plan. */
export function newsText(notification: Notification): string | null {
  const { event, actor = "Someone", text = "", teamId = null } = notification;
  if (event === "shared" && teamId !== null) {
    return `${actor} added you to this team`;
  }
  return event === undefined ? null : SENTENCES[event](actor, text);
}
