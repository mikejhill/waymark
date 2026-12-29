# 0022. Encrypted Mail Connections

Status: Accepted, 2026-12-29.

## Context

With an `smtp://` or `imap://` address, a connection starts in the open, and the server offers
encryption (STARTTLS). Waymark took the offer but went on without it when there was none. Someone
on the network can hide the offer and read the mailbox password, reminders, and password links.

## Decision

- **Mail connections must be encrypted**, for sending and for reading. Without encryption, Waymark
  neither signs in nor sends, and the server log says so.
- **Going without has to be asked for**, with `WAYMARK_PLAIN_SMTP=true` or
  `WAYMARK_PLAIN_IMAP=true`, as [HTTPS by default](0016-https-by-default.md) does for the web.
  Encryption is still used where the server offers it.
- **There are two settings**, so that a local relay without encryption does not also open the way
  to a mailbox elsewhere.

## Alternatives Considered

| Option                            | Why not                                                             |
| --------------------------------- | ------------------------------------------------------------------- |
| Accept only `smtps` and `imaps`   | Many providers offer sending only on port 587, which uses STARTTLS  |
| Allow servers on the same machine | One more rule to know, and an address does not prove where it leads |
| Only warn in the log              | The password is already out when somebody reads it                  |

## Consequences

A mail server that offers no encryption stops working after an update until its setting is made.
