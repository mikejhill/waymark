# 0005. History Is Kept by the Server, Outside the Synced Workspace

Status: Accepted, 2026-12-18

## Context

People want to see what happened: what they finished last week, who moved a task, when a
project changed. Progress and goals need the same record, because a repeating task leaves
no trace of the days it was completed.

## Decision

The server writes a **history** entry for each change it accepts, in a table of its own. The
web app asks for it a page at a time.

- **Not synced.** History only grows, and every device would have to hold all of it. It is
  the one screen that needs a connection, and it says so when there is none.
- **One record, not one per person.** An entry names its project (or team). A person can
  read the entries of the projects and teams in their workspace, so access always follows
  who has the project now.
- **No names from elsewhere.** A task that moves from another project says where it went, not
  where it came from, because the people here may not know that project. The project it
  left says only that it left.
- **What the person did, once.** Deleting a project writes one entry, not one for each of
  its tasks. Folding, favorites, and reordering are personal arrangement and are not
  recorded.
- **Gone means gone.** Deleting something for good removes its history, and so does
  removing the last account that has a project.
- **No time limit.** The record stays until what it describes is deleted.

## Alternatives Considered

| Option                                | Why not                                                                             |
| ------------------------------------- | ----------------------------------------------------------------------------------- |
| A synced entity kind                  | Workspaces would grow without bound, and loading one is meant to be instant         |
| Derive it from the stored command log | Commands hold no names or earlier values, and are kept only to recognize a repeat   |
| Keep a copy for each member           | Nothing in an entry is personal, and a new member should see how a project got here |

## Consequences

History starts with the version that introduces it. Earlier changes are not reconstructed.
