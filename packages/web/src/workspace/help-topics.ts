/** @file What the Help page explains, which only that page needs. */

/** A part of Help about one feature. */
export interface HelpTopic {
  readonly id: string;
  readonly title: string;
  readonly points: readonly string[];
}

/** What the Help page explains. */
export class HelpTopics {
  /** What Waymark does, besides the task line, filters, and keys. */
  static readonly all: readonly HelpTopic[] = [
    {
      id: "tasks",
      title: "Working with Tasks",
      points: [
        "Press a task to edit its title. The arrow at its end opens it, and so does a tap on a phone. There, everything about it can be changed: its dates, priority, project, labels, reminders, notes, sub-tasks, and comments with files.",
        "Enter edits the title of the task you are at, O opens it, E completes it, and Shift Q adds a sub-task under it, and N a task below it. With a mouse, the plus sign on the task adds a sub-task; on a touchscreen, hold the task and choose Sub-Task. Its menu has both.",
        "Finishing a task that repeats moves it to its next day. Undo takes back the last change, whatever it was.",
        "In an open task, Up and Down go from field to field, Enter edits one, and Escape goes back a step: to the fields, and then the task closes.",
        "Shift Enter adds a new task and opens it. Paste a picture or another file while you type a task, or with one highlighted, to attach it.",
        "Descriptions are written in Markdown: lists, checkboxes, links, bold, and more. Enter goes on with a list, Tab indents it, and Preview shows how it will look.",
        "Press Q anywhere to add a task. It goes to the project, section, or day of the task you are at; press Escape first to leave that task, and it goes to the page you are on. In a list, the line at its end adds to it, and each project and section has one of its own. The up and down arrow keys stop at these lines too, and Enter types in them.",
        "Shift and click selects several tasks, to finish, move, label, or plan them together. Dragging one of them takes the rest along.",
        "On a touchscreen, press and hold a task to select it, then tap others to add them. A swipe to the right schedules a task and one to the left puts it in the focus of today; Settings, General changes what each does.",
        "Deleting a project, section, or label asks first; a task goes at once, with Undo. Both wait in Trash for 30 days. Finished tasks are under Completed, where they can be reopened.",
        "To speak tasks, press Shift S or the microphone beside a new task. Say one or several, with dates and projects, and check them before they are added. It needs an API key, which you enter in Settings, under Integrations. The same key turns on Semantic Search, which finds tasks that say the same in other words.",
      ],
    },
    {
      id: "organizing",
      title: "Projects, Sections, and Labels",
      points: [
        "A project holds tasks and can have sections. It can also hold other projects: choose Add a sub-project under More, or set Parent to move one that is there already. A task that names no project goes to the project you are in, or to your Inbox.",
        "Labels cut across projects. Press one in Manage to see every task that has it.",
        "Manage has every project, filter, and label, one list at a time. Add, rename, and arrange them there, mark favorites with the star, or select several to favorite, archive, or delete them together. A box over each list puts it in the sidebar.",
        "The library, in Manage, has completed tasks, the trash, the audit trail, and templates.",
        "The headings in the sidebar fold away what is under them.",
        "More, at the top of a project, is where to rename, favorite, archive, or delete it, add sections, and use templates and CSV files. An archived project keeps its tasks out of every other view, and takes no new ones.",
        "The arrow before a heading hides its tasks, and the one at the end of a task its sub-tasks, for you alone. The up and down arrow keys stop at headings as well as tasks. Left and Right hide and show what is under the one you are at, and the . key opens its menu.",
        "Pasting several lines where you add a task adds them all.",
      ],
    },
    {
      id: "text",
      title: "Editing a List as Text",
      points: [
        "Edit as text, under More at the top of a project or the Inbox, shows the whole list as lines. What saving will do is listed under them first.",
        "A line that starts with a number, such as [3], is already in the list. Reword it, indent it, or move it anywhere: it stays the same task, with its comments, files, and audit trail.",
        "A line without a number is a new task. When a line with a number is gone, its task goes to the Trash, along with what is under it.",
        "## starts a section, > starts a line of the description of the task above, and two spaces or Tab make a sub-task. A colon has no meaning.",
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
        "The owner of this server adds and invites people in Settings, under People. Someone who was added can be given tasks before they first open Waymark.",
        "Share, at the top of a project, lets you invite people to edit, comment, or view.",
        "A team shares its projects, folders, labels, and views with everyone in it. To make one, press Search and choose New Team.",
      ],
    },
    {
      id: "more",
      title: "Templates, Audit Trail, and Progress",
      points: [
        "Templates start a project from a list you use often. Their dates count from the first day you choose.",
        "The audit trail shows who did what and when, for everything or for one project or task.",
        "Progress compares what you complete with daily and weekly goals. It is off until you turn it on: open Search and choose Progress.",
      ],
    },
    {
      id: "security",
      title: "Your Account",
      points: [
        "Settings has a Security part: change your password, see every device that is signed in, and sign out the ones you no longer use.",
        "Add a Recovery Email there, and a link that sets a new password can reach you when you forget yours. The owner of the server can make one for you, too.",
        "Two-Step Sign-In, also there, asks for a code from an app on your phone each time you sign in.",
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
        "Integrations, in Settings, has API tokens, semantic search, webhooks, and addresses that turn email into tasks. A view shown as a calendar has a link for other calendar apps.",
      ],
    },
  ];
}
