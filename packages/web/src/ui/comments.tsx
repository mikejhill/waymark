/** @file Comments on a task or project: read them, write one with files attached, and edit or remove your own. */

import {
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import type { Attachment, Comment } from "@waymark/core";
import { membersOf, projectOf, type WorkspaceState } from "@waymark/sync";

import {
  addComment,
  commentsOn,
  editComment,
  fileUrl,
  isPicture,
  removeComment,
  sizeText,
  type CommentOwner,
} from "../workspace/index.js";
import { useController } from "./controller.js";

/** Comment list settings. */
export interface CommentsProps {
  readonly owner: CommentOwner;
  readonly state: WorkspaceState;
  /** False for an item in the trash: comments show, but cannot change. */
  readonly editable: boolean;
}

const WHEN = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** True for Ctrl or Cmd with Enter, which saves. */
function isSave(event: KeyboardEvent): boolean {
  return event.key === "Enter" && (event.ctrlKey || event.metaKey);
}

/** One attached file: a picture to open, or a file to download. */
function AttachmentLink(props: {
  readonly file: Attachment;
  readonly onRemove?: (() => void) | undefined;
}): ReactElement {
  const { file } = props;
  return (
    <li className="attachment">
      <a href={fileUrl(file)} target="_blank" rel="noopener">
        {isPicture(file) ? (
          <img src={fileUrl(file)} alt={file.name} loading="lazy" />
        ) : null}
        <span className="attachment-name">{file.name}</span>
        <span className="count">{sizeText(file.size)}</span>
      </a>
      {props.onRemove === undefined ? null : (
        <button
          type="button"
          className="quiet small"
          aria-label={`Remove ${file.name}`}
          onClick={props.onRemove}
        >
          Remove
        </button>
      )}
    </li>
  );
}

/** A comment's text, or the box that edits it. */
function CommentBody(props: {
  readonly comment: Comment;
  readonly editing: boolean;
  readonly onDone: () => void;
}): ReactElement | null {
  const controller = useController();
  const { comment } = props;
  const [text, setText] = useState(comment.body);
  if (!props.editing) {
    return comment.body === "" ? null : (
      <p className="comment-text">{comment.body}</p>
    );
  }
  const save = (): void => {
    controller.run(
      editComment(controller.context(), comment, text),
      "Edited comment",
    );
    props.onDone();
  };
  return (
    <div className="comment-edit">
      <textarea
        aria-label="Edit Comment"
        value={text}
        rows={3}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- the user just asked to edit this comment
        autoFocus
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (isSave(event)) {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            event.stopPropagation();
            props.onDone();
          }
        }}
      />
      <div className="comment-actions">
        <button type="button" className="primary small" onClick={save}>
          Save
        </button>
        <button type="button" className="quiet small" onClick={props.onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Who wrote a comment, when it was someone else. */
function authorName(
  state: WorkspaceState,
  comment: Comment,
  userId: string,
): string | null {
  if (comment.authorId === undefined || comment.authorId === userId) {
    return null;
  }
  const projectId = projectOf(state, "comment", comment.id) ?? "";
  const author = membersOf(state, projectId).find(
    (member) => member.userId === comment.authorId,
  );
  return author?.name ?? "Former member";
}

/** One comment with its files and actions. */
function CommentItem(props: {
  readonly comment: Comment;
  /** Who wrote it, or null for the reader. */
  readonly author: string | null;
  readonly editable: boolean;
}): ReactElement {
  const controller = useController();
  const { comment } = props;
  const [editing, setEditing] = useState(false);
  return (
    <li className="comment">
      <div className="comment-head">
        {props.author === null ? null : <strong>{props.author}</strong>}
        <time dateTime={comment.createdAt}>
          {WHEN.format(new Date(comment.createdAt))}
        </time>
        {comment.updatedAt === comment.createdAt ? null : (
          <span className="count">Edited</span>
        )}
        {props.editable && !editing ? (
          <span className="comment-actions">
            {props.author === null ? (
              <button
                type="button"
                className="quiet small"
                onClick={() => {
                  setEditing(true);
                }}
              >
                Edit
              </button>
            ) : null}
            <button
              type="button"
              className="quiet small danger"
              onClick={() => {
                controller.run(
                  removeComment(controller.context(), comment),
                  "Deleted comment",
                );
              }}
            >
              Delete
            </button>
          </span>
        ) : null}
      </div>
      <CommentBody
        key={`${String(editing)}:${comment.body}`}
        comment={comment}
        editing={editing}
        onDone={() => {
          setEditing(false);
        }}
      />
      {comment.attachments.length === 0 ? null : (
        <ul className="attachments">
          {comment.attachments.map((file) => (
            <AttachmentLink key={file.id} file={file} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Files from a paste, if it carried any. */
function pastedFiles(event: ClipboardEvent): File[] {
  return Array.from(event.clipboardData.files);
}

/** The box that writes a new comment and attaches files. */
function Composer(props: { readonly owner: CommentOwner }): ReactElement {
  const controller = useController();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<readonly Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const attach = (chosen: readonly File[]): void => {
    setUploading((count) => count + chosen.length);
    for (const file of chosen) {
      controller
        .upload(file)
        .then(
          (attachment) => {
            setFiles((current) => [...current, attachment]);
          },
          (error: unknown) => {
            controller.notify(
              `Couldn't attach ${file.name}: ${error instanceof Error ? error.message : "upload failed"}`,
            );
          },
        )
        .finally(() => {
          setUploading((count) => count - 1);
        });
    }
  };
  const submit = (): void => {
    if (uploading > 0) {
      return;
    }
    const sent = controller.run(
      addComment(controller.context(), props.owner, text, files),
      "Added comment",
      { silent: true },
    );
    if (sent) {
      setText("");
      setFiles([]);
    }
  };
  const empty = text.trim() === "" && files.length === 0;
  return (
    <div className="composer">
      <textarea
        aria-label="Add Comment"
        placeholder="Write a comment; paste or attach files"
        value={text}
        rows={2}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onPaste={(event) => {
          const pasted = pastedFiles(event);
          if (pasted.length > 0) {
            event.preventDefault();
            attach(pasted);
          }
        }}
        onKeyDown={(event) => {
          if (isSave(event)) {
            event.preventDefault();
            submit();
          }
        }}
      />
      {files.length === 0 ? null : (
        <ul className="attachments" aria-label="Files to Attach">
          {files.map((file) => (
            <AttachmentLink
              key={file.id}
              file={file}
              onRemove={() => {
                setFiles((current) => current.filter((f) => f.id !== file.id));
              }}
            />
          ))}
        </ul>
      )}
      <div className="comment-actions">
        <label className="button quiet small">
          Attach Files
          <input
            type="file"
            multiple
            className="visually-hidden"
            onChange={(event) => {
              attach(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
        </label>
        {uploading > 0 ? (
          <span className="count" role="status">
            Uploading…
          </span>
        ) : null}
        <button
          type="button"
          className="primary small"
          disabled={empty || uploading > 0}
          onClick={submit}
        >
          Comment
        </button>
      </div>
    </div>
  );
}

/** The comments on a task or project, and a box to add one. */
export function Comments(props: CommentsProps): ReactElement {
  const { user } = useController();
  const comments = commentsOn(props.state, props.owner);
  return (
    <section className="comments" aria-label="Comments">
      <h2 className="group-heading">
        <span>Comments</span>
        <span className="count">{String(comments.length)}</span>
      </h2>
      {comments.length === 0 ? (
        <p className="hint">No comments yet.</p>
      ) : (
        <ol className="comment-list">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              author={authorName(props.state, comment, user.id)}
              editable={props.editable}
            />
          ))}
        </ol>
      )}
      {props.editable ? <Composer owner={props.owner} /> : null}
    </section>
  );
}
