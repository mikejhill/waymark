# 0012. Read Other Apps' Files Instead of Connecting to Them

Status: Accepted, 2026-12-18

## Context

People who move to Waymark have lists somewhere else. Their app may offer an API, an export,
or both, and every one is different.

## Decision

- **Read files, and never ask for an account.** Exports need no keys, work without a network,
  and can be looked at first.
- **Work out the kind of file from what is in it.** Nobody has to know what their app calls its
  format.
- **Turn every file into a Waymark archive**, and import that. New ids, merged labels, and the
  place of everything are then handled, and tested, once.
- **Never lose words.** A repeat or date Waymark cannot say the same way is kept in the
  description, rather than changed to something close.

## Alternatives Considered

| Option                            | Why not                                                 |
| --------------------------------- | ------------------------------------------------------- |
| Connect to each app's API         | Needs keys from each vendor and breaks when they change |
| Ask which app a file is from      | A question the file already answers                     |
| A separate tool that writes files | Another thing to install, for something people do once  |

## Consequences

Exports change without notice, so columns are found by name and anything unknown is ignored.
Files attached in the other app are not in most exports, and have to be brought over by hand.
