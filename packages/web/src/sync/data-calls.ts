/** @file Moves files and records, and reads what was done, over HTTP. */

import type {
  Attachment,
  DayTally,
  HistoryFilter,
  HistoryPage,
} from "@waymark/core";

import type { HttpClient } from "./http-client.ts";
import type { BackupReport, DataApi, ImportSummary } from "./ports.ts";

/** Moves files and records, and reads what was done. */
export class DataCalls implements DataApi {
  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** Store a file for a comment. */
  async upload(file: Blob, name: string): Promise<Attachment> {
    return (
      await this.#client.fetch<{ attachment: Attachment }>("/api/files", {
        method: "POST",
        headers: {
          "content-type":
            file.type === "" ? "application/octet-stream" : file.type,
          "x-file-name": encodeURIComponent(name),
        },
        body: file,
      })
    ).attachment;
  }

  /** Add everything in an export, or a file from another app, to the account. */
  importArchive(file: File): Promise<ImportSummary> {
    return this.#client.fetch("/api/import", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name),
      },
      body: file,
    });
  }

  /** The server's backups; only for the owner. */
  backups(): Promise<BackupReport> {
    return this.#client.request("GET", "/api/backups");
  }

  /** Make a backup now; only for the owner. */
  makeBackup(): Promise<BackupReport> {
    return this.#client.request("POST", "/api/backups", {});
  }

  /** One page of the history. */
  history(filter: HistoryFilter): Promise<HistoryPage> {
    const { projectId, taskId, actorId, event, before } = filter;
    const given = Object.entries({
      project: projectId,
      task: taskId,
      actor: actorId,
      event,
      before: before?.seq ?? null,
      at: before?.at ?? null,
    }).flatMap(([name, value]) =>
      value === null ? [] : [[name, String(value)]],
    );
    const query = new URLSearchParams(given).toString();
    return this.#client.request("GET", `/api/history?${query}`);
  }

  /** How many tasks the user completed, by day and project. */
  async completions(): Promise<readonly DayTally[]> {
    return (
      await this.#client.request<{ days: DayTally[] }>("GET", "/api/progress")
    ).days;
  }
}
