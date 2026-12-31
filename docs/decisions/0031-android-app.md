# 0031. An Android App Around the Page

Status: Accepted, 2026-12-31.

## Context

On a phone, Waymark is a page in a browser, or that page installed as an app. That leaves out what a
phone does best. Reminders depend on the browser maker's push service, which needs a certificate the
phone trusts and does not work [inside Home Assistant](0024-home-assistant.md). Adding a task means
opening the whole app. Nothing is on the home screen but an icon.

The page itself is good on a phone, works offline, and changes with every release.

## Decision

- **The app shows the server's own page in full screen**, and adds only what a page cannot do. There is one
  Waymark to design and test, and the app is as new as the server.
- **The phone rings by itself.** The app fetches the reminders of the next days over the session that the
  page signed in with, and sets the phone's own alarms. They ring on time without a connection, and no
  push service is involved. New ones arrive when the app is used, and about every 15 minutes besides.
- **Quick add is the page's own, in a small window.** The widget, tile, shortcut, and sharing all open
  it, so a line means the same everywhere.
- **The page and the app talk through one narrow line**, which only the server's own address in the main
  frame gets. The page works the same without it.
- **It lives in this repository**, under `android`, with the version of everything else. The page and
  the app change together, and a test runs one against the other.
- **Kotlin, the platform's own views, and two AndroidX libraries.** The app has two plain screens of its own.
  The rules are in a module without Android; each part of Android is behind an interface of its own.
- **In Home Assistant, the app keeps the sign-in** that Home Assistant's page made, encrypted with a key that
  does not leave the phone, to ask for reminders while it is closed.

## Alternatives Considered

| Option                               | Why not                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| A native app with screens of its own | Every feature is built twice, and one of the two falls behind                               |
| A Trusted Web Activity               | Needs a verified public domain for each server, and has no way to sign in for notifications |
| Capacitor or a similar framework     | A large layer for few features, and the notifications would be Kotlin anyway                |
| Push through Google's service        | Every server would need the project's keys, and reminders would pass through a third party  |
| A connection held open for reminders | Uses battery, and Android ends it                                                           |
| A repository of its own              | Two versions to match, and no test of both in one change                                    |

## Consequences

The project has a second language and build, with checks of their own in CI and an emulator run of
several minutes.

A reminder set elsewhere less than about 15 minutes ahead can be late, if the phone has not asked since;
Android may also hold the app back when it is rarely used. A server without a session, such as after a password
change, means no reminders, and the app says so with a quiet notification.

The app reads what Home Assistant's page keeps in the browser, as the
[full page](0025-full-page-in-home-assistant.md) does, and depends on the same things staying as they are.

Each release has a signed file to install, [with one key](../releasing.md#the-android-apps-key) that must not be
lost. There is no app store in between, so nothing updates the app by itself.
