/** @file Every shortcut as it is listed, for the list of them and the search (P5). */

import { RedoKey } from "./shortcuts.ts";

/** One shortcut, as it is listed. */
interface Shortcut {
  readonly keys: string;
  readonly description: string;
}

/** Shortcuts for one kind of work. */
export interface ShortcutGroup {
  readonly title: string;
  readonly shortcuts: readonly Shortcut[];
}

/** The shortcuts, in groups. */
export class ShortcutList {
  /** Every shortcut, as Help and the list of shortcuts show them. Each action has one key (P5). */
  static readonly groups: readonly ShortcutGroup[] = [
    {
      title: "Anywhere",
      shortcuts: [
        { keys: "Q", description: "Add a task" },
        { keys: "Shift S", description: "Speak tasks" },
        { keys: "/", description: "Search or run a command" },
        { keys: "Ctrl K", description: "Search, also while typing" },
        { keys: "Ctrl Z", description: "Undo" },
        { keys: RedoKey.label(), description: "Redo" },
        { keys: "?", description: "Show these shortcuts" },
        { keys: "M", description: "Open the More menu" },
        { keys: "V", description: "Open the Display menu" },
        { keys: "Ctrl Enter", description: "Save the text you are writing" },
        { keys: "Esc", description: "Close or cancel" },
      ],
    },
    {
      title: "Lists",
      shortcuts: [
        {
          keys: "↑ / ↓",
          description: "Previous or next item in the list",
        },
        {
          keys: "Page Up / Down",
          description: "Ten tasks up or down",
        },
        {
          keys: "← / →",
          description: "Collapse or go to its parent; expand or go into it",
        },
        {
          keys: "Enter",
          description: "Edit the name, or type a new task",
        },
        { keys: "Ctrl ↑ / ↓", description: "Move a task or section" },
        { keys: "Delete", description: "Delete it" },
        { keys: ".", description: "Open its menu" },
      ],
    },
    {
      title: "Tasks",
      shortcuts: [
        { keys: "O", description: "Open the task, then go to its fields" },
        { keys: "E", description: "Complete" },
        { keys: "Shift E", description: "Complete, as done earlier" },
        { keys: "F", description: "Add to today’s focus, or remove" },
        { keys: "N", description: "Add a task below it" },
        { keys: "Shift Q", description: "Add a sub-task" },
        { keys: "X", description: "Select it, to change several at once" },
        {
          keys: "Ctrl → / ←",
          description: "Make it a sub-task, or move it out",
        },
        { keys: "T", description: "Edit as text" },
        { keys: "P", description: "Project" },
        { keys: "S", description: "Section" },
        { keys: "1 – 4", description: "Priority" },
        { keys: "A", description: "Assignee" },
        { keys: "L", description: "Labels" },
        { keys: "D", description: "Date, time, and repeat" },
        { keys: "Shift D", description: "Deadline" },
        { keys: "R", description: "Reminders" },
      ],
    },
    {
      title: "Open Task",
      shortcuts: [
        { keys: "↑ / ↓", description: "Previous or next field" },
        { keys: "Enter", description: "Edit the field" },
        { keys: "Esc", description: "Stop editing, then close the task" },
      ],
    },
    {
      title: "New Task",
      shortcuts: [
        {
          keys: "Tab",
          description: "Go to the description, then the fields",
        },
        { keys: "Enter", description: "Add the task" },
        { keys: "Shift Enter", description: "Add the task and open it" },
        { keys: "Ctrl Enter", description: "Add the task and start another" },
        { keys: "Alt ↑ / ↓", description: "Move a sub-task up or down" },
      ],
    },
    {
      title: "Description",
      shortcuts: [
        { keys: "Enter", description: "Continue a list" },
        {
          keys: "Tab or Shift Tab",
          description: "Indent a list item, or move it back",
        },
        { keys: "Ctrl B", description: "Bold" },
        { keys: "Ctrl I", description: "Italic" },
        {
          keys: "Ctrl Shift P",
          description: "Switch between preview and text",
        },
      ],
    },
    {
      title: "Go To",
      shortcuts: [
        { keys: "G then I", description: "Inbox" },
        { keys: "G then T", description: "Today" },
        { keys: "G then U", description: "Upcoming" },
        { keys: "G then E", description: "Everything" },
        { keys: "G then M", description: "Manage" },
        { keys: "G then N", description: "Notifications" },
      ],
    },
    {
      title: "Search",
      shortcuts: [
        { keys: "↑ / ↓", description: "Previous or next result" },
        {
          keys: "Page Up / Down",
          description: "Previous or next page of results",
        },
        { keys: "Enter", description: "Open it" },
      ],
    },
    {
      title: "Manage",
      shortcuts: [
        { keys: "↑ / ↓", description: "Previous or next row" },
        { keys: "Enter", description: "Open it" },
        { keys: "F2", description: "Rename" },
        { keys: "F", description: "Favorite" },
        { keys: "X", description: "Select it, to change several at once" },
        { keys: "Ctrl ↑ / ↓", description: "Move it up or down" },
        { keys: ".", description: "Open its menu" },
        { keys: "Delete", description: "Delete the selected items" },
      ],
    },
  ];

  /** The keys for what a shortcut is described as, the first where there are several; null for none. */
  static keysFor(description: string): string | null {
    const found = ShortcutList.groups
      .flatMap(({ shortcuts }) => shortcuts)
      .find((shortcut) => shortcut.description === description);
    return found?.keys.split(" or ")[0] ?? null;
  }
}
