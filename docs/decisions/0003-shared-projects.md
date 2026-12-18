# 0003. Share Projects by Copying Changes to Each Member

Status: Accepted, 2026-12-18

## Context

Phase 5 lets several people on one instance work in the same project. Until now each
user has had one private workspace: a set of entities and one revision number that rises
with every change. Clients hold a full copy, apply commands at once, and ask for changes
since their last revision. Working offline (P3) depends on that.

Sharing must keep those properties, and must settle two questions. Which parts of a
project belong to everyone, and which to one person? And what does a member's device hold
after they leave?

## Decision

Keep one workspace and one revision per user. A shared project lives in the workspace of
every member. When a member's command changes it, the server applies the command to that
member's workspace, then writes the same changes to each other member's workspace at
their next revision, all in one transaction.

- **Shared:** the project's name, description, and color; its sections, tasks, and
  comments.
- **Personal:** where the project sits in the sidebar (parent, order, favorite,
  collapsed), display options, settings, and notifications. These are never copied.
- **Labels** stay personal. Tasks carry label names, so a label another member used shows
  on the task and works in queries without appearing in everyone's list.
- **Roles:** an owner manages members and may delete the project; an editor changes
  its tasks, sections, and details; a commenter reads and comments; a viewer reads.
  The server checks the role on every changed entity, before and after the change, so a
  task cannot be moved out of a project by someone who may not edit it.
- **Leaving** purges the project from that member's workspace. Their devices remove it at
  the next sync. When an account is removed, the projects it owns pass to the member with
  the most able role.
- The Inbox cannot be shared. Sharing a project does not share its sub-projects.

## Alternatives Considered

| Option                                             | Why not                                                                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One stored copy per project, with its own revision | No duplicates, but every client must track a revision per project, and one command can span two logs. Personal fields would need a second layer anyway |
| Let members read the owner's workspace             | Simple to store, but exposes personal fields, and the owner's account becomes a single point of failure for the project                                |
| A conflict-free replicated data type               | Solves merging without a server. Waymark always has one, and commands already merge field by field                                                     |

## Consequences

The sync protocol and the offline client do not change. Storage for a shared project grows
with its members, which suits a household or a small team, not hundreds of members.

Copies could drift apart if a change reached only some members. One transaction per batch
prevents that, and a test compares every member's copy after random commands.

Files attached to comments are stored once. Access is decided by whether the reader's own
workspace holds a comment that points at the file.

A task's reminders go off for every member, unless the task is assigned: then only for
the person it is for.

News of what others do is written by the server, in the same transaction as the change it
is about, as a notification in the workspace of each person it concerns. It is sent by
push and email only after that transaction is kept. The server also records who wrote a
comment, who reacted, and who gave out a task; a client cannot claim to be someone else.
