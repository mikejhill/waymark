/** @file The fields under a new task: each shows what it will be and what to type for it, and can be picked instead (P1). */

import {
  Dates,
  type LineToken,
  type Task,
  type TokenKind,
} from "@waymark/core";
import { Access, ReadingContexts } from "@waymark/sync";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";

import {
  FieldActions,
  FieldChoices,
  FieldTips,
  NewTasks,
  People,
  Routes,
  type DateText,
  type Picks,
  type TaskField,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DatePicker } from "./DatePicker.tsx";
import { useDates } from "./Dates.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { LabelPicker } from "./LabelPicker.tsx";
import { Menu } from "./Menu.tsx";
import { PickList } from "./PickList.tsx";
import { ReminderPicker } from "./ReminderPicker.tsx";

/** Settings of the fields. */
export interface NewTaskFieldsProps {
  /** The task as it would be added now. */
  readonly task: Task;
  /** What its line says. */
  readonly tokens: readonly LineToken[];
  /** Where the words begin that picking a field wrote. */
  readonly written: readonly number[];
  readonly picks: Picks;
  readonly onPick: (change: Picks) => void;
  /** Keeps parts of the line as plain text. */
  readonly onKeepAsText: (tokens: readonly LineToken[]) => void;
  /** Takes parts out of the line. */
  readonly onTakeOut: (tokens: readonly LineToken[]) => void;
  /** Something was pasted while one of the fields has the focus. */
  readonly onPaste: (event: ClipboardEvent) => void;
  /** Files were chosen to go along. */
  readonly onAttach: (files: readonly File[]) => void;
  /** Open the line for a sub-task; left out where it is open. */
  readonly onDivide?: () => void;
  /** Called when the reader goes to Help. */
  readonly onFollow?: () => void;
}

/** What to do with the words that say a field. */
type Words = Some<"written" | "onKeepAsText" | "onTakeOut">;

/** One field: its button, and for what the line says, a way to have the words back or be rid of them. */
function Pick(props: {
  readonly children: ReactNode;
  /** Whether it says something that is not simply the usual. */
  readonly set: boolean;
  readonly typed?: readonly LineToken[];
  readonly words?: Words;
}): ReactElement {
  const { typed = [], words } = props;
  const said = typed.map(({ text }) => text.trim()).join(" ");
  // Someone typed them, so they may be meant as words; those that a pick wrote never are.
  const isOwn = typed.some(
    ({ start }) => words?.written.includes(start) === true,
  );
  const name = isOwn ? `Remove ${said}` : `Keep “${said}” as Text`;
  return (
    <span className={`pick${props.set ? " set" : ""}`}>
      {props.children}
      {said === "" ? null : (
        <button
          type="button"
          className="pick-end"
          aria-label={name}
          title={isOwn ? "Remove" : "Keep as Text"}
          onClick={() => {
            (isOwn ? words?.onTakeOut : words?.onKeepAsText)?.(typed);
          }}
        >
          <Icon name="close" />
        </button>
      )}
    </span>
  );
}

/** What a field shows: its icon, and its value, or its name with an example of what to type. */
function Face(props: {
  readonly icon: IconName;
  readonly text: string;
  readonly example: string;
  readonly set: boolean;
}): ReactElement {
  return (
    <>
      <Icon name={props.icon} />
      <span className="menu-label" aria-hidden="true">
        {props.text}
      </span>
      {props.set ? null : (
        <i className="example" aria-hidden="true">
          {props.example}
        </i>
      )}
    </>
  );
}

/** A field with a fixed set of values: the system's own list, under a face that shows what it is. */
function Choice(props: {
  readonly tokens: readonly LineToken[];
  readonly words: Words;
  readonly field: TaskField;
  readonly name: string;
  readonly icon: IconName;
  /** What it shows; its name where it says nothing yet. */
  readonly text: string;
  readonly set: boolean;
  readonly value: string;
  readonly options: readonly (readonly [string, string])[];
  readonly onChoose: (value: string) => void;
}): ReactElement {
  const { field, name, icon, text, set } = props;
  return (
    <Pick set={set} typed={props.tokens} words={props.words}>
      <span className="pick-face">
        <Face
          icon={icon}
          text={text}
          set={set}
          example={FieldTips.typingExample(field)}
        />
        <select
          aria-label={name}
          title={FieldTips.typingTip(field)}
          data-field={field}
          value={props.value}
          onChange={(event) => {
            props.onChoose(event.target.value);
          }}
        >
          {props.options.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </span>
    </Pick>
  );
}

/** A field whose values can be many: a list with a field that finds the rest. */
function PlaceChoice(
  props: ComponentProps<typeof Choice> & { readonly find: string },
): ReactElement {
  const { field, name, icon, text, set } = props;
  return (
    <Pick set={set} typed={props.tokens} words={props.words}>
      <Menu
        {...(set
          ? { about: name }
          : { example: FieldTips.typingExample(field) })}
        icon={icon}
        className="pick-face"
        field={field}
        tip={FieldTips.typingTip(field)}
        label={text}
        title={`Pick a ${name}`}
        free
      >
        {(close) => (
          <PickList
            label={props.find}
            items={props.options}
            chosen={[props.value]}
            onChoose={(id) => {
              props.onChoose(id);
              close();
            }}
          />
        )}
      </Menu>
    </Pick>
  );
}

/** Some of the settings of the fields. */
type Some<Name extends keyof NewTaskFieldsProps> = {
  readonly [Each in Name]: NewTaskFieldsProps[Each];
};

/** The project and section it goes to. */
function PlacePicks(props: NewTaskFieldsProps): ReactElement {
  const { state } = useController().context();
  const { task, tokens, onPick } = props;
  const projects = new FieldChoices(state).projects();
  const sections = new FieldChoices(state).sections(task.projectId);
  const section = sections.find(({ id }) => id === task.sectionId);
  return (
    <>
      <PlaceChoice
        find="Find a Project"
        field="project"
        name="Project"
        icon="folder"
        text={state.project.get(task.projectId)?.name ?? "Inbox"}
        set
        tokens={FieldSpace.saying(tokens, "project").filter(
          // It always goes somewhere, so there is nothing to take away.
          ({ start }) => !props.written.includes(start),
        )}
        words={props}
        value={task.projectId}
        options={projects.map(({ id, name }) => [id, name])}
        onChoose={(projectId) => {
          onPick({ projectId });
        }}
      />
      {sections.length === 0 ? null : (
        <PlaceChoice
          find="Find a Section"
          field="section"
          name="Section"
          icon="rows"
          text={section?.name ?? "Section"}
          set={section !== undefined}
          tokens={FieldSpace.saying(tokens, "section")}
          words={props}
          value={section?.id ?? ""}
          options={[
            ["", "No Section"],
            ...sections.map(({ id, name }) => [id, name] as const),
          ]}
          onChoose={(id) => {
            onPick({ sectionId: id === "" ? null : id });
          }}
        />
      )}
    </>
  );
}

/** How much it matters. */
function PriorityPick(props: NewTaskFieldsProps): ReactElement {
  const { task, tokens, onPick } = props;
  return (
    <Choice
      field="priority"
      name="Priority"
      icon="flag"
      text={
        task.priority < 4 ? `Priority ${String(task.priority)}` : "Priority"
      }
      set={task.priority < 4}
      tokens={FieldSpace.saying(tokens, "priority")}
      words={props}
      value={String(task.priority)}
      options={FieldChoices.priorities.map((value) => [
        String(value),
        `Priority ${String(value)}`,
      ])}
      onChoose={(chosen) => {
        onPick({
          priority: FieldChoices.priorities.find(
            (value) => String(value) === chosen,
          ),
        });
      }}
    />
  );
}

/** Who it is for, in a project with other people. */
function AssigneePick(props: NewTaskFieldsProps): ReactElement | null {
  const { state } = useController().context();
  const { task, tokens, onPick } = props;
  const members = new Access(state).membersOf(task.projectId);
  if (members.length === 0) {
    return null;
  }
  return (
    <Choice
      field="assignee"
      name="Assignee"
      icon="person"
      text={new People(state).assigneeName(task) ?? "Assignee"}
      set={task.assigneeId !== null}
      tokens={FieldSpace.saying(tokens, "assignee")}
      words={props}
      value={task.assigneeId ?? ""}
      options={[
        ["", "Anyone"],
        ...members.map(({ userId, name }) => [userId, name] as const),
      ]}
      onChoose={(userId) => {
        onPick({ assigneeId: userId === "" ? null : userId });
      }}
    />
  );
}

/** When it is planned, for how long, and how it repeats. */
function DatePick(props: NewTaskFieldsProps): ReactElement {
  const context = useController().context();
  const dates = useDates();
  const { task, tokens, onPick } = props;
  const text = FieldSpace.planned(task, dates, context.now);
  return (
    <Pick
      set={text !== null}
      typed={FieldSpace.saying(tokens, "due", "duration")}
      words={props}
    >
      <Menu
        {...(text === null
          ? { example: FieldTips.typingExample("due") }
          : { about: "Date" })}
        icon="calendar"
        className="pick-face"
        field="due"
        tip={FieldTips.typingTip("due")}
        label={text ?? "Date"}
        title="Pick a Date"
        wide
        free
      >
        {(close) => (
          <DatePicker
            label="Date"
            value={task.due}
            timed
            repeats
            none="No Date"
            length={{
              minutes: task.durationMinutes,
              onChange: (durationMinutes) => {
                onPick({ durationMinutes });
              },
            }}
            onDone={close}
            onPick={(change) => {
              onPick(
                NewTasks.picksIn(
                  new FieldActions(context).changeDue(task, change),
                ),
              );
              // A day is often only the start; what is typed says it all.
              if (change.kind === "due" || change.kind === "none") {
                close();
              }
            }}
          />
        )}
      </Menu>
    </Pick>
  );
}

/** The last day it can be done. */
function DeadlinePick(props: NewTaskFieldsProps): ReactElement {
  const context = useController().context();
  const dates = useDates();
  const { task, tokens, onPick } = props;
  const { deadline } = task;
  return (
    <Pick
      set={deadline !== null}
      typed={FieldSpace.saying(tokens, "deadline")}
      words={props}
    >
      <Menu
        {...(deadline === null
          ? { example: FieldTips.typingExample("deadline") }
          : { about: "Deadline" })}
        icon="hourglass"
        className="pick-face"
        field="deadline"
        tip={FieldTips.typingTip("deadline")}
        label={
          deadline === null
            ? "Deadline"
            : dates.label(
                Dates.parse(deadline),
                new ReadingContexts(context.state).localDate(context.now),
              )
        }
        title="Pick a Deadline"
        wide
        free
      >
        {(close) => (
          <DatePicker
            label="Deadline"
            value={deadline === null ? null : { date: deadline, time: null }}
            timed={false}
            repeats={false}
            none="No Deadline"
            onPick={(change) => {
              onPick(
                NewTasks.picksIn(
                  new FieldActions(context).changeDeadline(task, change),
                ),
              );
              close();
            }}
          />
        )}
      </Menu>
    </Pick>
  );
}

/** One of several values, which can be taken away. */
function Value(props: {
  readonly icon: IconName;
  readonly text: string;
  readonly typed: LineToken | undefined;
  readonly words: Words;
  readonly onRemove: () => void;
}): ReactElement {
  const { icon, text, typed } = props;
  return (
    <Pick set typed={typed === undefined ? [] : [typed]} words={props.words}>
      <span className="pick-face">
        <Icon name={icon} />
        <span className="menu-label">{text}</span>
      </span>
      {typed === undefined ? (
        <button
          type="button"
          className="pick-end"
          aria-label={`Remove ${text}`}
          title="Remove"
          onClick={props.onRemove}
        >
          <Icon name="close" />
        </button>
      ) : null}
    </Pick>
  );
}

/** When to be reminded: each reminder, then a button for one more. */
function ReminderPicks(props: NewTaskFieldsProps): ReactElement {
  const dates = useDates();
  const { task, tokens, picks, onPick } = props;
  const reminders = task.reminders ?? [];
  const typed = FieldSpace.saying(tokens, "reminder");
  // Those that were picked come first.
  const own = picks.reminders?.length ?? 0;
  return (
    <>
      {reminders.map((reminder, index) => (
        <Value
          key={index}
          icon="bell"
          text={FieldChoices.reminderText(reminder, dates)}
          typed={typed[index - own]}
          words={props}
          onRemove={() => {
            onPick({ reminders: reminders.toSpliced(index, 1) });
          }}
        />
      ))}
      <Pick set={false}>
        <Menu
          icon="bell"
          example={FieldTips.typingExample("reminders")}
          className="pick-face"
          label="Reminder"
          field="reminders"
          tip={FieldTips.typingTip("reminders")}
          title="Pick a Reminder"
          wide
          free
        >
          {(close) => (
            <ReminderPicker
              timed={(task.due?.time ?? null) !== null}
              onPick={(reminder) => {
                onPick({ reminders: [...reminders, reminder] });
                close();
              }}
            />
          )}
        </Menu>
      </Pick>
    </>
  );
}

/** Its labels, then a button for one more. */
function LabelPicks(props: NewTaskFieldsProps): ReactElement {
  const { state } = useController().context();
  const { task, tokens, onPick } = props;
  const typed = FieldSpace.saying(tokens, "label");
  const toggle = (name: string): void => {
    const lower = name.toLowerCase();
    const rest = task.labels.filter((label) => label.toLowerCase() !== lower);
    onPick({
      labels: rest.length < task.labels.length ? rest : [...task.labels, name],
    });
  };
  return (
    <>
      {task.labels.map((name) => (
        <Value
          key={name}
          icon="tag"
          text={name}
          typed={typed.find(
            ({ text }) => text.toLowerCase() === `@${name.toLowerCase()}`,
          )}
          words={props}
          onRemove={() => {
            toggle(name);
          }}
        />
      ))}
      <Pick set={false}>
        <Menu
          icon="tag"
          example={FieldTips.typingExample("labels")}
          className="pick-face"
          label="Label"
          field="labels"
          tip={FieldTips.typingTip("labels")}
          title="Pick Labels"
          wide
          free
        >
          {() => (
            <LabelPicker state={state} chosen={task.labels} onToggle={toggle} />
          )}
        </Menu>
      </Pick>
    </>
  );
}

/** What the fields under a line say, and how many there is room for. */
class FieldSpace {
  /** The least that a row of fields shows: all of it, no examples, and then only the icons of what is not set. */
  static readonly #fits = ["all", "names", "icons"] as const;

  /** The parts of the line that say something of a kind. */
  static saying(
    tokens: readonly LineToken[],
    ...kinds: readonly TokenKind[]
  ): readonly LineToken[] {
    return tokens.filter(({ kind }) => kinds.includes(kind));
  }

  /** When it is planned, the way it is typed: "Tomorrow 9am ↻, 30 minutes"; null when it is not. */
  static planned(task: Task, dates: DateText, now: Date): string | null {
    const { due, durationMinutes: length } = task;
    const today = dates.dayOf(now);
    const when = due === null ? null : dates.due(due, today);
    const parts = [
      when === null ? null : `${when.text}${when.recurring ? " ↻" : ""}`,
      length === null ? null : FieldChoices.lengthText(length),
    ].filter((part) => part !== null);
    return parts.length === 0 ? null : parts.join(", ");
  }

  /** Show as much of a row as there is room for. */
  static fit(row: HTMLElement | null): void {
    if (row === null) {
      return;
    }
    for (const each of FieldSpace.#fits) {
      row.dataset["fit"] = each;
      if (row.scrollWidth <= row.clientWidth) {
        return;
      }
    }
    // Several labels or reminders can take more than a row, and are all shown.
    row.dataset["fit"] = "rows";
  }
}

/** Keep the fields on one row, by saying less of those that are not set where there is no room. */
function useFit(row: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    FieldSpace.fit(row.current);
  });
  useEffect(() => {
    const element = row.current;
    const watcher = new ResizeObserver(() => {
      FieldSpace.fit(element);
    });
    if (element !== null) {
      watcher.observe(element);
    }
    return () => {
      watcher.disconnect();
    };
  }, [row]);
}

/** Every field of a new task, in the order its details have later. */
export function NewTaskFields(props: NewTaskFieldsProps): ReactElement {
  const { task, tokens, onFollow } = props;
  const row = useRef<HTMLDivElement>(null);
  useFit(row);
  return (
    <div
      className="picks"
      role="group"
      aria-label="New Task Details"
      ref={row}
      onPaste={props.onPaste}
    >
      {task.uncompletable ? (
        <Pick
          set
          typed={FieldSpace.saying(tokens, "uncompletable")}
          words={props}
        >
          <span className="pick-face">
            <Icon name="text" />
            <span className="menu-label">Note</span>
          </span>
        </Pick>
      ) : null}
      <PlacePicks {...props} />
      <PriorityPick {...props} />
      <AssigneePick {...props} />
      <DatePick {...props} />
      <DeadlinePick {...props} />
      <ReminderPicks {...props} />
      <LabelPicks {...props} />
      {props.onDivide === undefined ? null : (
        <Pick set={false}>
          <button
            type="button"
            className="pick-face"
            aria-label="Add Sub-Task"
            title="Add sub-tasks, one line each"
            onClick={props.onDivide}
          >
            <Icon name="steps" />
            <span className="menu-label">Sub-task</span>
          </button>
        </Pick>
      )}
      <Pick set={false}>
        <label className="pick-face" title="Attach files, or paste them">
          <Icon name="clip" />
          <span className="menu-label">Attach</span>
          <input
            type="file"
            multiple
            className="visually-hidden"
            aria-label="Attach Files"
            onChange={(event) => {
              props.onAttach(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
        </label>
      </Pick>
      <a
        className="icon-button picks-end"
        href={Routes.hashOf({ kind: "help" })}
        aria-label="Typing Shortcuts"
        title="Typing Shortcuts"
        onClick={onFollow}
      >
        <Icon name="help" />
      </a>
    </div>
  );
}
