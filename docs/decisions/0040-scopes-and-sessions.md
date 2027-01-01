# 0040. Tokens With Scopes, and Sessions With Their History

Status: Accepted, 2027-01-01. Extends [decision 0018](0018-protecting-accounts.md).

## Context

A token could read, or read and change everything. The owner wants to choose several scopes, with room
for more later. The list of devices also said too little, and what happened was forgotten after 90 days.

## Decision

- **A token has a set of scopes**: `tasks:read`, `tasks:write`, `projects:read`, `projects:write`, and
  `delete`. They are stored by name, so a new one needs no change to the data. None includes another.
- **Each operation of the API names its one scope**, also in its OpenAPI description, and an answer that
  refuses names the one that is missing.
- **Tokens from before keep what they could do**: reading became both read scopes, and changing all five.
- **A session shows** its device, when it was signed in and last used, its first and latest address, and
  when it ends. One, all others, or all can be signed out.
- **What happened is kept by number, not by age**: the newest 1,000 of each kind for each account.
- **No place is shown for an address.** See below.
- **In Home Assistant the same list shows who has Waymark open.** Home Assistant signs people in, so the
  page says that only its own profile page keeps a device out.

## Alternatives Considered

| Option                                  | Why not                                                          |
| --------------------------------------- | ---------------------------------------------------------------- |
| One scope for each operation            | Over thirty boxes for a choice with five meanings                |
| A write scope that includes reading     | A program that only adds tasks could then read them all          |
| Ask a service where an address is       | Sends the addresses of the household to somebody else            |
| Ship a database of places               | Large, out of date within weeks, and blank for addresses at home |
| Keep everything that happened, for good | Someone guessing passwords could fill the disk                   |

## Consequences

Sessions from before this show no first address. A token for changing things that should also look them up
needs both scopes, which the form shows as separate boxes.
