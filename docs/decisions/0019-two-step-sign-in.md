# 0019. Two-Step Sign-In

Status: Accepted, 2026-12-23.

## Context

A password can be guessed, reused, or seen. A second step has to work on a home server without a
domain, email, or the internet, and must not lock anyone out for good.

## Decision

- **Codes from an authenticator app** (TOTP, RFC 6238), from Node's own cryptography. A code works
  once, and one step early or late.
- **The second step is kept in memory** for five minutes and five tries. It ends when the password
  changes, and no session exists before it is done.
- **Wrong codes make the next one wait** for the whole account, as the password is known by then.
  Recovery codes are left out of that, so that whoever has the password cannot keep the owner out.
- **Ten recovery codes** of 50 random bits, kept as hashes, each for one sign-in.
- **The owner can turn it off for someone else**, who is told so.
- **The secret is stored as it is**, since the server needs it for every code.
- **`uqr` draws the QR code** in the browser, so the secret goes nowhere else. It is small and has no
  dependencies.

## Alternatives Considered

| Option                                 | Why not                                                                     |
| -------------------------------------- | --------------------------------------------------------------------------- |
| Codes by text message or email         | Need a paid service or a mail server, and are easier to intercept           |
| Passkeys                               | Browsers want a domain with a trusted certificate; can still be added later |
| Encrypting the secret in the database  | The key would lie beside it in the same data folder                         |
| Remembering a device for later sign-in | A session lasts 30 days already                                             |
| Requiring it of everyone               | The person decides; a server at home may not need it                        |

## Consequences

Whoever reads the data folder or a backup can make codes. A server whose clock is off by more than a
minute refuses them. See [account security](../security.md#two-step-sign-in).
