# 0020. Password Resets

Status: Accepted, 2026-12-23.

## Context

Someone who forgets their password needs a way back in. Many servers at home send no email, and the
owner has nobody above them to ask. A reset is also the usual way around a strong password.

## Decision

- **One kind of link, made in three ways**: by email, by the owner, or by a command on the server. It
  works once, for an hour, or for a day when the owner made it. Only its hash is stored.
- **A recovery email of its own**, proven with a code. The address for notifications is part of the
  synced settings, which any session or token that may change things can edit, so it must not lead to
  the password.
- **Setting a password with a link signs nobody in.** It ends every session, and the next sign-in asks
  for the second step as always.
- **The answer to a request never tells** whether an account or an address exists, in words or in
  time: the email is sent after the answer.
- **Email needs `WAYMARK_PUBLIC_URL`.** Taking the address from the request would let anyone who asks
  choose where the link leads.
- **The secret is behind the `#`** of the address, which browsers do not send to servers.
- **API tokens can end**, after 90 days unless another time is chosen.

## Alternatives Considered

| Option                               | Why not                                                               |
| ------------------------------------ | --------------------------------------------------------------------- |
| Security questions                   | Answers can be guessed or looked up                                   |
| The owner sets a temporary password  | The owner would know it, and it might stay                            |
| Resets that also end two-step        | Whoever reads the mailbox would have the account                      |
| A setting that lets anyone in        | Easy to leave on by mistake                                           |
| Ending API tokens with each password | Scripts would stop without a word; the docs say where to look instead |

## Consequences

Whoever can run commands on the server can get into any account, which was so before, as they can read
its data. See [account security](../security.md#if-you-forget-your-password).
