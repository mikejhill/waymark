# Account Security

What protects an account, and what to do when something looks wrong. All of it is in Settings under
Security. Inside [Home Assistant](home-assistant.md), it is Home Assistant that signs people in.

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

Wrong API tokens do not have to wait, and are not in the log. A token is 256 random bits, so nobody
can find one by guessing. What protects it is to keep it secret, and to revoke it when it may have leaked.

## Two-Step Sign-In

With two-step sign-in, signing in also takes a code from an authenticator app, so a stolen password
is not enough. Any app that makes time-based codes works, and most password managers do too.

1. In Settings under Security, select **Turn On Two-Step Sign-In**.
2. Scan the QR code with the app. On a phone that has the app, open the link instead.
3. Enter the code the app shows.
4. Save the ten recovery codes somewhere other than your phone. They are shown once.

Each recovery code signs you in once without the app. If you run low, make new ones, which ends the
old ones. Without the app and the codes, the owner of the server can turn two-step sign-in off for
you in Settings under People.

A code works for half a minute before and after its time, and only once. If codes are refused, check
that the clocks of the server and your phone are right.

Someone who has your password cannot keep guessing codes: after five wrong ones the next has to
wait, for the whole account. You can still use a recovery code then, and you get an alert.

The server has to keep the secret that makes the codes, so whoever can read its data folder or a
backup can make them too. Keep both as safe as the server itself.

API tokens, webhooks, and calendar links do not ask for a code.

## If You Forget Your Password

There are three ways back in. Each gives a link that sets a new password once and signs out every
device. A link does not get around [two-step sign-in](#two-step-sign-in): that is still asked for.

**By email.** Select **Forgot Your Password?** where you sign in. If you gave a recovery email in
Settings under Security, a link goes there that works for an hour. The address is proven with a code
when you set it, and is apart from the one for notifications. Whoever reads that mailbox can set your
password, so protect it well. The page says the same whether or not a link was sent, so it does not
tell who has an account. An account is sent a link every 15 minutes at most, and five in a day.

The server has to be able to send [email](email.md), and to know its own address for the link:

```sh
WAYMARK_PUBLIC_URL=https://waymark.example:8443
```

**From the owner.** The owner of the server selects **Create Password Link** next to your name in
Settings under People, and sends you the link. It works for a day, and you are told that it was made.

**On the server itself.** This is for an owner who is locked out. Run the command where Waymark runs,
with the same data folder, and open the link that it prints within an hour. Without
`WAYMARK_PUBLIC_URL`, it prints the end of the link, to add to the address where you open Waymark:

```sh
docker exec waymark node dist/reset-password.js "Your Name"
```

Add `--turn-off-two-step` if your authenticator app and recovery codes are gone, too. Two-step sign-in
is then turned off when the link is used.

A changed password or recovery email ends every link made before, and so does a link from the owner or
the server itself. A link by email ends those that were emailed before it.

## Someone Who Has Not Joined Yet

The owner can add someone before they come, to share projects with them and give them tasks. No
password opens that account until its person has chosen one, with the invite link that **Create Invite Link**
next to their name gives. The link works once, for a week, and a new one ends the one before. Whoever opens it
gets the account, so send it to that person alone.

## Sessions

Sessions lists everywhere you are signed in: the device, when it was signed in and last used, its first
and latest address, and when it ends. Sign out one, all but the one in your hand, or all. Its notifications stop at once, and it drops the tasks it kept
the next time it reaches the server. Changes it had not sent yet stay on it until you sign in there
again.

A session ends by itself after 30 days. A device that got notifications is told once that it has to
sign in again to keep getting them.

## Asking Again

Some steps give access that outlasts the session: making an API token or giving one a new secret, a webhook, a calendar link,
an invite, or a password link, changing the recovery email, and removing a person. They ask for your password again unless you gave it in the last
15 minutes, so a device left unlocked is not enough.

## API Keys for Semantic Search and Speaking

An API key given in Settings, under Integrations, is stored encrypted, and is never sent back to a browser.
What opens it is in the file `secrets.key` in the data directory. Waymark's own backups leave that file out.
Giving a key, and changing what it is used for, asks for your password again.

- **Speak Tasks** sends the recording and the names of your projects and labels to the provider. Waymark
  keeps no recording on the server. One you have not sent stays in the open page until you send it,
  discard it, or close the page.
- **Semantic Search** sends the text of your open tasks, including those others share with you, and what
  you search for. Tasks in archived projects are left out. Once you turn it off, nothing more is sent.

Only the owner of the server can use a provider at another address.

## Recent Activity and Alerts

Recent Activity lists sign-ins, runs of wrong passwords, password changes, and new tokens and links:
the newest 1,000 of each kind, however old. Sessions, above it, lists everywhere you are signed in.

You are told at once, on devices with notifications and by [email](email.md) if you set an address,
about:

- A sign-in from a new device or address
- Repeated wrong passwords, once an hour at most
- A changed password
- A wrong code after the right password
- A sign-in with a recovery code
- Two-step sign-in turned on or off
- A password link made by the owner, and a password set with a link
- A changed or removed recovery email
- A new API token

## What Goes On After a Password Change

If someone else had your account, also look at what they can have made:

1. In Settings under Integrations, revoke or rotate API tokens and remove webhooks you do not know.
2. Open a view as a calendar and, under Calendar Feed, turn the feed off or replace its link.
3. In Settings under Notifications, check the email address, and under Security, the recovery email.

A new API token stops working after 90 days unless you choose another time when you make it. Tokens
from before version 1.7 go on until you revoke them. Rotate gives a token a new secret for as long again, and
the old secret stops working at once.
