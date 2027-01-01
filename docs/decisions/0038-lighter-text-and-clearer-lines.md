# 0038. Lighter Text and Clearer Lines

Status: Accepted, 2027-01-01. Changes the weights, lines, and selection of the
[design guide](../design/design-guide.md), and the bar of
[decision 0028](0028-one-hand-on-a-phone.md). Cobalt and the logo of
[decision 0037](0037-cobalt-and-the-trail-sign.md) stay.

## Context

The owner found the text too bold and dense, the lines between tasks too faint, and the contrast weak,
most of all in the dark theme. A highlighted task looked like a selected one. In a narrow window an open
task left the list two or three words per line. Six buttons at the bottom of a phone were too many, and
the one that adds was not in the middle.

Text already met WCAG AA. What failed were the lines and edges, which no test measured: a line between
tasks had a contrast of about 1.2 to 1.

## Decision

- **Plain text has a weight of 370 and 15 px**, and headings are lighter too. Manrope is a dark typeface,
  so its regular weight reads as half bold.
- **Lines and edges have measured contrast**: at least 1.5 to 1 between tasks, and 3 to 1 around fields
  and checkboxes, in every palette and both themes. Quiet text is darker as well, and the dark page is
  deeper.
- **Gray is where the keys are, and the accent is what is selected.** The highlighted task is gray with a
  pointer at its edge. Selected ones are tinted, with a stripe. A task can be both.
- **The name of the page, its buttons, and the name of the section stay** while a list scrolls.
- **The sidebar makes room for an open task** in a window under 1080 px.
- **The bar on a phone has five places**: Today, Projects, New Task, Search, and Menu. Inbox is first
  under Projects.
- **Edit, Delete, and Remove on one thing are icons** with a tooltip and a name.

## Alternatives Considered

| Option                                  | Why not                                                          |
| --------------------------------------- | ---------------------------------------------------------------- |
| Another typeface                        | The owner likes this one                                         |
| A box around the highlighted task       | The owner asked for boxes to go (UX-194)                         |
| Lines at 3 to 1                         | A list then reads as a grid, and the lines compete with the text |
| The open task over the list             | It hides what the next key acts on                               |
| Inbox in the bar, and Search under Menu | Search reaches everything, also the Inbox                        |

## Consequences

The Inbox is two presses away on a phone. In a window under 1080 px the sidebar is out of sight while a
task is open, so going elsewhere takes closing the task or a key first.
