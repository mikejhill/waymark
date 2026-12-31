# 0027. The API Has a Port of Its Own in Home Assistant

Status: Accepted, 2026-12-31. Changes [decision 0024](0024-home-assistant.md), which left the API out.

## Context

Agents and scripts are to work with the tasks of a Waymark that runs in Home Assistant. Home
Assistant's proxy lets only signed-in people through, and its own long-lived tokens open everything
in the house. The programs should be able to do what Waymark's tokens allow, and no more.

## Decision

- **A second port in the app has the public API and nothing else.** It is a separate application
  with only those routes, so the headers that say who is signed in to Home Assistant mean nothing there.
- **Closed until a person opens it.** Home Assistant publishes it once it has a number on the
  app's Configuration page. That one field is the switch.
- **The number is 29296** inside the app, and proposed for the network. Ports such as 8443 are common, and
  Home Assistant runs other apps beside this one.
- **HTTPS always**, with the certificate Waymark makes. Its fingerprint is shown beside each
  new token, over a connection that is trusted already. A person can choose a certificate from Home
  Assistant's `ssl` folder instead (added the same day), so that programs trust it without a question.
  Waymark copies it at each start, before it gives up root, and falls back to its own if it cannot serve.
- **The same tokens as everywhere**: for one person, to read or to change, with an end.
- **The contract is enforced.** CI compares `openapi.json` with that of the last release and
  refuses what would break programs. Each release has the document attached, and the command line
  client is generated from it.

## Alternatives Considered

| Option                                              | Why not                                                                                  |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Home Assistant's long-lived tokens                  | They open all of Home Assistant, not Waymark alone                                       |
| Letting tokens through Home Assistant's way in      | Its proxy wants a browser's session, which a program can get only with such a token      |
| The whole app on the second port                    | It would need a sign-in of its own, or believe headers anyone can send                   |
| An option to switch the port on, besides its number | Two switches for one thing                                                               |
| An MCP server now                                   | It is to be generated from the same contract later, with a sign-in made for the internet |

## Consequences

Other apps in Home Assistant can reach the port even while it is closed to the network, and need a
token like everyone else. Home Assistant does not say when a user is removed, so that person's tokens
work until their account in Waymark is removed or the tokens end; the documentation says so.
