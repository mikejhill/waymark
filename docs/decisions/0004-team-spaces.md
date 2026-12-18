# 0004. A Team Is One Shared Space with One Member List

Status: Accepted, 2026-12-18

## Context

Projects can be shared one at a time ([0003](0003-shared-projects.md)). People who work
together on many projects should not have to share each one, and need a common place for
folders, labels, and saved views.

## Decision

Add a **team**: a space with a name and members, holding projects, folders, labels, and
saved views. Everything in a team belongs to all of its members, with the role each has in
the team.

- **One list of members.** A project in a team has no members of its own. Assignment,
  mentions, roles, and notifications look up a project's members, and for a project in a
  team they find the team's. Nothing else about them changes.
- **Copied like projects.** Each member's workspace holds a copy of the team, and the
  server writes every change to each copy, as in 0003.
- **Folders, not nesting.** Projects in a team go in folders, one level deep. Sub-projects
  stay a personal arrangement, because 0003 lets each person place projects themselves.
  Inside a team the order is shared, so everyone sees the same shelf.
- **Roles:** an editor adds, arranges, archives, and deletes projects, labels, and views,
  since all of them can be restored. Only the owner manages members, deletes the team,
  deletes a project for good, or moves one out of the team.
- **Moving a project in** shares it with the whole team. A project shared with people
  individually must stop being shared first, so nobody gains or loses access by surprise.
  **Moving it out** makes it a private project of the person who moved it.
- **Labels and views** in a team are offered to everyone in it. A saved view runs against
  each reader's own tasks, so `mine` means whoever is looking. A team's label may have the
  same name as a personal one; tasks carry names, so both show the same tasks.
- **Deleting a folder** leaves its projects in the team.

## Alternatives Considered

| Option                                          | Why not                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A group of people that projects are shared with | Adding a person would have to touch every project, and folders, labels, and views would still have no home         |
| Guests in single projects of a team             | Two member lists per project make "who can see this?" hard to answer. A project that needs guests can stay outside |
| Let personal and team projects nest together    | One person's arrangement would move other people's projects                                                        |

## Consequences

A member record names the project or the team it belongs to. Code that asks who may see
something asks for its _space_, which is the team when there is one and the project
otherwise.

Moving a project into or out of a team copies or removes everything in it for each member,
in one transaction.
