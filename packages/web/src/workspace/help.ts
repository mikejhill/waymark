/** @file What Help says: the task line, filters, and what each part of Waymark does. Tests read every example with the real parsers. */

import type { TokenKind } from "@waymark/core";

/** One thing a task line understands. */
export interface SyntaxRow {
  readonly kind: TokenKind;
  /** What to type, as short as the list of signs needs it. */
  readonly type: string;
  /** A word for it, when what is typed does not say. */
  readonly word?: string;
  readonly meaning: string;
  /** Whole task lines that use it. */
  readonly examples: readonly string[];
}

/** A filter and what it finds. */
interface FilterRow {
  readonly query: string;
  /** Other ways to write it, or others like it. */
  readonly also?: readonly string[];
  readonly meaning: string;
}

/** Filters about one thing. */
export interface FilterGroup {
  readonly title: string;
  readonly rows: readonly FilterRow[];
}

/** What can be typed, with examples. */
export class SyntaxGuide {
  /** Everything the task line understands, most used first. */
  static readonly task: readonly SyntaxRow[] = [
    {
      kind: "project",
      type: "#project",
      meaning: "Put it in a project",
      examples: ["Paint the fence #Home"],
    },
    {
      kind: "label",
      type: "@label",
      meaning: "Add a label; a new word makes a new label",
      examples: ["Pay rent @bills @monthly"],
    },
    {
      kind: "due",
      type: "tomorrow 9am",
      word: "date",
      meaning: "Set when to do it: a day, a time, or both",
      examples: [
        "Call Sam friday",
        "Water plants in 3 days",
        "File taxes Apr 15 at 10:30",
      ],
    },
    {
      kind: "due",
      type: "every monday",
      word: "repeat",
      meaning: "Repeat it; with every! it counts from the day you finish",
      examples: [
        "Take out bins every monday 7pm",
        "Pay rent every month",
        "Change the filter every! 3 months",
        "Pay rent every 2 months on the 31st",
        "Mop the floor every monday due dec 31",
      ],
    },
    {
      kind: "priority",
      type: "p1",
      word: "priority",
      meaning: "Set its priority, from p1 (highest) to p4",
      examples: ["Renew passport p1"],
    },
    {
      kind: "section",
      type: "/section",
      meaning: "Put it in a section of its project, or make a new one there",
      examples: ["Buy primer #Home /Supplies"],
    },
    {
      kind: "reminder",
      type: "!30m",
      word: "reminder",
      meaning: "Remind you before it starts, or at a set time",
      examples: ["Dentist tomorrow 3pm !1h", "Book flights !friday 6pm"],
    },
    {
      kind: "deadline",
      type: "{friday}",
      word: "deadline",
      meaning: "Set a deadline, separate from the day you plan to do it",
      examples: ["Write the report tomorrow {friday}"],
    },
    {
      kind: "duration",
      type: "for 1h",
      word: "duration",
      meaning: "Say how long it takes, for the calendar",
      examples: ["Review the draft today 2pm for 45m"],
    },
    {
      kind: "assignee",
      type: "+person",
      meaning: "Give it to someone, in a shared project",
      examples: ["Order the paint #Home +Ana"],
    },
    {
      kind: "uncompletable",
      type: "* at the start",
      meaning: "Make it a note, such as a heading, without a checkbox",
      examples: ["* Things to ask the landlord"],
    },
  ];
  /** The whole filter language. A test holds it against the words the parser knows. */
  static readonly filter: readonly FilterGroup[] = [
    {
      title: "Dates",
      rows: [
        { query: "today", meaning: "Planned for today" },
        {
          query: "tomorrow",
          also: ["yesterday"],
          meaning: "Planned for that day",
        },
        { query: "overdue", also: ["od"], meaning: "Planned for before today" },
        {
          query: "next 7 days",
          also: ["7 days"],
          meaning: "Planned within that many days, or overdue",
        },
        { query: "-7 days", meaning: "Planned in that many days before today" },
        {
          query: "date: friday",
          also: ["date before: aug 1", "date after: in 3 days"],
          meaning: "Planned on, before, or after a day, or a time on it",
        },
        {
          query: "due: friday",
          also: ["due before: aug 1", "due after: in 3 days"],
          meaning: "The same as with date",
        },
        {
          query: "no date",
          also: ["no due date"],
          meaning: "Without a date",
        },
        { query: "no time", meaning: "With a date but no time" },
        { query: "recurring", meaning: "Repeating" },
        {
          query: "deadline: friday",
          also: ["deadline before: aug 1", "deadline after: today"],
          meaning: "With a deadline on, before, or after a day",
        },
        { query: "no deadline", meaning: "Without a deadline" },
        {
          query: "created: today",
          also: ["created before: aug 1", "created after: yesterday"],
          meaning: "Added on, before, or after a day",
        },
      ],
    },
    {
      title: "Places and Labels",
      rows: [
        { query: "#Home", meaning: "In the project Home" },
        { query: "##Home", meaning: "In Home or any project inside it" },
        { query: "/Supplies", meaning: "In a section of that name" },
        { query: "team: Family", meaning: "In any project of a team" },
        { query: "@bills", meaning: "With the label bills" },
        { query: "no labels", meaning: "Without labels" },
      ],
    },
    {
      title: "The Task Itself",
      rows: [
        { query: "p1", also: ["p2", "p3"], meaning: "Of that priority" },
        { query: "p4", also: ["no priority"], meaning: "Without a priority" },
        {
          query: "search: plumber",
          meaning: "With a word in the title, description, or comments",
        },
        {
          query: 'search: "call the plumber"',
          meaning: "With these words in this order",
        },
        {
          query: "subtask",
          also: ["subtasks"],
          meaning: "Part of another task",
        },
        {
          query: "note",
          also: ["notes", "uncompletable"],
          meaning: "Notes, which have no checkbox",
        },
        { query: "focus", meaning: "Chosen to focus on today" },
        { query: "all", also: ["view all"], meaning: "Every open task" },
      ],
    },
    {
      title: "People",
      rows: [
        { query: "+Ana", meaning: "Assigned to Ana" },
        { query: "+me", meaning: "Assigned to you" },
        { query: "mine", meaning: "Assigned to you or to nobody" },
        { query: "assigned", meaning: "Assigned to anyone" },
        { query: "unassigned", meaning: "Assigned to nobody" },
      ],
    },
    {
      title: "Combining Them",
      rows: [
        { query: "#Home p1", meaning: "A space, or &, needs both" },
        { query: "today | overdue", meaning: "| takes either" },
        { query: "@bills & !recurring", meaning: "! leaves out" },
        {
          query: "(p1 | p2) & /Supplies",
          meaning: "Parentheses group what belongs together",
        },
        {
          query: "overdue, today, p1",
          meaning: "Commas make separate lists, one below the other",
        },
        { query: "@work*", meaning: "* stands for any letters in a name" },
        {
          query: '#"Food & Drink"',
          meaning: "Quotes take a name with signs in it as it is",
        },
      ],
    },
  ];
}
