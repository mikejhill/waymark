# 0028. One Hand on a Phone

Status: Accepted, 2026-12-31.

## Context

On a phone Waymark was the desktop page made narrow. Search, New Task, and Menu were at the top, out of
reach of the thumb that holds the phone. Cards opened under their buttons, wherever those were, and the
page's own line of buttons and its query took a third of the screen before the first task.

## Decision

- **A bar at the bottom** holds what is used most: Inbox, Today, New Task in the middle, Search, and Menu.
  ([Decision 0038](0038-lighter-text-and-clearer-lines.md) has the places it holds now.)
  The rest is in the menu, one press away. The bar makes room for the keyboard.
- **Everything that opens comes up from the bottom**, over a dimmed page. Pulling it down, Back, and a
  press beside it all close it. That press does nothing else, as the page under it is covered.
- **The page's name stays at the top** with its buttons as icons, each with its name for a screen reader.
- **The query of a page is shown for filters and queries only.** Search takes a query on a phone too.
- **The layout goes by the width of the page, and the size of targets by the pointer.** A tablet
  keeps the sidebar, with room for a finger.

## Alternatives Considered

| Option                                | Why not                                                               |
| ------------------------------------- | --------------------------------------------------------------------- |
| A floating button for a new task      | It covers the last row of a list, and one more place to look          |
| Upcoming in the bar instead of Search | Search leads to every page, so it stands in for all that is not there |
| A native app                          | Two apps to keep equal; the page installs as one already              |

## Consequences

Each card that is open on a phone has an entry in the browser's history, so that Back closes it, as
[decision 0027](0027-calmer-lists-and-lines.md) has it for panels.
