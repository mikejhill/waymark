<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg">
  <img alt="Waymark" src="docs/brand/wordmark-light.svg" height="72">
</picture>

[![CI](https://github.com/mikejhill/waymark/actions/workflows/ci.yml/badge.svg)](https://github.com/mikejhill/waymark/actions/workflows/ci.yml)
[![Release](https://github.com/mikejhill/waymark/actions/workflows/release.yml/badge.svg)](https://github.com/mikejhill/waymark/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-14773C.svg)](LICENSE)

A self-hosted task manager: capture anything in one line, find it with one query,
and keep it all on your own server.

> Waymark is in early development: capture, projects, sections, labels, views, and sync
> work today. See the [roadmap](docs/roadmap.md) for what comes next.

## What It Does

- **One-line capture.** Type `Pay rent every 1st at 9am p1 #Home @bills` and get a
  recurring, prioritized, labeled task in the right project.
- **Help while you type.** `#` and `@` offer your projects and labels, and the signs you can
  use are listed under the line.
- **Speak your tasks.** With your own API key, say several at once, check them, and add them. The
  search can find tasks by what they mean, too.
- **Every view is a query.** Today, Upcoming, labels, and your own filters all run on one
  documented query language you can read and edit.
- **Instant and offline.** Changes apply locally first and sync in the background.
- **Your data.** One container, one data directory, open export format, no telemetry.

## Quick Start

Run the container with a volume for your data:

```powershell
docker run -d --name waymark -p 8443:8443 -v waymark-data:/data ghcr.io/mikejhill/waymark:latest
```

Open <https://localhost:8443> and create the owner account. Waymark makes its own certificate,
so the browser warns at first. [HTTPS](docs/https.md) tells how to trust it, use your own, or run
Waymark behind a reverse proxy. Every setting is listed in [`.env.example`](.env.example).

Waymark can also run inside [Home Assistant](docs/home-assistant.md), and use its sign-in.

On Android, the [Waymark app](android/README.md) has Waymark in full screen, reminders as the phone's own
notifications, and ways to add a task from anywhere.

Reminders show in the app, and each device can also get them while Waymark is closed: open
Notifications, then Reminder Settings. Browsers allow that only with
a certificate the device trusts. Such a reminder goes through the browser maker's push service, encrypted so
only the device can read it. Nothing is sent unless you turn it on.

Reminders and an optional daily plan can also come by email, through a mail server you
choose with `WAYMARK_SMTP_URL` and `WAYMARK_MAIL_FROM`. The connection to it must be encrypted,
unless `WAYMARK_PLAIN_SMTP=true` is set.

Email can become tasks, too, once Waymark has a mailbox to read. See
[email to tasks](docs/email.md).

Another calendar app can show your dated tasks: choose a Calendar layout under Display, open
Calendar Feed, and make a link. The app must be able to reach your server. Repeating tasks
appear 90 days ahead.

The data directory holds `waymark.db` and a `files` folder with comment attachments.
Waymark copies both to its `backups` folder every day and keeps a week of them; set
`WAYMARK_BACKUP_DIR` to a folder on another disk to survive losing this one. See
[backups and exports](docs/data.md) for how to restore.

Scripts and other apps can use your account through the [API](docs/api.md), with a token you
make in Settings under Integrations, and be told what happens by [webhooks](docs/webhooks.md).

To run from source instead, see [contributing](CONTRIBUTING.md).

### Try These Lines

| Type                                        | You get                                     |
| ------------------------------------------- | ------------------------------------------- |
| `Call mom tomorrow 6pm`                     | Due tomorrow at 6 PM                        |
| `Pay rent every 1st at 9am p1 #Home @bills` | Monthly, priority 1, in Home, labeled bills |
| `Write report friday for 2h {jan 15}`       | Due Friday, 2 hours, deadline January 15    |
| `Water plants every other day`              | Repeats every two days                      |
| `Call mom tomorrow 6pm !1h`                 | Reminds you an hour before                  |
| `Pack bags friday !thu 8pm`                 | Reminds you Thursday at 8 PM                |

Press `?` in the app for every keyboard shortcut, and `/` to search or run a query
such as `today & @home | overdue`.

## Documentation

- [Product philosophy](docs/design/philosophy.md)
- [Roadmap](docs/roadmap.md)
- [UX contract](docs/design/ux-contract.md)
- [Testing](docs/testing.md)
- [Moving to Waymark](docs/moving.md)
- [Waymark in Home Assistant](docs/home-assistant.md)
- [Android app](android/README.md)
- [API](docs/api.md)
- [Webhooks](docs/webhooks.md)
- [Email to tasks](docs/email.md)
- [Account security](docs/security.md)
- [Backups and exports](docs/data.md)
- [Releasing](docs/releasing.md)
- [Contributing](CONTRIBUTING.md)
- [Brand](docs/brand/README.md)
- [Decisions](docs/decisions/)

## License

[MIT](LICENSE)
