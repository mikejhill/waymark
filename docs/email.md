# Email to Tasks

Waymark can read a mailbox and turn what arrives at certain addresses into tasks. Each person
makes their own addresses, one for each project if they like.

## Give Waymark a Mailbox

The server's owner does this once. Waymark needs a mailbox it can reach over IMAP, and a way
for many addresses to end up in it. Either of these works:

- **Plus addresses.** Many providers deliver `tasks+anything@example.com` to
  `tasks@example.com`.
- **A domain that keeps everything.** A catch-all for `tasks.example.com` delivers any
  address there to one mailbox.

Set both of these and restart Waymark:

```ini
WAYMARK_IMAP_URL=imaps://tasks%40example.com:password@mail.example.com
WAYMARK_MAIL_IN=tasks+*@example.com
```

- In `WAYMARK_IMAP_URL`, percent-encode the user name and password: `@` is `%40`. Use an app
  password if the provider offers them. To read a folder other than the inbox, add it at the
  end: `…@mail.example.com/Tasks`.
- In `WAYMARK_MAIL_IN`, the star is where each address has its secret. For a catch-all, use
  `*@tasks.example.com`.
- With `imap://` instead of `imaps://`, the connection must still become encrypted (STARTTLS)
  before Waymark signs in. For a server that cannot do that, such as one on the same machine,
  set `WAYMARK_PLAIN_IMAP=true`.

Waymark looks for new email every minute. It only reads: nothing is marked, moved, or deleted,
and messages for other addresses are left alone, though it looks at who each new message is
for. Email from before the first check is ignored. If the mailbox cannot be read, the server
log says why.

## Make an Address

In Settings, open Integrations, choose a project under Email to Tasks, and choose Create Address. Save the
address as a contact.

Anyone who knows the address can add tasks with it, so treat it like a password. If it gets
out, remove it and make a new one.

## What a Message Becomes

| In the message | In the task                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| Subject        | The task line, so `Pay rent friday p1 @home` sets the date, priority, and label. `Re:` and `Fwd:` are left out. |
| Text           | The description, up to 16,000 characters. HTML is turned into text.                                             |
| Files          | A comment with up to 10 files of 25 MB each. Pictures inside the text are left out.                             |

The task always goes to the project of the address, whatever the subject says. What does not come
along, such as an eleventh file, is named in the description. Of an email over 35 MB only the
subject comes over, and the description says that the rest is in the mailbox.

Without a subject, the first line of the text is used. A message to two of your addresses
makes two tasks. If the project of an address is gone, its tasks go to the Inbox.
