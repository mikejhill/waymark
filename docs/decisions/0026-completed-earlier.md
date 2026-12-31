# 0026. Completed on an Earlier Day

Status: Accepted, 2026-12-31.

## Context

Chores are often ticked off days after they were done. Completing one always counted from today, so
"every! 7 days" came back too late, and the progress of the day it was done stayed too low.

## Decision

- **A completion can name the day it was done**, today or earlier. The `complete` command carries it
  as `on`, and leaves it out when that is today.
- **The rule still decides what follows.** `every!` counts from that day. `every` keeps its fixed
  dates and goes to the first one after that day, or after the planned date when that is later. The
  next date may have passed already: then it is late, because that occurrence was missed.
- **Everything counts it on that day:** the Completed list, goals, and streaks. The history keeps
  when it was entered and says when it was done.
- **Only the day is asked for.** Where a moment is needed, as for hourly repeats, it is the present
  time of day on that day.
- **It is one step beside Complete,** in the menus of a task, the bar for several, and on `Shift E`.
  The message names the next date, and Undo takes it back.

## Alternatives Considered

| Option                                  | Why not                                                              |
| --------------------------------------- | -------------------------------------------------------------------- |
| Moving the next date by hand            | The person does the arithmetic, and progress still counts it today   |
| Turning `every` into `every!` this once | Would shift fixed dates, such as rent on the 1st, that must not move |
| Asking for the day at every completion  | Slows down the most common action for the sake of a rare one         |

## Consequences

A server older than the app ignores `on` and counts the completion from today.
