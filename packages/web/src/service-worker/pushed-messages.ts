/** @file Messages that the server pushes while Waymark may be closed. */

/** A message as the server sends it. */
interface PushedMessage {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  /** The task it is about, if any. */
  readonly taskId: string | null;
}

/** What messages need from the browser. */
export interface PushedMessagesDependencies {
  readonly clients: Pick<Clients, "matchAll" | "openWindow">;
  readonly registration: Pick<ServiceWorkerRegistration, "showNotification">;
}

/** Shows what is pushed, and opens what it is about. */
export class PushedMessages {
  readonly #browser: PushedMessagesDependencies;

  constructor(browser: PushedMessagesDependencies) {
    this.#browser = browser;
  }

  /** The task that a notification was shown for, or null. */
  static taskIdOf(data: unknown): string | null {
    return PushedMessages.#textIn(data, "taskId");
  }

  /** Read what the server sent; a browser wants something shown even when that cannot be read. */
  static #read(text: string): PushedMessage {
    const sent = PushedMessages.#parse(text);
    return {
      title: PushedMessages.#textIn(sent, "title") ?? "Waymark",
      body: PushedMessages.#textIn(sent, "body") ?? "",
      tag: PushedMessages.#textIn(sent, "tag") ?? "",
      taskId: PushedMessages.#textIn(sent, "taskId"),
    };
  }

  /** Values from JSON, or null for anything else. */
  static #parse(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  /** A text among some values, or null when it is not there. */
  static #textIn(values: unknown, name: string): string | null {
    if (typeof values !== "object" || values === null) {
      return null;
    }
    const value: unknown = Reflect.get(values, name);
    return typeof value === "string" ? value : null;
  }

  /** Show a message, unless the open app already does. */
  async show(text: string): Promise<void> {
    const { title, body, tag, taskId } = PushedMessages.#read(text);
    // A test was asked for from the open app, so it always shows.
    if (tag !== "test" && (await this.#isWatched())) {
      return;
    }
    await this.#browser.registration.showNotification(title, {
      body,
      tag,
      icon: "/icon-192.png",
      data: { taskId },
    });
  }

  /** Bring Waymark to the front, or open it, at a task. */
  async open(taskId: string | null): Promise<void> {
    const { clients } = this.#browser;
    const [client] = await clients.matchAll({ type: "window" });
    if (client === undefined) {
      const query =
        taskId === null ? "" : `?task=${encodeURIComponent(taskId)}`;
      await clients.openWindow(`/${query}`);
      return;
    }
    await client.focus();
    if (taskId !== null) {
      client.postMessage({ openTask: taskId });
    }
  }

  /** True when someone is looking at Waymark, which then shows the reminder itself. */
  async #isWatched(): Promise<boolean> {
    const open = await this.#browser.clients.matchAll({ type: "window" });
    return open.some((client) => client.focused);
  }
}
