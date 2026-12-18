# UX Contract

Every promise Waymark makes to the people who use it, with the test that proves it. A
promise without a test is a bug in this contract: add the row and its test in the same
change as the behavior.

End-to-end tests live in [`packages/web/e2e/workspace.spec.ts`](../../packages/web/e2e/workspace.spec.ts)
and run against the real server serving the built web app. Unit tests named in the
evidence column live in each package's `tests/` folder.

| ID    | Promise                                                                                                                                                                                                         | Evidence                                                                                                                 |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| UX-01 | On a new server, the first screen asks for the owner account, then opens the workspace.                                                                                                                         | `UX-01 first run creates the owner account and opens the workspace`                                                      |
| UX-02 | One typed line becomes a task with its date, time, project, label, and priority, and the parts it recognized show as chips before you press Enter.                                                              | `UX-02 one typed line becomes a task…`; `parseTaskLine` tests in `core/tests/grammar/task-line.test.ts`                  |
| UX-03 | Pressing a recognized part's chip keeps that part as plain text in the title.                                                                                                                                   | `UX-03 pressing a recognized part keeps it as plain text`                                                                |
| UX-04 | Today lists overdue and today's tasks, and a task added there is due today.                                                                                                                                     | `UX-04 Today lists today's tasks and dates new ones today`; `resolveView` tests in `web/tests/views.test.ts`             |
| UX-05 | Completing a task removes it from the list and offers Undo, which brings it back.                                                                                                                               | `UX-05 completing a task offers Undo, which brings it back`                                                              |
| UX-06 | Deleting never asks for confirmation: the task goes to the Trash, with Undo, and the Trash restores it for 30 days.                                                                                             | `UX-06 deleted tasks go to the Trash and can be restored`; trash purge tests in `server/tests/units.test.ts`             |
| UX-07 | Every main action has a key: select, prioritize, open, close, complete, navigate, and show the shortcuts.                                                                                                       | `UX-07 the keyboard selects, prioritizes, opens, completes, and shows help`; `actionFor` tests                           |
| UX-08 | The palette jumps to any view or runs a query, and any query can be saved as a view.                                                                                                                            | `UX-08 the palette runs a query that can be saved as a view`                                                             |
| UX-09 | A task is edited as one line, with the same grammar as capture.                                                                                                                                                 | `UX-09 a task is edited as one line in its panel`; round-trip tests in `core/tests/grammar/format.test.ts`               |
| UX-10 | Changes made offline appear at once, the status says Offline, and they sync when the connection returns.                                                                                                        | `UX-10 changes made offline show at once…`; `SyncEngine` tests in `web/tests/sync-engine.test.ts`                        |
| UX-11 | A change made in one browser reaches every other signed-in browser.                                                                                                                                             | `UX-11 changes reach another signed-in browser`                                                                          |
| UX-12 | A broken query says what is wrong and where, and the view keeps working.                                                                                                                                        | `UX-12 a broken query explains itself without breaking the view`; parser error tests in `core/tests/query/query.test.ts` |
| UX-13 | Projects hold sections, `/section` alone files a task in the current project's section, and sub-tasks sit under their parent.                                                                                   | `UX-13 projects hold sections, and sub-tasks sit under their parent`                                                     |
| UX-14 | An empty view says what to do next instead of looking broken.                                                                                                                                                   | `UX-14 an empty view says what to do next`                                                                               |
| UX-15 | Each view's grouping, sorting, and completed tasks can be changed from its Display menu; the change shows at once and is kept for that view.                                                                    | `UX-15 a view's display options change it at once and are kept`                                                          |
| UX-16 | Completed tasks are listed by the day they were finished, and any of them can be reopened from there.                                                                                                           | `UX-16 completed tasks are listed by day and can be reopened`                                                            |
| UX-17 | Projects, labels, and views can be marked as favorites and listed first; any view can be the one the app opens to; archiving a project hides it and its tasks until it is unarchived.                           | `UX-17 favorites, the home view, and archiving keep the legend tidy`                                                     |
| UX-18 | The theme follows the system by default and can be set to light or dark on each device.                                                                                                                         | `UX-18 the theme can follow the system or stay light or dark`                                                            |
| UX-19 | Several tasks can be marked (Shift click or X) and completed, prioritized, scheduled, moved, labeled, or deleted together, and one Undo reverts the whole change.                                               | `UX-19 marked tasks change together and undo together`                                                                   |
| UX-20 | A list can be written as plain text: pasting several lines adds one task per line, and Edit as Text changes a project or the Inbox line by line, with indentation for sub-tasks and a colon for sections.       | `UX-20 a list can be written and edited as plain text`                                                                   |
| UX-21 | Tasks can be dragged to reorder them or into another section, day, priority, project, or label group, in a list or a board of columns, and Alt with the arrow keys moves, nests, and lifts the selected task.   | `UX-21 tasks move by dragging, on a list or a board, and by keyboard`                                                    |
| UX-22 | Tasks and projects take comments with text, pasted or attached files, and pictures shown in place; comments can be edited and deleted, rows show how many a task has, and search finds tasks by their comments. | `UX-22 comments carry notes and files, and search finds them`                                                            |
| UX-23 | A reminder written as `!30m` or `!tomorrow 9am`, or the automatic one for a task with a time, alerts once at that moment, can be snoozed or undone, and stays in Notifications until it is read.                | `UX-23 a reminder written in the task line alerts…`; `server/tests/reminders.test.ts`; `core/tests/reminders/`           |
| UX-24 | Each device can be set to get reminders while Waymark is closed, tried with a test, and turned off again; signing out turns it off.                                                                             | `UX-24 reminders can reach this device while Waymark is closed`; `server/tests/push.test.ts`                             |
| UX-25 | One notification a day can say what is due and overdue, at a chosen hour and only when there is something; it and reminders can also come by email once the owner sets a mail server.                           | `UX-25 a daily plan and email can be turned on and tried`; `server/tests/mail.test.ts`                                   |
| UX-26 | Any view can be a calendar of a day, a week, or a month; tasks are planned by dragging them onto a time, resized by their lower edge, added by pressing an hour, and cleared by dragging them back to the tray. | `UX-26 a view can be a calendar where tasks are planned by dragging`; `web/tests/calendar.test.ts`                       |
| UX-27 | Any view can be a table; its columns are chosen per view, and pressing a heading sorts by it, up, then down, then back.                                                                                         | `UX-27 a view can be a table with chosen columns that sort it`; `web/tests/table.test.ts`                                |
| UX-28 | Dated tasks can be read by another calendar app through one secret, read-only link, which can be replaced or turned off at any time.                                                                            | `UX-28 another calendar app can read dated tasks through a secret link`; `server/tests/feed.test.ts`                     |
| UX-29 | The owner invites each person with a link that works once; everyone gets a private account, and removing one says what is deleted and asks first.                                                               | `UX-29 the owner invites people by link and can remove them`; `server/tests/people.test.ts`                              |
| UX-30 | A project can be shared with people on the server to edit, comment, or view; everyone sees the same tasks, keeps their own place for the project, and can leave.                                                | `UX-30 a project can be shared with a role, and left again`; `server/tests/sharing.test.ts`; `sync/tests/access.test.ts` |

## Visual Design

The full rules, tokens, and their reasons are in the [visual language](visual-language.md).

- **Theme.** Paper and ink in light mode, the same trail at night in dark mode, following
  the operating system live. Both themes share the layout; the legend sidebar is dark in
  both.
- **Color.** Ink first, paint rarely. Trail Green (`#0E7C66` light, `#3FBF9B` dark) marks
  focus, the active place, and primary actions. Priority uses ember, ochre, and slate with
  a bar whose length also shows the priority. Overdue uses ember and its own leg. Dates are
  words in ink, never colored by how soon they are.
- **Shape.** Tasks are waymarks on a dashed trail line; markers are blazes (rounded
  rectangles), not circles. No dividers between rows.
- **Type.** View titles in Fraunces at 28 px; body in the system UI font at 15 px; details
  at 13 px; queries, typed dates, and keys in the system monospace font.
- **Spacing.** A 4, 8, 12, 16, 24, 32 px scale.
- **Layout.** Legend sidebar, route, and an optional field card on the right. Below 760 px
  the legend stacks above the route and the field card covers the screen.
- **Interface text.** Title Case for titles, buttons, labels, and status values
  (`Synced`, `Sign Out`, `Save as View`); sentence case for hints, errors, and empty
  states. Product names keep their casing. One term per concept: a task is a _task_,
  a saved query is a _view_, deleted items go to the _Trash_.
