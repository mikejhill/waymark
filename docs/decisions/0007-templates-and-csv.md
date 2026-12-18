# 0007. Templates Are Lists as Text, With Dates That Count From a First Day

Status: Accepted, 2026-12-18

## Context

People repeat whole lists: a trip, a move, a review. They want to keep a project's tasks,
and start again with dates that make sense the next time. They also want tasks in and out
of spreadsheets and other apps. Text Round-Trips (P8) already says a list can be text.

## Decision

- **A template is rows of task lines.** It uses the same grammar as the capture line, so it
  can be read, written, and changed as text. Descriptions are kept beside the lines.
- **Dates count from the first day.** Saving a project makes the earliest date in it `today`
  and the others `in 5 days`. Starting from a template asks for the first day. Repeating
  tasks start over on that day.
- **People stay behind.** Who a task was given to is left out, because a template is used
  with other people, or by a team.
- **Templates sync like everything else.** They work offline, can be offered to a team, and
  go to the trash for 30 days.
- **CSV has a column for each part of a task.** Dates are `2027-01-05 09:00`, which
  spreadsheets understand. Reading accepts the column names other apps use. A cell that
  cannot be read goes in the description, and lines that hold no task are counted aloud.
- **Cells never run.** Text a spreadsheet would treat as a formula is written with a leading
  apostrophe, which reading takes off again.

## Alternatives Considered

| Option                           | Why not                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------- |
| A copy of the project, as a file | Cannot be changed without starting it, and its dates are in the past         |
| Dates as a number of days        | A second way to write dates, when the grammar already says `in 5 days`       |
| A task line in one CSV column    | Short and exact, but a spreadsheet could not sort by date or filter by label |

## Consequences

Comments and finished tasks are not part of a template or a CSV file; the full export holds
them. Changing the grammar changes what old templates mean, so it must keep reading the
phrases templates are written with.
