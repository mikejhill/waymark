/** @file Addresses that open Waymark for adding a task: from a shortcut, from sharing, or as the phone app's small window. */

/** What was shared, to begin a task with. */
export interface AskedTask {
  readonly title: string;
  readonly description: string;
}

/** What an address asks for. */
export interface AskedAdd extends AskedTask {
  /** Whether the panel is all there is to show, with nothing of Waymark behind it. */
  readonly alone: boolean;
}

/** Reads addresses such as `/?quick-add&shared-text=Buy milk`. */
export class QuickAddAddress {
  static readonly #name = "quick-add";
  static readonly #alone = "alone";
  /** What sharing fills in. A browser puts these in place of all else after the `?`. */
  static readonly #shared = ["shared-title", "shared-text", "shared-url"];

  /** What the part of an address after `?` asks for, or null when it is not for adding a task. */
  static read(search: string): AskedAdd | null {
    const asked = new URLSearchParams(search);
    const how = asked.get(QuickAddAddress.#name);
    const isShared = QuickAddAddress.#shared.some((name) => asked.has(name));
    return how === null && !isShared
      ? null
      : {
          alone: how === QuickAddAddress.#alone,
          ...QuickAddAddress.#taskOf(asked),
        };
  }

  /** The task in what was shared: its first line is the title, and the rest is the description. */
  static #taskOf(shared: URLSearchParams): AskedTask {
    const [title = "", ...rest] = QuickAddAddress.#shared
      .flatMap((name) => (shared.get(name) ?? "").trim().split(/\r?\n/))
      .map((line) => line.trim())
      // Some apps put the title, or the address, in the text once more.
      .filter((line, index, all) => line !== "" && all.indexOf(line) === index);
    return { title, description: rest.join("\n") };
  }
}
