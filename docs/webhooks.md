# Webhooks

A webhook tells another program what happens in Waymark, as it happens, by posting a JSON
message to an address you give. To act in the other direction, use the [API](api.md).

## Make a Webhook

1. In Settings, open Integrations. Under Webhooks, enter the program's address and choose what to send.
2. Copy the signing secret, if the program will check signatures. It is shown once.
3. Choose Send Test to see that messages arrive.

The program must answer with a status from 200 to 299 within 10 seconds. Redirects are not
followed.

Only the server's owner can use an address on the server's own network, such as
`http://192.168.1.20:8123/api/webhook/tasks`. Everyone else needs one on the public internet.

## Messages

```json
{
  "type": "task.completed",
  "timestamp": "2027-03-01T09:00:00.000Z",
  "data": {
    "actor": { "id": "5d0c…", "name": "Mika" },
    "detail": "",
    "task": {
      "id": "9f1e…",
      "title": "Pay rent",
      "completedAt": "2027-03-01T09:00:00.000Z"
    }
  }
}
```

`data` holds the `task`, `comment`, `project`, or `section` with the same fields the API
sends, as it is after the change. `detail` says what changed, for people to read. In a shared
project you are told what others do, too.

| Choice                      | Types                                                            |
| --------------------------- | ---------------------------------------------------------------- |
| Tasks Added                 | `task.added`                                                     |
| Tasks Changed               | `task.changed`, which covers moves                               |
| Tasks Completed or Reopened | `task.completed`, `task.reopened`                                |
| Tasks Deleted or Restored   | `task.deleted`, `task.restored`                                  |
| Comments                    | `comment` with `.added`, `.changed`, `.deleted`, and `.restored` |
| Projects and Sections       | `project` and `section` with the same four                       |
| Reminders                   | `reminder.due`, with the `task` and the time as `at`             |

Deleting a project or a parent task sends one message, not one for everything in it. A test
message has the type `test`. Ignore types and fields you do not know.

## Check the Signature

Messages are signed as the [Standard Webhooks](https://www.standardwebhooks.com/) specification
describes, and its libraries can check them:

- `webhook-id` is the same each time one message is tried, so use it to skip repeats.
- `webhook-timestamp` is when the message was sent, in seconds since 1970. Turn down old ones.
- `webhook-signature` is `v1,` and the base64 HMAC-SHA256 of `id.timestamp.body`. The key is
  the part of the secret after `whsec_`, decoded from base64.

## When the Program Does Not Answer

Messages arrive in order. If one cannot be delivered, the rest wait, and it is tried again
after 10 seconds, then 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours, 12 hours, and 24
hours. Then the webhook is turned off and what was waiting is dropped. Integrations shows
the reason and has a button to turn it on again. At most 1,000 messages wait for one webhook;
after that, new ones are left out.
