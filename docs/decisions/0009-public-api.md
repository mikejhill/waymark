# 0009. The Public API Does What the App Does, Behind Personal Tokens

Status: Accepted, 2026-12-18

## Context

People want to add tasks from scripts, home automation, and other apps. The app itself
talks to the server by syncing: it sends commands it built from a full copy of the
workspace. That suits a client that works offline, and nothing else: a script would have to
hold everything, make ids and sort keys, and follow every change to what is stored.

## Decision

- **A small REST API at `/api/v1`**, apart from the sync protocol, which stays private. Its
  fields are chosen one by one, so stored data can change without breaking programs.
- **Actions live in `sync`.** The code that turns "add this task line" into commands moved
  out of the web app, so a task added by a script is built, checked, and recorded exactly as
  one typed in the app.
- **Task lines and queries work as in the app**, in the account's time zone.
- **Personal tokens** stand for the person who made them, and can be limited to reading. The
  server keeps only a hash, shows when each was last used, and stops one at once when it is
  revoked. They begin with `waymark_` so that secret scanners can spot a leaked one.
- **A token does less than a password.** Tokens, people, and passwords can only be managed by
  signing in.
- **One table of operations** produces the routes, the checks on what is sent, and the
  OpenAPI document, so the document cannot fall behind.
- **The number changes only when programs would break.** Additions stay within `v1`.

## Alternatives Considered

| Option                            | Why not                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Opening the sync protocol         | Hard to use, and it would freeze how data is stored                                |
| GraphQL                           | More to learn and to run than a few lists and records need                         |
| OAuth                             | Made for apps shared by many users of one service; here each person runs their own |
| Signing in with name and password | A script would hold the key to everything, and it could not be stopped on its own  |

## Consequences

A change to a field in the API is a promise kept for as long as `v1` is. Fields that the app
has and the API lacks, such as reminders and saved views, can be added when someone needs them.
