# 0008. An Export Is One Person's Data in the Open; a Backup Is the Whole Server

Status: Accepted, 2026-12-18

## Context

Principle P7 says a person owns their data: they can leave with it, and whoever runs the
server can recover from a lost disk or a mistake. These are two jobs. A person leaving wants
a file that any program can read. An owner recovering wants the server back as it was,
accounts included.

## Decision

- **An export is a ZIP** with `waymark.json` and the attached files under their own names.
  The document holds the same fields the app syncs, so nothing is lost in translation, and
  its format is [documented](../data.md) and has a version.
- **It holds what the person can see**, projects shared with them, trash, and history
  included. It never holds passwords, sessions, or links that grant access.
- **Importing only adds.** Everything gets a new id, so importing twice makes two copies and
  never overwrites. Labels with the same name become one. Settings already chosen stay.
- **Importing makes the importer the owner.** Nobody else is invited by a file. Comments by
  other people keep the writer's name in their text. Trash and history stay behind.
- **All or nothing.** A file with anything wrong in it adds nothing, and the error names the
  part that is wrong.
- **A backup is a copy of the data directory**: one database file per day, and one shared
  folder of attached files, since a stored file never changes. Restoring is copying them
  back; no tool is needed.
- **Backups are on from the start**, daily, and keep a week. An hourly check makes one when
  the last is a day old, so a server that was off at night still gets one.

## Alternatives Considered

| Option                              | Why not                                                                             |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| CSV for everything                  | Cannot hold comments, files, views, or settings; it stays for one project at a time |
| Importing by matching ids           | A careless import would overwrite newer work                                        |
| Restoring a backup from the browser | A mistake there replaces everyone's data; stopping the server first is safer        |
| A full copy of the files each day   | A week of backups would take eight times the space                                  |

## Consequences

A change to a stored field is also a change to the format, so new fields need a default and
a removed one needs a new version. Backups start out on the same disk as the data, which
protects against mistakes but not a lost disk, and the README says so.
