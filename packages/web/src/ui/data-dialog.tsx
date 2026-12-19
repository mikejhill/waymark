/** @file The Your Data dialog: take everything out, add an export, and see the server's backups. */

import { useCallback, useEffect, useState, type ReactElement } from "react";

import type { BackupReport, ImportSummary } from "../sync/index.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { Backdrop } from "./overlays.js";
import { useSyncStatus } from "./workspace-store.js";

/** What the app can do with everything at once. */
export interface DataActions {
  /** Add everything in an export; synced before its promise resolves. */
  readonly import: (file: File) => Promise<ImportSummary>;
  /** The server's backups. */
  readonly backups: () => Promise<BackupReport>;
  /** Make a backup now. */
  readonly makeBackup: () => Promise<BackupReport>;
}

/** Dialog settings. */
export interface DataDialogProps {
  readonly userId: string;
  /** True for the server's owner, who also sees backups. */
  readonly owner: boolean;
  readonly data: DataActions;
  readonly onClose: () => void;
}

/** A count with its noun. */
function counted(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/** What an import added, in words. */
export function summaryText(added: ImportSummary): string {
  const parts = [
    counted(added.tasks, "task"),
    counted(added.projects, "project"),
    ...(added.comments === 0 ? [] : [counted(added.comments, "comment")]),
    ...(added.files === 0 ? [] : [counted(added.files, "file")]),
  ];
  const last = parts.pop() ?? "";
  const unread =
    added.skipped === 0
      ? ""
      : `. ${counted(added.skipped, "line")} could not be read`;
  return `Added ${parts.join(", ")}${parts.length > 1 ? "," : ""} and ${last}${unread}`;
}

/** A size in the largest unit that keeps it above 1. */
export function sizeText(bytes: number): string {
  const kilobytes = bytes / 1024;
  return kilobytes < 1024
    ? `${String(Math.max(1, Math.round(kilobytes)))} KB`
    : `${(kilobytes / 1024).toFixed(1)} MB`;
}

/** Take everything out, or add an export. */
function Transfer(props: {
  readonly userId: string;
  readonly data: DataActions;
  readonly onError: (message: string | null) => void;
}): ReactElement {
  const { notify } = useController();
  const { userId, data, onError } = props;
  const waiting = useSyncStatus().queued;
  const [busy, setBusy] = useState(false);
  const add = (file: File): void => {
    setBusy(true);
    onError(null);
    data
      .import(file)
      .then(
        (added) => {
          notify(summaryText(added));
        },
        (problem: unknown) => {
          onError(problem instanceof Error ? problem.message : "Try again.");
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <>
      <h3>Export</h3>
      <p className="hint">
        One ZIP file with everything you can see, trash and history included, in
        an open format, and the files attached to comments.
      </p>
      {waiting === 0 ? null : (
        <p className="hint">
          {counted(waiting, "change")} on this device not synced yet, so not in
          the export.
        </p>
      )}
      <a
        className="button"
        href={`/api/export?account=${encodeURIComponent(userId)}`}
        download="waymark-export.zip"
      >
        Export Everything
      </a>
      <h3>Import</h3>
      <p className="hint">
        Adds what a file holds next to what you have, and changes nothing that
        is here. It can be a Waymark export or come from another task manager: a
        CSV file or a ZIP of them, an iCalendar file with to-dos, a Trello board
        as JSON, or Google Tasks from Google Takeout.
      </p>
      <label className="field">
        <span>File to Import</span>
        <input
          type="file"
          accept=".zip,.csv,.tsv,.json,.ics"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file !== undefined) {
              add(file);
            }
          }}
        />
      </label>
      {busy ? (
        <p className="hint" role="status">
          Importing…
        </p>
      ) : null}
    </>
  );
}

/** The server's backups, and a button to make one. */
function Backups(props: {
  readonly data: DataActions;
  readonly onError: (message: string | null) => void;
}): ReactElement | null {
  const { data, onError } = props;
  const [report, setReport] = useState<BackupReport | null>(null);
  const [busy, setBusy] = useState(false);
  const show = useCallback(
    (load: () => Promise<BackupReport>) =>
      load().then(setReport, (problem: unknown) => {
        onError(problem instanceof Error ? problem.message : "Try again.");
      }),
    [onError],
  );
  useEffect(() => {
    void show(data.backups);
  }, [show, data]);
  if (report === null) {
    return null;
  }
  return (
    <>
      <h3>Server Backups</h3>
      {report.keep === 0 ? (
        <p className="hint">
          Backups are off. Set WAYMARK_BACKUP_KEEP on the server to turn them
          on.
        </p>
      ) : (
        <>
          <p className="hint">
            A copy of everyone&apos;s data is made each day, and the last{" "}
            {report.keep} are kept in <code>{report.dir}</code>.
          </p>
          {report.backups.length === 0 ? (
            <p>No backups yet.</p>
          ) : (
            <ul aria-label="Backups">
              {report.backups.map(({ name, at, size }) => (
                <li key={name}>
                  <time dateTime={at}>
                    {new Date(at).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                  <span className="hint">{sizeText(size)}</span>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onError(null);
              setBusy(true);
              void show(data.makeBackup).finally(() => {
                setBusy(false);
              });
            }}
          >
            Back Up Now
          </button>
        </>
      )}
    </>
  );
}

/** The dialog. */
export function DataDialog(props: DataDialogProps): ReactElement {
  const { onClose } = props;
  const [error, setError] = useState<string | null>(null);
  const close = useFocusOnMount<HTMLButtonElement>();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog people data"
        role="dialog"
        aria-modal="true"
        aria-label="Your Data"
      >
        <h2>Your Data</h2>
        <Transfer userId={props.userId} data={props.data} onError={setError} />
        {props.owner ? <Backups data={props.data} onError={setError} /> : null}
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button ref={close} type="button" className="plain" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
