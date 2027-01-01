/** @file A task's fields, one to a row, each with a control of its own (P1, P4): where it belongs, then when it is planned. */

import {
  Dates,
  TimeOfDay,
  type PlainDate,
  type Priority,
  type Task,
} from "@waymark/core";
import { Access, type WorkspaceState } from "@waymark/sync";
import { useContext, type ReactElement, type ReactNode } from "react";

import {
  FieldActions,
  FieldChoices,
  FieldTips,
  MoveActions,
  People,
  RepeatText,
  TaskActions,
  type DateText,
  type KeyedField,
  type TaskField,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { LabelPicker } from "./LabelPicker.tsx";
import { DatePicker, ReminderPicker } from "./LaterPanes.tsx";
import { LoneMenuContext, Menu } from "./Menu.tsx";
import { PickList, type PickItem } from "./PickList.tsx";
import { TitleText } from "./TitleText.tsx";

/** What every field needs. */
export interface FieldProps {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly today: PlainDate;
  readonly editable: boolean;
}

/** The icon of each field, the same as in the list and while adding a task. */
const FIELD_ICONS: Readonly<
  Record<Exclude<TaskField, "title" | "description" | "duration">, IconName>
> = {
  project: "folder",
  section: "rows",
  priority: "flag",
  assignee: "person",
  due: "calendar",
  deadline: "hourglass",
  reminders: "bell",
  labels: "tag",
  parent: "steps",
};

/** A field's name, and its control beside it. */
function Row(props: {
  readonly field: keyof typeof FIELD_ICONS;
  readonly name: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="prop">
      <span className="prop-name" title={FieldTips.of(props.field)}>
        <Icon name={FIELD_ICONS[props.field]} />
        {props.name}
      </span>
      <div className="prop-value">{props.children}</div>
    </div>
  );
}

/** A field with a set of values to pick from, or only its value for someone who may not change it. */
function Choice(props: {
  readonly field: keyof typeof FIELD_ICONS;
  readonly name: string;
  /** What the field that finds one among many is called. */
  readonly find: string;
  readonly value: string;
  readonly options: readonly PickItem[];
  readonly editable: boolean;
  readonly onChoose: (value: string) => void;
}): ReactElement {
  const { field, name, value, options } = props;
  const text = options.find(([id]) => id === value)?.[1] ?? "None";
  return (
    <Row field={field} name={name}>
      {props.editable ? (
        <Menu
          className="value"
          about={name}
          field={field}
          tip={FieldTips.of(field)}
          label={text}
          title={`Pick ${/^[AEIOU]/.test(name) ? "an" : "a"} ${name}`}
        >
          {(close) => (
            <PickList
              label={props.find}
              items={options}
              chosen={[value]}
              onChoose={(id) => {
                close();
                if (id !== value) {
                  props.onChoose(id);
                }
              }}
            />
          )}
        </Menu>
      ) : (
        <span className="prop-text">{text}</span>
      )}
    </Row>
  );
}

/** Says when a task is planned, and whether that is past. */
class TaskDates {
  /** When a task is planned, in full: "Tomorrow · Sat, Dec 19, 9am, 1 hour, every week on Saturday". */
  static inFull(task: Task, dates: DateText, today: PlainDate): string {
    const { due, durationMinutes: length } = task;
    const time = due?.time ?? null;
    const repeat = due?.recurrence ?? null;
    const parts = [
      due === null ? null : dates.heading(Dates.parse(due.date), today),
      time === null ? null : TimeOfDay.formatShort(TimeOfDay.parse(time)),
      length === null ? null : FieldChoices.lengthText(length),
      repeat === null ? null : RepeatText.of(repeat, dates),
    ].filter((part) => part !== null);
    return parts.length === 0 ? "None" : parts.join(", ");
  }

  /** Whether an open task's date has passed. */
  static isPast(
    task: Task,
    date: string | undefined,
    today: PlainDate,
  ): boolean {
    return (
      date !== undefined &&
      task.completedAt === null &&
      Dates.compare(Dates.parse(date), today) < 0
    );
  }
}

/** When the task is planned: its day, time, and length, and how it repeats. */
function DateField(props: FieldProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  // Beside a row, a day is the whole answer; what is typed can say a time with it.
  const isAlone = useContext(LoneMenuContext) !== null;
  const { task, today } = props;
  const text = TaskDates.inFull(task, dates, today);
  const late = TaskDates.isPast(task, task.due?.date, today)
    ? " tone-overdue"
    : "";
  if (!props.editable) {
    return (
      <Row field="due" name="Date">
        <span className={`prop-text${late}`}>{text}</span>
      </Row>
    );
  }
  return (
    <Row field="due" name="Date">
      <Menu
        className={`value${late}`}
        about="Date"
        field="due"
        tip={FieldTips.of("due")}
        label={text}
        title="Pick a Date"
        wide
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
                controller.run(
                  new TaskActions(controller.context()).update(task, {
                    durationMinutes,
                  }),
                  "Changed the duration",
                  { silent: true },
                );
              },
            }}
            onDone={close}
            onPick={(change) => {
              // A day is often only the start; what is typed says it all.
              const done =
                change.kind === "due" ||
                change.kind === "none" ||
                (isAlone && change.kind === "day");
              // While the card is open it shows the change, and a message would be in its way.
              controller.run(
                new FieldActions(controller.context()).changeDue(task, change),
                "Changed the date",
                { silent: !done },
              );
              if (done) {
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
    deadline === null ? "None" : dates.heading(Dates.parse(deadline), today);
  const late = TaskDates.isPast(task, deadline ?? undefined, today)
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
        tip={FieldTips.of("deadline")}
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
                new FieldActions(controller.context()).changeDeadline(
                  task,
                  change,
                ),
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
      find="Find a Priority"
      value={String(task.priority)}
      options={FieldChoices.priorities.map((value: Priority) => [
        String(value),
        `Priority ${String(value)}`,
      ])}
      editable={props.editable}
      onChoose={(chosen) => {
        const priority = FieldChoices.priorities.find(
          (value) => String(value) === chosen,
        );
        if (priority !== undefined) {
          controller.run(
            new TaskActions(controller.context()).setPriority(task, priority),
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
        title={FieldTips.of("parent")}
        onClick={() => {
          controller.openTask(parent.id);
        }}
      >
        <TitleText text={parent.title} />
      </button>
    </Row>
  );
}

/** The project the task is in; a sub-task is where its task is. */
function ProjectField(props: FieldProps): ReactElement {
  const controller = useController();
  const { task, state, editable } = props;
  const own = state.project.get(task.projectId);
  const choices = new FieldChoices(state).projects();
  const projects =
    own === undefined || choices.includes(own) ? choices : [own, ...choices];
  return (
    <Choice
      find="Find a Project"
      field="project"
      name="Project"
      value={task.projectId}
      options={projects.map(({ id, name }) => [id, name])}
      editable={editable}
      onChoose={(projectId) => {
        controller.run(
          new MoveActions(controller.context()).toProject(task, projectId),
          "Moved task",
        );
      }}
    />
  );
}

/** The section the task is in, where its project has any. */
function SectionField(props: FieldProps): ReactElement | null {
  const controller = useController();
  const { task, state, editable } = props;
  const sections = new FieldChoices(state).sections(task.projectId);
  return sections.length === 0 ? null : (
    <Choice
      find="Find a Section"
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
          new FieldActions(controller.context()).moveToSection(
            task,
            id === "" ? null : id,
          ),
          "Moved task",
        );
      }}
    />
  );
}

/** Where the task is: in its project and section, or under its task. */
function PlaceFields(props: FieldProps): ReactElement {
  const { task, state } = props;
  const parent = state.task.get(task.parentId ?? "");
  return parent === undefined ? (
    <>
      <ProjectField {...props} />
      <SectionField {...props} />
    </>
  ) : (
    <ParentField parent={parent} />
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
      new FieldActions(controller.context()).toggleLabel(task, name),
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
          tip={FieldTips.of("labels")}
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
      new TaskActions(controller.context()).update(task, { reminders: next }),
      "Changed the reminders",
    );
  };
  return (
    <Row field="reminders" name="Reminders">
      <Removable
        items={reminders.map((reminder) => ({
          key: JSON.stringify(reminder),
          text: FieldChoices.reminderText(reminder, dates),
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
          tip={FieldTips.of("reminders")}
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

/** Who the task is for; shown only in a shared project. */
function AssigneeField(props: FieldProps): ReactElement | null {
  const controller = useController();
  const { task, state } = props;
  const members = new Access(state).membersOf(task.projectId);
  if (members.length === 0) {
    return null;
  }
  const named = new People(state).assigneeName(task);
  return (
    <Choice
      field="assignee"
      name="Assignee"
      find="Find a Person"
      value={named === null ? "" : (task.assigneeId ?? "")}
      options={[
        ["", "Anyone"],
        ...members.map((member) => [member.userId, member.name] as const),
      ]}
      editable={props.editable}
      onChoose={(userId) => {
        controller.run(
          new MoveActions(controller.context()).assign(
            task,
            userId === "" ? null : userId,
          ),
          "Changed assignee",
        );
      }}
    />
  );
}

/** What shows each field that has a key of its own. */
const FIELDS: Readonly<
  Record<KeyedField, (props: FieldProps) => ReactElement | null>
> = {
  project: ProjectField,
  section: SectionField,
  assignee: AssigneeField,
  labels: LabelsField,
  due: DateField,
  deadline: DeadlineField,
  reminders: RemindersField,
};

/** One field of a task, for a key that changes only that; nothing when the task does not have it. */
export function TaskFieldAlone(
  props: Omit<FieldProps, "editable"> & { readonly field: KeyedField },
): ReactElement | null {
  const { field, ...rest } = props;
  const { task, state } = props;
  const isPlace = field === "project" || field === "section";
  if (
    !new People(state).mayEdit(task.projectId) ||
    (isPlace && task.parentId !== null)
  ) {
    return null;
  }
  const Field = FIELDS[field];
  return <Field {...rest} editable />;
}

/** Every field of a task besides its title and description. */
export function TaskFields(props: FieldProps): ReactElement {
  return (
    <div className="props" role="group" aria-label="Details">
      <PlaceFields {...props} />
      <PriorityField {...props} />
      <AssigneeField {...props} />
      <DateField {...props} />
      <DeadlineField {...props} />
      <RemindersField {...props} />
      <LabelsField {...props} />
    </div>
  );
}
