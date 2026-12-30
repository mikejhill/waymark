/** @file The built-in views, each defined by a query in the same language users write (P2). */

/** Identifies a built-in view. */
export type BuiltinViewId = "inbox" | "today" | "upcoming" | "everything";

/** A built-in view: its name, its query, and how its tasks are presented. */
export interface BuiltinView {
  readonly id: BuiltinViewId;
  readonly name: string;
  readonly query: string;
  readonly grouping: "none" | "day" | "overdueToday" | "project";
}

/** The built-in views in sidebar order. */
export const BUILTIN_VIEWS: readonly BuiltinView[] = [
  { id: "inbox", name: "Inbox", query: "#Inbox", grouping: "none" },
  {
    id: "today",
    name: "Today",
    query: "(today | overdue | deadline before: tomorrow) & mine | focus",
    grouping: "overdueToday",
  },
  {
    id: "upcoming",
    name: "Upcoming",
    query: "(!no date | !no deadline) & mine",
    grouping: "day",
  },
  { id: "everything", name: "Everything", query: "all", grouping: "project" },
];
