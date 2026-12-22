# 0017. Forgetting Old Changes

Status: Accepted, 2026-12-21.

## Context

The server records the id and outcome of every change, so that one sent twice is applied once. It
also keeps a mark for everything removed for good, so that devices remove it too. Both only grew,
and a new device was sent every mark for things it never had.

## Decision

- **Both end after a year.** The server clears them with its regular housekeeping.
- **A device that last synced before a cleared mark starts afresh**, as after a restored backup: it
  takes everything there is now, and sends its waiting changes on top.
- **A new device is not told of removals.**
- **Records from before this version count from the update on**, because their time is not known.

## Alternatives Considered

| Option                                              | Why not                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| Keep everything                                     | It grows for ever, in every backup too                                       |
| End after 30 days, like the Trash and sessions      | A device put away for a season would still send changes it could not confirm |
| Turn down changes from devices away for over a year | Loses real work to prevent a rare repeat                                     |

## Consequences

A device that sent a change, never heard back, and returns after more than a year sends it again,
and the server applies it again.
