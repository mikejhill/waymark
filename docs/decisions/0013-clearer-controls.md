# 0013. Square Checkboxes, Bordered Buttons, and a Livelier Green

Status: Accepted, 2026-12-18. Refines [decision 0002](0002-visual-language.md).

## Context

Using the app every day showed three problems. The dark theme's blue-leaning green looked dull
in large areas. The tall blaze markers did not look like something to press to finish a task.
And buttons without borders, in rows of different heights, made the header and the sidebar
look unaligned.

## Decision

- **Trail Green is a true green**, `#5FDC7A` on night-forest surfaces and `#14773C` on paper.
  The dark surfaces are further apart, so cards and the sidebar stand out from the page.
- **The marker is a square checkbox with a faint check in it.** The check tells it apart from
  a box that selects. Finished tasks turn green, the one place where paint is a reward.
- **Controls have a border and one of two heights**, and hang from shared lines.
- **The view header keeps Share and Display; the rest is under More.**
- **Alignment, contrast, and speed are tested**, so they cannot drift.

## Alternatives Considered

| Option                       | Why not                                                       |
| ---------------------------- | ------------------------------------------------------------- |
| A yellow-green accent        | Too close to ochre, which means priority 2                    |
| The old green, only brighter | Still leans blue, and reads as mint                           |
| An empty square              | Looks like a box for selecting rows                           |
| Comparing screenshots in CI  | Fails on font differences between systems, and cannot say why |

## Consequences

Actions such as Archive and Edit as Text take one more press. The brand icon's green blaze
changes with the accent.
