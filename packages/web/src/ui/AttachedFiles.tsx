/** @file Attached files as they are listed: a small picture or a name, which opens them over the page. */

import type { Attachment } from "@waymark/core";
import { useState, type ReactElement } from "react";

import { Attachments } from "../workspace/index.ts";
import { FileViewer } from "./FileViewer.tsx";
import { Icon } from "./Icons.tsx";

/** The files, each of which opens in the viewer. */
export function AttachedFiles(props: {
  readonly files: readonly Attachment[];
  /** What the list is called, where it does not stand in a comment. */
  readonly label?: string;
  /** Takes one out again, before they are sent. */
  readonly onRemove?: (file: Attachment) => void;
}): ReactElement | null {
  const { files, label, onRemove } = props;
  const [openId, setOpenId] = useState<string | null>(null);
  const at = files.findIndex(({ id }) => id === openId);
  return files.length === 0 ? null : (
    <>
      <ul className="attachments" aria-label={label}>
        {files.map((file) => (
          <li className="attachment" key={file.id}>
            <button
              type="button"
              className="attachment-open"
              title={`Open ${file.name}`}
              onClick={() => {
                setOpenId(file.id);
              }}
            >
              {Attachments.isPicture(file) ? (
                <img
                  src={Attachments.fileUrl(file)}
                  alt={file.name}
                  loading="lazy"
                />
              ) : null}
              <span className="attachment-name">{file.name}</span>
              <span className="count">{Attachments.sizeText(file.size)}</span>
            </button>
            {onRemove === undefined ? null : (
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${file.name}`}
                title="Remove"
                onClick={() => {
                  onRemove(file);
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {at === -1 ? null : (
        <FileViewer
          files={files}
          at={at}
          onGo={(index) => {
            setOpenId(files[index]?.id ?? null);
          }}
          onClose={() => {
            setOpenId(null);
          }}
        />
      )}
    </>
  );
}
