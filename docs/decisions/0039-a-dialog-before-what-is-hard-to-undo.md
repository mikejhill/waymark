# 0039. A Dialog Before What Is Hard to Undo

Status: Accepted, 2027-01-01. Replaces "No modal dialogs" in
[decision 0015](0015-quiet-interface.md).

## Context

Revoking a token, signing a device out, or deleting a project asked a second time where the button was.
In a table that changed the width of the columns, and in a menu it moved the rows, so the page jumped
under the pointer. The owner asked for dialogs there.

## Decision

- **What is hard to undo is asked in a dialog**: revoking or rotating a token, removing a webhook, key,
  address, or person, signing devices out, turning off two-step sign-in, and deleting a project, section,
  label, filter, folder, team, or template.
- **One dialog for all of it**, the browser's own `<dialog>`. It names the thing and what else happens.
  The focus stays in it and goes back after. Escape, Back, and a press beside it are a no.
- **Everyday work on tasks never asks.** Completing, moving, and deleting tasks is done at once and can
  be undone.
- **Nothing else becomes a dialog.** Details, settings, and forms stay panels and pages.

## Alternatives Considered

| Option                                 | Why not                                                        |
| -------------------------------------- | -------------------------------------------------------------- |
| Keep asking in place, with a fixed row | Every table and menu needs room for the longest question       |
| A small card beside the button         | Easy to miss, and it covers the rows next to it                |
| Do it at once, with Undo               | A revoked secret or a signed-out device cannot be brought back |
| Typing the name to confirm             | Slow, and all but a few of these can be set up again           |

## Consequences

A question hides part of the page while it is open. Every new action that is hard to undo uses the same
dialog, so none needs a design of its own.
