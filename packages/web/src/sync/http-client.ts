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

/** What a request is made of. */
interface RequestSettings {
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: BodyInit;
  readonly signal?: AbortSignal;
}

/** Sends requests to the Waymark API. Responses are trusted as the server's own JSON. */
export class HttpClient {
  readonly #base: string;
  readonly #renew: (() => Promise<boolean>) | null;
  /** Requests that are turned away together wait for one renewal. */
  #renewing: Promise<boolean> | null = null;
  /** Who this tab belongs to; the server refuses requests when someone else has signed in since. */
  userId: string | null = null;

  /**
   * Reach an API.
   * @param base - The path before the API's.
   * @param renew - Gets what is in front of Waymark to let requests through again; whether it does.
   */
  constructor(base = "", renew: (() => Promise<boolean>) | null = null) {
    this.#base = base;
    this.#renew = renew;
  }

  /** Whether something in front of Waymark refused a request; Waymark itself answers in JSON. */
  static #isTurnedAway(response: Response): boolean {
    const type = response.headers.get("content-type") ?? "";
    return response.status === 401 && !type.startsWith("application/json");
  }

  /** Send a JSON request and decode the JSON answer. */
  request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.fetch(path, {
      method,
      ...(signal === undefined ? {} : { signal }),
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Fetch with the session cookie and client header, and decode the JSON answer. */
  async fetch<T>(path: string, init: RequestSettings): Promise<T> {
    const { userId } = this;
    let response = await this.#send(path, init);
    if (
      HttpClient.#isTurnedAway(response) &&
      (await this.#letThrough()) &&
      // What one person asked for is not done for the next.
      this.userId === userId
    ) {
      response = await this.#send(path, init);
    }
    if (!response.ok) {
      throw await ServerAnswers.failure(response);
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the server is part of Waymark, and its answers are typed by the ports
      return (await response.json()) as T;
    } catch (error) {
      // The connection can end, or the time run out, in the middle of an answer.
      throw error instanceof SyntaxError ? error : HttpClient.#offline();
    }
  }

  /** What to say when there is no answer. */
  static #offline(): OfflineError {
    return new OfflineError("Can't reach the server");
  }

  /** Send a request, for whoever this tab belongs to. */
  async #send(path: string, init: RequestSettings): Promise<Response> {
    try {
      return await fetch(`${this.#base}${path}`, {
        ...init,
        credentials: "same-origin",
        headers: {
          ...init.headers,
          "x-waymark-client": "web",
          ...(this.userId === null ? {} : { "x-waymark-user": this.userId }),
        },
      });
    } catch {
      throw HttpClient.#offline();
    }
  }

  /** Have requests let through again; whether they are. */
  async #letThrough(): Promise<boolean> {
    if (this.#renew === null) {
      return false;
    }
    this.#renewing ??= this.#renew().finally(() => {
      this.#renewing = null;
    });
    return this.#renewing;
  }
}
