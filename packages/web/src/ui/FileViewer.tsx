/** @file An attached file over the page: a picture, a text, or a PDF to look at, and anything else to download. */

import type { Attachment } from "@waymark/core";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { Attachments } from "../workspace/index.ts";
import { Icon } from "./Icons.tsx";
import { Overlay } from "./Overlays.tsx";
import { ViewerCover } from "./viewer-cover.ts";

/** Viewer settings. */
interface FileViewerProps {
  readonly files: readonly Attachment[];
  /** The place of the one that is shown. */
  readonly at: number;
  readonly onGo: (at: number) => void;
  readonly onClose: () => void;
}

/** What a file holds, once it is here. */
type Content =
  | { readonly kind: "waiting" | "failed" }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "pdf"; readonly url: string };

/** What can be looked at in the page. */
class Viewable {
  /** Texts longer than this are for a program of their own. */
  static readonly #mostBytes = 1_000_000;

  /** How a file is shown; null for one that is only downloaded. */
  static kindOf({ type, name, size }: Attachment): "text" | "pdf" | null {
    if (type === "application/pdf") {
      return navigator.pdfViewerEnabled ? "pdf" : null;
    }
    const isText =
      type.startsWith("text/") ||
      type === "application/json" ||
      /\.(?:txt|md|csv|log|json|ya?ml)$/i.test(name);
    return isText && size <= Viewable.#mostBytes ? "text" : null;
  }

  /** Get a file from the server; it only comes as a download, so it is put together here. */
  static async load(
    file: Attachment,
    kind: "text" | "pdf",
    signal: AbortSignal,
  ): Promise<Content> {
    const response = await fetch(Attachments.fileUrl(file), { signal });
    if (!response.ok) {
      return { kind: "failed" };
    }
    if (kind === "text") {
      return { kind, text: await response.text() };
    }
    // Always said to be a PDF, whatever is in it, so that it can never run as a page.
    const blob = new Blob([await response.arrayBuffer()], {
      type: "application/pdf",
    });
    return { kind, url: URL.createObjectURL(blob) };
  }
}

/** A picture, as large as the screen lets it be; pressed, it is as large as it is. */
function Picture(props: { readonly file: Attachment }): ReactElement {
  const { file } = props;
  const [isFull, setIsFull] = useState(false);
  return (
    <button
      type="button"
      className={`viewer-picture${isFull ? " full" : ""}`}
      aria-label={isFull ? "Fit to Screen" : "Show Actual Size"}
      title={isFull ? "Fit to screen" : "Show actual size"}
      onClick={() => {
        setIsFull(!isFull);
      }}
    >
      <img src={Attachments.fileUrl(file)} alt={file.name} />
    </button>
  );
}

/** A text or a PDF, or why there is nothing to look at. */
function Loaded(props: { readonly file: Attachment }): ReactElement {
  const { file } = props;
  const kind = Viewable.kindOf(file);
  const [content, setContent] = useState<Content>({ kind: "waiting" });
  useEffect(() => {
    if (kind === null) {
      return undefined;
    }
    const gone = new AbortController();
    let url: string | null = null;
    Viewable.load(file, kind, gone.signal).then(
      (loaded) => {
        url = loaded.kind === "pdf" ? loaded.url : null;
        if (gone.signal.aborted && url !== null) {
          URL.revokeObjectURL(url);
        } else {
          setContent(loaded);
        }
      },
      () => {
        setContent({ kind: "failed" });
      },
    );
    return () => {
      gone.abort();
      if (url !== null) {
        URL.revokeObjectURL(url);
      }
    };
  }, [file, kind]);
  if (content.kind === "text") {
    return <pre className="viewer-text">{content.text}</pre>;
  }
  if (content.kind === "pdf") {
    return (
      <iframe className="viewer-pdf" src={content.url} title={file.name} />
    );
  }
  return (
    <p className="viewer-note" role="status">
      {kind === null
        ? "This kind of file cannot be shown here. Download it to open it."
        : content.kind === "waiting"
          ? "Loading…"
          : "This file could not be loaded. Check the connection and try again."}
    </p>
  );
}

/** The viewer, over whatever is on the page. Left and right go to the other files, and Escape closes it. */
export function FileViewer(props: FileViewerProps): ReactElement | null {
  const { files, at, onGo, onClose } = props;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stop = ViewerCover.start();
    root.current?.focus();
    return stop;
  }, []);
  const file = files[at];
  if (file === undefined) {
    return null;
  }
  const go = (step: 1 | -1): void => {
    if (files[at + step] !== undefined) {
      onGo(at + step);
      // The button for it can be gone at the last one.
      root.current?.focus();
    }
  };
  return createPortal(
    <Overlay onClose={onClose}>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys work wherever in it the focus is */}
      <div
        className="viewer"
        role="dialog"
        aria-modal="true"
        aria-label={file.name}
        tabIndex={-1}
        ref={root}
        onKeyDown={(event) => {
          // None of them are for the page behind it.
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          } else if (event.key === "ArrowLeft") {
            go(-1);
          } else if (event.key === "ArrowRight") {
            go(1);
          }
        }}
      >
        <div className="viewer-head">
          <strong className="attachment-name">{file.name}</strong>
          <span className="count">{Attachments.sizeText(file.size)}</span>
          <span className="viewer-tools">
            {files.length === 1 ? null : (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Previous File"
                  title="Previous. Key: ←"
                  disabled={at === 0}
                  onClick={() => {
                    go(-1);
                  }}
                >
                  <Icon name="left" />
                </button>
                <span className="count">
                  {String(at + 1)}/{String(files.length)}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Next File"
                  title="Next. Key: →"
                  disabled={at === files.length - 1}
                  onClick={() => {
                    go(1);
                  }}
                >
                  <Icon name="right" />
                </button>
              </>
            )}
            <a
              className="button small"
              href={Attachments.fileUrl(file)}
              download={file.name}
              target="_blank"
              rel="noopener"
            >
              Download
            </a>
            <button
              type="button"
              className="icon-button"
              aria-label="Close"
              title="Close. Key: Esc"
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </span>
        </div>
        <div className="viewer-body" key={file.id}>
          {Attachments.isPicture(file) ? (
            <Picture file={file} />
          ) : (
            <Loaded file={file} />
          )}
        </div>
      </div>
    </Overlay>,
    document.body,
  );
}
