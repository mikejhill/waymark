# Backups and Exports

Waymark keeps everything in one data directory. A **backup** is a copy of the whole server.
An **export** is everything one person has, in an open format.

## Backups

Every day the server writes a copy to `backups` in the data directory, and keeps the last 7.

| Setting               | Meaning                                                                    |
| --------------------- | -------------------------------------------------------------------------- |
| `WAYMARK_BACKUP_DIR`  | Where backups go. Use a folder on another disk to survive losing this one. |
| `WAYMARK_BACKUP_KEEP` | How many to keep, from 0 to 365. `0` turns backups off.                    |

The folder holds one database per backup, such as `waymark-2027-03-01T09-00-00Z.db` (the
time is UTC), and a `files` folder with every attached file those databases name. The owner
can see the list, and make a backup at once, in Settings under Your Data. If the last backup
failed, or an attached file is gone from the server and so could not be copied, it says so
there, and the server log has the details. Other files you keep in the folder are left alone.

### Restore a Backup

1. Stop Waymark.
2. Move `waymark.db`, `waymark.db-wal`, and `waymark.db-shm` out of the data directory. The
   last two may not exist.
3. Copy the backup you want into the data directory, and name it `waymark.db`.
4. Copy everything in the backup's `files` folder into the `files` folder of the data directory.
5. Start Waymark. Devices catch up with the restored server by themselves.

A backup holds password hashes and everyone's tasks, so keep it as private as the server.
It does not hold `secrets.key`, which opens the API keys in it. If you restore on another computer without that
file, everyone gives their API key again.

## Exports

Open Settings, choose Your Data, then Export Everything. The result is a ZIP file:

| Entry               | Contents                                                  |
| ------------------- | --------------------------------------------------------- |
| `waymark.json`      | Everything but the attached files, as UTF-8 JSON          |
| `files/<id>/<name>` | Each file a comment points at, by the id the comment uses |

### The Document

| Field         | Contents                                                                           |
| ------------- | ---------------------------------------------------------------------------------- |
| `format`      | Always `waymark`                                                                   |
| `version`     | The version of this format, now `1`                                                |
| `exportedAt`  | When it was made, as an ISO 8601 time in UTC                                       |
| `user`        | The `id` and `name` of the person it belongs to                                    |
| `entities`    | Lists by kind, described below                                                     |
| `completions` | How many tasks were completed, by `day` and `projectId`                            |
| `history`     | The audit trail: what happened, newest first. For reading; importing leaves it out |

`entities` has a list for each of `team`, `folder`, `project`, `member`, `section`, `label`,
`view`, `template`, `task`, `display`, `setting`, `comment`, and `notification`. The fields
of each are defined in [`schemas.ts`](../packages/sync/src/schemas.ts). These hold for all:

- `id` is unique within its kind, and fields such as `projectId` and `parentId` point at one.
- `createdAt`, `updatedAt`, and `deletedAt` are ISO 8601 times in UTC. `deletedAt` is `null`
  unless the item is in the trash.
- `order` sorts siblings when compared as plain text, character by character.
- Dates such as a task's `due.date` are calendar days, `2027-03-01`, with no time zone.

### Import an Export

Open Settings, choose Your Data, then pick the file under Import. Importing adds to what is there and never
changes it, so importing a file twice makes two copies.

- Labels with the same name become one, and settings you already chose stay.
- The Inbox's tasks go to your Inbox.
- Trash, the audit trail, notifications, and who shares what stay behind. You own what you import.
- Comments by other people start with their name.
- A task whose project is not in the file goes to your Inbox. Sections, folders, and comments
  that belong to nothing in the file are left out, and Settings says how many.

To bring lists from another app, see [moving to Waymark](moving.md).

An export can be up to 512 MB. An export from a newer version of Waymark is turned down.
