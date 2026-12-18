/** @file Map views to URL hashes so links, reloads, and the back button work. */

import type { ViewRef } from "./views.js";

/** The hash for a view. */
export function hashOf(ref: ViewRef): string {
  switch (ref.kind) {
    case "builtin":
      return `#/${ref.id}`;
    case "project":
      return `#/project/${ref.id}`;
    case "label":
      return `#/label/${encodeURIComponent(ref.name)}`;
    case "saved":
      return `#/view/${ref.id}`;
    case "query":
      return `#/query/${encodeURIComponent(ref.query)}`;
    case "trash":
      return "#/trash";
    case "completed":
      return "#/completed";
  }
}

/** The view a hash names; unknown hashes show Today. */
export function viewOf(hash: string): ViewRef {
  const [, kind = "", ...rest] = hash.replace(/^#/, "").split("/");
  const value = decodeURIComponent(rest.join("/"));
  switch (kind) {
    case "inbox":
    case "upcoming":
      return { kind: "builtin", id: kind };
    case "project":
      return { kind: "project", id: value };
    case "label":
      return { kind: "label", name: value };
    case "view":
      return { kind: "saved", id: value };
    case "query":
      return { kind: "query", query: value };
    case "trash":
      return { kind: "trash" };
    case "completed":
      return { kind: "completed" };
    default:
      return { kind: "builtin", id: "today" };
  }
}
