# 0015. A Quiet Interface, With Pages Instead of Dialogs

Status: Accepted, 2026-12-18. Replaces [decision 0002](0002-visual-language.md), and the buttons
and surfaces of [0013](0013-clearer-controls.md) and [0014](0014-themes-and-typing-help.md).

## Context

A [review of every screen](../design/ux-review.md) found that the trail map look had become the
loudest thing on the page. Dashed lines and waypoints looked like controls, tinted surfaces and a
serif looked dated, and nine dialogs covered the work. Several fields of a task could only be
changed by typing syntax.

## Decision

- **The metaphor stays in the name and the logo.** The interface is neutral and flat, in one
  sans-serif, with color only where it means something.
- **No modal dialogs** (but for what is hard to undo, since
  [decision 0039](0039-a-dialog-before-what-is-hard-to-undo.md)). Search and quick add float; everything else is a menu, a panel, or a page.
- **Every field has a control.** Typing a line remains the fastest way, and is never the only one.
- **Five [experience principles](../design/philosophy.md#experience-principles)** join the
  philosophy, so that later changes are judged by the same measure.
- **Dates follow the reader**, with a setting to choose another format.

## Alternatives Considered

| Option                                  | Why not                                                                |
| --------------------------------------- | ---------------------------------------------------------------------- |
| Keep the look and fix single complaints | The decoration itself is the cause of most of them                     |
| A component library                     | Adds weight and somebody else's look, for about a dozen components     |
| Bundle a modern typeface                | 100 kB or more to load; the system's own is already sharp and familiar |
| A dialog for task details               | Hides the list that is being worked through                            |
| Remove the task line from the details   | Breaks the promise that every task has a text form (P8)                |

## Consequences

Screens that were dialogs get an address, so links and the back button work for them. New settings
go to the Settings page. A new dialog needs a decision record.
