/** @file The progress screen: goals, streaks, and how far projects are, for people who turn it on. */

import {
  Dates,
  ProgressTracker,
  type DayTally,
  type Period,
  type Streak,
  type Weekday,
} from "@waymark/core";
import {
  AccountSettings,
  type ProgressSetting,
  type WorkspaceState,
} from "@waymark/sync";
import { useEffect, useState, type ReactElement } from "react";

import {
  DateFormats,
  ProgressActions,
  ProgressCounts,
  ReadingContexts,
  Routes,
  type DateText,
  type ProjectProgress,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useSyncStatus } from "./WorkspaceStore.tsx";

/** How much of the past the charts show. */
const DAYS_SHOWN = 14;
const WEEKS_SHOWN = 8;
const WEEK_DAYS = 7;
const MAX_GOAL = 999;

/** The week, Monday first, with the names its days are shown by. */
const WEEKDAYS: readonly (readonly [Weekday, string])[] = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
];

/** What the server counted, read again whenever this device has caught up with it. */
function useTallies(state: WorkspaceState): {
  readonly tallies: readonly DayTally[] | null;
  readonly failed: boolean;
} {
  const { completions } = useController();
  const synced = useSyncStatus().state === "synced";
  const [tallies, setTallies] = useState<readonly DayTally[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    completions().then(
      (read) => {
        if (current) {
          setTallies(read);
          setFailed(false);
        }
      },
      () => {
        if (current) {
          setFailed(true);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [completions, synced, state]);
  return { tallies, failed };
}

/** Says what a day or a week came to. */
class ProgressText {
  /** A count with its noun, such as "1 task" or "3 weeks". */
  static counted(count: number, noun: string): string {
    return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
  }

  /** What a period came to, in words. */
  static describe({ count, goal, rest }: Period): string {
    if (goal > 0 && count < goal && rest) {
      return `${ProgressText.counted(count, "task")}, resting`;
    }
    return goal > 0
      ? `${String(count)} of ${ProgressText.counted(goal, "task")}`
      : ProgressText.counted(count, "task");
  }
}

/** Finished tasks by day or week: one bar each, filled in when the goal was met. */
function Bars(props: {
  readonly title: string;
  readonly periods: readonly Period[];
  readonly dates: DateText;
}): ReactElement {
  const { periods, title } = props;
  const goal = periods.at(-1)?.goal ?? 0;
  const top = Math.max(goal, 1, ...periods.map(({ count }) => count));
  return (
    <figure className="bars">
      <figcaption>
        {title}
        {goal > 0 ? (
          <span className="hint">Dashed line: goal of {goal}</span>
        ) : null}
      </figcaption>
      <ol>
        {periods.map((period, index) => {
          const name = props.dates.short(Dates.parse(period.from));
          const text = `${name}: ${ProgressText.describe(period)}`;
          const met = period.goal > 0 && period.count >= period.goal;
          // Every other label, counted back from the current one, so they never collide.
          const labelled = (periods.length - 1 - index) % 2 === 0;
          return (
            <li key={period.from} title={text}>
              <span className="visually-hidden">{text}</span>
              <span className="bar-track" aria-hidden="true">
                {index === periods.length - 1 && period.count > 0 ? (
                  <span className="bar-value">{period.count}</span>
                ) : null}
                <span
                  className={met ? "tally-bar met" : "tally-bar"}
                  style={{ height: `${String((period.count / top) * 100)}%` }}
                />
              </span>
              <span className="bar-label" aria-hidden="true">
                {labelled ? name : ""}
              </span>
            </li>
          );
        })}
      </ol>
      {goal > 0 ? (
        <div
          className="bar-goal"
          aria-hidden="true"
          style={{ height: `calc(${String(goal / top)} * var(--bars))` }}
        />
      ) : null}
    </figure>
  );
}

/** One period's count against its goal, with the streak it belongs to. */
function Tile(props: {
  readonly title: string;
  readonly period: Period | undefined;
  readonly streak: Streak;
  readonly unit: string;
}): ReactElement {
  const { title, period, streak, unit } = props;
  const count = period?.count ?? 0;
  const goal = period?.goal ?? 0;
  return (
    <section className="progress-tile" aria-label={title}>
      <h2>{title}</h2>
      <p className="progress-count">
        <strong>{count}</strong>
        {goal > 0 ? ` of ${String(goal)}` : null}
      </p>
      {goal > 0 ? (
        <progress value={Math.min(count, goal)} max={goal} aria-label={title} />
      ) : null}
      <p className="hint">
        {goal > 0
          ? `${ProgressText.counted(streak.current, unit)} in a row. Best: ${String(streak.best)}.`
          : "No goal set."}
      </p>
    </section>
  );
}

/** A number field that saves when it is left or Enter is pressed. */
function GoalField(props: {
  readonly label: string;
  readonly value: number;
  readonly onSave: (value: number) => void;
}): ReactElement {
  const { label, value, onSave } = props;
  const [text, setText] = useState(String(value));
  const save = (): void => {
    const next = Number(text);
    if (/^\d{1,3}$/.test(text) && next <= MAX_GOAL) {
      if (next !== value) {
        onSave(next);
      }
    } else {
      setText(String(value));
    }
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        min={0}
        max={MAX_GOAL}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            save();
          }
        }}
      />
    </label>
  );
}

/** Goals, days off, breaks, and the way out. */
function Plan(props: { readonly setting: ProgressSetting }): ReactElement {
  const { context, run } = useController();
  const { goals, daysOff, breaks } = props.setting;
  const goal = goals.at(-1) ?? { daily: 0, weekly: 0 };
  const resting = breaks.some(({ to }) => to === null);
  return (
    <details className="progress-plan">
      <summary>Goals and Days Off</summary>
      <div className="progress-goals">
        <GoalField
          key={`day ${String(goal.daily)}`}
          label="Tasks a Day"
          value={goal.daily}
          onSave={(daily) => {
            run(
              new ProgressActions(context()).setGoals(daily, goal.weekly),
              "Changed the goal",
            );
          }}
        />
        <GoalField
          key={`week ${String(goal.weekly)}`}
          label="Tasks a Week"
          value={goal.weekly}
          onSave={(weekly) => {
            run(
              new ProgressActions(context()).setGoals(goal.daily, weekly),
              "Changed the goal",
            );
          }}
        />
      </div>
      <p className="hint">
        Zero means no goal. A new goal counts from today; earlier days keep
        theirs.
      </p>
      <fieldset className="news-choices">
        <legend>Days Off</legend>
        <div className="progress-days">
          {WEEKDAYS.map(([day, name]) => (
            <label key={day} className="toggle">
              <input
                type="checkbox"
                checked={daysOff.includes(day)}
                onChange={(event) => {
                  run(
                    new ProgressActions(context()).setDayOff(
                      day,
                      event.target.checked,
                    ),
                    "Changed the days off",
                  );
                }}
              />
              {name}
            </label>
          ))}
        </div>
        <p className="hint">Missing the goal on a day off keeps the streak.</p>
      </fieldset>
      <div className="notification-actions">
        <button
          type="button"
          className="small"
          onClick={() => {
            if (resting) {
              run(new ProgressActions(context()).endBreak(), "Ended the break");
            } else {
              run(
                new ProgressActions(context()).startBreak(),
                "Started a break",
              );
            }
          }}
        >
          {resting ? "End the Break" : "Take a Break"}
        </button>
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            run(
              new ProgressActions(context()).turnOff(),
              "Turned progress off",
            );
          }}
        >
          Turn Off Progress
        </button>
      </div>
    </details>
  );
}

/** One project: how much of it is done, and what is late. */
function ProjectLine(props: { readonly item: ProjectProgress }): ReactElement {
  const { project, done, open, overdue, recent } = props.item;
  const total = done + open;
  return (
    <li>
      <a
        className="history-title"
        href={Routes.hashOf({ kind: "project", id: project.id })}
      >
        {project.name}
      </a>
      <progress value={done} max={total} aria-label={project.name} />
      <span className="hint">
        {String(done)} of {ProgressText.counted(total, "task")} done
        {overdue === 0 ? "" : `, ${String(overdue)} overdue`}
        {recent === 0 ? "" : `, ${String(recent)} by you this week`}
      </span>
    </li>
  );
}

/** Numbers and charts, once progress is on. */
function Report(props: {
  readonly setting: ProgressSetting;
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement {
  const { setting, state, now } = props;
  const dates = DateFormats.textOf(state);
  const { tallies, failed } = useTallies(state);
  const { days, weeks, dayStreak, weekStreak } = ProgressTracker.measure(
    setting,
    tallies ?? [],
    new ReadingContexts(state).localDate(now),
  );
  const week = weeks.at(-1);
  const projects = new ProgressCounts(state).byProject(
    tallies ?? [],
    week?.from ?? "",
    now,
  );
  const resting = setting.breaks.some(({ to }) => to === null);
  return (
    <>
      {resting ? (
        <p className="notice">
          You are on a break. Streaks wait until you end it.
        </p>
      ) : null}
      {failed ? (
        <p className="notice" role="alert">
          Progress comes from the server, which can&rsquo;t be reached right
          now.
        </p>
      ) : null}
      {tallies === null ? null : (
        <>
          <div className="progress-tiles">
            <Tile
              title="Today"
              period={days.at(-1)}
              streak={dayStreak}
              unit="day"
            />
            <Tile
              title="This Week"
              period={week}
              streak={weekStreak}
              unit="week"
            />
          </div>
          {days.length > WEEK_DAYS ? (
            <div className="progress-charts">
              <Bars
                title="Tasks by Day"
                dates={dates}
                periods={days.slice(-DAYS_SHOWN)}
              />
              <Bars
                title="Tasks by Week"
                dates={dates}
                periods={weeks.slice(-WEEKS_SHOWN)}
              />
            </div>
          ) : (
            <Bars title="Tasks by Day" dates={dates} periods={days} />
          )}
        </>
      )}
      <Plan setting={setting} />
      {projects.length === 0 ? null : (
        <section className="group" aria-label="Projects">
          <h2 className="group-heading">
            <span>Projects</span>
          </h2>
          <ul className="project-progress">
            {projects.map((item) => (
              <ProjectLine key={item.project.id} item={item} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** The screen: an offer until progress is on, then the report. */
export function ProgressPane(props: {
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement {
  const { context, run } = useController();
  const setting = new AccountSettings(props.state).progress();
  return (
    <main className="view" aria-label="Progress">
      <header className="view-header">
        <h1>Progress</h1>
      </header>
      {setting?.on === true ? (
        <Report {...props} setting={setting} />
      ) : (
        <div className="progress-offer">
          <p>
            Set how many tasks you want to finish in a day and a week, and see
            how many days in a row you did. Days off and breaks don&rsquo;t
            count against you, and nothing here ever notifies you.
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              run(
                new ProgressActions(context()).turnOn(),
                "Turned progress on",
              );
            }}
          >
            Turn On Progress
          </button>
        </div>
      )}
    </main>
  );
}
