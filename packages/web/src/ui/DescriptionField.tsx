/** @file The description of a task or project: text edited where it stands, whose Markdown shows until then. */

import { useEffect, useRef, useState, type ReactElement } from "react";

import { MarkdownLists, PlainMarkdown } from "../workspace/index.ts";
import { useFieldDraft } from "./FieldDraft.tsx";
import { Icon } from "./Icons.tsx";
import { Markdown } from "./LaterPanes.tsx";
import { MarkdownBox } from "./MarkdownBox.tsx";
import { SaveKey } from "./save-key.ts";

/** Description settings. */
export interface DescriptionFieldProps {
  /** Whether what it stands in says already that this is the description. */
  readonly isNamed?: boolean;
  /** What it describes, the same each time it is shown. */
  readonly draftKey: string;
  readonly text: string;
  readonly editable: boolean;
  /** What its tooltip says. */
  readonly tip?: string | undefined;
  /** Keep the text; return whether it could be. */
  readonly onSave: (text: string) => boolean;
}

/** The text as it is typed, saved on leaving the field or the page, or with Ctrl and Enter. */
function DescriptionText(
  props: DescriptionFieldProps & {
    readonly draft: string | null;
    readonly setDraft: (draft: string) => void;
    readonly settle: (kept: boolean) => void;
    /** Whether the reader asked to edit it, so it takes the focus. */
    readonly asked: boolean;
    readonly onLeave: () => void;
  },
): ReactElement {
  const { draft, asked } = props;
  // What was kept already: a field that turns into its Markdown on leaving it goes away right after.
  const kept = useRef<string | null>(null);
  const save = (): void => {
    if (draft !== null && draft !== kept.current) {
      const isKept = draft === props.text || props.onSave(draft);
      kept.current = isKept ? draft : null;
      props.settle(isKept);
    }
  };
  // A field that goes away with the focus in it, as with the Back button, is never blurred.
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(
    () => () => {
      latest.current();
    },
    [],
  );
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (asked) {
      field.current?.focus();
      // After what is there, to go on with it.
      field.current?.setSelectionRange(-1, -1);
    }
  }, [asked]);
  return (
    <MarkdownBox
      box={field}
      className="description-field"
      aria-label="Description"
      title={props.tip}
      value={draft ?? props.text}
      rows={1}
      readOnly={!props.editable}
      placeholder="Add a description"
      onText={(text) => {
        kept.current = null;
        props.setDraft(text);
      }}
      onBlur={() => {
        save();
        props.onLeave();
      }}
      onKeyDown={(event) => {
        if (SaveKey.isPressed(event)) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/**
 * A description. Its Markdown shows until it is pressed, and then it is text to edit; plain words
 * are that all along. Until it is edited it follows other devices.
 */
export function DescriptionField(props: DescriptionFieldProps): ReactElement {
  const { text, editable } = props;
  const { draft, setDraft, settle } = useFieldDraft(props.draftKey);
  const [asked, setAsked] = useState(false);
  const [typing, setTyping] = useState(false);
  if (asked || typing || draft !== null || !PlainMarkdown.mayHold(text)) {
    return (
      <div
        role="presentation"
        // While the focus is in it, it stays a field, also when what is typed becomes Markdown.
        onFocus={() => {
          setTyping(true);
        }}
      >
        <DescriptionText
          {...props}
          draft={draft}
          setDraft={setDraft}
          settle={settle}
          asked={asked}
          onLeave={() => {
            setAsked(false);
            setTyping(false);
          }}
        />
      </div>
    );
  }
  const edit = (): void => {
    setAsked(true);
  };
  return (
    <div
      className={`description-view${editable ? " editable" : ""}`}
      {...(props.isNamed === true
        ? {}
        : { role: "group", "aria-label": "Description" })}
      title={props.tip}
    >
      <div
        role="presentation"
        // A press anywhere edits it, except on a link, and when it ends the choosing of some words.
        onClick={(event) => {
          const onLink =
            event.target instanceof Element &&
            event.target.closest("a, input") !== null;
          if (editable && !onLink && window.getSelection()?.type !== "Range") {
            edit();
          }
        }}
      >
        <Markdown
          text={text}
          {...(editable
            ? {
                onTick: (index: number) => {
                  props.onSave(MarkdownLists.tickBox(text, index));
                },
              }
            : {})}
        />
      </div>
      {editable ? (
        <button
          type="button"
          className="icon-button edit"
          aria-label="Edit"
          title="Edit"
          onClick={edit}
        >
          <Icon name="pencil" />
        </button>
      ) : null}
    </div>
  );
}
