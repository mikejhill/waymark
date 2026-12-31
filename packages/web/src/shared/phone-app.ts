/** @file Waymark's own Android app around this page, and the few words the two have for each other. */

import { JsonText } from "./json-text.ts";

/** What the page tells the app. */
export type PhoneAppNews =
  /** The page listens from now on; in the small window, the line can be typed in. */
  | "ready"
  /** The page listens no more, as nobody is signed in on it: the app reminds by itself. */
  | "away"
  /** A task was added in the small window. */
  | "added"
  /** The small window is done with, and can go. */
  | "closed"
  /** All that was added is on the server, so the page can go too. */
  | "sent"
  /** The app's own settings are wanted. */
  | "settings";

/** What the app gives the page to talk through. */
interface Line {
  postMessage: (text: string) => void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
}

declare global {
  /** The page's window. */
  interface Window {
    /** Only there in the app, and only for the address it was set up with. */
    readonly waymarkApp?: Line;
  }
}

/** Talks to the Android app. */
export class PhoneApp {
  /** Whether this page is in the app. */
  static get isAround(): boolean {
    return PhoneApp.#line !== undefined;
  }

  /** The way to the app; a page is missing in tests of what it shows. */
  static get #line(): Line | undefined {
    return typeof window === "undefined" ? undefined : window.waymarkApp;
  }

  /** Tell the app something; nothing happens outside it. */
  static tell(news: PhoneAppNews): void {
    PhoneApp.#line?.postMessage(news);
  }

  /**
   * Have the app save text as a file: what a browser does for that is missing in it.
   * @returns Whether there is an app to do so.
   */
  static save(name: string, type: string, text: string): boolean {
    const line = PhoneApp.#line;
    line?.postMessage(JSON.stringify({ file: { name, type, text } }));
    return line !== undefined;
  }

  /** Have the app show the page's background around it, behind the clock and the keyboard. */
  static paint(): void {
    PhoneApp.#line?.postMessage(
      JSON.stringify({
        background: getComputedStyle(document.documentElement).backgroundColor,
      }),
    );
  }

  /**
   * Open the tasks whose notifications are pressed while the page is there.
   * @returns What stops it.
   */
  static listen(open: (taskId: string) => void): () => void {
    const line = PhoneApp.#line;
    if (line === undefined) {
      return () => undefined;
    }
    line.onmessage = ({ data }) => {
      const taskId = JsonText.at(String(data), "openTask");
      if (taskId !== null) {
        open(taskId);
      }
    };
    PhoneApp.tell("ready");
    return () => {
      line.onmessage = null;
      PhoneApp.tell("away");
    };
  }
}
