# 0018. Protecting Accounts

Status: Accepted, 2026-12-23.

## Context

An account had a password and nothing else: no way to change it, to see where it was signed in, or
to end a session elsewhere. Waymark runs at home and on small servers, often without a domain, email,
or anyone who watches a log. What protects an account has to work without them.

## Decision

- **Passwords are hashed with Argon2id** (64 MiB, 3 passes, 4 lanes: the second option of RFC 9106),
  from Node's own cryptography. Older scrypt hashes work and are replaced at the next sign-in.
- **A new password has at least 12 characters** and is checked against a short list of common pieces,
  not against rules such as "one digit".
- **Wrong passwords make the next try wait**, twice as long each time and up to 15 minutes, counted
  by name and network, by network, and by name. A name nobody has takes as long to refuse.
- **Two hashes at a time.** More wait their turn, and past 40 are turned away.
- **A session is a device**: listed with its browser, address, and last use, and ended one by one or
  all at once. That also ends its notifications, and the device drops its offline copy.
- **Changing the password ends every other session** and gives this one a new token.
- **Lasting access asks for the password again** unless it was given in the last 15 minutes.
- **What happened is listed for 90 days** (by number since
  [decision 0040](0040-scopes-and-sessions.md)), and the few things worth it are sent as alerts.

## Alternatives Considered

| Option                                            | Why not                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| Locking an account after too many wrong passwords | Anyone who knows a name could keep its owner out                         |
| Asking an online service about leaked passwords   | The server should not need the internet, or tell anyone about a password |
| Rules for letters, digits, and signs              | They make passwords harder to remember, not to guess                     |
| Ending API tokens with the password               | It would break scripts silently; the page says where to end them         |
| Passkeys                                          | Browsers want a domain with a trusted certificate, which few homes have  |

## Consequences

Waits are kept in memory, so a restart clears them. Node 24.7 is the oldest that has Argon2. See
[account security](../security.md).
