# Keyboard

Status: Accepted, 2026-12-28. How the keys fit together, so that a new one is chosen to match and
not only because a letter is free. `?` in the app lists every key, and
[shortcuts.ts](../../packages/web/src/workspace/shortcuts.ts) holds them.

## Rules

1. **One key per action.** In a given place an action has one key. There are no second ways, such
   as letters that do what the arrows do. Search is the exception: `/` is a letter while something
   is typed, so `Ctrl K` works there.
2. **One key, one meaning.** A key does the same kind of thing wherever it works. Enter always
   changes the name of what is highlighted, or opens a field.
3. **The highlight decides.** Keys act on the highlighted item: the one the arrows came to, or the
   one that was pressed. Passing over others with the pointer highlights nothing, because it is often
   somewhere by chance. Where tasks are selected with `X`, a key that changes tasks is for those;
   Enter and `O` are always for the highlighted one.
4. **Nothing needs a key.** Whatever a key does, a pointer and a finger can do too.
5. **The browser keeps its keys.** Alt with an arrow stays Back and Forward.
6. **Shift is the other side of a key.** `E` completes, `Shift E` completes as of another day;
7. **Undo and redo are the system's.** `Ctrl Z` undoes and `Ctrl Y` redoes; on a Mac, where browsers open
   the history with Y, `Cmd Shift Z` does. While something is typed, they are the text's own.

## Levels

Work goes in through four levels, and Escape always goes one step back out.

```mermaid
flowchart LR
  A[Page] -->|Up, Down, or a press| B[Highlighted item]
  B -->|Enter| C[Its name is edited in place]
  B -->|O| D[Task open beside the list]
  B -->|A field's key| G[That field is edited beside the row]
  D -->|O| E[Its fields] -->|Enter| F[A field is edited]
  C -->|Esc| B
  G -->|Esc| B
  F -->|Esc| E
  E -->|Esc, which closes the task| B
  D -->|Esc| B
  B -->|Esc| A
```

In the list, Escape first drops a selection, then closes the open task, then clears the
highlight.

Once the highlighted task is completed or deleted, the highlight goes to the closest one: another
sub-task of the same task, then that task, then its section, then its project. In each, the next one
comes first.

## In a List

Up and Down stop at headings, tasks, and every "Add a task" line, in the order they are seen.
Page Up and Page Down go several tasks at a time.

| To                                         | Task            | Section      | Project heading  | "Add a task" |
| ------------------------------------------ | --------------- | ------------ | ---------------- | ------------ |
| Change it                                  | Enter           | Enter        | Enter goes there | Enter types  |
| Open the details                           | O               |              |                  |              |
| Hide what is in it, or go to what it is in | Left            | Left         | Left             |              |
| Show what is in it, or go into it          | Right           | Right        | Right            |              |
| Move it                                    | Ctrl Up/Down    | Ctrl Up/Down |                  |              |
| Nest it, or lift it out                    | Ctrl Right/Left |              |                  |              |
| Complete it                                | E               |              |                  |              |
| Complete it as of an earlier day           | Shift E         |              |                  |              |
| Add a sub-task                             | Shift Q         |              |                  |              |
| Add a task below it                        | N               |              |                  |              |
| Speak tasks                                | Shift S         |              |                  |              |
| Select it                                  | X               |              |                  |              |
| Delete it                                  | Delete          | Delete       |                  |              |
| Open its menu                              | `.`             | `.`          | `.`              |              |

A field of a task has the first letter of its name, and is edited beside the row unless the task is
open: `P` project, `S` section, `A` assignee, `L`
labels, `D` date, `Shift D` deadline, and `R` reminders. `1` to `4` set the priority, `F` puts the
task in the focus of today or takes it out, and `T` edits the whole task as text.

## Where a New Task Goes

`Q` opens quick add with what the highlighted item says: its project, section, day, or label.
With nothing highlighted, the page says it, and a page with no project of its own means the Inbox.
The Add Task button in the sidebar always takes the page. In the line, Enter adds the task and Shift
Enter also opens it.

## On the Manage Page

The rows are links, so Enter opens one and `F2` renames it. The other keys are those of a list.
