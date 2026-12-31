# 0030. Details That Stand Out

Status: Accepted, 2026-12-31. Changes rule G2 of the [design guide](../design/design-guide.md).

## Context

The details under a title were one line of small text in one gray: date, labels, and project looked
alike, and only what was late had a color. In a list of late tasks that made every line bold red, so
nothing stood out. All projects had the same gray folder. The dark theme was close to black with
near-white text, and the light one pure white. Today listed a task with "0/13" sub-tasks and no way
to see them there.

## Decision

- **Each detail is found by its place, shape, or paint.** The project is at the end of the line, with
  its folder in its color. A label has a soft ground. A date is painted by how near it is: late,
  today, or within a week. How many days late it is stays gray.
- **Every project has a color.** Waymark picks one, never red, and a different one for each of the
  first ten projects. The picks do not change when a color is chosen, so a chosen one can equal another
  project's pick. Another can be chosen in the project's menu. "slate", which every project had until now,
  means that Waymark picks; "gray" means none.
- **Surfaces move in from both ends**: the dark page is lighter, its text a little darker, and the
  light page is slightly off white. Text keeps a contrast of at least 4.5:1.
- **Headings are larger** and have the sign of what they stand for.
- **Lists show sub-tasks.** Today, Upcoming, labels, filters, and searches show the open sub-tasks of
  what they find. They do not count, and "Reschedule All" and "Select All" leave them alone. One that
  the list finds itself is never hidden by folding its task.

## Consequences

- There is more color than before. Each has a second sign, a word, an icon, or a place, so the app
  still reads in grayscale (G3).
- Lists get longer where tasks have many sub-tasks. Folding the task shortens them everywhere.
- Boards and calendars still show the number of sub-tasks only.
- A project whose color was set to "slate" through the API gets an automatic one.
