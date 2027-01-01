# 0029. Calmer Lists and Lines

Status: Accepted, 2026-12-31. [Decision 0036](0036-pressing-and-pasting.md) changes what it says about
the pointer: passing over a task highlights nothing.

## Context

Daily use of Waymark showed where it did more than was asked. A key for one field opened the whole
task and took three presses of Escape to leave. Quick add took its project from whatever the pointer
was over. Back left the page while a task was being written, without a word about it.

## Decision

- **A key for one field shows that field only**, in a card beside the row. With the task open, its own
  field is used.
- **The pointer highlights, and the arrow keys mean it.** Keys that change a task work on either
  highlight, as they show what they change. A new task shows only words in its line, so
  only the arrow keys give it a project or a day.
- **Back closes what is open before it leaves the page.** Each thing that opens over the page has an entry in
  the browser's history. The entry goes when it is closed another way.
- **Unfinished new tasks are kept and pointed out**, rather than asked about. A question on
  every way out would stop people who only want to look something up. The words are kept in the browser's
  storage for each person, and go on signing out, in every tab.
- **The line of a new task is a text area without line breaks.** It wraps, and Enter still adds the task.

## Alternatives Considered

| Option                                   | Why not                                                            |
| ---------------------------------------- | ------------------------------------------------------------------ |
| Ask "Discard this task?" on leaving      | A dialog on each way out, and Escape already keeps the words       |
| Sync unfinished tasks between devices    | Half a line is not a task yet, and it would need rules for merging |
| Hovering highlights nothing for the keys | Keys on the task under the pointer are quick, and were asked for   |
| Only `/` for Search                      | It is a letter in every field, so Search needs a key there too     |

## Consequences

Two tabs keep their lines side by side, and what one discards goes from the other. The words in a line
that is open in the other tab stay there until that tab learns of the sign-out, as all of its page does.

A browser that keeps no storage holds unfinished tasks until the page is closed. On a shared computer
the words stay in the browser until sign-out, as the synced tasks do.
