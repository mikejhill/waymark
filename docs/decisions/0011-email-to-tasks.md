# 0011. Read Email from a Mailbox Instead of Receiving It

Status: Accepted, 2026-12-18

## Context

Turning email into tasks needs a way for messages to reach the server, and a way to tell whose
they are and where they go. Waymark often runs at home, behind a router, with no mail set up.

## Decision

- **Read a mailbox over IMAP.** It works behind a router and with any provider, and that
  provider deals with spam, retries, and delivery.
- **Read only.** The mailbox may be somebody's own. Waymark remembers the number of the last
  message it looked at instead of marking or moving anything.
- **The address decides, not the sender.** Every address holds 100 random bits. The sender of a
  message is easily forged, and people write from several addresses.
- **The subject is a task line**, read by the same code as the add box and the API.

## Alternatives Considered

| Option                                 | Why not                                                                |
| -------------------------------------- | ---------------------------------------------------------------------- |
| A mail server inside Waymark           | Needs an open port 25, DNS records, and spam handling on a home server |
| A web address a mail provider posts to | Ties the feature to a few paid providers and a public server           |
| Match the sender to an account         | Anyone can write any sender                                            |

## Consequences

Tasks appear up to a minute late. Two new packages, imapflow and mailparser, read input from
strangers, so they need to be kept current. A message that cannot be understood is logged and
skipped, so it cannot hold up the rest.
