# UX Review

Status: Complete, 2026-12-18, of version 0.9.0. Every screen was walked through in both themes,
on a desktop and a phone, along the [user flows](user-flows.md). The rules that came out of it are
in the [philosophy](philosophy.md#experience-principles) and the [design guide](design-guide.md);
[decision 0015](../decisions/0015-quiet-interface.md) records the change of direction.

## Summary

The engine is fast and complete. The interface around it asks for too much attention: a dark
panel with up to twenty links, a serif for titles, decoration that looks like a control, and nine
different dialogs. What can be done is often only reachable by knowing what to type.

Severity: **High** hides or loses work, or blocks a flow. **Medium** slows a common flow.
**Low** is polish.

## Findings

### Look

| #   | Finding                                                                                                                  | Severity | Change                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------ |
| L1  | Color schemes tint every surface, so the whole page is green, brown, or purple, and text sits on color.                  | Medium   | Neutral surfaces; a scheme changes the accent and a trace of warmth      |
| L2  | Serif titles and a bookish wordmark look dated beside dense lists.                                                       | Medium   | One sans-serif family; hierarchy from size and weight                    |
| L3  | Outlined, rounded buttons everywhere. All actions look equally important.                                                | Medium   | Flat buttons; a fill only for the main action; icons for well-known ones |
| L4  | Selected rows are rounded blocks with a curved edge that breaks between rows.                                            | Medium   | A flat tint across the list; neighboring rows join into one block        |
| L5  | A filled square beside each heading looks like a checkbox or a handle, and does nothing. The dashed line has no meaning. | Medium   | Both go. A heading is text over a hairline                               |
| L6  | The syntax legend is two lines of underlined monospace in four colors, shown all the time.                               | Medium   | One quiet line of sign and meaning, shown while typing                   |

### Navigation

| #   | Finding                                                                                                       | Severity | Change                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------- |
| N1  | Twelve fixed links plus projects and labels. Daily places and yearly ones have the same weight.               | Medium   | Three places, then projects, labels, and views; the rest under More or in Settings |
| N2  | The order is accidental: Integrations before Trash, account items after records.                              | Low      | Records together under More, Trash last; setup in Settings                         |
| N3  | Notifications, Theme, Your Data, People, Shortcuts, Share, and text editing each open a dialog over the work. | Medium   | Pages and panels with an address. Only search and quick add float                  |
| N4  | Settings are spread over four dialogs and a screen.                                                           | Medium   | One Settings page with sections                                                    |
| N5  | Notifications takes a full row for something usually empty.                                                   | Low      | A bell with a dot when there is news                                               |
| N6  | Search finds projects, labels, and commands, but not tasks, unless the reader knows to run a query.           | High     | Tasks come first in search results and open in place                               |

### Capture

| #   | Finding                                                                                      | Severity | Change                                                                     |
| --- | -------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------- |
| C1  | A task can only be added on pages with a list. On Help or History the shortcut does nothing. | High     | Quick add: a small panel over any page, with `n` or the Add Task button    |
| C2  | The add line is above the list, and the new task appears below, out of sight in a long list. | Medium   | The line is at the end of the list, where the task appears                 |
| C3  | An archived project looks empty and still accepts tasks, which then vanish.                  | High     | Its page shows its tasks, says what archived means, and cannot be added to |

### Task Details

| #   | Finding                                                                                                               | Severity | Change                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------- |
| T1  | Date, deadline, priority, project, labels, reminders, and duration can only be changed by editing one line of syntax. | High     | A row for each, with its own control; the line stays available as text     |
| T2  | No way to pick an exact date with the pointer.                                                                        | High     | One date picker for dates, deadlines, and reminders, which also reads text |
| T3  | Sub-tasks begin with a zero and a lone input; it is not clear what they are.                                          | Medium   | The list, then an Add Sub-Task button                                      |
| T4  | Complete, Duplicate, History, and Delete sit in one row in no clear order.                                            | Medium   | The checkbox completes; the rest is in a menu, with deleting last          |

### Working Through a List

| #   | Finding                                                                       | Severity | Change                                                                |
| --- | ----------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| W1  | Completed tasks vanish at once. A slip of the finger looks like a bug.        | Medium   | The title is struck through, then the row fades. Can be turned off    |
| W2  | Keys act on the last selected task, even when the pointer is on another.      | Medium   | Keys act on the task under the pointer; leaving it returns to the old |
| W3  | Dragging several selected tasks moves one.                                    | High     | All of them move, in their order, as one step to undo                 |
| W4  | The bulk bar is one wrapping row of mixed controls at the edge of the window. | Medium   | A raised bar: the count, then labeled icons in groups                 |
| W5  | "Mark", "Mark All", and "Clear Marks" are this app's own words for selecting. | Low      | Select, Select All, and Clear Selection                               |
| W6  | Dates read "Thursday 17 Dec" for everyone.                                    | Medium   | The format follows the reader's region, and can be chosen             |

## What Works and Stays

- One line captures a whole task, with a chip for each part that was understood.
- Every change is immediate and can be undone; nothing asks "are you sure".
- Every view shows the query behind it.
- Square checkboxes, and a priority bar whose length says what its color says.
- One column of content, aligned to one edge.
