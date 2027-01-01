# 0041. Marks in Titles, and Completions From Before

Status: Accepted, 2027-01-01.

## Context

The owner wants Markdown in titles, kept to marks within a line. They also want the history of chores that
came from another app, which knew when each was done.

## Decision

- **A title stays the text that was typed, signs included.** The API, exports, and search have it as it is.
  Pages draw `**bold**`, `*italic*`, `~~struck~~`, `` `code` ``, and `++underlined++`. Markdown has no sign
  for the last one; descriptions read it too.
- **A sign counts only around words.** `2 * 3`, `snake_case`, and `C++` stay as they are.
- **What cannot draw marks gets the plain words**: notifications, mail, calendar feeds, and what a screen
  reader is told. Inside `` `code` ``, `p1` or `#name` is text and sets nothing.
- **No links in titles.** A press on a title edits it or opens the task, and a link would take that press.
- **A program can write down past completions** of a task, by day or instant and by who did it. They go to
  the history and to Progress only: no date moves, and nobody is told. Sending them again adds nothing.
- **The history is ordered by when things happened**, no longer by when they were written down.

## Alternatives Considered

| Option                                   | Why not                                                      |
| ---------------------------------------- | ------------------------------------------------------------ |
| The Markdown reader of descriptions      | Its file comes later; every list would wait for it or redraw |
| Keep marks beside the title, not in it   | Every program and export would have to learn a second field  |
| Complete the task once for each past day | Moves its date every time, and sends reminders and webhooks  |
| Keep past days in comments               | They are not in the history of the task, nor counted         |

## Consequences

A title from before that has such signs around words is drawn with the mark from now on. Nothing in it
changes, and a backslash does not keep a sign; `` `code` `` does.
