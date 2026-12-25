# 0021. Lines of a List as Text Have Numbers

Status: Accepted, 2026-12-25. Changes how [decision 0007](0007-templates-and-csv.md) writes sections and
descriptions.

## Context

Edit as Text showed a list as plain lines and, on saving, guessed which line was which task by
comparing words and places. Renaming a task while moving it could delete it and add another,
without its comments, files, and history. A line that ended in a colon was a section, so a task
named "Pack:" could not be written. Descriptions, comments, and files were not shown at all, and
nothing said what would become of them.

## Decision

- **A number says which task or section a line is.** `[3] Order boxes` is the third entry of the
  list as it was opened, wherever the line goes and whatever it says. A line without a number is
  new. A number that is gone sends its entry to the Trash. A number written twice makes a copy.
- **Every kind of line has its own sign.** `##` begins a section and `>` a line of the description
  of the task above. Everything else is a task. A colon is only a colon.
- **What is not text is kept by the number.** Comments, files, and history are not in the text.
  They stay with their task.
- **The changes are listed before saving**, by name: added, changed, moved, and deleted. A line
  that cannot be read is named with its line number, and nothing is saved until it is fixed.
- **Templates and pasted lists use the same signs**, without numbers. Templates written before
  are shown with the new signs; what they hold does not change.

## Alternatives Considered

| Option                             | Why not                                                           |
| ---------------------------------- | ----------------------------------------------------------------- |
| Better guessing                    | Would still be wrong at times, and nobody could say when          |
| The full id of a task at each line | Long, and easy to damage; a small number is enough for one edit   |
| Hidden marks beside the text       | Lost when lines are cut and pasted, which is what the text is for |
| Text for new tasks only            | Gives up changing a whole list at once (P8)                       |

## Consequences

The numbers count only for one edit and are given anew the next time. Text copied out to another
program and back works as long as the numbers are kept.
