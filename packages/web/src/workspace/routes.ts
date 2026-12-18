/** @file Map views to URL hashes so links, reloads, and the back button work. */

import type { ViewRef } from "./views.js";

/** The hash for the history of a project, a task, or everything. */
function historyHash({
  of,
  id,
}: Extract<ViewRef, { kind: "history" }>): string {
  return of === "all" ? "#/history" : `#/history/${of}/${id}`;
}

/** The hash for a view. */
export function hashOf(ref: ViewRef): string {
  switch (ref.kind) {
    case "builtin":
      return `#/${ref.id}`;
    case "project":
      return `#/project/${ref.id}`;
    case "team":
      return `#/team/${ref.id}`;
    case "label":
      return `#/label/${encodeURIComponent(ref.name)}`;
    case "saved":
      return `#/view/${ref.id}`;
    case "query":
      return `#/query/${encodeURIComponent(ref.query)}`;
    case "trash":
    case "completed":
      return `#/${ref.kind}`;
    case "history":
      return historyHash(ref);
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

/** The view a hash names; unknown hashes show Today. */
export function viewOf(hash: string): ViewRef {
  const [, kind = "", ...rest] = hash.replace(/^#/, "").split("/");
  switch (kind) {
    case "inbox":
    case "upcoming":
      return { kind: "builtin", id: kind };
    case "trash":
    case "completed":
      return { kind };
    default:
      return (
        placeView(kind, decodeURIComponent(rest.join("/"))) ?? {
          kind: "builtin",
          id: "today",
        }
      );
  }
}
