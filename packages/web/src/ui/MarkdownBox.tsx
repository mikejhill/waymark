/** @file A box for text with Markdown: lists go on by themselves, marks have keys and buttons, and it can be looked at as it will be (P5). */

import {
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
  type TextareaHTMLAttributes,
} from "react";

import { MarkdownMarks } from "../workspace/index.ts";
import { Icon } from "./Icons.tsx";
import { Markdown } from "./LaterPanes.tsx";
import { MarkdownKeys } from "./markdown-keys.ts";

/** Settings of the box: those of a text field, which tells its text as it changes. */
export interface MarkdownBoxProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "onChange" | "value"
> {
  readonly value: string;
  readonly onText: (text: string) => void;
  readonly box?: RefObject<HTMLTextAreaElement | null>;
}

/** A box to write Markdown in, with its buttons and a look at how it will read. */
export function MarkdownBox(props: MarkdownBoxProps): ReactElement {
  const { value, onText, box, onKeyDown, ...rest } = props;
  const own = useRef<HTMLTextAreaElement>(null);
  const field = box ?? own;
  // The field keeps the focus meanwhile, and typing goes back to it.
  const [previewing, setPreviewing] = useState(false);
  // They come with the first focus, and stay: what is below would move as it is pressed.
  const [used, setUsed] = useState(false);
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (
      event.key.toLowerCase() === "p" &&
      event.shiftKey &&
      (event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault();
      setPreviewing(!previewing && value.trim() !== "");
      return;
    }
    const change = MarkdownKeys.changeFor(event);
    if (change === null) {
      onKeyDown?.(event);
      return;
    }
    event.preventDefault();
    MarkdownKeys.make(event.currentTarget, change);
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const selection = MarkdownKeys.selectionIn(event.currentTarget);
    const address = MarkdownMarks.addressIn(
      event.clipboardData.getData("text"),
    );
    if (address !== null && selection.start !== selection.end) {
      event.preventDefault();
      MarkdownKeys.make(
        event.currentTarget,
        MarkdownMarks.linkTo(selection, address),
      );
    }
  };
  return (
    <div className={`markdown-box${previewing ? " previewing" : ""}`}>
      <textarea
        {...rest}
        ref={field}
        value={value}
        onChange={(event) => {
          setPreviewing(false);
          onText(event.target.value);
        }}
        onKeyDown={keys}
        onPaste={paste}
        onFocus={(event) => {
          setUsed(true);
          rest.onFocus?.(event);
        }}
        onBlur={(event) => {
          setPreviewing(false);
          rest.onBlur?.(event);
        }}
      />
      {previewing ? (
        <div className="markdown-preview" role="group" aria-label="Preview">
          <Markdown text={value} />
        </div>
      ) : null}
      {!used || rest.readOnly === true ? null : (
        <div
          className="markdown-tools"
          role="toolbar"
          aria-label="Format"
          // The caret stays where it is.
          onPointerDown={(event) => {
            event.preventDefault();
          }}
        >
          {MarkdownKeys.tools.map(({ icon, name, tip, edit }) => (
            <button
              key={name}
              type="button"
              className="icon-button"
              // Each has a key or is typed, so Tab goes on to what is next.
              tabIndex={-1}
              aria-label={name}
              title={tip}
              onClick={() => {
                if (field.current !== null) {
                  setPreviewing(false);
                  MarkdownKeys.make(
                    field.current,
                    edit(MarkdownKeys.selectionIn(field.current)),
                  );
                }
              }}
            >
              <Icon name={icon} />
            </button>
          ))}
          <button
            type="button"
            className="quiet small"
            tabIndex={-1}
            aria-pressed={previewing}
            disabled={value.trim() === ""}
            title="Preview (Ctrl Shift P)"
            onClick={() => {
              setPreviewing(!previewing);
              field.current?.focus();
            }}
          >
            {previewing ? "Write" : "Preview"}
          </button>
        </div>
      )}
    </div>
  );
}
