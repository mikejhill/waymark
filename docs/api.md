# API

Use Waymark from scripts and other apps. The API is HTTP and JSON, lives at `/api/v1` on your
server, and does what the app does, with the same task lines and queries.

## Quick Start

1. In Settings, open Integrations and make a token. Choose Read Only unless the program
   changes things, and how long it works. Copy the token; it is shown once.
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

For a terminal or an agent, there is a ready-made
[command line client](https://github.com/mikejhill/codapact-waymark). It asks before it accepts the
[certificate Waymark makes](https.md#trust-it-in-the-command-line-client).

## Operations

| Request                       | What it does                                                       |
| ----------------------------- | ------------------------------------------------------------------ |
| `GET /user`                   | Whose token this is, their time zone, and the id of their Inbox    |
| `GET /tasks`                  | Tasks, filtered by `query`, `projectId`, `sectionId`, and `status` |
| `POST /tasks`                 | Adds a task from a `line`, or from a `title` and fields            |
| `GET /tasks/{id}`             | One task                                                           |
| `PATCH /tasks/{id}`           | Changes or moves a task                                            |
| `POST /tasks/{id}/complete`   | Completes a task; a repeating one moves to its next date           |
| `POST /tasks/{id}/reopen`     | Reopens a task                                                     |
| `DELETE /tasks/{id}`          | Moves a task and its sub-tasks to the trash                        |
| `/projects`, `/projects/{id}` | `GET`, `POST`, `PATCH`, and `DELETE` for projects                  |
| `/sections`, `/sections/{id}` | `GET` the list, `POST`, `PATCH`, and `DELETE` for sections         |
| `/labels`, `/labels/{id}`     | `GET` the list, `POST`, and `DELETE` for labels                    |
| `/comments`, `/comments/{id}` | `GET` the list, `POST`, `PATCH`, and `DELETE` for comments         |

## Tasks

- A `line` is read like one typed in the app. Other fields win over what the line says. A
  project name that does not exist stays in the title, so send `projectId` to be sure.
- A `title` is taken as it is, so `Read p1 notes` keeps its `p1`. Use it for text you did not
  write yourself.
- `due` takes words, such as `tomorrow 9am` or `every monday`; `null` clears the date. Words
  mean what they mean in the account's time zone.
- Completing takes an optional body, `{"on": "2027-03-01"}`, for a task that was done on an
  earlier day. A repeating one goes on from that day.
- `status` is `open` unless you ask for `completed` or `all`. Open tasks leave out archived
  projects, as the app does.
- To move a task, send `parentId`, `sectionId`, or `projectId`. The first of these that is
  set decides. `null` takes a task out of its parent or section.
- In a `PATCH`, fields you leave out stay as they are.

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
| 403    | The token can only read.                                               |
| 404    | There is nothing with that id that you can see, or it is in the trash. |

## What to Expect

- A token acts as the person who made it, and reaches only what they can see and change. It
  cannot make tokens, manage people, or change the password.
- What a program does shows in History like anything else, and in an open app within half a
  minute or when you return to it.
- Within `v1`, fields and operations may be added, but not removed or changed. Ignore fields
  you do not know.
- Web pages on other sites cannot call the API from the browser.
