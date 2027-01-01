# API

Use Waymark from scripts and other apps. The API is HTTP and JSON, lives at `/api/v1` on your
server, and does what the app does, with the same task lines and queries.

## Quick Start

1. In Settings, open Integrations and make a token. Choose what the program may do
   with [scopes](#scopes), and how long it works. Copy the token; it is shown once.
2. Send it with every request:

```sh
curl https://waymark.example/api/v1/tasks?query=today \
  -H "Authorization: Bearer $WAYMARK_TOKEN"
```

Add a task with a line, as you would type it:

```sh
curl https://waymark.example/api/v1/tasks \
  -H "Authorization: Bearer $WAYMARK_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"line": "Pay rent every 1st at 9am #Home @bills p1"}'
```

Every field of every operation is in the OpenAPI document that your server offers at
`/api/v1/openapi.json`, which most HTTP tools and code generators can read. It needs no token.
The same document for the latest version is [openapi.json](openapi.json).

In Home Assistant, the API has [a port of its own](home-assistant.md#scripts-and-agents) that you open first.

## Scripts and Agents

For a terminal or an agent, use the ready-made
[command line client](https://github.com/mikejhill/codapact-waymark). It comes with a skill that
teaches agents how to use it. When you make a token, Waymark shows the commands that set it up:

```sh
uvx codapact-waymark@latest --base-url https://tasks.home.arpa:8443/api/v1 auth login
uvx codapact-waymark@latest skill install --dir ~/.agents/skills
```

Run the first yourself, as an agent cannot answer. It asks whether to connect to a server on your own
network and whether to trust a [certificate Waymark makes](https.md#trust-it-in-the-command-line-client),
then for the token, and tries it. The client remembers each yes. The second is for agents; leave it out
where a skill manager gets the skill from the
[client's repository](https://github.com/mikejhill/codapact-waymark/tree/main/gen/python/src/codapact_waymark/skill).

Make a token for each agent, so that you can revoke one without the others, and give it the least it
needs: few scopes, and an end date.

## Scopes

A token does only what its scopes allow. Without the right one, the answer is 403 and names the scope
that is missing. Each operation in the OpenAPI document names the one it needs.

| Scope            | What it allows                                |
| ---------------- | --------------------------------------------- |
| `tasks:read`     | Read tasks, comments, and files               |
| `tasks:write`    | Add and change tasks, comments, and files     |
| `projects:read`  | Read projects, sections, and labels           |
| `projects:write` | Add and change projects, sections, and labels |
| `delete`         | Move any of these to the trash                |

- The answer to adding or changing something shows it, if the token may read it. Otherwise it is only
  `{"id": "…"}`, with status 202.
- A new label on a task is added with the task, without `projects:write`.
- Tokens from before there were scopes keep what they had: the first and third for those that could only
  read, and all five for the others. A scope that comes later is never given to a token that is there.

## Operations

| Request                        | What it does                                                       |
| ------------------------------ | ------------------------------------------------------------------ |
| `GET /user`                    | Whose token this is, their time zone, and the id of their Inbox    |
| `GET /tasks`                   | Tasks, filtered by `query`, `projectId`, `sectionId`, and `status` |
| `POST /tasks`                  | Adds a task from a `line`, or from a `title` and fields            |
| `GET /tasks/{id}`              | One task                                                           |
| `PATCH /tasks/{id}`            | Changes or moves a task                                            |
| `POST /tasks/{id}/complete`    | Completes a task; a repeating one moves to its next date           |
| `POST /tasks/{id}/reopen`      | Reopens a task                                                     |
| `POST /tasks/{id}/completions` | Records when a task was done in the past                           |
| `DELETE /tasks/{id}`           | Moves a task and its sub-tasks to the trash                        |
| `/projects`, `/projects/{id}`  | `GET`, `POST`, `PATCH`, and `DELETE` for projects                  |
| `/sections`, `/sections/{id}`  | `GET` the list, `POST`, `PATCH`, and `DELETE` for sections         |
| `/labels`, `/labels/{id}`      | `GET` the list, `POST`, and `DELETE` for labels                    |
| `/comments`, `/comments/{id}`  | `GET` the list, `POST`, `PATCH`, and `DELETE` for comments         |
| `POST /files`                  | Takes a file in, to attach to a new comment                        |
| `GET /files/{id}`              | The bytes of a file attached to a comment                          |

## Tasks

- A `line` is read like one typed in the app. Other fields win over what the line says. A
  project name that does not exist stays in the title, so send `projectId` to be sure.
- A `title` is taken as it is, so `Read p1 notes` keeps its `p1`. Use it for text you did not
  write yourself.
- `due` takes words, such as `tomorrow 9am` or `every monday`; `null` clears the date. Words
  mean what they mean in the account's time zone.
- Completing takes an optional body, `{"on": "2027-03-01"}`, for a task that was done on an
  earlier day. A repeating one goes on from that day.
- `completions` takes up to 1,000 past ones, as a list:
  `{"completions": [{"on": "2026-11-02"}, {"at": "2026-10-05T18:30:00Z", "by": "..."}]}`.
  `on` is a day whose time is not known, `at` an instant, and `by` someone who shares the project,
  or you when left out. They show in the history and count in Progress; the task and its dates stay
  as they are, and nobody is told. Those that are there already are skipped, so the same can be sent
  again: for `on` any completion by that person on that day, for `at` one at that instant.
- A `title` can have inline Markdown, such as `**bold**`. You get it back as it was sent.
- `status` is `open` unless you ask for `completed` or `all`. Open tasks leave out archived
  projects, as the app does.
- To move a task, send `parentId`, `sectionId`, or `projectId`. The first of these that is
  set decides. `null` takes a task out of its parent or section.
- In a `PATCH`, fields you leave out stay as they are. `labels` replaces every label; `addLabels`
  and `removeLabels` change single ones. A label that does not exist yet is made.
- A task comes with the names of its project, section, and assignee, and with how many comments
  it has. `GET /comments?taskId=...` reads them.
- A project comes with how many open tasks it has, without sub-tasks, and with the people who
  share it. The `id` of one of them is what `assigneeId` takes.

## Files

A comment lists its `attachments`, each with an `id`, a `name`, a media `type`, and a `size` in
bytes. `GET /files/{id}` answers with the file itself, not JSON. A token opens the files of the
comments it can list, and no others.

To add a file, send it to `POST /files` as `multipart/form-data`, in a part named `file`, up to
25 MB. Then name its `id` in the `attachmentIds` of a new comment, which takes up to 10 files and
may do without a `body`. The `id` of a file on another comment you can list works too. A file that no comment has after a day is removed.

## Queries

`query` takes what a filter in the app takes, such as `(today | overdue) & #Home & !@errand`. Terms with
only a space between them all have to match, as with `&`. The app's help lists every term, and the OpenAPI document the main ones. `next 7 days` is today and the
six days after it, and what is overdue. `search:` looks in titles, descriptions, and comments, so
find the tasks of a project or section with `#Project` or `/Section`.

## Lists

A list answers `{"items": [...], "nextCursor": "..."}`, oldest first. Send `nextCursor` back as
`cursor` for the next page, until it is `null`. `limit` is 100 unless you ask for another
number up to 500.

## Errors

An error has a status and a body that says what to do:

```json
{ "error": { "code": "badRequest", "message": "Send either line or title" } }
```

| Status | Meaning                                                                |
| ------ | ---------------------------------------------------------------------- |
| 400    | Something in the request is wrong. Nothing was changed.                |
| 401    | The token is missing, mistyped, expired, or revoked.                   |
| 403    | The token lacks the scope that the message names.                      |
| 404    | There is nothing with that id that you can see, or it is in the trash. |

## Notifications on a Phone

The [Android app](../android/README.md) shows reminders with these, outside `/api/v1`. They work with the
session of someone who is signed in, not with a token, and are not in the OpenAPI document: they can
change with any release.

| Request                               | What it does                                                              |
| ------------------------------------- | ------------------------------------------------------------------------- |
| `GET /api/notifications?hours=48`     | Reminders that wait for an answer, and those of the next hours, up to 336 |
| `POST /api/notifications/{id}/answer` | Answers one, with an `action`                                             |

The `action` is one of these:

- `read` puts the reminder away.
- `complete`, with the `completions` that came with the reminder, completes the task. If it was
  completed since, nothing happens, so an answer can be sent twice.
- `snooze`, with `until` as an instant or a `phrase` such as `10m` or `tomorrow 9am`, brings the
  reminder back then. A phrase counts from the moment in `at`, if there is one, so an answer
  that arrives late means the same. A phrase that is no time to come is refused.

Changing requests need the header `X-Waymark-Client: web`, as the web app sends it.

## What to Expect

- A token acts as the person who made it, and reaches only what they can see and change. It
  cannot make tokens, manage people, or change the password.
- What a program does shows in the audit trail like anything else, and in an open app within half a
  minute or when you return to it.
- Within `v1`, fields and operations may be added, but not removed or changed. Ignore fields
  you do not know.
- The OpenAPI document is the contract. The routes and the checks on what is sent come from the same
  table as it does, and CI refuses a change that would break programs. Each
  [release](https://github.com/mikejhill/waymark/releases/latest) has its `openapi.json` attached,
  from which the command line client is generated.
- Web pages on other sites cannot call the API from the browser.
