/** @file Requests to the same origin's /api over fetch, and what went wrong with them. */

import { OfflineError, ServerError } from "./ports.ts";

/** Reads what the server answers. */
class ServerAnswers {
  /** Read an error body's code and message, falling back to the status text. */
  static async failure(response: Response): Promise<ServerError> {
    try {
      const body: unknown = await response.json();
      const error: unknown =
        typeof body === "object" && body !== null && "error" in body
          ? body.error
          : null;
      if (typeof error === "object" && error !== null) {
        const code = "code" in error ? error.code : null;
        const message = "message" in error ? error.message : null;
        return new ServerError(
          response.status,
          ServerAnswers.#text(code, "error"),
          ServerAnswers.#text(message, response.statusText),
        );
      }
    } catch {
      // Not JSON; use the status text below.
    }
    return new ServerError(
      response.status,
      "error",
      response.statusText === ""
        ? `The server answered ${String(response.status)}`
        : response.statusText,
    );
  }

  /** A string value, or the fallback for anything else. */
  static #text(value: unknown, fallback: string): string {
    return typeof value === "string" && value !== "" ? value : fallback;
  }
}

/** Sends requests to the Waymark API. Responses are trusted as the server's own JSON. */
export class HttpClient {
  readonly #base: string;
  /** Who this tab belongs to; the server refuses requests when someone else has signed in since. */
  userId: string | null = null;

  constructor(base = "") {
    this.#base = base;
  }

  /** Send a JSON request and decode the JSON answer. */
  request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    return this.fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Fetch with the session cookie and client header, and decode the JSON answer. */
  async fetch<T>(
    path: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: BodyInit;
      signal?: AbortSignal;
    },
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.#base}${path}`, {
        ...init,
        credentials: "same-origin",
        headers: {
          ...init.headers,
          "x-waymark-client": "web",
          ...(this.userId === null ? {} : { "x-waymark-user": this.userId }),
        },
      });
    } catch {
      throw new OfflineError("Can't reach the server");
    }
    if (!response.ok) {
      throw await ServerAnswers.failure(response);
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the server is part of Waymark, and its answers are typed by the ports
    return (await response.json()) as T;
  }
}
