# Testing

Every suite runs the same way locally and in CI. Run all non-browser gates with one
command; it never changes files:

```powershell
pnpm check
```

`pnpm fix` formats and applies lint fixes.

## Suites

| Suite                | What it covers                                                                                                                                                                                                                                       | Command                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Unit and integration | `core` grammar, dates, recurrence, queries, ordering; `sync` commands, cascades, validation, undo; `server` store, auth, HTTP API over a real SQLite file; `web` sync engine, views, actions, and, on a page in jsdom, keys, menus, focus, and drags | `pnpm test`                                                                                                  |
| End to end           | The [UX contract](design/ux-contract.md), in Chromium, against the real server serving the built web app on a fresh data folder                                                                                                                      | `pnpm build`, then `pnpm e2e`                                                                                |
| UX                   | Measured alignment and control heights, WCAG 2.2 AA rules such as contrast and names on every screen in both themes ([axe](https://github.com/dequelabs/axe-core)), the checkbox, and phone layout (`e2e/design.spec.ts`)                            | Part of `pnpm e2e`                                                                                           |
| Performance          | Download size, and the time to open, type, complete, search, and change views with 2,000 tasks (`e2e/performance.spec.ts`)                                                                                                                           | Part of `pnpm e2e`                                                                                           |
| Speed of the code    | Reading a line, matching a query, applying a change, and working out a view, each with a budget for 99 of 100 runs (`tests/performance/*.bench.ts`)                                                                                                  | `pnpm test:performance`                                                                                      |
| Load                 | The built server over HTTPS with 2,000 tasks and up to 20 devices at once: time, requests a second, and failures (`packages/server/scripts/load-test.ts`)                                                                                            | `pnpm build`, then `pnpm test:load`                                                                          |
| Any input            | Random lines, queries, rules of repeating, and runs of actions, with [fast-check](https://fast-check.dev): whatever is typed is read, dates go forward, and each action can be taken back                                                            | Part of `pnpm test`                                                                                          |
| Development          | Both dev servers start together on empty data, from a checkout that was never built, and answer over HTTPS                                                                                                                                           | `pnpm dev:check`                                                                                             |
| Container            | The image builds, starts, and serves the API and the web app                                                                                                                                                                                         | CI job `Container image builds and serves`, on Intel and ARM                                                 |
| Home Assistant app   | The app starts from the image as Home Assistant starts it, gives up root, and answers only Home Assistant's proxy                                                                                                                                    | `scripts/check-home-assistant.sh <image>`, in the same CI job; the page inside a frame is part of `pnpm e2e` |
| Android app          | Its rules, storage, notifications, page, and screens, on the computer, with coverage floors, lint, and an architecture test                                                                                                                          | `./gradlew check` in `android`                                                                               |
| Android on a phone   | Connecting, sharing to quick add, a reminder on time, Complete, a snooze, the widget, and the tile, on an emulator against the built server                                                                                                          | `pnpm build`, then `pnpm e2e:android`                                                                        |
| Static               | Prettier, ESLint (strict type-checked, JSDoc, React hooks, accessibility), `tsc`, dependency-cruiser boundaries, knip for unused code                                                                                                                | `pnpm check`                                                                                                 |
| Security             | CodeQL, dependency review, `pnpm audit`, container image scan, zizmor and actionlint on workflows                                                                                                                                                    | CI                                                                                                           |
| Mutation             | Small changes to the code of `core` and `sync`, to find what no test notices                                                                                                                                                                         | `pnpm mutation`, and weekly in CI                                                                            |

Coverage floors are enforced per package by Vitest (`vitest.config.ts` in each package).

## Mutation Testing

Coverage says that a line ran, not that a test would notice if it were wrong. Mutation testing
changes the code in small ways and runs the tests on each change. `pnpm mutation` tries the
whole of `core` and `sync`, which takes a while, prints the share that was noticed, and lists
the rest in `reports/mutation.md`. Each package also gets a page to browse,
`reports/mutation.html`.

It never blocks a pull request. Every week, CI compares the score with `.mutation-floor`: a
lower one opens an issue with the changes to look at, and one that is clearly higher raises
the floor. Not every change is worth a test: some make no difference that anyone could see.

## End-to-End Tests Locally

The tests start the server themselves from `packages/web/e2e/serve.ts` on port 8787
with a new temporary data folder. They use Playwright's Chromium. To use an installed
browser instead of downloading one, name its channel:

```powershell
$env:WAYMARK_E2E_CHANNEL = 'msedge'; pnpm e2e
```

Run one suite with `--project`, and leave out the ones before it with `--no-deps`:

```powershell
pnpm --filter @waymark/web exec playwright test --project=design --no-deps
```

The speed tests print each timing next to its budget in the HTML report. Budgets leave room
for slow machines: raise one only for a reason you can write down.

## Android Tests on an Emulator

`pnpm e2e:android` starts a server with a new temporary data folder, and runs the tests in
`android/waymark-app/src/androidTest` on the emulator that is running. It refuses a real phone. With
more than one emulator, name one:

```powershell
$env:ANDROID_SERIAL = 'emulator-5554'; pnpm e2e:android
```

Pictures of the screens are in
`android/waymark-app/build/outputs/connected_android_test_additional_output`. A test that failed
leaves one, too. The [Android README](../android/README.md) says what to install.

## Writing Tests

- One behavior per test, named as the behavior.
- Build state through the same actions the app uses (`tests/workspace-fixtures.ts` in
  `web`, `tests/fixtures.ts` in `sync`) rather than hand-written entities.
- Fix the clock: tests use Thursday, 17 December 2026 as today.
- What holds for every input gets a property test, which prints the smallest input that breaks it.
- A user-visible promise gets a row in the UX contract and an end-to-end test.
