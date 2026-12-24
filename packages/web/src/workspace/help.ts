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

/** Everything the task line understands, most used first. */
export const TASK_SYNTAX: readonly SyntaxRow[] = [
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

/** A filter and what it finds. */
export interface FilterRow {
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

/** The whole filter language. A test holds it against the words the parser knows. */
export const FILTER_GUIDE: readonly FilterGroup[] = [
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
      { query: "subtask", also: ["subtasks"], meaning: "Part of another task" },
      {
        query: "note",
        also: ["notes", "uncompletable"],
        meaning: "Notes, which have no checkbox",
      },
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
      { query: "#Home & p1", meaning: "& needs both" },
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

/** A part of Help about one feature. */
export interface HelpTopic {
  readonly id: string;
  readonly title: string;
  readonly points: readonly string[];
}

/** What Waymark does, besides the task line, filters, and keys. */
export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: "tasks",
    title: "Working with Tasks",
    points: [
      "Press a task to open its details, where everything about it can be changed: its name, dates, priority, project, labels, reminders, notes, sub-tasks, and comments with files.",
      "Finishing a task that repeats moves it to its next day. Undo takes back the last change, whatever it was.",
      "Press N anywhere to add a task. In a list, the line at its end adds to it, and each section has one of its own.",
      "Shift and click selects several tasks, to finish, move, label, or plan them together. Dragging one of them takes the rest along.",
      "On a touchscreen, press and hold a task to select it, then tap others to add them. A swipe to the right completes a task and one to the left schedules it; Settings, General changes what each does.",
      "Deleted tasks and projects wait in Trash for 30 days. Finished tasks are under Completed, where they can be reopened.",
    ],
  },
  {
    id: "organizing",
    title: "Projects, Sections, and Labels",
    points: [
      "A project holds tasks and can have sections. It can also hold other projects: choose Add a project inside under More, or Inside to move one that is there already. A task that names no project goes to the project you are in, or to your Inbox.",
      "Labels cut across projects. Press one in Manage to see every task that has it.",
      "Manage has every project, filter, and label, one list at a time. Add, rename, and arrange them there, mark favorites with the star, or select several to favorite, archive, or delete them together. A box over each list puts it in the sidebar.",
      "The library, in Manage, has finished and deleted tasks, history, and templates.",
      "The headings in the sidebar fold away what is under them.",
      "More, at the top of a project, is where to rename, favorite, archive, or delete it, add sections, and use templates and CSV files. An archived project keeps its tasks out of every other view, and takes no new ones.",
      "Edit as text, also under More, changes a whole list line by line. Pasting several lines where you add a task adds them all.",
    ],
  },
  {
    id: "views",
    title: "Views and Layouts",
    points: [
      "Display changes a view to a list, board, table, or calendar, and sets how it is grouped and sorted. Each view remembers its own.",
      "Drag a task to reorder it, or into another section, day, or column.",
      "In a calendar, drag a task to a time to plan it, pull its lower edge to make it longer, or press an hour to add one.",
      "The Inbox, Today, Upcoming, Everything, a project, a label, or a filter can be the one Waymark opens to: choose Set as home under More, or pick one in Settings.",
    ],
  },
  {
    id: "reminders",
    title: "Reminders and Notifications",
    points: [
      "A task with a time reminds you 30 minutes before. Change that or turn it off in Settings, under Notifications.",
      "That is also where a device is set to get reminders while Waymark is closed, where email is turned on, and where a daily plan is set.",
      "A reminder can be snoozed, and stays in the list until you dismiss it.",
    ],
  },
  {
    id: "sharing",
    title: "Sharing and Teams",
    points: [
      "The owner of this server invites people in Settings, under People.",
      "Share, at the top of a project, lets someone edit, comment, or only look.",
      "A team shares its projects, folders, labels, and views with everyone in it. To make one, press Search and choose New Team.",
    ],
  },
  {
    id: "more",
    title: "Templates, History, and Progress",
    points: [
      "Templates start a project from a list you use often. Their dates count from the first day you choose.",
      "History shows who did what and when, for everything or for one project or task.",
      "Progress counts what you finish against goals, if you want it. It stays hidden until you turn it on: press Search and choose Progress.",
    ],
  },
  {
    id: "security",
    title: "Your Account",
    points: [
      "Settings has a Security part: change your password, see every device that is signed in, and sign out the ones you no longer use.",
      "Recent Activity lists sign-ins and wrong passwords. A sign-in from somewhere new is also sent to your other devices and your email address.",
      "Making a token, webhook, calendar link, or invite asks for your password again if you have not given it lately.",
    ],
  },
  {
    id: "data",
    title: "Your Data and Other Programs",
    points: [
      "Waymark works without a connection. Changes are kept on the device and sent when it is back.",
      "Your Data, in Settings, has an export of everything, imports from other task managers, and the server's daily backups.",
      "Integrations, in Settings, has API tokens, webhooks, and addresses that turn email into tasks. A view shown as a calendar has a link for other calendar apps.",
    ],
  },
];
