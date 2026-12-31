/** @file The capture line: type a whole task in one line and see what each part sets (P1, P8). */

import {
  LineEdits,
  TaskLineParser,
  type LineContext,
  type LineToken,
  type TaskDraft,
} from "@waymark/core";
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
import { flushSync } from "react-dom";

import {
  Destinations,
  LineParts,
  LinePicks,
  LineSettling,
  NewTasks,
  ReadingContexts,
  type ActionContext,
  type AddDefaults,
  type LineText as LineWords,
  type Picks,
  type ReadLine,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { Icon } from "./Icons.tsx";
import { LineStarts, type BegunLine, type GivenLine } from "./line-starts.ts";
import { LineText } from "./line-text.ts";
import { LineLayer } from "./LineLayer.tsx";
import { MarkdownBox } from "./MarkdownBox.tsx";
import { NewSubTasks } from "./NewSubTasks.tsx";
import { NewTaskFields } from "./NewTaskFields.tsx";
import { SaveKey } from "./save-key.ts";
import { useSuggesting } from "./Suggest.tsx";
import { TokenLabels } from "./token-labels.ts";
import type { UnfinishedLine } from "./unfinished-line.ts";

/** What is said about a line besides its text. */
interface LineExtra {
  readonly description: string;
  /** The fields that were picked beside it. */
  readonly picks: Picks;
  /** The lines of its sub-tasks, without empty ones. */
  readonly subTasks: readonly string[];
  /** Whether Ctrl asked for more to follow. */
  readonly more: boolean;
}

/** The fields under a line, which show what the task will be. */
interface LineFields {
  /** What a task gets where its line says nothing. */
  readonly defaults: AddDefaults;
  /** Whether they show now; those that were picked keep them there. */
  readonly shown: boolean;
  /** Called when the reader goes to Help. */
  readonly onFollow?: () => void;
}

/** Capture line settings. */
export interface CaptureLineProps extends GivenLine {
  readonly context: LineContext;
  /** The project of a task whose line names none; the Inbox when there is none. */
  readonly projectId?: string | null;
  /** The project meant when several have the name in the line. */
  readonly atHand?: string;
  readonly placeholder: string;
  /** What every new line starts with, such as the project it is for. */
  readonly begin?: BegunLine;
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
  /** What stands beside that button. */
  readonly beside?: ReactNode;
  readonly onCancel?: () => void;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines?: (text: string) => void;
  readonly inputRef?: Ref<HTMLTextAreaElement>;
  /** Whether the task can only go in one place, as a sub-task does. */
  readonly fixedPlace?: boolean;
  /** Called with the line as it changes, to show it again later. */
  readonly onKeep?: (line: UnfinishedLine) => void;
  /** Buttons under the line; one of type submit saves it, as Enter does. */
  readonly footer?: ReactNode;
}

/** The text of a line, and the words and description that go with it. */
interface Line extends Required<LineWords> {
  /** Put other text in its place, with the offsets that go with it. */
  readonly write: (line: LineWords) => void;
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
function useLine(props: CaptureLineProps): Line {
  const { initial = "", onKeep, begin } = props;
  const [start] = useState(() => LineStarts.of(props, begin));
  const [typed, write] = useState<LineWords>(start);
  const [description, setDescription] = useState(start.description);
  const [picks, setPicks] = useState<Picks>(start.picks);
  const [subTasks, setSubTasks] = useState(start.subTasks);
  // The text the line showed before anyone typed in it, or that was saved last.
  const [untouched, setUntouched] = useState(initial);
  const [followed, setFollowed] = useState(initial);
  // What a new line starts with stays as it was when this one was opened.
  const [fresh] = useState(begin ?? LineStarts.fromNothing);
  const { text, disabled, written = [] } = typed;
  if (initial !== followed) {
    setFollowed(initial);
    if (text === untouched) {
      write({ text: initial, disabled: [] });
      setUntouched(initial);
    }
  }
  // At every change, as a line that takes this one's place reads it before this one goes.
  useEffect(() => {
    const line = typed.text === fresh.line.text ? Drafts.nothing : typed;
    onKeep?.({
      text: line.text,
      disabled: line.disabled,
      written: line.written ?? [],
      description,
      picks: line === Drafts.nothing && picks === fresh.picks ? {} : picks,
      subTasks,
    });
  }, [typed, fresh, description, picks, subTasks, onKeep]);
  return {
    text,
    disabled,
    written,
    write,
    description,
    setDescription,
    picks,
    setPicks,
    subTasks,
    setSubTasks,
    clear: () => {
      write(fresh.line);
      setDescription("");
      setPicks(fresh.picks);
      setSubTasks([]);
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
  /** Read other words the same way. */
  readonly read: (line: LineWords) => TaskDraft;
}

/** Read a line. */
function useReading(props: CaptureLineProps, line: Line): Reading {
  const controller = useController();
  const { state, now } = controller.context();
  const { text, disabled, written, picks } = line;
  const picked = picks.projectId;
  const given = props.context;
  const [context, draft, read] = useMemo(
    () => {
      const base = LineReaders.contextWith(given, picks, { state, now });
      const readLine = (each: LineWords): TaskDraft =>
        TaskLineParser.parse(each.text, {
          ...base,
          disabled: each.disabled,
          written: each.written,
        });
      const shown = { text, disabled, written };
      const beaten = LineSettling.overridden(
        shown,
        (each) => readLine(each).tokens,
      );
      const all = [
        ...disabled,
        ...beaten.flatMap((item) => LineParts.wordOffsets(item)),
      ];
      return [
        { ...base, disabled: all, written },
        readLine({ text, disabled: all, written }),
        readLine,
      ] as const;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The moment is only for "in 2 hours", so it need not follow the clock
    [given, picked, text, disabled, written, state],
  );
  const projectId = new Destinations(state).projectIdFor(
    draft.projectName,
    picked ?? props.projectId ?? null,
  );
  const subContext = useMemo(
    () => NewTasks.subTaskContext({ state, now }, projectId),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clock is only for "in 2 hours", so it need not be followed
    [state, projectId],
  );
  return { context, draft, subContext, projectId, read };
}

/** An editor for a task written as one line, which wraps, with live token highlights, and under it what they set. */
export function CaptureLine(props: CaptureLineProps): ReactElement {
  const { inputRef, onSubmit, onCancel, described } = props;
  const line = useLine(props);
  const { text, disabled, written, write, description, picks } = line;
  const [hint, setHint] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEscapeFromButtons(form, onCancel);
  const root = useRef<HTMLDivElement>(null);
  const { context, draft, subContext, projectId, read } = useReading(
    props,
    line,
  );
  const settled = (
    each: LineWords,
    caret?: number,
  ): ReturnType<typeof LineSettling.settle> =>
    LineSettling.settle(each, (words) => read(words).tokens, caret);
  const suggesting = useSuggesting({
    text,
    context,
    root,
    fixedPlace: props.fixedPlace === true,
    projectId: picks.projectId ?? props.projectId,
    atHand: props.atHand,
    onEdit: (edit) => {
      write({
        text: edit.line,
        disabled: edit.disabled,
        written: LineEdits.moveOffsets(text, edit.line, edit.caret, written),
      });
    },
  });
  const submit = (more: boolean): void => {
    const subTasks = line.subTasks.filter((each) => each.trim() !== "");
    const problem = LineLook.problemOf(draft, subTasks, subContext);
    setHint(problem);
    if (problem !== null) {
      return;
    }
    if (
      onSubmit(read(settled(line).line), {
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
    root.current?.querySelector("textarea")?.focus();
  };
  const keepAsText = (tokens: readonly LineToken[]): void => {
    // Every word of them, or the rest would be read on its own.
    write({
      text,
      disabled: [
        ...disabled,
        ...tokens.flatMap((item) => LineParts.wordOffsets(item)),
      ],
      written,
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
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
  const isOpen = LineLook.isDescribable(
    props.describable,
    `${text}${description}${line.subTasks.join("")}`,
  );
  const addName = LineLook.addNameOf(props, isOpen, text);

  return (
    <>
      {/* A form, so that the Enter key of a phone's keyboard, and a submit button, save the line too. */}
      <form
        className={LineLook.classOf(addName, props.beside)}
        onSubmit={(event) => {
          event.preventDefault();
          suggesting.offerAt(null);
          submit(false);
        }}
        ref={form}
      >
        <div className="capture-field" ref={root}>
          <div className="capture-text">
            <LineLayer
              text={text}
              tokens={draft.tokens}
              ghost={
                text !== "" && draft.title.trim() === ""
                  ? props.placeholder
                  : ""
              }
            />
            <textarea
              ref={inputRef}
              className="capture-input"
              aria-label={props.label}
              placeholder={props.placeholder}
              rows={1}
              value={text}
              spellCheck={false}
              autoComplete="off"
              enterKeyHint="done"
              aria-autocomplete="list"
              {...suggesting.aria}
              onChange={(event) => {
                // Some phone keyboards send no key for Enter, only the new row it would make.
                if (LineText.isEnter(event.nativeEvent)) {
                  if (!suggesting.takesKey("Enter")) {
                    suggesting.offerAt(null);
                    submit(false);
                  }
                  return;
                }
                const { value, caret } = LineText.of(event.target);
                const next = {
                  text: value,
                  disabled: LineEdits.moveOffsets(text, value, caret, disabled),
                  written: LineEdits.moveOffsets(text, value, caret, written),
                };
                LineLook.writeWithCaret(
                  event.target,
                  settled(next, caret),
                  write,
                );
                suggesting.offerAt(caret);
                setHint(null);
              }}
              onFocus={(event) => {
                // The title goes after what the line begins with.
                if (props.begin !== undefined && draft.title.trim() === "") {
                  const { length } = event.currentTarget.value;
                  event.currentTarget.setSelectionRange(length, length);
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
          </div>
          {suggesting.list}
        </div>
        {isOpen ? (
          <More
            label={described === undefined ? "New Description" : "Description"}
            line={line}
            divisible={props.divisible === true}
            context={subContext}
            projectId={projectId}
            onSubmit={submitAndStay}
            onCancel={onCancel}
          />
        ) : null}
        <LineEnd addName={addName} beside={props.beside} />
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

/** What stands at the end of a line: the button that adds the task, which Tab comes to after the rest, and what goes with it. */
function LineEnd(props: {
  readonly addName: string | null;
  readonly beside: ReactNode;
}): ReactElement | null {
  const { addName, beside } = props;
  return addName === null ? null : (
    <div className="capture-end">
      <button
        type="submit"
        className="primary capture-add"
        aria-label={addName}
        title={`${addName}. Key: Enter`}
      >
        <Icon name="plus" />
      </button>
      {beside}
    </div>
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
  const { line, given, draft, defaults, shown, onFollow } = props;
  const isShown = shown || Object.keys(line.picks).length > 0;
  const task = isShown
    ? new NewTasks(controller.context()).soFar(draft, defaults, line.picks)
    : null;
  if (task === null) {
    return null;
  }
  return (
    <NewTaskFields
      task={task}
      tokens={draft.tokens}
      written={line.written}
      picks={line.picks}
      onPick={(change) => {
        const context = controller.context();
        const read = LineReaders.of(context, given, defaults);
        const next = new LinePicks(read, {
          ...context,
          context: LineReaders.contextWith(given, line.picks, context),
        }).pick(
          {
            line: LineSettling.settle(
              line,
              (each) => read(each, line.picks).tokens,
            ).line,
            picks: line.picks,
          },
          change,
        );
        line.write(next.line);
        line.setPicks(next.picks);
      }}
      onKeepAsText={props.onKeepAsText}
      onTakeOut={(tokens) => {
        line.write(LineParts.without(line, tokens));
      }}
      {...(onFollow === undefined ? {} : { onFollow })}
    />
  );
}

/** Reads a line with what is picked beside it. */
export class LineReaders {
  /** What a line is read with. Once a project is picked, its sections and people are the ones that can be named. */
  static contextWith(
    given: LineContext,
    { projectId }: Picks,
    { state, now }: Pick<ActionContext, "state" | "now">,
  ): LineContext {
    return projectId === undefined
      ? given
      : new ReadingContexts(state).forLine(now, [], projectId);
  }

  /** Reads a line as it would be with other words or other picks. */
  static of(
    context: ActionContext,
    given: LineContext,
    defaults: AddDefaults,
  ): ReadLine {
    return ({ text, disabled, written }, picks) => {
      const draft = TaskLineParser.parse(text, {
        ...LineReaders.contextWith(given, picks, context),
        disabled,
        written,
      });
      return {
        tokens: draft.tokens,
        task: new NewTasks(context).soFar(draft, defaults, picks),
      };
    };
  }
}

/** What a line shows around it, and why it cannot be added. */
class LineLook {
  /** Write a line that is not quite as it was typed, with the caret where it was among its words. */
  static writeWithCaret(
    input: HTMLTextAreaElement,
    settled: ReturnType<typeof LineSettling.settle>,
    write: (line: LineWords) => void,
  ): void {
    const { line, caret } = settled;
    if (line.text === input.value) {
      write(line);
      return;
    }
    flushSync(() => {
      write(line);
    });
    input.setSelectionRange(caret, caret);
  }

  /** What keeps a line from being added, or null. */
  static problemOf(
    draft: TaskDraft,
    subTasks: readonly string[],
    subContext: LineContext,
  ): string | null {
    if (draft.title.trim() === "") {
      return "Add a title before the details.";
    }
    return subTasks.some(
      (text) => TaskLineParser.parse(text, subContext).title === "",
    )
      ? "Give every sub-task a title."
      : null;
  }

  /** The name of the button that adds the task; null where other buttons do its work, and before there is anything to add. */
  static addNameOf(
    { footer, addName = "Add", describable }: CaptureLineProps,
    isOpen: boolean,
    text: string,
  ): string | null {
    // Where there is nothing but the line, the button comes with the first word.
    const isBegun = describable === undefined && text.trim() !== "";
    return footer === undefined && (isOpen || isBegun) ? addName : null;
  }

  /** The line's look: how much room it leaves for what stands at its end. */
  static classOf(addName: string | null, beside: ReactNode): string {
    if (addName === null) {
      return "capture";
    }
    return beside === undefined
      ? "capture with-add"
      : "capture with-add with-two";
  }

  /** Whether the description shows, given what is typed so far. */
  static isDescribable(
    describable: CaptureLineProps["describable"],
    typed: string,
  ): boolean {
    return (
      describable === "always" || (describable === true && typed.trim() !== "")
    );
  }
}

/** What comes after the line, each a Tab further: the description, then the sub-tasks. */
function More(props: {
  readonly label: string;
  readonly line: Line;
  readonly divisible: boolean;
  /** What the line of a sub-task is read with. */
  readonly context: LineContext;
  readonly projectId: string;
  readonly onSubmit: () => void;
  readonly onCancel: (() => void) | undefined;
}): ReactElement {
  const { line, onSubmit, onCancel } = props;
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
      <MarkdownBox
        aria-label={props.label}
        placeholder="Add a description"
        rows={1}
        value={props.text}
        onText={props.onChange}
        onKeyDown={(event) => {
          if (SaveKey.isPressed(event)) {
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
            {TokenLabels.of(token)} <span aria-hidden="true">×</span>
            <span className="visually-hidden">Keep as Text</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
