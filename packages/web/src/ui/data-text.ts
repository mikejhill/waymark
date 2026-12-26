/** @file What an import did, in words. */

import type { ImportSummary } from "../sync/index.ts";

/** Says what an import did, and how large files are. */
export class DataText {
  /** A count with its noun. */
  static counted(count: number, noun: string, plural = `${noun}s`): string {
    return `${String(count)} ${count === 1 ? noun : plural}`;
  }

  /** What an import added, in words. */
  static summary(added: ImportSummary): string {
    const parts = [
      DataText.counted(added.tasks, "task"),
      DataText.counted(added.projects, "project"),
      ...(added.comments === 0
        ? []
        : [DataText.counted(added.comments, "comment")]),
      ...(added.files === 0 ? [] : [DataText.counted(added.files, "file")]),
    ];
    const last = parts.pop() ?? "";
    return `Added ${parts.join(", ")}${parts.length > 1 ? "," : ""} and ${last}`;
  }

  /** What an import left out, a line for each reason. */
  static leftOut(added: ImportSummary): string[] {
    return [
      ...added.unread.map(({ name, reason }) => `${name}: ${reason}`),
      ...(added.skipped === 0
        ? []
        : [
            `${DataText.counted(added.skipped, "line or item", "lines or items")} that held no task, or belonged to nothing in the file`,
          ]),
    ];
  }

  /** A size in the largest unit that keeps it above 1. */
  static size(bytes: number): string {
    const kilobytes = bytes / 1024;
    return kilobytes < 1024
      ? `${String(Math.max(1, Math.round(kilobytes)))} KB`
      : `${(kilobytes / 1024).toFixed(1)} MB`;
  }
}
