/** @file The fields under a new task: each shows what it will be and what to type for it, and can be picked instead (P1). */

import type { ReactElement, ReactNode } from "react";

import {
  parseIsoDate,
  type LineToken,
  type Task,
  type TokenKind,
} from "@waymark/core";
import { localDate, membersOf } from "@waymark/sync";

import {
  assigneeName,
  changeDeadline,
  changeDue,
  typingTip,
  hashOf,
  lengthText,
  picksIn,
  PRIORITIES,
  projectChoices,
  reminderText,
  sectionChoices,
  type DateText,
  type Picks,
  type TaskField,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { DatePicker } from "./date-picker.js";
import { useDates } from "./dates.js";
import { Icon } from "./icons.js";
import { LabelPicker } from "./label-picker.js";
import { Menu } from "./menu.js";
import { ReminderPicker } from "./reminder-picker.js";

/** Settings of the fields. */
export interface NewTaskFieldsProps {
  /** The task as it would be added now. */
  readonly task: Task;
  /** What its line says. */
  readonly tokens: readonly LineToken[];
  readonly picks: Picks;
  readonly onPick: (change: Picks) => void;
  /** Keeps parts of the line as plain text. */
  readonly onKeepAsText: (tokens: readonly LineToken[]) => void;
  /** Called when the reader goes to Help. */
  readonly onFollow?: () => void;
  /** What else stands at the end of the row. */
  readonly end?: ReactNode;
}

/** The parts of the line that say something of a kind. */
function saying(
  tokens: readonly LineToken[],
  ...kinds: readonly TokenKind[]
): readonly LineToken[] {
  return tokens.filter(({ kind }) => kinds.includes(kind));
}

/** One field: its button, and for what was typed, a way to have the words back. */
function Pick(props: {
  readonly children: ReactNode;
  /** Whether it says something that is not simply the usual. */
  readonly set: boolean;
  readonly typed?: readonly LineToken[];
  readonly onKeepAsText?: NewTaskFieldsProps["onKeepAsText"];
}): ReactElement {
  const { typed = [], onKeepAsText } = props;
  const words = typed.map(({ text }) => text.trim()).join(" ");
  return (
    <span className={`pick${props.set ? " set" : ""}`}>
      {props.children}
      {words === "" ? null : (
        <button
          type="button"
          className="pick-end"
          aria-label={`Keep “${words}” as Text`}
          title="Keep as Text"
          onClick={() => {
            onKeepAsText?.(typed);
          }}
        >
          ×
        </button>
      )}
    </span>
  );
}

/** A field with a fixed set of values: the system's own list, under a face that shows the sign. */
function Choice(
  props: Some<"tokens" | "onKeepAsText"> & {
    readonly field: TaskField;
    readonly name: string;
    readonly sign: string;
    /** What it shows; its name where it says nothing yet. */
    readonly text: string;
    readonly set: boolean;
    readonly value: string;
    readonly options: readonly (readonly [string, string])[];
    readonly onChoose: (value: string) => void;
  },
): ReactElement {
  const { field, name } = props;
  return (
    <Pick
      set={props.set}
      typed={props.tokens}
      onKeepAsText={props.onKeepAsText}
    >
      <span className="pick-face">
        <span className="sign" aria-hidden="true">
          {props.sign}
        </span>
        <span aria-hidden="true">{props.text}</span>
        <select
          aria-label={name}
          title={typingTip(field)}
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

/** Some of the settings of the fields. */
type Some<Name extends keyof NewTaskFieldsProps> = {
  readonly [Each in Name]: NewTaskFieldsProps[Each];
};

/** The project and section it goes to. */
function PlacePicks(props: NewTaskFieldsProps): ReactElement {
  const { state } = useController().context();
  const { task, tokens, onPick, onKeepAsText } = props;
  const projects = projectChoices(state);
  const sections = sectionChoices(state, task.projectId);
  const section = sections.find(({ id }) => id === task.sectionId);
  return (
    <>
      <Choice
        field="project"
        name="Project"
        sign="#"
        text={state.project.get(task.projectId)?.name ?? "Inbox"}
        set
        tokens={saying(tokens, "project")}
        onKeepAsText={onKeepAsText}
        value={task.projectId}
        options={projects.map(({ id, name }) => [id, name])}
        onChoose={(projectId) => {
          onPick({ projectId });
        }}
      />
      {sections.length === 0 ? null : (
        <Choice
          field="section"
          name="Section"
          sign="/"
          text={section?.name ?? "Section"}
          set={section !== undefined}
          tokens={saying(tokens, "section")}
          onKeepAsText={onKeepAsText}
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
  const { task, tokens, onPick, onKeepAsText } = props;
  return (
    <Choice
      field="priority"
      name="Priority"
      sign={`p${String(task.priority)}`}
      text="Priority"
      set={task.priority < 4}
      tokens={saying(tokens, "priority")}
      onKeepAsText={onKeepAsText}
      value={String(task.priority)}
      options={PRIORITIES.map((value) => [
        String(value),
        `Priority ${String(value)}`,
      ])}
      onChoose={(chosen) => {
        onPick({
          priority: PRIORITIES.find((value) => String(value) === chosen),
        });
      }}
    />
  );
}

/** Who it is for, in a project with other people. */
function AssigneePick(props: NewTaskFieldsProps): ReactElement | null {
  const { state } = useController().context();
  const { task, tokens, onPick, onKeepAsText } = props;
  const members = membersOf(state, task.projectId);
  if (members.length === 0) {
    return null;
  }
  return (
    <Choice
      field="assignee"
      name="Assignee"
      sign="+"
      text={assigneeName(state, task) ?? "Assignee"}
      set={task.assigneeId !== null}
      tokens={saying(tokens, "assignee")}
      onKeepAsText={onKeepAsText}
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

/** When it is planned, the way it is typed: "Tomorrow 9am ↻, 30 minutes"; null when it is not. */
function planned(task: Task, dates: DateText, now: Date): string | null {
  const { due, durationMinutes: length } = task;
  const today = dates.dayOf(now);
  const when = due === null ? null : dates.due(due, today);
  const parts = [
    when === null ? null : `${when.text}${when.recurring ? " ↻" : ""}`,
    length === null ? null : lengthText(length),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

/** When it is planned, for how long, and how it repeats. */
function DatePick(props: NewTaskFieldsProps): ReactElement {
  const context = useController().context();
  const dates = useDates();
  const { task, tokens, onPick, onKeepAsText } = props;
  const text = planned(task, dates, context.now);
  return (
    <Pick
      set={text !== null}
      typed={saying(tokens, "due", "duration")}
      onKeepAsText={onKeepAsText}
    >
      <Menu
        {...(text === null ? { sign: "fri 9am" } : { about: "Date" })}
        className="pick-face"
        field="due"
        tip={typingTip("due")}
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
              onPick(picksIn(changeDue(context, task, change)));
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
  const { task, tokens, onPick, onKeepAsText } = props;
  const { deadline } = task;
  return (
    <Pick
      set={deadline !== null}
      typed={saying(tokens, "deadline")}
      onKeepAsText={onKeepAsText}
    >
      <Menu
        {...(deadline === null ? {} : { about: "Deadline" })}
        sign="{ }"
        className="pick-face"
        field="deadline"
        tip={typingTip("deadline")}
        label={
          deadline === null
            ? "Deadline"
            : dates.label(
                parseIsoDate(deadline),
                localDate(context.state, context.now),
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
              onPick(picksIn(changeDeadline(context, task, change)));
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
  readonly sign: string;
  readonly text: string;
  readonly typed: LineToken | undefined;
  readonly onKeepAsText: NewTaskFieldsProps["onKeepAsText"];
  readonly onRemove: () => void;
}): ReactElement {
  const { sign, text, typed } = props;
  return (
    <Pick
      set
      typed={typed === undefined ? [] : [typed]}
      onKeepAsText={props.onKeepAsText}
    >
      <span className="pick-face">
        <span className="sign">{sign}</span>
        {text}
      </span>
      {typed === undefined ? (
        <button
          type="button"
          className="pick-end"
          aria-label={`Remove ${text}`}
          title="Remove"
          onClick={props.onRemove}
        >
          ×
        </button>
      ) : null}
    </Pick>
  );
}

/** When to be reminded: each reminder, then a button for one more. */
function ReminderPicks(props: NewTaskFieldsProps): ReactElement {
  const dates = useDates();
  const { task, tokens, picks, onPick, onKeepAsText } = props;
  const reminders = task.reminders ?? [];
  const typed = saying(tokens, "reminder");
  // Those that were picked come first.
  const own = picks.reminders?.length ?? 0;
  return (
    <>
      {reminders.map((reminder, index) => (
        <Value
          key={index}
          sign="!"
          text={reminderText(reminder, dates)}
          typed={typed[index - own]}
          onKeepAsText={onKeepAsText}
          onRemove={() => {
            onPick({ reminders: reminders.toSpliced(index, 1) });
          }}
        />
      ))}
      <Pick set={false}>
        <Menu
          sign="!"
          className="pick-face"
          label="Reminder"
          field="reminders"
          tip={typingTip("reminders")}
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
  const { task, tokens, onPick, onKeepAsText } = props;
  const typed = saying(tokens, "label");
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
          sign="@"
          text={name}
          typed={typed.find(
            ({ text }) => text.toLowerCase() === `@${name.toLowerCase()}`,
          )}
          onKeepAsText={onKeepAsText}
          onRemove={() => {
            toggle(name);
          }}
        />
      ))}
      <Pick set={false}>
        <Menu
          sign="@"
          className="pick-face"
          label="Label"
          field="labels"
          tip={typingTip("labels")}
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

/** Every field of a new task, in the order its details have later. */
export function NewTaskFields(props: NewTaskFieldsProps): ReactElement {
  const { task, tokens, onKeepAsText } = props;
  return (
    <div className="picks" role="group" aria-label="New Task Details">
      {task.uncompletable ? (
        <Pick
          set
          typed={saying(tokens, "uncompletable")}
          onKeepAsText={onKeepAsText}
        >
          <span className="pick-face">
            <span className="sign">*</span>Note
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
      <span className="picks-end">
        <a
          className="icon-button"
          href={hashOf({ kind: "help" })}
          aria-label="More Ways to Type"
          title="More Ways to Type"
          onClick={props.onFollow}
        >
          <Icon name="help" />
        </a>
        {props.end}
      </span>
    </div>
  );
}
