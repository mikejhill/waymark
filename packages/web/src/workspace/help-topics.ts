/** @file What the Help page explains, which only that page needs. */

import { RedoKey } from "./shortcuts.ts";

/** One thing to know: what it is about, and what there is to say, as short as it can be. */
type HelpPoint = readonly [about: string, text: string];

/** A part of Help about one feature. */
export interface HelpTopic {
  readonly id: string;
  readonly title: string;
  readonly points: readonly HelpPoint[];
}

/** Parts of the page that belong together, for its contents. */
export interface HelpGroup {
  readonly title: string;
  /** The ids of its parts. */
  readonly parts: readonly string[];
}

/** What the Help page explains. */
export class HelpTopics {
  /** The contents of the page, in order. */
  static readonly groups: readonly HelpGroup[] = [
    { title: "Tasks", parts: ["typing", "tasks", "reminders", "text"] },
    { title: "Lists", parts: ["organizing", "views", "finding", "more"] },
    { title: "Account", parts: ["sharing", "security", "data"] },
    { title: "Reference", parts: ["keys"] },
  ];

  /** What Waymark does, besides the task line, filters, and keys. */
  static readonly all: readonly HelpTopic[] = [
    {
      id: "tasks",
      title: "Working with Tasks",
      points: [
        [
          "Add",
          "Press Q anywhere, or type in the line at the end of a list. N adds one below the highlighted task.",
        ],
        [
          "Edit",
          "Press a title to change it. The arrow at its end, or a tap on a phone, opens everything else.",
        ],
        [
          "Repeat",
          "Completing a repeating task moves it to its next date. Completed earlier, in its menu, counts from another day.",
        ],
        [
          "Sub-Tasks",
          "Press the plus sign on a task, or Shift Q. On a phone, hold the task and choose Edit.",
        ],
        [
          "Select Several",
          "Shift and click, or hold one on a phone and tap others. Then complete, edit, delete, or drag them together.",
        ],
        [
          "Swipe",
          "Right schedules, left adds to today’s focus. Change that in Settings, under General.",
        ],
        ["Files", "Paste or drop them on a task, or while you type one."],
        [
          "Speak",
          "Shift S, or the microphone. It needs an API key, in Settings under Integrations.",
        ],
        [
          "Undo and Redo",
          `Ctrl Z takes back the last change, and ${RedoKey.label()} does it again. Deleted things stay in Trash for 30 days.`,
        ],
      ],
    },
    {
      id: "organizing",
      title: "Projects, Sections, and Labels",
      points: [
        [
          "Projects",
          "Hold tasks, sections, and other projects. More, at the top of one, has all you can do with it.",
        ],
        ["Labels", "Mark tasks in any project. Press one to see them all."],
        [
          "Manage",
          "Lists every project, label, and filter, to arrange, star, archive, or delete.",
        ],
        ["Archive", "Takes a project and its tasks out of every other view."],
        [
          "Fold",
          "The arrow at a heading or task hides what is under it, for you alone.",
        ],
      ],
    },
    {
      id: "text",
      title: "Editing a List as Text",
      points: [
        [
          "Open",
          "Choose Edit as text under More. What saving will change is listed first.",
        ],
        [
          "[3]",
          "A task that is there. Reword, indent, or move its line, and it stays the same task. Remove it to delete the task.",
        ],
        ["No Number", "A new task."],
        ["##", "Starts a section."],
        [">", "Describes the task above."],
        ["Tab", "Makes a sub-task."],
      ],
    },
    {
      id: "views",
      title: "Views and Layouts",
      points: [
        [
          "Display",
          "Shows a view as a list, board, table, or calendar, grouped and sorted as you like. Each view remembers.",
        ],
        ["Drag", "Moves a task to another place, section, day, or column."],
        [
          "Calendar",
          "Press an hour to add a task. Drag a task’s lower edge to make it longer.",
        ],
        [
          "Home",
          "Set as home, under More, chooses the page Waymark opens with.",
        ],
      ],
    },
    {
      id: "reminders",
      title: "Reminders",
      points: [
        [
          "When",
          "30 minutes before a task with a time, unless you choose otherwise in Settings, under Notifications.",
        ],
        [
          "Where",
          "The same page turns on reminders for this device, by email, and a plan for each day.",
        ],
        ["Snooze", "Asks again later. A reminder stays until you dismiss it."],
      ],
    },
    {
      id: "sharing",
      title: "Sharing and Teams",
      points: [
        ["People", "The owner of the server adds them in Settings."],
        [
          "Share",
          "At the top of a project, lets people edit, comment, or only view.",
        ],
        [
          "Teams",
          "Share projects, labels, and filters with everyone in them. Search for New Team to make one.",
        ],
      ],
    },
    {
      id: "more",
      title: "Templates, Audit Trail, and Progress",
      points: [
        ["Templates", "Start a project from a list you use often."],
        ["Audit Trail", "Shows who did what and when."],
        [
          "Progress",
          "Compares what you complete with daily and weekly goals. Search for Progress to turn it on.",
        ],
      ],
    },
    {
      id: "security",
      title: "Security",
      points: [
        [
          "Sessions",
          "Every device that is signed in. Sign out any of them, or all.",
        ],
        [
          "Recovery Email",
          "Lets you set a new password when you forget yours.",
        ],
        [
          "Two-Step Sign-In",
          "Asks for a code from an app on your phone as well.",
        ],
        [
          "Recent Activity",
          "Sign-ins, wrong passwords, and changes. You are told of a sign-in from somewhere new.",
        ],
      ],
    },
    {
      id: "data",
      title: "Your Data and Other Programs",
      points: [
        ["Offline", "Everything works, and is sent when you are back online."],
        [
          "Your Data",
          "In Settings: export, import from other task managers, and daily backups.",
        ],
        [
          "Integrations",
          "In Settings: API tokens, webhooks, tasks from email, and semantic search.",
        ],
        [
          "Calendar Feed",
          "A view shown as a calendar has a link for other calendar apps.",
        ],
      ],
    },
  ];
}
