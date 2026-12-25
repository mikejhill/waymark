/** @file The capture line: type a whole task in one line and see what each part sets (P1, P8). */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

import {
  offsetsAfterEdit,
  parseTaskLine,
  type LineContext,
  type LineToken,
  type TaskDraft,
} from "@waymark/core";

import {
  lineContextFor,
  newTaskSoFar,
  pick,
  projectIdFor,
  subTaskContext,
  wordOffsets,
  type ActionContext,
  type AddDefaults,
  type Picks,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import type { UnfinishedLine } from "./drafts.js";
import { Icon } from "./icons.js";
import { LineLayer } from "./line-layer.js";
import { NewSubTasks } from "./new-sub-tasks.js";
import { NewTaskFields } from "./new-task-fields.js";
import { isSave } from "./save-key.js";
import { useSuggesting } from "./suggest.js";
import { tokenLabel } from "./token-label.js";

/** What is said about a line besides its text. */
export interface LineExtra {
  readonly description: string;
  /** The fields that were picked beside it. */
  readonly picks: Picks;
  /** The lines of its sub-tasks, without empty ones. */
  readonly subTasks: readonly string[];
  /** Whether Ctrl asked for more to follow. */
  readonly more: boolean;
}

/** The fields under a line, which show what the task will be. */
export interface LineFields {
  /** What a task gets where its line says nothing. */
  readonly defaults: AddDefaults;
  /** Whether they show now; those that were picked keep them there. */
  readonly shown: boolean;
  /** Called when the reader goes to Help. */
  readonly onFollow?: () => void;
  /** What stands at the end of them. */
  readonly end?: ReactNode;
}

/** Capture line settings. */
export interface CaptureLineProps {
  readonly context: LineContext;
  /** The project of a task whose line names none; the Inbox when there is none. */
  readonly projectId?: string | null;
  /** The project meant when several have the name in the line. */
  readonly atHand?: string;
  readonly placeholder: string;
  /** What the line starts as; when it changes, a line nobody has touched follows. */
  readonly initial?: string;
  /** A line left unfinished earlier, to go on with. */
  readonly unfinished?: UnfinishedLine;
  readonly label: string;
  /** Called with the parsed line on Enter; return true to clear the line. */
  readonly onSubmit: (draft: TaskDraft, extra: LineExtra) => boolean;
  /** Whether a description can be written with it: once there is a title, or always. */
  readonly describable?: boolean | "always";
  /** Whether sub-tasks can be written after the description; not for a sub-task itself. */
  readonly divisible?: boolean;
  /** The fields that show under the line instead of what it recognized. */
  readonly fields?: LineFields;
  /** What the button that adds the task is called. */
  readonly addName?: string;
  /** What the description starts as, for a task that has one. */
  readonly described?: string;
  readonly onCancel?: () => void;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines?: (text: string) => void;
  readonly inputRef?: Ref<HTMLInputElement>;
  /** Whether the task can only go in one place, as a sub-task does. */
  readonly fixedPlace?: boolean;
  /** Called with the line as it changes, to show it again later. */
  readonly onKeep?: (line: UnfinishedLine) => void;
  /** Buttons under the line; one of type submit saves it, as Enter does. */
  readonly footer?: ReactNode;
}

/** The text of a line, and the words and description that go with it. */
interface Line {
  readonly text: string;
  readonly setText: (text: string) => void;
  /** The offsets of words kept as text. */
  readonly disabled: readonly number[];
  readonly setDisabled: (offsets: readonly number[]) => void;
  readonly description: string;
  readonly setDescription: (description: string) => void;
  readonly picks: Picks;
  readonly setPicks: (picks: Picks) => void;
  /** The lines of the sub-tasks, as they are typed. */
  readonly subTasks: readonly string[];
  readonly setSubTasks: (lines: readonly string[]) => void;
  /** Empty all of it, once it is saved. */
  readonly clear: () => void;
  /** Go on from the text as it is now, until someone types in it. */
  readonly touch: () => void;
}

/** What is typed in a line. It follows what it started as until it is touched, and is kept as it changes. */
function useLine({
  initial = "",
  described = "",
  unfinished,
  onKeep,
}: Pick<
  CaptureLineProps,
  "initial" | "described" | "unfinished" | "onKeep"
>): Line {
  const begun: UnfinishedLine = unfinished ?? { text: initial, disabled: [] };
  const [text, setText] = useState(begun.text);
  const [disabled, setDisabled] = useState(begun.disabled);
  const [description, setDescription] = useState(
    unfinished?.description ?? described,
  );
  const [picks, setPicks] = useState<Picks>(begun.picks ?? {});
  const [subTasks, setSubTasks] = useState(begun.subTasks ?? []);
  // The text the line showed before anyone typed in it, or that was saved last.
  const [untouched, setUntouched] = useState(initial);
  const [followed, setFollowed] = useState(initial);
  if (initial !== followed) {
    setFollowed(initial);
    if (text === untouched) {
      setText(initial);
      setDisabled([]);
      setUntouched(initial);
    }
  }
  // At every change, as a line that takes this one's place reads it before this one goes.
  useEffect(() => {
    onKeep?.({ text, disabled, description, picks, subTasks });
  }, [text, disabled, description, picks, subTasks, onKeep]);
  return {
    text,
    setText,
    disabled,
    setDisabled,
    description,
    setDescription,
    picks,
    setPicks,
    subTasks,
    setSubTasks,
    clear: () => {
      setText("");
      setDescription("");
      setPicks({});
      setSubTasks([]);
      setDisabled([]);
    },
    touch: () => {
      setUntouched(text);
    },
  };
}

/** Give up the line, and nothing around it, when Escape is pressed on one of its buttons. */
function useEscapeFromButtons(
  form: RefObject<HTMLFormElement | null>,
  onCancel: (() => void) | undefined,
): void {
  useEffect(() => {
    const element = form.current;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (
        event.key === "Escape" &&
        event.target instanceof Element &&
        event.target.closest("button") !== null
      ) {
        event.preventDefault();
        event.stopPropagation();
        onCancel?.();
      }
    };
    element?.addEventListener("keydown", onKeyDown);
    return () => {
      element?.removeEventListener("keydown", onKeyDown);
    };
  }, [form, onCancel]);
}

/** What the line means now, with what was picked beside it. */
interface Reading {
  readonly context: LineContext;
  readonly draft: TaskDraft;
  /** What the line of a sub-task is read with, and the project it goes to. */
  readonly subContext: LineContext;
  readonly projectId: string;
}

/** What a line is read with. Once a project is picked, its sections and people are the ones that can be named. */
function contextWith(
  given: LineContext,
  { projectId }: Picks,
  { state, now }: Pick<ActionContext, "state" | "now">,
): LineContext {
  return projectId === undefined
    ? given
    : lineContextFor(state, now, [], projectId);
}

/** Read a line. */
function useReading(props: CaptureLineProps, line: Line): Reading {
  const controller = useController();
  const { state, now } = controller.context();
  const { text, disabled, picks } = line;
  const picked = picks.projectId;
  const given = props.context;
  const context = useMemo(
    () => ({
      ...contextWith(given, picks, { state, now }),
      disabled,
    }),
    // The moment is only for "in 2 hours", so it need not follow the clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [given, picked, disabled, state],
  );
  const draft = useMemo(() => parseTaskLine(text, context), [text, context]);
  const projectId = projectIdFor(
    state,
    draft.projectName,
    picked ?? props.projectId ?? null,
  );
  const subContext = useMemo(
    () => subTaskContext({ state, now }, projectId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, projectId],
  );
  return { context, draft, subContext, projectId };
}

/** What keeps a line from being added, or null. */
function problemOf(
  draft: TaskDraft,
  subTasks: readonly string[],
  subContext: LineContext,
): string | null {
  if (draft.title.trim() === "") {
    return "Add a title before the details.";
  }
  return subTasks.some((text) => parseTaskLine(text, subContext).title === "")
    ? "Give every sub-task a title."
    : null;
}

/** The name of the button that adds the task; null where other buttons do its work. */
function addNameOf({ footer, addName }: CaptureLineProps): string | null {
  return footer === undefined ? (addName ?? "Add") : null;
}

/** A single-line task editor with live token highlights, and under it what they set. */
export function CaptureLine(props: CaptureLineProps): ReactElement {
  const { inputRef, onSubmit, onCancel, described } = props;
  const line = useLine(props);
  const { text, setText, disabled, setDisabled, description, picks } = line;
  const [hint, setHint] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEscapeFromButtons(form, onCancel);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const { context, draft, subContext, projectId } = useReading(props, line);
  const suggesting = useSuggesting({
    text,
    context,
    root,
    fixedPlace: props.fixedPlace === true,
    projectId: picks.projectId ?? props.projectId,
    atHand: props.atHand,
    onEdit: (edit) => {
      setText(edit.line);
      setDisabled(edit.disabled);
    },
  });
  const submit = (more: boolean): void => {
    const subTasks = line.subTasks.filter((each) => each.trim() !== "");
    const problem = problemOf(draft, subTasks, subContext);
    setHint(problem);
    if (problem !== null) {
      return;
    }
    if (
      onSubmit(draft, {
        description: description.trim() === "" ? "" : description,
        picks,
        subTasks,
        more,
      })
    ) {
      line.clear();
    } else {
      line.touch();
    }
  };
  const submitAndStay = (): void => {
    submit(false);
    // Ready for the next task, where the line is still there.
    root.current?.querySelector("input")?.focus();
  };
  const keepAsText = (tokens: readonly LineToken[]): void => {
    // Every word of them, or the rest would be read on its own.
    setDisabled([...disabled, ...tokens.flatMap(wordOffsets)]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // A key that ends composing a character is not for the line.
    if (event.nativeEvent.isComposing) {
      return;
    }
    const plain = !event.shiftKey && !event.ctrlKey && !event.altKey;
    if (plain && suggesting.takesKey(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === "Enter") {
      event.preventDefault();
      suggesting.offerAt(null);
      submit(event.ctrlKey || event.metaKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel?.();
      event.currentTarget.blur();
    }
  };
  const isOpen = isDescribable(
    props.describable,
    `${text}${description}${line.subTasks.join("")}`,
  );
  const addName = isOpen ? addNameOf(props) : null;

  return (
    <>
      {/* A form, so that the Enter key of a phone's keyboard, and a submit button, save the line too. */}
      <form
        className={addName === null ? "capture" : "capture with-add"}
        onSubmit={(event) => {
          event.preventDefault();
          suggesting.offerAt(null);
          submit(false);
        }}
        ref={form}
      >
        <div className="capture-field" ref={root}>
          <LineLayer text={text} tokens={draft.tokens} layerRef={layer} />
          <input
            ref={inputRef}
            className="capture-input"
            aria-label={props.label}
            placeholder={props.placeholder}
            value={text}
            spellCheck={false}
            autoComplete="off"
            aria-autocomplete="list"
            {...suggesting.aria}
            onChange={(event) => {
              const { value, selectionStart } = event.target;
              setText(value);
              suggesting.offerAt(selectionStart);
              setHint(null);
              setDisabled(
                offsetsAfterEdit(
                  text,
                  value,
                  selectionStart ?? value.length,
                  disabled,
                ),
              );
            }}
            onScroll={(event) => {
              if (layer.current !== null) {
                layer.current.scrollLeft = event.currentTarget.scrollLeft;
              }
            }}
            onKeyDown={onKeyDown}
            onKeyUp={(event) => {
              // The list follows the caret in and out of a name.
              if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(event.key)) {
                suggesting.offerAt(event.currentTarget.selectionStart);
              }
            }}
            onBlur={() => {
              suggesting.offerAt(null);
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text");
              if (
                props.onPasteLines !== undefined &&
                /\r?\n\s*\S/.test(pasted.trim())
              ) {
                event.preventDefault();
                props.onPasteLines(pasted);
              }
            }}
          />
          {suggesting.list}
        </div>
        {isOpen ? (
          <More
            label={described === undefined ? "New Description" : "Description"}
            line={line}
            divisible={props.divisible === true}
            context={subContext}
            projectId={projectId}
            addName={addName}
            onSubmit={submitAndStay}
            onCancel={onCancel}
          />
        ) : null}
        {props.fields === undefined ? (
          <TokenChips
            tokens={draft.tokens}
            onRevert={(token) => {
              keepAsText([token]);
            }}
          />
        ) : null}
        {hint === null ? null : (
          <p className="capture-hint" role="alert">
            {hint}
          </p>
        )}
        {props.footer}
      </form>
      {/* Beside the form: Enter in a card of theirs is not for the line. */}
      {props.fields === undefined ? null : (
        <Fields
          {...props.fields}
          line={line}
          given={props.context}
          draft={draft}
          onKeepAsText={keepAsText}
        />
      )}
    </>
  );
}

/** The fields under a line, while they are of use. */
function Fields(
  props: LineFields & {
    readonly line: Line;
    /** What the line is read with while no project is picked. */
    readonly given: LineContext;
    readonly draft: TaskDraft;
    readonly onKeepAsText: (tokens: readonly LineToken[]) => void;
  },
): ReactElement | null {
  const controller = useController();
  const { line, given, draft, defaults, shown, onFollow, end } = props;
  const isShown = shown || Object.keys(line.picks).length > 0;
  const task = isShown
    ? newTaskSoFar(controller.context(), draft, defaults, line.picks)
    : null;
  if (task === null) {
    return null;
  }
  return (
    <NewTaskFields
      task={task}
      tokens={draft.tokens}
      picks={line.picks}
      onPick={(change) => {
        const next = pick(
          line,
          ({ text, disabled }, picks) =>
            parseTaskLine(text, {
              ...contextWith(given, picks, controller.context()),
              disabled,
            }).tokens,
          line.picks,
          task,
          change,
        );
        line.setText(next.line.text);
        line.setDisabled(next.line.disabled);
        line.setPicks(next.picks);
      }}
      onKeepAsText={props.onKeepAsText}
      {...(onFollow === undefined ? {} : { onFollow })}
      end={end}
    />
  );
}

/** Whether the description shows, given what is typed so far. */
function isDescribable(
  describable: CaptureLineProps["describable"],
  typed: string,
): boolean {
  return (
    describable === "always" || (describable === true && typed.trim() !== "")
  );
}

/** What comes after the line, each a Tab further: the description, the sub-tasks, and the button that adds it all. */
function More(props: {
  readonly label: string;
  readonly line: Line;
  readonly divisible: boolean;
  /** What the line of a sub-task is read with. */
  readonly context: LineContext;
  readonly projectId: string;
  /** The button's name, or null where other buttons do its work. */
  readonly addName: string | null;
  readonly onSubmit: () => void;
  readonly onCancel: (() => void) | undefined;
}): ReactElement {
  const { line, addName, onSubmit, onCancel } = props;
  return (
    <>
      <NewDescription
        label={props.label}
        text={line.description}
        onChange={line.setDescription}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
      {props.divisible ? (
        <NewSubTasks
          lines={line.subTasks}
          context={props.context}
          projectId={props.projectId}
          onChange={line.setSubTasks}
          onSubmit={onSubmit}
          onCancel={onCancel}
        />
      ) : null}
      {addName === null ? null : (
        <button
          type="submit"
          className="primary capture-add"
          aria-label={addName}
          title={`${addName}. Key: Enter`}
        >
          <Icon name="plus" />
        </button>
      )}
    </>
  );
}

/**
 * The description of the task being typed. Tab goes from the line to it, and Ctrl Enter saves the
 * task.
 */
function NewDescription(props: {
  readonly label: string;
  readonly text: string;
  readonly onChange: (text: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: (() => void) | undefined;
}): ReactElement {
  return (
    <div className="capture-more">
      <textarea
        aria-label={props.label}
        placeholder="Add a description"
        rows={1}
        value={props.text}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (isSave(event)) {
            event.preventDefault();
            props.onSubmit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            props.onCancel?.();
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

/** One chip per recognized token; pressing a chip keeps that part as plain text. */
function TokenChips(props: {
  readonly tokens: readonly LineToken[];
  readonly onRevert: (token: LineToken) => void;
}): ReactElement | null {
  if (props.tokens.length === 0) {
    return null;
  }
  return (
    <ul className="chips" aria-label="Recognized Details">
      {props.tokens.map((token) => (
        <li key={`${String(token.start)}-${token.kind}`}>
          <button
            type="button"
            className={`chip tok-${token.kind}`}
            title="Keep as Text"
            onClick={() => {
              props.onRevert(token);
            }}
          >
            {tokenLabel(token)} <span aria-hidden="true">×</span>
            <span className="visually-hidden">Keep as Text</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
