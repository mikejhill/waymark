/** @file Exchanges changes with the server, over HTTP. */

import type { Command } from "@waymark/sync";

import type { HttpClient } from "./http-client.ts";
import type { ChangeSet, Seen, SendResult, SyncApi } from "./ports.ts";

/** Exchanges changes with the server. */
export class SyncCalls implements SyncApi {
  /** How long an answer may take. A request from before the device slept can be left without one. */
  static readonly #patienceMs = 60_000;

  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** The address part that says what this device has seen. */
  static #query(rev: number, epoch: string | undefined): string {
    return new URLSearchParams({
      since: String(rev),
      ...(epoch === undefined ? {} : { epoch }),
    }).toString();
  }

  /** Fetch changes after `since`. */
  changes({ rev, epoch }: Seen): Promise<ChangeSet> {
    return this.#client.request(
      "GET",
      `/api/sync/changes?${SyncCalls.#query(rev, epoch)}`,
      undefined,
      AbortSignal.timeout(SyncCalls.#patienceMs),
    );
  }

  /** Send commands and fetch changes after `since`. */
  send(
    commands: readonly Command[],
    { rev, epoch }: Seen,
  ): Promise<SendResult> {
    return this.#client.request(
      "POST",
      `/api/sync/commands?${SyncCalls.#query(rev, epoch)}`,
      {
        commands,
      },
      AbortSignal.timeout(SyncCalls.#patienceMs),
    );
  }
}
