# 0024. Running Inside Home Assistant

Status: Accepted, 2026-12-30. [Decision 0027](0027-api-beside-home-assistant.md) adds a port for the API.

## Context

Someone who wants their tasks on a phone away from home needs Waymark on the internet, with a server
to look after and a port or tunnel to open. Many people who host things at home already run Home
Assistant, which has a sign-in and a way in from outside. It can show another program's page as an
app, through a proxy that says who is signed in.

## Decision

- **Waymark is a Home Assistant app.** This repository is the app's source, and the app is a thin layer on the
  released image, which Home Assistant builds on the device.
- **Home Assistant's word on who is asking replaces the password.** It counts only when the request
  comes from the proxy's address, and is checked on every request, not only when a session starts.
- **Accounts are made on the first visit.** Whoever manages Home Assistant's users has decided already.
- **Password features are closed there**, on the server and on the page. Steps that ask for the
  password again go on without it.
- **The page works under a path.** Scripts and styles find each other from where they are, and the
  server writes the path into the page.
- **No service worker, and none touched.** The one a browser finds there is Home Assistant's.
  [Decision 0025](0025-full-page-in-home-assistant.md) adds one for the full page, under its own path.
- **Reminders go by webhook.** The app asks for no access to Home Assistant.

## Alternatives Considered

| Option                                             | Why not                                                                 |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| A Home Assistant integration in Python             | A second language and program to keep up, for the same page             |
| Signing in with Home Assistant's OAuth             | Waymark itself would still have to be reachable from outside            |
| Keeping Waymark's password as well                 | Two sign-ins, one inside the other                                      |
| Sending notifications through Home Assistant's API | A flaw in Waymark would reach every device in the house                 |
| An image of its own for the app                    | One more thing to publish, scan, and sign, for four lines of difference |

## Consequences

Waymark and Home Assistant share a web address there, so a script flaw in one reaches the other. The
content security policy, which allows Waymark's own scripts only, is what stands against that, and
the documentation says so. Whoever does not accept it runs Waymark on its own.

The version in `home-assistant/config.yaml` changes when a release is merged, minutes before its
image is there. The images are now built for ARM as well, each on its own kind of processor.
