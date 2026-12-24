# Account Security

What protects an account, and what to do when something looks wrong. All of it is in Settings under
Security.

## Passwords

A new password has at least 12 characters, and is refused when it is easy to guess: your own name,
a common password, or a row of keys. A few words that do not belong together work well.

To change it, select **Change Password** and give the one in use. That signs out every other device.
API tokens, webhooks, and the calendar link go on working, because they are not tied to the
password; [end them](#what-goes-on-after-a-password-change) if someone else may have them.

The server keeps only an Argon2id hash. Passwords from before version 1.7 go on working, and their
hash is made again the next time you sign in.

## Wrong Passwords

After a few wrong passwords, each further try has to wait. An account is never locked for good, so
nobody can lock you out of yours.

| Counted by                                 | Free tries | First wait | Then                    |
| ------------------------------------------ | ---------- | ---------- | ----------------------- |
| One name from one network                  | 5          | 30 seconds | Twice as long each time |
| Any name from one network                  | 30         | 1 minute   | Twice as long each time |
| One name from anywhere                     | 50         | 1 minute   | Twice as long each time |
| Your password, asked again while signed in | 5          | 30 seconds | Twice as long each time |

No wait is longer than 15 minutes, and an hour without a wrong try clears the count. The third limit
does not count on a network where the account is signed in.

Behind a proxy, set `WAYMARK_BEHIND_PROXY=true` as [HTTPS](https.md#behind-a-reverse-proxy) says.
Without it, everyone seems to come from the proxy and shares its waits.

Refused sign-ins are in the server's log with the address they came from, as `Sign-in refused`.

## Devices

Devices lists where you are signed in, when each was last used, and from which address. Sign one
out, or all but the one in your hand. Its notifications stop at once, and it drops the tasks it kept
the next time it reaches the server. Changes it had not sent yet stay on it until you sign in there
again.

A session ends by itself after 30 days. A device that got notifications is told once that it has to
sign in again to keep getting them.

## Asking Again

Some steps give access that outlasts the session: making an API token, a webhook, a calendar link,
or an invite, and removing a person. They ask for your password again unless you gave it in the last
15 minutes, so a device left unlocked is not enough.

## Recent Activity and Alerts

Recent Activity lists sign-ins, runs of wrong passwords, password changes, and new tokens and links
of the last 90 days.

You are told at once, on devices with notifications and by [email](email.md) if you set an address,
about:

- A sign-in from a new device or address
- Repeated wrong passwords, once an hour at most
- A changed password
- A new API token

## What Goes On After a Password Change

If someone else had your account, also look at what they can have made:

1. In Settings under Integrations, revoke API tokens and remove webhooks you do not know.
2. Open a view as a calendar and, under Calendar Feed, turn the feed off or replace its link.
3. In Settings under Notifications, check the email address.
