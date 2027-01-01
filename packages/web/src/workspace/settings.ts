/** @file Build the commands behind display options, the home view, and account settings. */

import { DatePattern, type DisplaySettings } from "@waymark/core";
import {
  EntityActions,
  type ActionContext,
  type Command,
  type NamedDateFormat,
  type WorkspaceState,
} from "@waymark/sync";

import { DEFAULT_DISPLAY, type DisplayOptions } from "./arrange.ts";
import type { DateFormat } from "./date-text.ts";

/** What a swipe across a task does. */
export type SwipeAction =
  "complete" | "schedule" | "focus" | "subTask" | "select" | "delete" | "none";

/** How fast animations are; "on" is the usual speed, as it was when they were only on or off. */
export type Pace = "off" | "slow" | "on" | "fast" | "fastest";

/** What someone chose, or what is usual. */
export class Preferences {
  /** The swipe actions, in the order they are offered. */
  static readonly swipeActions: readonly {
    readonly value: SwipeAction;
    readonly label: string;
  }[] = [
    { value: "complete", label: "Complete" },
    { value: "schedule", label: "Schedule" },
    { value: "focus", label: "Focus" },
    { value: "subTask", label: "Add Sub-Task" },
    { value: "select", label: "Select" },
    { value: "delete", label: "Delete" },
    { value: "none", label: "Nothing" },
  ];

  /** The speeds of animations, in the order they are offered. */
  static readonly paces: readonly {
    readonly value: Pace;
    readonly label: string;
  }[] = [
    { value: "off", label: "Off" },
    { value: "slow", label: "Slow" },
    { value: "on", label: "Normal" },
    { value: "fast", label: "Fast" },
    { value: "fastest", label: "Fastest" },
  ];

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The hash of the view the app opens to; Today unless the user chose another. */
  homeView(): string {
    const saved = this.#state.setting.get("homeView");
    return saved?.deletedAt === null ? saved.value : "#/today";
  }

  /** How fast the account wants animations; at the usual speed until another is chosen. */
  motion(): Pace {
    const saved = this.#state.setting.get("motion");
    const known = Preferences.paces.find(({ value }) => value === saved?.value);
    return saved?.deletedAt === null && known !== undefined
      ? known.value
      : "on";
  }

  /** Whether Today suggests tasks to focus on; not until that is turned on. */
  suggestsFocus(): boolean {
    const saved = this.#state.setting.get("focusOffer");
    return saved?.deletedAt === null && saved.value === "on";
  }

  /** What swiping a task each way does: right schedules and left puts it in the focus of today until changed. */
  swipes(): {
    readonly right: SwipeAction;
    readonly left: SwipeAction;
  } {
    const read = (
      id: "swipeRight" | "swipeLeft",
      fallback: SwipeAction,
    ): SwipeAction => {
      const saved = this.#state.setting.get(id);
      const known = Preferences.swipeActions.find(
        ({ value }) => saved?.deletedAt === null && value === saved.value,
      );
      return known?.value ?? fallback;
    };
    return {
      right: read("swipeRight", "schedule"),
      left: read("swipeLeft", "focus"),
    };
  }
}

/** Changes settings. */
export class SettingActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands saving display options for the view with this key. */
  setDisplay(key: string, changes: Partial<DisplayOptions>): Command[] {
    if (this.#context.state.display.has(key)) {
      return [
        new EntityActions(this.#context).update({
          kind: "display",
          id: key,
          changes,
        }),
      ];
    }
    const value: DisplaySettings = {
      ...new EntityActions(this.#context).base(),
      ...DEFAULT_DISPLAY,
      ...changes,
      id: key,
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "display", value },
      },
    ];
  }

  /** Commands making a view the one the app opens to. */
  setHomeView(hash: string): Command[] {
    return this.set("homeView", hash);
  }

  /** Commands giving an account setting a value. */
  set(
    id:
      | "homeView"
      | "timeZone"
      | "autoReminder"
      | "email"
      | "dailyPlan"
      | "mutedNews"
      | "progress"
      | "theme"
      | "palette"
      | "dateFormat"
      | "datePattern"
      | "motion"
      | "folded"
      | "focus"
      | "focusOffer"
      | "sidebar"
      | "swipeRight"
      | "swipeLeft",
    value: string,
  ): Command[] {
    if (this.#context.state.setting.has(id)) {
      return [
        new EntityActions(this.#context).update({
          kind: "setting",
          id,
          changes: { value },
        }),
      ];
    }
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: {
          kind: "setting",
          value: { ...new EntityActions(this.#context).base(), id, value },
        },
      },
    ];
  }

  /**
   * Commands choosing how dates are written. A pattern is kept beside the named format nearest to
   * it, which devices go by that run a Waymark without patterns.
   */
  setDateFormat(format: DateFormat): Command[] {
    const own = format instanceof DatePattern;
    return [
      ...this.set(
        "dateFormat",
        own ? SettingActions.#nearestNamed(format) : format,
      ),
      ...this.set("datePattern", own ? format.text : ""),
    ];
  }

  /** The named format with its parts in the same order. */
  static #nearestNamed(pattern: DatePattern): NamedDateFormat {
    if (pattern.dayBeforeMonth) {
      return "day-first";
    }
    return pattern.startsWithMonth ? "month-first" : "iso";
  }
}
