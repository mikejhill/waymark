/** @file Speaks tasks and finds them by meaning, over HTTP. */

import type { HttpClient } from "./http-client.ts";
import type {
  AssistApi,
  AssistChange,
  AssistSettings,
  Spoken,
} from "./ports.ts";

/** Speaks tasks and finds them by meaning. */
export class AssistCalls implements AssistApi {
  static readonly #path = "/api/assist";

  readonly #client: HttpClient;
  /** What was read last, and for whom. */
  #read: {
    readonly userId: string | null;
    readonly settings: Promise<AssistSettings>;
  } | null = null;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** What the account has set, read once until it changes here or is asked for anew. */
  settings(fresh?: "fresh"): Promise<AssistSettings> {
    const { userId } = this.#client;
    if (fresh === "fresh" || this.#read?.userId !== userId) {
      const settings = this.#client.request<AssistSettings>(
        "GET",
        AssistCalls.#path,
      );
      this.#read = { userId, settings };
      settings.catch(() => {
        this.#read = null;
      });
    }
    return this.#read.settings;
  }

  /** Change what the account has set. */
  async change(change: AssistChange): Promise<void> {
    await this.#client.request("POST", AssistCalls.#path, change);
    this.#read = null;
  }

  /** Forget the account's key. */
  async remove(): Promise<void> {
    await this.#client.request("POST", `${AssistCalls.#path}/remove`, {});
    this.#read = null;
  }

  /** Try the provider that is saved, without sending it a task. */
  async test(): Promise<void> {
    await this.#client.request("POST", `${AssistCalls.#path}/test`, {});
  }

  /** Turn a recording into tasks. */
  hear(recording: Blob): Promise<Spoken> {
    return this.#client.fetch(`${AssistCalls.#path}/spoken`, {
      method: "POST",
      headers: { "content-type": recording.type },
      body: recording,
    });
  }

  /** The ids of the open tasks that mean something like a text, the closest first. */
  async find(text: string): Promise<readonly string[]> {
    return (
      await this.#client.request<{ ids: string[] }>(
        "POST",
        `${AssistCalls.#path}/find`,
        { text },
      )
    ).ids;
  }
}
