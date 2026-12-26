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

import {
  addressIn,
  continueList,
  indentList,
  isInList,
  linkTo,
  toggleList,
  toggleMark,
  type Selection,
  type TextChange,
} from "../workspace/index.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Markdown } from "./later-panes.tsx";

/** Settings of the box: those of a text field, which tells its text as it changes. */
export interface MarkdownBoxProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "onChange" | "value"
> {
  readonly value: string;
  readonly onText: (text: string) => void;
  readonly box?: RefObject<HTMLTextAreaElement | null>;
}

/** What a button or key of the box does to the text. */
type Edit = (selection: Selection) => TextChange;

const BOLD: Edit = (selection) => toggleMark(selection, "**");
const ITALIC: Edit = (selection) => toggleMark(selection, "*");

/** The marks that Ctrl puts around words with a letter. */
const MARK_KEYS: ReadonlyMap<string, Edit> = new Map([
  ["b", BOLD],
  ["i", ITALIC],
]);

/** The buttons, which a finger needs as it has no Ctrl. */
const TOOLS: readonly {
  readonly icon: IconName;
  readonly name: string;
  readonly tip: string;
  readonly edit: Edit;
}[] = [
  { icon: "bold", name: "Bold", tip: "Bold (Ctrl B)", edit: BOLD },
  { icon: "italic", name: "Italic", tip: "Italic (Ctrl I)", edit: ITALIC },
  {
    icon: "bullets",
    name: "List",
    tip: "List: type - first",
    edit: (selection) => toggleList(selection, "bullets"),
  },
  {
    icon: "numbers",
    name: "Numbered List",
    tip: "Numbered list: type 1. first",
    edit: (selection) => toggleList(selection, "numbers"),
  },
  {
    icon: "checks",
    name: "Checklist",
    tip: "Checklist: type - [ ] first",
    edit: (selection) => toggleList(selection, "checks"),
  },
  {
    icon: "link",
    name: "Link",
    tip: "Link: or paste an address over the words",
    edit: (selection) => linkTo(selection, null),
  },
];

/** What is in a field, with its selection. */
function selectionIn(field: HTMLTextAreaElement): Selection {
  return {
    text: field.value,
    start: field.selectionStart,
    end: field.selectionEnd,
  };
}

/** Make a change as if it was typed, so that the browser's own undo takes it back. */
function apply(field: HTMLTextAreaElement, change: TextChange): void {
  field.focus();
  field.setSelectionRange(change.from, change.to);
  const command = change.words === "" ? "delete" : "insertText";
  // The only way to change a field that its undo knows of.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const done = document.execCommand(command, false, change.words);
  if (!done && (change.from !== change.to || change.words !== "")) {
    field.setRangeText(change.words, change.from, change.to);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  field.setSelectionRange(change.start, change.end);
}

/** The change a key makes, or null when it only types. */
function changeFor(
  event: KeyboardEvent<HTMLTextAreaElement>,
): TextChange | null {
  const selection = selectionIn(event.currentTarget);
  const { key, shiftKey } = event;
  const held = (["Control", "Meta", "Alt", "Shift"] as const).filter((each) =>
    event.getModifierState(each),
  );
  if (held.some((each) => each !== "Shift")) {
    const isAlone = held.length === 1 && held[0] !== "Alt";
    return (isAlone ? MARK_KEYS.get(key)?.(selection) : null) ?? null;
  }
  if (key === "Enter") {
    return shiftKey ? null : continueList(selection);
  }
  // Outside a list, Tab goes to the next field, as everywhere.
  return key === "Tab" && isInList(selection)
    ? indentList(selection, shiftKey)
    : null;
}

/** The box. */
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
    const change = changeFor(event);
    if (change === null) {
      onKeyDown?.(event);
      return;
    }
    event.preventDefault();
    apply(event.currentTarget, change);
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const selection = selectionIn(event.currentTarget);
    const address = addressIn(event.clipboardData.getData("text"));
    if (address !== null && selection.start !== selection.end) {
      event.preventDefault();
      apply(event.currentTarget, linkTo(selection, address));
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
          {TOOLS.map(({ icon, name, tip, edit }) => (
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
                  apply(field.current, edit(selectionIn(field.current)));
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
