/** @file Map views to URL hashes so links, reloads, and the back button work. */

import { isRecord, type RecordRef, type ViewRef } from "./views.js";

/** The hash for a view of something other than open tasks. */
function recordHash(ref: RecordRef): string {
  return ref.kind === "history" && ref.of !== "all"
    ? `#/history/${ref.of}/${ref.id}`
    : `#/${ref.kind}`;
}

/** The hash for a view. */
export function hashOf(ref: ViewRef): string {
  if (isRecord(ref)) {
    return recordHash(ref);
  }
  switch (ref.kind) {
    case "builtin":
      return `#/${ref.id}`;
    case "project":
    case "team":
      return `#/${ref.kind}/${ref.id}`;
    case "label":
      return `#/label/${encodeURIComponent(ref.name)}`;
    case "saved":
      return `#/view/${ref.id}`;
    case "query":
      return `#/query/${encodeURIComponent(ref.query)}`;
  }
}

/** The history a hash names: of a project, a task, or everything. */
function historyView(value: string): ViewRef {
  const [of = "", id = ""] = value.split("/");
  return (of === "project" || of === "task") && id !== ""
    ? { kind: "history", of, id }
    : { kind: "history", of: "all", id: "" };
}

/** The view of one thing, such as a project, or null when the hash names no such kind. */
function placeView(kind: string, value: string): ViewRef | null {
  switch (kind) {
    case "project":
      return { kind: "project", id: value };
    case "team":
      return { kind: "team", id: value };
    case "label":
      return { kind: "label", name: value };
    case "view":
      return { kind: "saved", id: value };
    case "query":
      return { kind: "query", query: value };
    case "history":
      return historyView(value);
    default:
      return null;
  }
}

/** The records whose hash is only their name. */
const RECORD_KINDS = [
  "trash",
  "completed",
  "progress",
  "templates",
  "integrations",
  "help",
] as const;

/** The text an address part stands for; one that is cut short is taken as it is. */
function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The view a hash names; unknown hashes show Today. */
export function viewOf(hash: string): ViewRef {
  const [, kind = "", ...rest] = hash.replace(/^#/, "").split("/");
  const record = RECORD_KINDS.find((name) => name === kind);
  if (record !== undefined) {
    return { kind: record };
  }
  switch (kind) {
    case "inbox":
    case "upcoming":
      return { kind: "builtin", id: kind };
    default:
      return (
        placeView(kind, decoded(rest.join("/"))) ?? {
          kind: "builtin",
          id: "today",
        }
      );
  }
}
