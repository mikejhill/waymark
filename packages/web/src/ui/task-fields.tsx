/** @file A task's fields, one to a row, each with a control of its own (P1, P4): where it belongs, then when it is due. */

import type { ReactElement, ReactNode } from "react";

import {
  compareDates,
  formatRecurrence,
  formatTimeShort,
  parseIsoDate,
  parseTime,
  type Due,
  type PlainDate,
  type Priority,
  type Task,
} from "@waymark/core";
import { membersOf, type WorkspaceState } from "@waymark/sync";

import {
  assign,
  assigneeName,
  changeDeadline,
  changeDue,
  DURATIONS,
  fieldTip,
  lengthText,
  moveToProject,
  moveToSection,
  PRIORITIES,
  projectChoices,
  reminderText,
  sectionChoices,
  setPriority,
  toggleLabel,
  updateTask,
  type DateText,
  type TaskField,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { DatePicker } from "./date-picker.js";
import { useDates } from "./dates.js";
import { LabelPicker } from "./label-picker.js";
import { Menu } from "./menu.js";
import { ReminderPicker } from "./reminder-picker.js";

/** What every field needs. */
export interface FieldProps {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  readonly editable: boolean;
}

/** A field's name, and its control beside it. */
function Row(props: {
  readonly field: TaskField;
  readonly name: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="prop">
      <span className="prop-name" title={fieldTip(props.field)}>
        {props.name}
      </span>
      <div className="prop-value">{props.children}</div>
    </div>
  );
}

/** A field with a fixed set of values, or only its value for someone who may not change it. */
function Choice(props: {
  readonly field: TaskField;
  readonly name: string;
  readonly value: string;
  readonly options: readonly (readonly [string, string])[];
  readonly editable: boolean;
  readonly onChoose: (value: string) => void;
}): ReactElement {
  const { field, name, value, options } = props;
  const text = options.find(([id]) => id === value)?.[1] ?? "None";
  return (
    <Row field={field} name={name}>
      {props.editable ? (
        <select
          aria-label={name}
          title={fieldTip(field)}
          data-field={field}
          value={value}
          onChange={(event) => {
            props.onChoose(event.target.value);
          }}
          onKeyDown={(event) => {
            // So that the keys are for the task again.
            if (event.key === "Escape") {
              event.currentTarget.blur();
            }
          }}
        >
          {options.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <span className="prop-text">{text}</span>
      )}
    </Row>
  );
}

/** When a task is due, in full: "Tomorrow · Sat, Dec 19, 9am", with how it repeats. */
function dueInFull(due: Due, dates: DateText, today: PlainDate): string {
  const day = dates.heading(parseIsoDate(due.date), today);
  if (due.recurrence !== null) {
    return `${day}, ${formatRecurrence(due.recurrence, due)}`;
  }
  return due.time === null
    ? day
    : `${day}, ${formatTimeShort(parseTime(due.time))}`;
}

/** Whether an open task's date has passed. */
function isPast(
  task: Task,
  date: string | undefined,
  today: PlainDate,
): boolean {
  return (
    date !== undefined &&
    task.completedAt === null &&
    compareDates(parseIsoDate(date), today) < 0
  );
}

/** When the task is due. */
function DueField(props: FieldProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  const { task, today } = props;
  const text = task.due === null ? "None" : dueInFull(task.due, dates, today);
  const late = isPast(task, task.due?.date, today) ? " tone-overdue" : "";
  if (!props.editable) {
    return (
      <Row field="due" name="Due Date">
        <span className={`prop-text${late}`}>{text}</span>
      </Row>
    );
  }
  return (
    <Row field="due" name="Due Date">
      <Menu
        className={`value${late}`}
        about="Due Date"
        field="due"
        tip={fieldTip("due")}
        label={text}
        title="Pick a Due Date"
        wide
      >
        {(close) => (
          <DatePicker
            label="Due Date"
            value={task.due}
            timed
            repeats
            none="No Date"
            onPick={(change) => {
              controller.run(
                changeDue(controller.context(), task, change),
                "Changed the due date",
              );
              if (change.kind !== "time") {
                close();
              }
            }}
          />
        )}
      </Menu>
    </Row>
  );
}

/** The day the task must be done by. */
function DeadlineField(props: FieldProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  const { task, today } = props;
  const { deadline } = task;
  const text =
    deadline === null ? "None" : dates.heading(parseIsoDate(deadline), today);
  const late = isPast(task, deadline ?? undefined, today)
    ? " tone-overdue"
    : "";
  if (!props.editable) {
    return (
      <Row field="deadline" name="Deadline">
        <span className={`prop-text${late}`}>{text}</span>
      </Row>
    );
  }
  return (
    <Row field="deadline" name="Deadline">
      <Menu
        className={`value${late}`}
        about="Deadline"
        field="deadline"
        tip={fieldTip("deadline")}
        label={text}
        title="Pick a Deadline"
        wide
      >
        {(close) => (
          <DatePicker
            label="Deadline"
            value={deadline === null ? null : { date: deadline, time: null }}
            timed={false}
            repeats={false}
            none="No Deadline"
            onPick={(change) => {
              controller.run(
                changeDeadline(controller.context(), task, change),
                "Changed the deadline",
              );
              close();
            }}
          />
        )}
      </Menu>
    </Row>
  );
}

/** How important the task is. */
function PriorityField(props: FieldProps): ReactElement {
  const controller = useController();
  const { task } = props;
  return (
    <Choice
      field="priority"
      name="Priority"
      value={String(task.priority)}
      options={PRIORITIES.map((value: Priority) => [
        String(value),
        `Priority ${String(value)}`,
      ])}
      editable={props.editable}
      onChoose={(chosen) => {
        const priority = PRIORITIES.find((value) => String(value) === chosen);
        if (priority !== undefined) {
          controller.run(
            setPriority(controller.context(), task, priority),
            "Changed the priority",
          );
        }
      }}
    />
  );
}

/** The task this one is part of, which says where it is. */
function ParentField(props: { readonly parent: Task }): ReactElement {
  const controller = useController();
  const { parent } = props;
  return (
    <Row field="parent" name="Part Of">
      <button
        type="button"
        className="value"
        title={fieldTip("parent")}
        onClick={() => {
          controller.openTask(parent.id);
        }}
      >
        {parent.title}
      </button>
    </Row>
  );
}

/** The project and section the task is in; a sub-task is where its task is. */
function PlaceFields(props: FieldProps): ReactElement {
  const controller = useController();
  const { task, state, editable } = props;
  const parent =
    task.parentId === null ? undefined : state.task.get(task.parentId);
  if (parent !== undefined) {
    return <ParentField parent={parent} />;
  }
  const own = state.project.get(task.projectId);
  const choices = projectChoices(state);
  const projects =
    own === undefined || choices.includes(own) ? choices : [own, ...choices];
  const sections = sectionChoices(state, task.projectId);
  return (
    <>
      <Choice
        field="project"
        name="Project"
        value={task.projectId}
        options={projects.map(({ id, name }) => [id, name])}
        editable={editable}
        onChoose={(projectId) => {
          controller.run(
            moveToProject(controller.context(), task, projectId),
            "Moved task",
          );
        }}
      />
      {sections.length === 0 ? null : (
        <Choice
          field="section"
          name="Section"
          value={task.sectionId ?? ""}
          options={[
            ["", "No Section"],
            ...sections.map(({ id, name }) => [id, name] as const),
          ]}
          editable={editable}
          onChoose={(id) => {
            controller.run(
              moveToSection(controller.context(), task, id === "" ? null : id),
              "Moved task",
            );
          }}
        />
      )}
    </>
  );
}

/** Values that can be taken away one at a time. */
function Removable(props: {
  readonly items: readonly { readonly key: string; readonly text: string }[];
  readonly editable: boolean;
  readonly onRemove: (index: number) => void;
}): ReactElement | null {
  if (props.items.length === 0) {
    return props.editable ? null : <span className="prop-text">None</span>;
  }
  return (
    <ul className="chips">
      {props.items.map(({ key, text }, index) => (
        <li key={key}>
          {props.editable ? (
            <button
              type="button"
              className="chip"
              aria-label={`Remove ${text}`}
              title={`Remove ${text}`}
              onClick={() => {
                props.onRemove(index);
              }}
            >
              {text} <span aria-hidden="true">×</span>
            </button>
          ) : (
            <span className="chip">{text}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The task's labels. */
function LabelsField(props: FieldProps): ReactElement {
  const controller = useController();
  const { task, state, editable } = props;
  const toggle = (name: string): void => {
    controller.run(
      toggleLabel(controller.context(), task, name),
      "Changed the labels",
    );
  };
  return (
    <Row field="labels" name="Labels">
      <Removable
        items={task.labels.map((name) => ({ key: name, text: `@${name}` }))}
        editable={editable}
        onRemove={(index) => {
          toggle(task.labels[index] ?? "");
        }}
      />
      {editable ? (
        <Menu
          className="value add"
          icon="plus"
          label="Add Label"
          field="labels"
          tip={fieldTip("labels")}
          title="Pick Labels"
          wide
        >
          {() => (
            <LabelPicker state={state} chosen={task.labels} onToggle={toggle} />
          )}
        </Menu>
      ) : null}
    </Row>
  );
}

/** When to remind about the task. */
function RemindersField(props: FieldProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  const { task, editable } = props;
  const reminders = task.reminders ?? [];
  const save = (next: typeof reminders): void => {
    controller.run(
      updateTask(controller.context(), task, { reminders: next }),
      "Changed the reminders",
    );
  };
  return (
    <Row field="reminders" name="Reminders">
      <Removable
        items={reminders.map((reminder) => ({
          key: JSON.stringify(reminder),
          text: reminderText(reminder, dates),
        }))}
        editable={editable}
        onRemove={(removed) => {
          save(reminders.filter((_, index) => index !== removed));
        }}
      />
      {editable ? (
        <Menu
          className="value add"
          icon="plus"
          label="Add Reminder"
          field="reminders"
          tip={fieldTip("reminders")}
          title="Pick a Reminder"
          wide
        >
          {(close) => (
            <ReminderPicker
              timed={(task.due?.time ?? null) !== null}
              onPick={(reminder) => {
                const key = JSON.stringify(reminder);
                if (!reminders.some((each) => JSON.stringify(each) === key)) {
                  save([...reminders, reminder]);
                }
                close();
              }}
            />
          )}
        </Menu>
      ) : null}
    </Row>
  );
}

/** How long the task takes. Only a task with a time of day needs to say, as only a calendar shows it. */
function DurationField(props: FieldProps): ReactElement | null {
  const controller = useController();
  const { task } = props;
  const current = task.durationMinutes;
  if (current === null && (task.due?.time ?? null) === null) {
    return null;
  }
  const lengths = [
    ...new Set([...DURATIONS, ...(current === null ? [] : [current])]),
  ].sort((a, b) => a - b);
  return (
    <Choice
      field="duration"
      name="Duration"
      value={current === null ? "" : String(current)}
      options={[
        ["", "None"],
        ...lengths.map(
          (minutes) => [String(minutes), lengthText(minutes)] as const,
        ),
      ]}
      editable={props.editable}
      onChoose={(value) => {
        controller.run(
          updateTask(controller.context(), task, {
            durationMinutes: value === "" ? null : Number(value),
          }),
          "Changed the duration",
        );
      }}
    />
  );
}

/** Who the task is for; shown only in a shared project. */
function AssigneeField(props: FieldProps): ReactElement | null {
  const controller = useController();
  const { task, state } = props;
  const members = membersOf(state, task.projectId);
  if (members.length === 0) {
    return null;
  }
  const named = assigneeName(state, task);
  return (
    <Choice
      field="assignee"
      name="Assignee"
      value={named === null ? "" : (task.assigneeId ?? "")}
      options={[
        ["", "Anyone"],
        ...members.map((member) => [member.userId, member.name] as const),
      ]}
      editable={props.editable}
      onChoose={(userId) => {
        controller.run(
          assign(controller.context(), task, userId === "" ? null : userId),
          "Changed assignee",
        );
      }}
    />
  );
}

/** Every field of a task besides its title and description. */
export function TaskFields(props: FieldProps): ReactElement {
  return (
    <div className="props" role="group" aria-label="Details">
      <PlaceFields {...props} />
      <PriorityField {...props} />
      <AssigneeField {...props} />
      <LabelsField {...props} />
      <DueField {...props} />
      <DeadlineField {...props} />
      <RemindersField {...props} />
      <DurationField {...props} />
    </div>
  );
}
