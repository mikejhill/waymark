# Roadmap

Status: Phases 1 to 8 are done, and released as 1.0.0. Phase 9 is under way. Last changed
2026-12-21.

Each phase ends in a release that is useful on its own. A phase lists what it
delivers, not how; the principles it leans on are in the
[philosophy](design/philosophy.md).

## Phase 1: Capture and Plan (Single User)

The smallest Waymark worth using every day.

- Workspace, toolchain, CI, container image, and a documented install.
- Domain core: tasks with sub-tasks (four levels), nested projects, sections,
  labels, four priorities, descriptions in Markdown, and the permanent Inbox.
- Task line grammar: dates and times, `every` and `every!` recurrence with
  `starting` and `until` bounds and a moved `due` date, priorities, `#project`, `/section`, `@label`,
  `{deadline}`, and `for <duration>`, with live token highlighting and one-key
  revert (P1, P8).
- Recurrence engine: completing a recurring task advances it and logs the
  completion; "complete forever" ends it.
- Query language: parser and evaluator for dates, deadlines, priorities, labels,
  projects, sections, text, structure, and boolean operators (P2).
- Views: Inbox, Today (with overdue), Upcoming, project, label, and filter pages,
  each showing its query; list layout.
- Sync: command log with revisions, local-first web store, offline queue, and a
  visible sync status (P3).
- Undo for every routine action, and a 30-day trash (P4).
- Command bar and the keyboard layer (P5).
- Single owner account with password sign-in and sessions.

## Phase 2: Organize and Display

- Waymark's own visual language: routes and blazes,
  paper and ink, an owned palette, and a new icon, applied to every screen first.
- Display options per view: grouping, sorting, completed tasks, saved per view.
- Board layout with sections or groups as columns; drag and drop everywhere,
  including keyboard pick-up-and-move.
- Bulk selection and bulk actions.
- Text mode: open any list as plain text, edit, and save (P8).
- Comments with attachments on tasks and projects; search over titles,
  descriptions, and comments.
- Completed tasks list, reopen, duplicate, archive, favorites, home view setting.
- Light, dark, and system themes; installable progressive web app.

## Phase 3: Reminders and Notifications

- Automatic, relative, absolute, and recurring reminders; snooze.
- Delivery through web push and email (SMTP), configured by the owner.
- In-app notification panel; optional daily digest and day-planning prompts.

## Phase 4: Calendar and Time

- Durations drive a calendar layout (day, week, month) with time blocking and an
  unscheduled tray.
- Table layout with configurable columns.
- Read-only iCalendar feed; two-way calendar sync is evaluated afterward.

## Phase 5: People

- Multiple users per instance, project sharing by invite, and roles.
- Assignment, mentions, reactions, and notifications for what others do.
- Team spaces with folders, shared labels, and shared filters.

## Phase 6: History, Progress, and Templates

- Activity log with filters and Markdown export.
- Opt-in progress: daily and weekly goals, streaks, days off, and per-project
  progress (P6).
- Templates: save a project as a template and apply one; CSV import and export.
- Full export and import in the open format; scheduled backups (P7).

## Phase 7: Integrations

- Documented public API with personal tokens; webhooks.
- Email to Inbox or to a project, with inline task line syntax.
- Importers from other task managers.

## Phase 8: A Quiet Interface

From the [UX review](design/ux-review.md):

- A neutral, flat look with new color schemes, and dates in the reader's own format.
- A shorter sidebar, a Settings page, and pages instead of dialogs.
- Filters written in the sidebar, whose parts fold away.
- A control, a key, and a tooltip for every field of a task, an exact date picker, and adding from any page.
- Selecting, dragging, and keys that act on what the person is looking at.
- Search that finds tasks, and archived projects that say what they are.

## Phase 9: Solid Ground

The points a review of the whole project left open, and the first use of every
integration outside the tests.

- Done: repeating tasks keep month ends, leap days, and intervals when written
  again; hourly rules follow the clock; the same occurrence completed on two devices
  advances once; typed weeks start on the calendar's first day.
- Done: queries and Today follow the account's time zone everywhere; a query error
  shows where the mistake is.
- Done: imports keep or report every row: time zones and excluded dates in calendar files,
  missing references, unreadable files, and deadlines in templates.
- Done: Waymark opens without a connection.
- Done: the Trash lists projects, sections, and everything else that can be deleted, with
  the tasks that went along.
- Done: only what is shown can be selected with the keyboard, dialogs hold the focus, and
  shortcuts leave text fields and buttons alone.
- Done: backups report missing files, and incoming email is never processed twice.
- Done: records of applied changes and of removals end after a year.
- Push, email, calendar feeds, and imports tried against real services.
- Done: mutation testing of the core and sync packages, as a weekly report.

## Phase 10: Account Security

- Done: changing the password, seeing and ending sessions, waits after wrong passwords,
  a record of what happened, and alerts.
- Done: two-step sign-in with an authenticator app.
- Done: password resets, and API tokens that end.
- Done: running inside Home Assistant, with its sign-in.

## Phase 11: Assisted Capture

- Done: speaking one or more tasks, and searching by meaning, with one's own API key.
- Capturing tasks from pasted text, images, and documents.
- An MCP server for external agents.
- Turning forwarded email into structured tasks.

Not planned: natural language to query translation, and AI assistants or
automations.
