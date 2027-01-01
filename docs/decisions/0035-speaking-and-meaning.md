# 0035. Speaking Tasks and Searching by Meaning

Status: Accepted, 2026-12-31.

## Context

Typing several tasks takes a while, above all on a phone, and a search for words misses a task that
says the same in others. Both need language models, which Waymark does not have and most home
servers cannot run well.

## Decision

- **Each person uses their own API key**, for OpenAI from the start. Nothing is sent anywhere before a key
  is given, and searching by meaning is a choice of its own, as it sends the text of all open tasks.
  Since 1.27.0 a key given in its section, Semantic Search, turns it on.
- **The server asks the provider, not the browser.** So the key never goes back to a browser. It is stored
  encrypted with a key in a file beside the database, `secrets.key`. That file is in no backup of
  Waymark's own, so a copy of a backup gives nobody the API key.
- **Any provider with the same API can be used.** Only the owner of the server can enter an address, as the
  server sends requests to it and could reach into its network. A new address needs the key again, so
  that a key never goes to an address it was not given for.
- **Speech becomes tasks in two steps**: one model writes down the words, and another makes tasks of them,
  with dates, projects, labels, and sub-tasks. When the second fails, the words themselves are the task.
- **What was said is checked before it is added.** One task opens in the panel for a new task; several open
  as text. Both are what someone would have typed, so there is nothing new to learn.
- **Meanings are read late**: a task is sent when someone searches, not when it changes. They are kept
  as numbers in the database and compared there, which is quick for the tasks of one person.

## Alternatives Considered

| Option                                    | Why not                                                        |
| ----------------------------------------- | -------------------------------------------------------------- |
| Speech recognition built into the browser | Missing in some browsers, and it only writes down words        |
| Models on the server                      | Too slow on a small home server, and a large download          |
| Add spoken tasks at once                  | A wrong date or project would go unseen                        |
| One key for the whole server              | The owner would pay for everyone, and see that others use it   |
| A database made for vectors               | Another program to run, for a few thousand short texts at most |

## Consequences

After restoring one of Waymark's own backups on another computer, everyone gives their API key again.
If `secrets.key` cannot be read, the server says so and keeps the file, as a new one would make every
stored key useless.
A backup made by Home Assistant holds the whole data directory, with the file and the key in it.
