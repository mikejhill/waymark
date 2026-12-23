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
accented buttons never sit side by side. A trace of it tints the sidebar, the rule under a
heading, and what is chosen. Priority and overdue have their own paints, which no color scheme changes.

### G3. Shape Before Hue

Every colored meaning has a second sign: priority has a bar whose length grows with it, overdue
has its own heading, a selected row has a filled check on its edge. The app reads in grayscale.

### G4. Flat and Square-Shouldered

Corners are 6 px on controls and 10 px on floating cards. Nothing is a pill. Rows in a list have
no corners at all, so a selection of neighbors reads as one block.

### G5. Icons for the Familiar, Words for the Rest

An icon stands alone only when nearly everyone knows it: search, bell, gear, close, plus, and
three dots. It always has a name for assistive technology and a tooltip. Anything else has a word, with
or without an icon beside it.

### G6. Stay on the Page

Nothing covers the work unless it is brief and starts from the keyboard: search, quick add, and
the list of shortcuts. Closing it leaves the page and the focus as they were.
Choices open in a small menu beside what they change. Everything larger is a page with an address
or a panel beside the list. There are no modal dialogs.

### G7. Movement Explains

Movement shows what happened to a thing, in at most 500 ms, and never delays the next action: a
completed task is struck through, then fades, and those under it slide up. A moved task slides to
its new place. What opens comes from where it belongs, in under 200 ms; what closes is gone at
once. It follows the system's reduced motion setting and can be turned off in Settings.

### G8. One Axis, Two Heights

Checkboxes, headings, and the add line share one left edge; titles share the next. Controls are
38 px tall, or 34 px in dense places (44 and 40 px for a finger).

### G9. Phone and Desktop Are Equals

Every function is there on both, and each has a design of its own. What a pointer does by hovering,
right-clicking, or dragging, and what a key does, a finger can do too, with a hold, a swipe, or a
menu that is in sight.

## Tokens

Values live in `packages/web/src/ui/styles.css` and `packages/web/src/workspace/palettes.ts`.

| Token                         | Use                                                 |
| ----------------------------- | --------------------------------------------------- |
| `--paper`                     | The page                                            |
| `--tint`, `--tint-strong`     | The sidebar; the active place and selected rows     |
| `--card`                      | What floats: menus, search, quick add, the bulk bar |
| `--ink`, `--ink-2`, `--ink-3` | Text; details; placeholders and quiet icons         |
| `--rule`, `--edge`            | Hairlines; borders of fields                        |
| `--hover`                     | The row or control under the pointer                |
| `--accent`, `--accent-ink`    | The accent, and text on it                          |
| `--p1`, `--p2`, `--p3`        | Priority paints; `--overdue` is the first of them   |

**Color schemes.** Surfaces and ink are grays with a trace of the scheme's hue. Forest is the
default; Lake, Heather, Dawn, Canyon, and Granite change the accent, the trace, and the logo. Each has a
light and a dark side. All text meets WCAG AA (4.5:1) on every surface it appears on, which a test checks.

**Type.** The system's sans-serif throughout. Monospace only for what is typed as code: queries,
tokens, and addresses.

| Role          | Size  | Weight |
| ------------- | ----- | ------ |
| Page title    | 26 px | 650    |
| Section title | 18 px | 650    |
| Body          | 16 px | 400    |
| Detail        | 15 px | 400    |
| Label         | 14 px | 400    |

Sizes are written in rem, so a larger size set in the browser enlarges all of it.

**Space.** 4, 8, 12, 16, 24, 32, and 48 px.

**Shadow.** Only floating cards have one.

## Components

| Component     | Rules                                                                                                                                                                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button        | Plain: a soft fill, no border. Quiet: no fill until the pointer is over it. Main: filled with the accent, one per surface. Destructive: danger text, last in its group.                                                                                                                                                                           |
| Field         | A 1 px edge, the accent when focused.                                                                                                                                                                                                                                                                                                             |
| Section name  | Its own button: press to rename, drag to move. A quiet "…" at the end of the line has the same and more, for a finger or the keyboard.                                                                                                                                                                                                            |
| Context menu  | Opens where something is right-clicked, or held by a finger; from the bottom of the screen on a phone. It holds what a visible button holds too, never something found only there.                                                                                                                                                                |
| Property      | A quiet button with an icon, showing its value or what can be added, such as "Add deadline". Opens a menu beside it. Its tooltip says what it is for, and its key. In order: project, section, priority, assignee, due date, deadline, reminders, duration, labels. Duration shows only for a task with a time or a duration.                     |
| Task row      | Checkbox, title, then one quiet line of details, with a hairline between neighbors. Hover tints it; selected rows have the accent tint and a straight edge. The selected row the keys act on has an accent outline and a stronger tint. A finger pulls a row aside, and the gap names what letting go does, filling with the accent once it will. |
| Checkbox      | A 20 px square with a faint check; its outline carries the priority.                                                                                                                                                                                                                                                                              |
| Group heading | Bold text over a hairline, with its count. Days read "Today", then the date in the reader's format.                                                                                                                                                                                                                                               |
| Add line      | The last row of a list. While it has the focus, the signs that can be typed are listed below it.                                                                                                                                                                                                                                                  |
| Bulk bar      | A floating card at the bottom: the count, then labeled icons in three groups: complete; schedule, priority, move, and label; delete.                                                                                                                                                                                                              |
| Sidebar       | Brand, bell, search, and New Task; Inbox, Today, Upcoming, Everything, and Browse; favorites; then the lists chosen for it, projects and filters at first; then the account, the version, Help, and Settings. Lists fold under their headings. What is added is typed on a line under its heading.                                                |
| Browse        | Every list of places, side by side where there is room, each with a box that puts it in the sidebar. What is seldom needed is only here: archived projects, finished and deleted tasks, history, and templates.                                                                                                                                   |
| Connection    | Nothing while changes reach the server. When they do not, a line under the bar with an icon, one or two words, and what it means for what was typed.                                                                                                                                                                                              |
| Notice        | One line of text in place, with its action beside it.                                                                                                                                                                                                                                                                                             |
| Toast         | In the bottom left corner of the page, beside the bulk bar, and above it only where there is no room: what happened, Undo, and a Close icon. A finger can swipe it away.                                                                                                                                                                          |

## Words

- One term for each thing. People **select** tasks, **schedule** them, **complete** them, and
  **archive** projects. They never "mark" or "clear marks". A query kept under a name is a **filter**.
- Title Case for titles, buttons, labels, and status values; sentence case for menu items,
  hints, errors, and empty states.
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
