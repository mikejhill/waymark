# 0006. Progress Is Opt-In and Counts Completions by Day

Status: Accepted, 2026-12-18

## Context

Some people are helped by a goal and a streak; others are nagged by them. Calm by Default
(P6) says they stay off until asked for. They also need a number the workspace does not
have: how many tasks someone finished on a day, when a repeating task stays open.

## Decision

- **Off until turned on.** Nothing about progress shows until a person opens the Progress
  screen and turns it on. Nothing about it ever sends a notification.
- **Goals and streaks, no points.** A person sets how many tasks they want to finish in a
  day and in a week. There are no scores, levels, or penalties for overdue tasks.
- **Rest does not break a streak.** Days off are chosen by weekday, and a break pauses
  everything until it ends. Today never breaks a streak, because it is not over.
- **A goal applies from the day it is set.** Raising it does not undo earlier days.
- **The server keeps a tally.** Each completion by a person is one row with the day, the
  task, and the project, beside the history. The day is the one the person saw when they
  completed the task. Reopening the task takes the row back.
- **The tally outlives the task.** When a task or project is deleted for good, its rows keep
  the day and forget what it was. Emptying the trash must not break a streak.

## Alternatives Considered

| Option                       | Why not                                                                |
| ---------------------------- | ---------------------------------------------------------------------- |
| Count entries in the history | Deleting a task deletes its history, which would change days long past |
| Count completed tasks        | Repeating tasks keep no record of the days they were completed         |
| Points and levels            | They reward splitting tasks up, and punish a bad week                  |

## Consequences

Counting starts with the version that introduces it. The numbers come from the server, so
the screen needs a connection; a project's share of finished tasks works without one.
