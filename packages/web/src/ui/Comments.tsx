/** @file Comments on a task or project: read them, write one with files attached, and edit or remove your own. */

import { Mentions, type Attachment, type Comment } from "@waymark/core";
import { Access, type WorkspaceState } from "@waymark/sync";
import {
  useRef,
  useState,
  type ClipboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  Attachments,
  CommentActions,
  CommentLists,
  People,
  type CommentOwner,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import { Reactions } from "./Reactions.tsx";
import { SaveKey } from "./save-key.ts";

/** Comment list settings. */
interface CommentsProps {
  readonly owner: CommentOwner;
  readonly state: WorkspaceState;
  /** False for an item in the trash: comments show, but cannot change. */
  readonly editable: boolean;
  /** Whether more can be written; false where they are only kept, as on a project. */
  readonly open?: boolean;
}

/** One attached file: a picture to open, or a file to download. */
function AttachmentLink(props: {
  readonly file: Attachment;
  readonly onRemove?: (() => void) | undefined;
}): ReactElement {
  const { file } = props;
  return (
    <li className="attachment">
      <a href={Attachments.fileUrl(file)} target="_blank" rel="noopener">
        {Attachments.isPicture(file) ? (
          <img src={Attachments.fileUrl(file)} alt={file.name} loading="lazy" />
        ) : null}
        <span className="attachment-name">{file.name}</span>
        <span className="count">{Attachments.sizeText(file.size)}</span>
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
  for (const { start, end } of Mentions.find(body, props.names)) {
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
      new CommentActions(controller.context()).edit(comment, text),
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
          if (SaveKey.isPressed(event)) {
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
  const dates = useDates();
  const { comment } = props;
  const [editing, setEditing] = useState(false);
  return (
    <li className="comment">
      <div className="comment-head">
        {props.author === null ? null : <strong>{props.author}</strong>}
        <time dateTime={comment.createdAt}>
          {dates.moment(new Date(comment.createdAt))}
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
                  new CommentActions(controller.context()).remove(comment),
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

/** Who wrote a comment, and what is pasted into one. */
class CommentParts {
  /** Who wrote a comment, when it was someone else. */
  static authorName(
    people: ReadonlyMap<string, string>,
    comment: Comment,
    userId: string,
  ): string | null {
    return comment.authorId === undefined || comment.authorId === userId
      ? null
      : (people.get(comment.authorId) ?? "Former member");
  }

  /** Files from a paste, if it carried any. */
  static pastedFiles(event: ClipboardEvent): File[] {
    return Array.from(event.clipboardData.files);
  }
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
      new CommentActions(controller.context()).add(props.owner, text, files),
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
          const pasted = CommentParts.pastedFiles(event);
          if (pasted.length > 0) {
            event.preventDefault();
            attach(pasted);
          }
        }}
        onKeyDown={(event) => {
          if (SaveKey.isPressed(event)) {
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
  const comments = new CommentLists(state).on(owner);
  const projectId = new Access(state).projectOf(owner.kind, owner.id) ?? "";
  const people = new Map(
    new Access(state)
      .membersOf(projectId)
      .map((member) => [member.userId, member.name]),
  );
  const editable = props.editable && new People(state).mayComment(projectId);
  const moderates = new Access(state).roleOf(projectId, user.id) === "owner";
  const others = [...people].filter(([id]) => id !== user.id);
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
              author={CommentParts.authorName(people, comment, user.id)}
              people={people}
              editable={editable}
              moderates={moderates}
            />
          ))}
        </ol>
      )}
      {editable && props.open !== false ? (
        <Composer
          key={`${owner.kind}:${owner.id}`}
          owner={owner}
          names={others.map(([, name]) => name)}
        />
      ) : null}
    </section>
  );
}
