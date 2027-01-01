/** @file What happened in a project, as the history records and describes it. */

/** Things people do that the history records. */
export const ACTIVITY_EVENTS = [
  "added",
  "changed",
  "moved",
  "completed",
  "reopened",
  "commented",
  "archived",
  "unarchived",
  "deleted",
  "restored",
  "joined",
  "left",
] as const;

/** One kind of thing people do. */
export type ActivityEvent = (typeof ACTIVITY_EVENTS)[number];

/** What an entry is about. */
export type ActivityKind =
  "task" | "section" | "project" | "comment" | "member";

/** One entry: someone did something. */
export interface Activity {
  /** Marks where a page ends. It orders entries of the same instant only, as one can be written down later. */
  readonly seq: number;
  /** The instant, or only the day of a completion that was written down later without its time. */
  readonly at: string;
  readonly actorId: string;
  /** The actor's name at the time. */
  readonly actor: string;
  readonly event: ActivityEvent;
  readonly kind: ActivityKind;
  readonly entityId: string;
  /** The project it happened in, or the team someone joined or left. */
  readonly projectId: string;
  readonly taskId: string | null;
  /** The name of the task, section, project, or team at the time. */
  readonly title: string;
  /** What changed, where it moved, what a comment said, who joined, or the earlier day it was done. */
  readonly detail: string;
}

/** Which entries to read; null leaves a condition out. */
export interface HistoryFilter {
  /** A project or team. */
  readonly projectId: string | null;
  readonly taskId: string | null;
  readonly actorId: string | null;
  readonly event: ActivityEvent | null;
  /** Only entries older than this one. */
  readonly before: HistoryMark | null;
}

/** Where a page ended; it holds also when the entry itself is gone since. */
export type HistoryMark = Pick<Activity, "at" | "seq">;

/** Some entries, newest first, and whether older ones follow. */
export interface HistoryPage {
  readonly entries: readonly Activity[];
  readonly more: boolean;
}

/** Puts what happened to a task or project into words. */
export class ActivityText {
  /** How an event on a comment reads; its title is the task's or project's. */
  static readonly #onComments: Readonly<
    Partial<Record<ActivityEvent, string>>
  > = {
    changed: "changed a comment on",
    deleted: "deleted a comment on",
    restored: "restored a comment on",
  };
  /** What joins a title to its detail, for events whose detail comes after. */
  static readonly #joins: Readonly<Partial<Record<ActivityEvent, string>>> = {
    commented: ": ",
    completed: ", done on ",
    moved: " ",
  };

  /** True when the text names an event. */
  static isEvent(text: string): text is ActivityEvent {
    return (ACTIVITY_EVENTS as readonly string[]).includes(text);
  }

  /**
   * Describe an entry around its title: "changed the date of" Pay rent, or "moved" Pay rent
   * "to Work".
   */
  static phrase(entry: Pick<Activity, "event" | "kind" | "detail">): {
    readonly before: string;
    readonly after: string;
  } {
    const join = ActivityText.#joins[entry.event];
    return {
      before: ActivityText.#verbOf(entry),
      after:
        join === undefined || entry.detail === ""
          ? ""
          : `${join}${entry.detail}`,
    };
  }

  /** How someone joining or leaving reads; the detail names them when someone else did it. */
  static #memberPhrase(event: ActivityEvent, name: string): string {
    if (name === "") {
      return event;
    }
    return event === "joined" ? `added ${name} to` : `removed ${name} from`;
  }

  /** What comes before the title. */
  static #verbOf({
    event,
    kind,
    detail,
  }: Pick<Activity, "event" | "kind" | "detail">): string {
    if (kind === "member") {
      return ActivityText.#memberPhrase(event, detail);
    }
    if (event === "commented") {
      return "commented on";
    }
    if (kind === "comment") {
      return ActivityText.#onComments[event] ?? event;
    }
    return event === "changed" ? `changed the ${detail} of` : event;
  }
}
