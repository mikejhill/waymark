# 0014. Color Themes in the Account, and Help Where You Type

Status: Accepted, 2026-12-19. Refines [decision 0002](0002-visual-language.md).

## Context

One palette does not suit everyone, and light or dark was chosen on each device. The signs
that make the capture line fast (`#`, `@`, `/`) were only taught by its placeholder, and
existing names had to be remembered and spelled out.

## Decision

- **Six palettes, each with a light and a dark side.** Forest stays the default. A palette
  changes surfaces, ink, the legend, the accent, the logo, and the icon in the browser tab.
  Priority and overdue paints stay the same in all of them, because they carry meaning.
- **The theme is a setting of the account.** It syncs like any other setting. A copy on the
  device is only there so the page opens in the right colors.
- **Names are offered as they are typed.** Enter takes the first name when it starts like
  the text. A new project is made from the list, which says so; a new label needs no extra step, as before.
- **The signs are listed under the capture line**, and link to a Help page that explains the
  rest. A test parses every example in Help, so it cannot teach something untrue.
- **Menu items are in sentence case**, since they read as actions and not as titles.

## Alternatives Considered

| Option                           | Why not                                                                     |
| -------------------------------- | --------------------------------------------------------------------------- |
| Any color as the accent          | Cannot promise readable text; six checked palettes can                      |
| Keep the theme on each device    | Has to be chosen again on every new browser                                 |
| Create unknown projects silently | A typing mistake, or an issue number like `#42`, makes a project nobody saw |
| Help as a separate site          | Not there offline, and can describe another version                         |

## Consequences

Every new color token needs a value in each palette, and a contrast test covers all of them.
The icon of the installed app stays Forest, because browsers read it when installing.
