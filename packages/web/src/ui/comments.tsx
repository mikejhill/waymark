/** @file Comments on a task or project: read them, write one with files attached, and edit or remove your own. */

import {
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { mentionsIn, type Attachment, type Comment } from "@waymark/core";
import {
  membersOf,
  projectOf,
  roleOf,
  type WorkspaceState,
} from "@waymark/sync";

import {
  addComment,
  commentsOn,
  editComment,
  fileUrl,
  isPicture,
  mayComment,
  removeComment,
  sizeText,
  type CommentOwner,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { Reactions } from "./reactions.js";

/** Comment list settings. */
export interface CommentsProps {
  readonly owner: CommentOwner;
  readonly state: WorkspaceState;
  /** False for an item in the trash: comments show, but cannot change. */
  readonly editable: boolean;
  /** Whether to show a heading; false where something above already says it. */
  readonly headed?: boolean;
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

/** A comment's text with the people it mentions set apart. */
function CommentText(props: {
  readonly body: string;
  readonly names: readonly string[];
}): ReactElement {
  const { body } = props;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { start, end } of mentionsIn(body, props.names)) {
    parts.push(
      body.slice(at, start),
      <strong key={start} className="mention">
        {body.slice(start, end)}
      </strong>,
    );
    at = end;
  }
  return (
    <p className="comment-text">
      {parts}
      {body.slice(at)}
    </p>
  );
}

/** A comment's text, or the box that edits it. */
function CommentBody(props: {
  readonly comment: Comment;
  readonly names: readonly string[];
  readonly editing: boolean;
  readonly onDone: () => void;
}): ReactElement | null {
  const controller = useController();
  const { comment } = props;
  const [text, setText] = useState(comment.body);
  if (!props.editing) {
    return comment.body === "" ? null : (
      <CommentText body={comment.body} names={props.names} />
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
  people: ReadonlyMap<string, string>,
  comment: Comment,
  userId: string,
): string | null {
  return comment.authorId === undefined || comment.authorId === userId
    ? null
    : (people.get(comment.authorId) ?? "Former member");
}

/** One comment with its files and actions. */
function CommentItem(props: {
  readonly comment: Comment;
  /** Who wrote it, or null for the reader. */
  readonly author: string | null;
  /** The names of people in the project, by user id. */
  readonly people: ReadonlyMap<string, string>;
  readonly editable: boolean;
  /** Whether the reader may delete comments by others. */
  readonly moderates: boolean;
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
        {props.editable &&
        !editing &&
        (props.author === null || props.moderates) ? (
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
        names={[...props.people.values()]}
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
      <Reactions
        comment={comment}
        people={props.people}
        editable={props.editable}
      />
    </li>
  );
}

/** Files from a paste, if it carried any. */
function pastedFiles(event: ClipboardEvent): File[] {
  return Array.from(event.clipboardData.files);
}

/** The box that writes a new comment and attaches files. */
function Composer(props: {
  readonly owner: CommentOwner;
  /** Who can be mentioned. */
  readonly names: readonly string[];
}): ReactElement {
  const controller = useController();
  const box = useRef<HTMLTextAreaElement>(null);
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
        ref={box}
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
      {props.names.length === 0 ? null : (
        <div className="mentions" role="group" aria-label="Mention">
          <span className="count">Mention</span>
          {props.names.map((name) => (
            <button
              key={name}
              type="button"
              className="quiet small"
              onClick={() => {
                setText(`${text === "" ? "" : `${text.trimEnd()} `}+${name} `);
                box.current?.focus();
              }}
            >
              +{name}
            </button>
          ))}
        </div>
      )}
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
        <label className="button small">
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
  const { owner, state } = props;
  const comments = commentsOn(state, owner);
  const projectId = projectOf(state, owner.kind, owner.id) ?? "";
  const people = new Map(
    membersOf(state, projectId).map((member) => [member.userId, member.name]),
  );
  const editable = props.editable && mayComment(state, projectId);
  const moderates = roleOf(state, projectId, user.id) === "owner";
  const others = [...people].filter(([id]) => id !== user.id);
  return (
    <section className="comments" aria-label="Comments">
      {props.headed === false ? null : (
        <h2 className="group-heading">
          <span>Comments</span>
          <span className="count">{String(comments.length)}</span>
        </h2>
      )}
      {comments.length === 0 ? (
        <p className="hint">No comments yet.</p>
      ) : (
        <ol className="comment-list">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              author={authorName(people, comment, user.id)}
              people={people}
              editable={editable}
              moderates={moderates}
            />
          ))}
        </ol>
      )}
      {editable ? (
        <Composer
          key={`${owner.kind}:${owner.id}`}
          owner={owner}
          names={others.map(([, name]) => name)}
        />
      ) : null}
    </section>
  );
}
