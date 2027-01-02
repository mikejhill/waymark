# Design Guide

Status: Accepted, 2026-12-18. Replaces the earlier visual language; see
[decision 0015](../decisions/0015-quiet-interface.md). This is the source for every color, shape,
word, and movement in the web app. The [UX contract](ux-contract.md) lists the promises that test it.

## The Idea: A Blaze on a Quiet Trail

A waymark is a small painted mark that says where to go next. It works because everything around
it is plain. The interface is that plain surface: neutral, flat, and even. Color is the paint, and
there is little of it: the next step, where you are, what is overdue, and what matters most.

## Rules

### G1. The List Is the Interface

Content sits on one surface without boxes around it. A line, a gap, or a weight separates things;
a card is only for what floats above the page. Nothing decorative may look like a control.

### G2. One Accent

The accent marks the main action, the active place, focus, selection, and finished work. Two
accented buttons never sit side by side. The sidebar stands on the dark ground of the logo in both themes, and a trace of
the accent tints what is chosen. A line in ink, not the accent, says where the keys are. Priorities, dates, and projects have their own paints, which no color
scheme changes: a date that is late, today, or within a week, and the folder of each project.

### G3. Shape Before Hue

Every colored meaning has a second sign: priority has a bar whose length grows with it, overdue
has its own heading, a selected row is filled, and the row the keys are at has a line around it. The app reads in grayscale.

### G4. Flat and Square-Shouldered

Corners are 6 px on controls and 10 px on floating cards. Nothing is a pill. Rows in a list have
no corners at all, so a selection of neighbors reads as one block.

### G5. Icons Beside Words, Alone Where They Are Learned

Places, fields, and commands have an icon in front of their name, the same one everywhere: a flag
is the priority and an hourglass the deadline, in a task's row, its details, the add panel, and the
menus. An icon stands alone only when nearly everyone knows it (search, bell, gear, close, plus,
help, a pin that keeps something open, a pencil, a trash can, and three dots), or in a task's row, where the value beside
it explains it. It always has a name for assistive technology and a tooltip. Signs such as a
chevron mean only what they do elsewhere: something opens or folds.

### G6. Stay on the Page

Nothing covers the work unless it is brief and starts from the keyboard: search, quick add, and
the list of shortcuts. Closing it leaves the page and the focus as they were.
Choices open in a small menu beside what they change. Everything larger is a page with an address
or a panel beside the list.

One dialog exists, for what is hard to undo: revoking, rotating, removing, signing out, and deleting
what holds or marks many tasks. It names the thing and what else happens, and its second button
repeats the verb. Nothing else is a dialog, and everyday work on tasks never asks.

### G7. Movement Explains

Movement shows what happened to a thing, in at most 500 ms, and never delays the next action: a
completed task is struck through, then fades, and those under it slide up. A moved task slides to
its new place. What opens comes from where it belongs, in under 200 ms; what closes is gone at
once. These are the usual times; Settings makes all of them slower or faster by one factor, or turns
movement off. It is always off when the system asks for reduced motion.

### G8. One Axis, Two Heights

Checkboxes, headings, and the add line share one left edge; titles share the next. Controls are
34 px tall, or 30 px in dense places (44 and 40 px for a finger).

### G9. Phone and Desktop Are Equals

Every function is there on both, and each has a design of its own. What a pointer does by hovering,
right-clicking, or dragging, and what a key does, a finger can do too, with a hold, a swipe, or a
menu that is in sight.

On a phone the page has the whole screen but for a bar at the bottom, in reach of a thumb, with five even
places: Today, Projects, New Task in the middle, Search, and Menu. Inbox is first under Projects. The bar stays while a task is added. Whatever opens comes up from the bottom over a dimmed page, and closes when it is pulled
down, with Back, or with a press beside it. Search has the whole screen. Every target is at least 40 px.

### G10. What You Need Stays in Sight

The name of the page, its buttons, and the name of the section stay at the top while a list scrolls,
and what the keys go to is never behind them. An open task never squeezes the list: under 1080 px the
sidebar makes room for it, and under 760 px it has the whole screen.

### G11. A Page Fits the Room It Has

What is on a page, in the details of a task, or in a dialog asks how wide that is, and never the window
([decision 0043](../decisions/0043-widths.md)). There are three sizes: narrow (under 30 rem), medium (under
44 rem), and wide (from 52 rem). Columns come from what is in them, no column of text has fewer than about 20
letters on a line, and where a label and its value do not fit side by side, the value goes below.

## Tokens

Values live in `packages/web/src/ui/styles.css` and `packages/web/src/workspace/palettes.ts`.

| Token                         | Use                                                 |
| ----------------------------- | --------------------------------------------------- |
| `--paper`                     | The page                                            |
| `--side`, `--place`           | The sidebar; the active place on it                 |
| `--fill`, `--fill-ink`        | The ground of a main button, and text on it         |
| `--selected`                  | Selected rows                                       |
| `--here`                      | The choice Enter takes                              |
| `--here-line`                 | The line around the row the keys are at             |
| `--card`                      | What floats: menus, search, quick add, the bulk bar |
| `--ink`, `--ink-2`, `--ink-3` | Text; details; placeholders and quiet icons         |
| `--rule`, `--edge`            | Hairlines; borders of fields                        |
| `--hover`                     | The row or control under the pointer                |
| `--accent`, `--accent-ink`    | The accent, and text on it                          |
| `--p1`, `--p2`, `--p3`        | Priority paints; `--overdue` is the first of them   |
| `--today`, `--soon`           | A date that is today; one within a week             |
| `--hue`                       | A project's hue; the theme sets how light it is     |

**Color schemes.** Surfaces and ink are grays with a trace of the scheme's hue. Cobalt is the
default; Forest, Lake, Heather, Dawn, Canyon, and Granite change the accent, the trace, the sidebar, and the logo. Each has a
light and a dark side. Neither is at the end of the scale: the light page is a little off white and the dark
one well above black, which is easier on the eyes. All text meets WCAG AA (4.5:1) on every surface it appears on, which a test checks. So does each line: 1.5:1 between tasks, and 3:1 around what can be filled in or pressed.

**Type.** Manrope throughout, which comes with the app, and the system's sans-serif until it is there. Monospace only for what is typed as code: queries,
tokens, and addresses.

| Role          | Size    | Weight |
| ------------- | ------- | ------ |
| Page title    | 28 px   | 700    |
| Section title | 17 px   | 650    |
| Body          | 15 px   | 370    |
| Detail        | 13.5 px | 370    |
| Label         | 12.5 px | 370    |

Fields to type in are 16 px for a finger, as phones zoom in on smaller ones. Sizes are written in rem, so a larger size set in the browser enlarges all of it.

**Space.** 4, 8, 12, 16, 24, 32, and 48 px.

**Shadow.** Only floating cards have one.

## Components

| Component     | Rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button        | Plain: a soft fill, no border. Quiet: no fill until the pointer is over it. Main: filled with the accent, one per surface. Destructive: danger text, last in its group.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Field         | A 1 px edge, the accent when focused. In a form, all have one width, and stand on one line with the button that goes with them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Section name  | Its own button: press, or Enter, to rename, drag to move. The mark in front of it folds the section. A quiet "…" at the end of the line has the same and more, for a finger or the keyboard.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Context menu  | Opens where something is right-clicked, or held by a finger; from the bottom of the screen on a phone. It holds what a visible button holds too, never something found only there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Property      | A quiet button with an icon, showing its value or what can be added, such as "Add deadline". Opens a menu beside it. Its tooltip says what it is for, and its key. In order: project, section, priority, assignee, due date, deadline, reminders, duration, labels. Duration shows only for a task with a time or a duration.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Task row      | Checkbox, title, then one line of details, with a hairline between neighbors: the dates, painted by how near they are, and counts, each with its icon; labels on a soft ground; and at the end, always in the same place, the project with its folder in its color. How late a task is stays quiet beside its date. Hover tints it; the row the keys are at has a line around it, drawn within it in ink, with square corners, but for cards, so that it does not look like a text box; selected rows are filled with the accent tint; one that is both has both. The same goes for headings, add lines, tables, and calendars. A finger pulls a row aside, and the gap names what letting go does, filling with the accent once it will. Enter turns its title into a field in place. With the highlight, and under the pointer, come a plus that adds a sub-task and an arrow that opens the task; their room is kept in every row. For a finger, a hold offers the one and a tap does the other. One field is changed in a card beside the row, or at the bottom of a phone. |
| Sub-tasks     | Indented under their task, whose mark at the end of the row folds them away. A list that finds tasks by a query shows the open ones of each, also those it does not find itself. In the open task a press edits their words, and an arrow at the end opens them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Checkbox      | An 18 px square, empty until the task is done, as a faint check reads as done; its outline carries the priority.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Comment       | Who and when on one line, with a pencil and a trash can at its end, and the text under it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Group heading | Bold text, larger than a title, over a hairline, with its count and the mark that folds it. A project has its folder in front, and a priority its flag, in their paints. A project's leads to the project, and on a page with several its sections are lighter and smaller. Days read "Today", then the date in the reader's format. There, what is in a project stands a step in from its name: 20 px, or 12 px on a phone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Add line      | The last row of a list, and of each project and section. The arrows stop at it. While it has the focus, the fields of the new task are below it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| New task      | The title, with a pin, an arrow, and a plus at its end that keep the panel open, add and open the task, and only add it; the description; sub-tasks, one line each, once they are asked for; then the fields, Sub-task, and Attach in one row. The title says everything the fields do: picking writes words in it. A field that is not set has a dashed edge, its name, and an example in italics; one that is set is filled. Where there is no room, the examples go first, then the names. Its line wraps. Left unfinished, it is named in a bar at the bottom of the page, with Continue and Discard.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Pick list     | A field to find in, then at most eight names, the chosen one checked, and how many more there are.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Picker card   | Opens under its button, moved to stay on the screen, and to the end of its row rather than over its title; on a phone it comes up from the bottom, as every card does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Description   | Shows its Markdown until it is pressed, and then it is text to edit, with format buttons and a preview under it. Nothing in it runs or loads from elsewhere.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Search        | Results under headings, the closest fit first, each with its sign or icon in front and its place or keys at the end. Before anything is typed: recent, pages, favorites, and commands.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Bulk bar      | A floating card at the bottom: the count, then three labeled icons: Complete, Edit, and Delete. Edit lists what can be changed with its keys, and the choices for one take the place of the list, under its name as the way back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Sidebar       | Brand, bell, search, and New Task; Inbox, Today, Upcoming, Everything, and Manage; favorites; then the lists chosen for it, projects and filters at first; then the account with its menu, the version, Help, and Settings. Lists fold under their headings. What is added is typed on a line under its heading.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Manage        | Projects, filters, labels, each team, and the library, one list at a time. The tools over a list stay in reach as it scrolls: add, find, show in the sidebar, select all, and what can be done with what is selected. A row has a box, a star, a menu, and a grip. Archived projects stand under the others.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Connection    | Nothing while changes reach the server. When they do not, a line under the bar with an icon, one or two words, and what it means for what was typed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Notice        | One line of text in place, with its action beside it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Toast         | In the bottom left corner of the page, beside the bulk bar, and above it only where there is no room: what happened, Undo or Redo, and a Close icon. On a phone it is at the top while a menu is open. A finger can swipe it away.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Words

- One term for each thing. People **select** tasks, **schedule** them, **complete** them, and
  **archive** projects. They never "mark" or "clear marks". A query kept under a name is a **filter**.
- Title Case for titles, buttons, labels, and status values; sentence case for menu items,
  what a shortcut does, hints, errors, and empty states.
- A hint says what to do, not how the app works.
- Messages name the thing they are about: "Completed Pay rent", not "Task completed".

## Dates

| Choice      | Day heading      | In a row   | Another year |
| ----------- | ---------------- | ---------- | ------------ |
| Month First | Thurs, Dec 17    | Dec 17     | Dec 17, 2027 |
| Day First   | Thurs 17 Dec     | 17 Dec     | 17 Dec 2027  |
| Year First  | Thurs 2026-12-17 | 2026-12-17 | 2027-12-17   |
| Custom      | As spelled out   | The same   | With a year  |

The format follows the region of the browser until one is chosen in Settings, where each
choice is a date and not an explanation. Custom is spelled out with letter codes, such as
`yyyy-mm-dd (ddd)` for 2026-12-17 (Thurs). Near dates are words in every format: Today, Tomorrow, Yesterday, and the weekday within a week. A format with
the day before the month also reads a typed `3/4` as 3 April.
