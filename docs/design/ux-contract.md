# UX Contract

Every promise Waymark makes to the people who use it, with the test that proves it. A
promise without a test is a bug in this contract: add the row and its test in the same
change as the behavior.

End-to-end tests live in [`packages/web/e2e/workspace.spec.ts`](../../packages/web/e2e/workspace.spec.ts)
and run against the real server serving the built web app. Unit tests named in the
evidence column live in each package's `tests/` folder.

| ID    | Promise                                                                                                                                            | Evidence                                                                                                                 |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| UX-01 | On a new server, the first screen asks for the owner account, then opens the workspace.                                                            | `UX-01 first run creates the owner account and opens the workspace`                                                      |
| UX-02 | One typed line becomes a task with its date, time, project, label, and priority, and the parts it recognized show as chips before you press Enter. | `UX-02 one typed line becomes a task…`; `parseTaskLine` tests in `core/tests/grammar/task-line.test.ts`                  |
| UX-03 | Pressing a recognized part's chip keeps that part as plain text in the title.                                                                      | `UX-03 pressing a recognized part keeps it as plain text`                                                                |
| UX-04 | Today lists overdue and today's tasks, and a task added there is due today.                                                                        | `UX-04 Today lists today's tasks and dates new ones today`; `resolveView` tests in `web/tests/views.test.ts`             |
| UX-05 | Completing a task removes it from the list and offers Undo, which brings it back.                                                                  | `UX-05 completing a task offers Undo, which brings it back`                                                              |
| UX-06 | Deleting never asks for confirmation: the task goes to the Trash, with Undo, and the Trash restores it for 30 days.                                | `UX-06 deleted tasks go to the Trash and can be restored`; trash purge tests in `server/tests/units.test.ts`             |
| UX-07 | Every main action has a key: select, prioritize, open, close, complete, navigate, and show the shortcuts.                                          | `UX-07 the keyboard selects, prioritizes, opens, completes, and shows help`; `actionFor` tests                           |
| UX-08 | The palette jumps to any view or runs a query, and any query can be saved as a view.                                                               | `UX-08 the palette runs a query that can be saved as a view`                                                             |
| UX-09 | A task is edited as one line, with the same grammar as capture.                                                                                    | `UX-09 a task is edited as one line in its panel`; round-trip tests in `core/tests/grammar/format.test.ts`               |
| UX-10 | Changes made offline appear at once, the status says Offline, and they sync when the connection returns.                                           | `UX-10 changes made offline show at once…`; `SyncEngine` tests in `web/tests/sync-engine.test.ts`                        |
| UX-11 | A change made in one browser reaches every other signed-in browser.                                                                                | `UX-11 changes reach another signed-in browser`                                                                          |
| UX-12 | A broken query says what is wrong and where, and the view keeps working.                                                                           | `UX-12 a broken query explains itself without breaking the view`; parser error tests in `core/tests/query/query.test.ts` |
| UX-13 | Projects hold sections, `/section` alone files a task in the current project's section, and sub-tasks sit under their parent.                      | `UX-13 projects hold sections, and sub-tasks sit under their parent`                                                     |
| UX-14 | An empty view says what to do next instead of looking broken.                                                                                      | `UX-14 an empty view says what to do next`                                                                               |

## Visual Design

- **Theme.** Light and dark follow the operating system, including live changes. Both
  themes use the same layout and change only colors.
- **Color.** One accent, Trail Green (`#0E7C66` light, `#2FB394` dark), plus neutrals.
  Color carries meaning only: priority rings (P1 red, P2 amber, P3 blue), date tones
  (overdue red, today green, this week violet), and the sync dot. Text meets WCAG AA in
  both themes.
- **Type.** The system UI font at 14 px; 22 px view titles; 12 px for details. Code-like
  text (queries) uses the system monospace font.
- **Spacing.** A 4, 8, 12, 16, 24 px scale.
- **Layout.** Sidebar, list, and an optional task panel on the right. Below 760 px the
  sidebar stacks above the list and the panel covers the screen.
- **Interface text.** Title Case for titles, buttons, labels, and status values
  (`Synced`, `Sign Out`, `Save as View`); sentence case for hints, errors, and empty
  states. Product names keep their casing. One term per concept: a task is a _task_,
  a saved query is a _view_, deleted items go to the _Trash_.
