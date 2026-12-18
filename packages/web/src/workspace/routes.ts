/** @file Map views to URL hashes so links, reloads, and the back button work. */

import type { ViewRef } from "./views.js";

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
      return "#/trash";
    case "completed":
      return "#/completed";
  }
}

/** Views by the first part of their hash, given the rest of it. */
const VIEWS: ReadonlyMap<string, (value: string) => ViewRef> = new Map<
  string,
  (value: string) => ViewRef
>([
  ["inbox", () => ({ kind: "builtin", id: "inbox" })],
  ["upcoming", () => ({ kind: "builtin", id: "upcoming" })],
  ["project", (id) => ({ kind: "project", id })],
  ["team", (id) => ({ kind: "team", id })],
  ["label", (name) => ({ kind: "label", name })],
  ["view", (id) => ({ kind: "saved", id })],
  ["query", (query) => ({ kind: "query", query })],
  ["trash", () => ({ kind: "trash" })],
  ["completed", () => ({ kind: "completed" })],
]);

/** The view a hash names; unknown hashes show Today. */
export function viewOf(hash: string): ViewRef {
  const [, kind = "", ...rest] = hash.replace(/^#/, "").split("/");
  const value = decodeURIComponent(rest.join("/"));
  return VIEWS.get(kind)?.(value) ?? { kind: "builtin", id: "today" };
}
