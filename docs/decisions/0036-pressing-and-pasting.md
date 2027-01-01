# 0036. Pressing a Task Edits It

Status: Accepted, 2027-01-01. Changes what [0029](0029-calmer-lists-and-lines.md) says about the pointer.

## Context

Keys acted on whatever task the pointer was over. That was quick when it was meant, but the pointer is
mostly somewhere by chance: after passing over a task, Down went on from there and not from where the
keys had been. Pressing a task opened its details, though most often only its words had to change.

## Decision

- **Only a press or a key highlights.** The pointer passing over a task changes nothing, and nothing among the
  results of the search or the late tasks that are gone through one by one.
- **A press on a title edits it**, with the cursor at the place that was pressed. A button at the end of each
  row opens the task, and `O` does too. A task on a calendar is too small to type in, so a press opens its
  details with the title ready to edit.
- **A tap on a phone still opens the task.** The keyboard of a phone covers half the list, and the details have
  the title to edit.
- **What shows on the highlighted row has its room in every row**, so a title wraps the same with and
  without the highlight.
- **The highlight stays close** when its task is done: the sub-tasks of the same task come before the rest of the list.
- **What is pasted goes to the highlighted task.** With a file there is no other meaning, and a task is where files
  belong. It becomes a comment, as every file on a task is in one. Where text is typed, text that is copied
  together with a picture of itself, as from a table, is what was meant.
- **A file opens in the page.** Pictures, text, and PDF files are shown there. Others can be
  downloaded from there.

## Alternatives Considered

| Option                                        | Why not                                                          |
| --------------------------------------------- | ---------------------------------------------------------------- |
| Highlight under the pointer after a pause     | Still by chance, and now also late                               |
| Edit on a second press, as files are renamed  | Two presses for the most frequent change, and hard to guess      |
| Edit on a tap as well                         | The keyboard slides in on every tap, also on those meant to look |
| Show the buttons of a row over its text       | They would cover the end of a long title                         |
| Files on the task itself, apart from comments | A second place to look in, and nobody would see who added them   |

## Consequences

Each title has a little less room, as the two buttons at its end keep their place. Whoever used the pointer
to choose what a key is for presses the task first, and Escape leaves the title.
