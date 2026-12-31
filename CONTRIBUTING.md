# Contributing

Read the [product philosophy](docs/design/philosophy.md) first: proposals are weighed
against its principles, and its out-of-scope list is where declined ideas point.

## Set Up

You need the Node.js version in [`.node-version`](.node-version) and pnpm (the version
in `package.json`'s `packageManager` field).

```powershell
pnpm install
pnpm dev
```

`pnpm dev` starts the API on port 8443 with reload, over HTTPS with a certificate it makes
itself ([HTTPS](docs/https.md)). In another terminal, start the web
app with hot reload on port 5173; it proxies `/api` to the server:

```powershell
pnpm --filter @waymark/web dev
```

## Layout

| Package           | Role                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `packages/core`   | Pure domain logic: task line grammar, dates, recurrence, queries, ordering, views. No I/O. |
| `packages/sync`   | The command protocol shared by server and clients: schemas, apply, validation, undo.       |
| `packages/server` | Node service: SQLite store, accounts and sessions, the HTTP API, static web serving.       |
| `packages/web`    | React app: local-first sync engine, views, capture line, keyboard map.                     |
| `android`         | The [Android app](android/README.md), a Gradle build of its own around the web app.        |

dependency-cruiser enforces the direction: `core` depends on nothing, `sync` on `core`,
and `server` and `web` on both.

## Changes

- Branch from `main` and open a pull request; `main` accepts squash merges only.
- The pull request title is the commit message: use
  [Conventional Commits](https://www.conventionalcommits.org/) with a lowercase subject,
  for example `feat: add saved view colors`.
- Run `./gradlew check` in `android` when that app changes; see its [README](android/README.md).
- Run `pnpm check` before pushing, and `pnpm e2e` when user-facing behavior changes.
- A new user-facing promise needs a row in the [UX contract](docs/design/ux-contract.md)
  and a test. See [testing](docs/testing.md).
- Every change is reviewed before it is pushed, by a second coding agent as well. Check each
  finding against the code, fix the real ones, and list them in the pull request.
- Releases are automatic; see [releasing](docs/releasing.md).
