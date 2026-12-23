/** @file Map views to URL hashes so links, reloads, and the back button work. */

import {
  isRecord,
  SETTINGS_SECTIONS,
  type RecordRef,
  type ViewRef,
} from "./views.js";

/** The hash for a view of something other than open tasks. */
function recordHash(ref: RecordRef): string {
  if (ref.kind === "history" && ref.of !== "all") {
    return `#/history/${ref.of}/${ref.id}`;
  }
  if (ref.kind === "settings") {
    return `#/settings/${ref.section}`;
  }
  if (ref.kind === "help" && ref.part !== undefined) {
    return `#/help/${ref.part}`;
  }
  if (ref.kind === "manage" && ref.part !== undefined) {
    return `#/manage/${ref.part}${ref.adding === true ? "/new" : ""}`;
  }
  return `#/${ref.kind}`;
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

/** The part of Settings a hash names; the first one when it names none. */
function settingsView(value: string): ViewRef {
  const [section] =
    SETTINGS_SECTIONS.find(([id]) => id === value) ?? SETTINGS_SECTIONS[0];
  return { kind: "settings", section };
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
    default:
      return aboutView(kind, value);
  }
}

/** The list of the Manage page a hash names, with the field for a new one open if it ends so. */
function manageView(value: string): ViewRef {
  const part = value.replace(/\/?new$/, "");
  if (part === "") {
    return { kind: "manage" };
  }
  return part === value
    ? { kind: "manage", part }
    : { kind: "manage", part, adding: true };
}

/** A part of a screen about the account or the app, or null when the hash names no such screen. */
function aboutView(kind: string, value: string): ViewRef | null {
  switch (kind) {
    case "history":
      return historyView(value);
    case "settings":
      return settingsView(value);
    case "help":
      return value === "" ? { kind: "help" } : { kind: "help", part: value };
    case "manage":
      return manageView(value);
    // What Manage was called before.
    case "browse":
      return { kind: "manage" };
    // Where Integrations was before it became a part of Settings.
    case "integrations":
      return settingsView("integrations");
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
  "notifications",
  "changes",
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
    case "everything":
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
