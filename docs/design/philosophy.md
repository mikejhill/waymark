# Product Philosophy

Status: Draft 1, 2026-12-17. Revise a principle only through a decision record in
`docs/decisions/`.

## Core Purpose

**Who it is for:** people who run their lives and small teams from a task list, and
who want the depth of a full commercial planner on a server they control.

**The problem:** capable task managers are hosted services. Your plans, habits, and
history live on someone else's computer, behind a subscription, with no say over
what changes next. The self-hosted alternatives keep the data local but give up the
speed, the natural language capture, and the depth of filtering and recurrence that
make a task manager worth opening every day.

**The promise:** _Capture anything in one line, find it with one query, and keep it
all on your own server._

## Principles

### P1. Capture in One Line

Any task, with its date, recurrence, priority, project, section, labels, deadline,
duration, and reminders, can be written as one line of text. Recognized parts are
marked as you type and can be reverted with one key, so the parser never silently
guesses. This rules out forms as the primary way to create a task: the form exists
for editing and for discoverability, never as a required step.

### P2. Every View Is a Query

Today, Upcoming, a label, a filter, and search are all queries in one
documented language, and every view can show the query behind it. A user who
learns the language for one view can build any other. This rules out special-cased
views whose contents cannot be expressed, inspected, or copied as a query.

### P3. Instant, Then Synced

Every action applies locally first and is visible within one frame; the server
catches up in the background, and the app keeps working offline. The app is
quiet while changes arrive, and says so in words when they do not, with the reason. This rules
out spinners on the common path and any action that waits on the network before
showing its result.

### P4. Undo Over Confirm

Completing, moving, rescheduling, and deleting tasks are immediate and undoable. Deleted
items go to a trash that keeps them for 30 days. Confirmation is for what cannot be undone, and
for deleting what holds or marks many tasks: a project, section, label, filter, folder, team, or
template. It is one dialog, which names what else goes and takes one more key.
This rules out "Are you sure?" dialogs for routine work.

### P5. Keyboard Complete, Pointer Friendly

Every action has one key, and one command bar reaches every command, view, and
setting by name. Pointer and touch users get the same actions through visible
controls and drag and drop. This rules out actions that exist only behind hover
states or only behind shortcuts.

### P6. Calm by Default

Color and motion carry meaning: overdue, priority, and today. They are never
decoration. Progress tracking, streaks, and goals are opt-in, and notifications
arrive only for reminders and for things other people did to your work. This rules
out badges, nagging, and engagement mechanics turned on by default.

### P7. Your Server, Your Data

One container and one data directory hold everything; a backup is a copy of that
directory. Full export and import use a documented open format, and the public API
is the same one the web app uses. The server makes no outbound calls unless the
owner configures one (mail, push, calendar). This rules out telemetry, required
accounts with third parties, and private APIs.

### P8. Text Round-Trips

Every task attribute has a text form, and the text form parses back to the same
task. A list can be opened as plain text, edited in bulk, and saved. This rules out
attributes that can only be set through the interface.

## Experience Principles

The principles above say what Waymark does. These say how using it feels. The
[design guide](design-guide.md) turns them into rules, and the [user flows](user-flows.md)
show them at work.

- **E1. The list is the page.** Tasks get the space and the contrast. Everything
  around them is quieter than they are. This rules out decoration.
- **E2. Frequency decides the place.** What is used daily is visible, what is used
  monthly is in a menu, and what is used once is in Settings. This rules out adding a
  link to the sidebar because a feature is new.
- **E3. Show it and say it.** Every field has a control that can be found by looking,
  as well as a way to type it. This rules out features that need the manual.
- **E4. Never take the page away.** Adding, finding, and changing happen beside the
  work, not on top of it. This rules out dialogs, but for the question before something that is
  hard to undo.
- **E5. Act on what the person is looking at.** Pointing selects, a drag moves
  everything that is selected, and a change shows where it happened. This rules out
  actions whose target has to be guessed.

## Architecture

A TypeScript workspace. The domain core is pure and shared by the server and the
browser, so the parser, recurrence engine, and query evaluator behave the same
online and offline.

| Package  | Responsibility                                                                                                   | May depend on                        |
| -------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `core`   | Domain types, task line grammar, date and recurrence engine, query language, ordering keys, sorting and grouping | Nothing outside the standard library |
| `sync`   | Command and change-log protocol: command types, validation, and the apply function shared by server and client   | `core`                               |
| `server` | HTTP API, authentication, SQLite storage, change log, reminders, export and import                               | `core`, `sync`                       |
| `web`    | Browser app: local store, offline command queue, views, command bar, keyboard layer                              | `core`, `sync`                       |

**Main flow:** the user types a line in the web app. `core` parses it into a task
draft. The app turns the draft into an `add` command, applies it to its local store
with `sync`, and renders the result. The queued command goes to the server, which
validates it with the same `sync` code, writes it to SQLite, and appends it to the
change log at a new revision. Other clients pull changes since their last revision
and apply them the same way.

## Prior Art

| Project     | What we take                                                                          | Why this project is still needed                                               |
| ----------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Vikunja     | Proof that a self-hosted task server with a web client works for households and teams | Thinner natural language capture and recurrence; no offline-first client       |
| Taskwarrior | A real query language and the idea that every report is a filter                      | Command line only, single user, no web or mobile experience                    |
| todo.txt    | Plain text as a durable, portable task format                                         | No structure beyond one flat file; no recurrence engine, reminders, or sharing |
| OmniFocus   | Saved perspectives as first-class views                                               | Proprietary, Apple only, not self-hosted                                       |
| Things      | Calm, uncluttered presentation and restraint with color                               | Proprietary, Apple only, no sharing, no query language                         |

## Out of Scope

- AI that acts by itself. Speaking tasks and searching by meaning use a person's own API
  key, and only once they turn them on. Capturing tasks from documents and images, an MCP
  server, and email-to-task assistance are planned for a later phase. Natural language to query translation and AI assistants or
  automations are not planned.
- Billing, plans, and feature tiers: every feature is available to every user of an
  instance.
- Native mobile and desktop apps in the first release. The web app is installable
  as a progressive web app and works on phones.
- Hosted multi-tenant operation. One instance serves one household or small team.
- Chat, documents, wikis, and project management beyond tasks (Gantt charts,
  dependencies, time tracking).
