# 0026. People Added Before They Join

Status: Accepted, 2026-12-31.

## Context

A task can be given only to someone with an account, and an account was made only when its person came:
with an invite, or at the first visit from Home Assistant. Whoever set up a household's or a team's
projects had to wait for everyone else, and used labels for people meanwhile.

## Decision

- **Someone added ahead of time has an ordinary account that nobody has opened.** Sharing, tasks, news,
  and history work with it as with any other. It is marked as waiting, and has no password that fits.
- **An invite can be for that account.** It opens it, instead of making a new one, and asks only for a
  password. A new one ends the one before. The name stays, as everyone's copies hold it.
- **In Home Assistant, the name decides**, because it is what the owner knows. Only whoever manages Home
  Assistant can change it. An account that is waiting is taken once; after that, the user's ID counts.
- **The owner can give the user's ID instead**, for names that differ or are not unique.

## Alternatives Considered

| Option                                          | Why not                                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Names without an account, matched to one later  | Sharing, views, and news would each need a second kind of person, and a merge |
| Reading the list of users from Home Assistant   | Needs access to it, which [decision 0024](0024-home-assistant.md) leaves out  |
| Asking for the Home Assistant user ID each time | It takes a search through settings that the name makes needless               |

## Consequences

A Home Assistant user who is given the name of someone who waits gets that account. If a person comes
in under another name, they get a second account, which the owner removes before giving the ID.
