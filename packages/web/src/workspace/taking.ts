/** @file Putting tasks in a place by hand: a project, Today, a label, or a filter that says plainly what is in it. */

import {
  Dates,
  QueryMatcher,
  QueryParser,
  Wishes,
  type QueryContext,
  type QueryNode,
  type SavedView,
  type Task,
  type Wish,
} from "@waymark/core";
import {
  CommandRunner,
  WorkspaceStates,
  ReadingContexts,
  Lookup,
  TaskActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { bulkLabel, countOf, type BulkResult } from "./bulk.ts";
import { queryProblem } from "./filters.ts";
import { dropInProject, dueOn, topmost } from "./moves.ts";
import { ownFilters } from "./ordering.ts";
import { contentsOfTeam, teamsOf } from "./teams.ts";
import { acceptsTasks, type ViewRef } from "./views.ts";

/** Whether tasks can be put in a view at all; what a filter can take depends on the filter. */
export function takesByHand(ref: ViewRef): boolean {
  return ref.kind === "builtin"
    ? ref.id === "inbox" || ref.id === "today"
    : ref.kind === "project" || ref.kind === "label" || ref.kind === "saved";
}

/** The result for tasks that went to a place, or were there already. */
function put(
  commands: readonly Command[],
  count: number,
  name: string,
): BulkResult {
  return commands.length === 0
    ? { ok: false, error: `Already in ${name}.` }
    : {
        ok: true,
        commands: [...commands],
        label:
          count === 1
            ? `Moved to ${name}`
            : `Moved ${countOf(count)} to ${name}`,
      };
}

/** Put tasks in a project. */
function inProject(
  context: ActionContext,
  tasks: readonly Task[],
  projectId: string,
): BulkResult {
  const name = context.state.project.get(projectId)?.name ?? "that project";
  if (!acceptsTasks(context.state, projectId)) {
    return { ok: false, error: `You cannot add tasks to ${name}.` };
  }
  const moving = topmost(context.state, tasks);
  return put(dropInProject(context, moving, projectId), moving.length, name);
}

/** Commands taking a label off a task, or every label with null. */
function unlabel(
  context: ActionContext,
  task: Task,
  name: string | null,
): Command[] {
  const lower = name?.toLowerCase();
  const labels = task.labels.filter(
    (label) => lower !== undefined && label.toLowerCase() !== lower,
  );
  return new TaskActions(context).update(task, { labels });
}

/** Commands moving a task to the one project with a name, or null when there is no such one to add to. */
function toNamed(
  context: ActionContext,
  task: Task,
  name: string,
): Command[] | null {
  const lower = name.toLowerCase();
  const [project, another] = Lookup.live(context.state.project).filter(
    (each) => each.name.toLowerCase() === lower,
  );
  // Of two with one name, archived or not, the wrong one could show the task to other people.
  return project === undefined ||
    another !== undefined ||
    !acceptsTasks(context.state, project.id)
    ? null
    : dropInProject(context, [task], project.id);
}

/** Commands making one change a filter asks for, or null when it cannot be made. */
function grant(
  context: ActionContext,
  task: Task,
  wish: Wish,
): readonly Command[] | null {
  switch (wish.kind) {
    case "due":
      return dueOn(context, task, wish.date);
    case "deadline":
      return new TaskActions(context).update(task, { deadline: wish.date });
    case "priority":
      return new TaskActions(context).update(task, { priority: wish.priority });
    case "project":
      return toNamed(context, task, wish.name);
    case "label": {
      const result = bulkLabel(context, [task], wish.name);
      return result.ok ? result.commands : null;
    }
    case "unlabel":
      return unlabel(context, task, wish.name);
    case "unassign":
      return new TaskActions(context).update(task, { assigneeId: null });
  }
}

/** A workspace after some commands, and the commands. */
interface Step {
  readonly state: WorkspaceState;
  readonly commands: readonly Command[];
}

/** Make a list of changes to a task, or null when one of them cannot be made. */
function grantAll(
  context: ActionContext,
  taskId: string,
  wishes: readonly Wish[],
): Step | null {
  let step: Step = { state: context.state, commands: [] };
  for (const wish of wishes) {
    const task = step.state.task.get(taskId);
    const granted =
      task === undefined
        ? null
        : grant({ ...context, state: step.state }, task, wish);
    if (granted === null) {
      return null;
    }
    step = {
      state: granted.reduce(
        (state, command) => CommandRunner.applyTo(state, command).state,
        step.state,
      ),
      commands: [...step.commands, ...granted],
    };
  }
  return step;
}

/** What a filter looks for, ready to test tasks with. */
interface Sought {
  readonly lists: readonly QueryNode[];
  readonly query: QueryContext;
}

/** Read a filter's query, or null when it cannot be read. */
function soughtBy(
  context: ActionContext,
  filter: Pick<SavedView, "query">,
): Sought | null {
  return queryProblem(context, filter.query) !== null
    ? null
    : {
        query: new ReadingContexts(context.state).forQuery(context.now),
        lists: QueryParser.parse(
          filter.query.replace(/[\r\n]/g, " "),
          new ReadingContexts(context.state).forLine(context.now),
        ),
      };
}

/** What some changes cost a task: how many there are, and above all whether it loses every label. */
function costOf(wishes: readonly Wish[]): number {
  const clears = wishes.some(
    (wish) => wish.kind === "unlabel" && wish.name === null,
  );
  return wishes.length + (clears ? 1_000 : 0);
}

/** The ways a task can match any of a filter's lists, the one that changes the least first. */
function waysInto(task: Task, { lists, query }: Sought): (readonly Wish[])[] {
  return lists
    .flatMap((list) => Wishes.waysToMatch(task, list, query))
    .sort((a, b) => costOf(a) - costOf(b));
}

/** Make a task match a filter, or null when that cannot be done plainly. */
function fit(context: ActionContext, task: Task, sought: Sought): Step | null {
  for (const wishes of waysInto(task, sought)) {
    const step = grantAll(context, task.id, wishes);
    const after = step?.state.task.get(task.id);
    if (
      after !== undefined &&
      sought.lists.some((list) =>
        QueryMatcher.matches(after, list, sought.query),
      )
    ) {
      return step;
    }
  }
  return null;
}

/** Change tasks so that a filter finds them. */
function inFilter(
  context: ActionContext,
  tasks: readonly Task[],
  filter: SavedView,
): BulkResult {
  const sought = soughtBy(context, filter);
  if (sought === null) {
    return { ok: false, error: `${filter.name} has a query to mend first.` };
  }
  let { state } = context;
  const commands: Command[] = [];
  let changed = 0;
  for (const { id } of tasks) {
    // As it is by now: it may have moved along with the task it is under.
    const task = state.task.get(id);
    const step =
      task === undefined ? null : fit({ ...context, state }, task, sought);
    if (step === null) {
      return {
        ok: false,
        error: `What ${filter.name} finds cannot be set by moving a task there.`,
      };
    }
    state = step.state;
    commands.push(...step.commands);
    changed += step.commands.length === 0 ? 0 : 1;
  }
  return put(commands, changed, filter.name);
}

/** Put tasks in the view with a built-in name. */
function inBuiltin(
  context: ActionContext,
  tasks: readonly Task[],
  id: string,
): BulkResult {
  if (id === "today") {
    const own = soughtBy(context, { query: "mine" });
    const isOwn = (task: Task): boolean =>
      own?.lists.some((list) => QueryMatcher.matches(task, list, own.query)) ===
      true;
    if (!tasks.every(isOwn)) {
      return {
        ok: false,
        error: "Today does not show tasks assigned to others.",
      };
    }
    const today = Dates.format(
      new ReadingContexts(context.state).localDate(context.now),
    );
    const moving = tasks.filter((task) => task.due?.date !== today);
    return put(
      moving.flatMap((task) => dueOn(context, task, today)),
      moving.length,
      "Today",
    );
  }
  return inProject(
    context,
    tasks,
    WorkspaceStates.inboxOf(context.state)?.id ?? "",
  );
}

/** Put tasks in a place: what the place stands for becomes true of them. */
export function putIn(
  context: ActionContext,
  tasks: readonly Task[],
  ref: ViewRef,
): BulkResult {
  if (ref.kind === "builtin") {
    return inBuiltin(context, tasks, ref.id);
  }
  if (ref.kind === "project") {
    return inProject(context, tasks, ref.id);
  }
  if (ref.kind === "label") {
    const result = bulkLabel(context, tasks, ref.name);
    return result.ok && result.commands.length === 0
      ? put([], 0, `@${ref.name}`)
      : result;
  }
  const filter =
    ref.kind === "saved" ? context.state.view.get(ref.id) : undefined;
  return filter === undefined
    ? { ok: false, error: "Tasks cannot be put there." }
    : inFilter(context, tasks, filter);
}

/** Whether a filter can take tasks: it says how for all of them, and one that is not in it yet fits. */
function canTake(
  context: ActionContext,
  tasks: readonly Task[],
  filter: SavedView,
): boolean {
  const sought = soughtBy(context, filter);
  if (sought === null) {
    return false;
  }
  const ways = tasks.map((task) => waysInto(task, sought));
  const first = tasks[ways.findIndex((way) => way[0]?.length !== 0)];
  return (
    first !== undefined &&
    ways.every((way) => way.length > 0) &&
    fit(context, first, sought) !== null
  );
}

/** The filters that some tasks can be put in, by name: the user's own first, then those of teams. */
export function filtersTaking(
  context: ActionContext,
  tasks: readonly Task[],
): { readonly id: string; readonly name: string }[] {
  const { state } = context;
  const own = ownFilters(state).map((filter) => ({
    filter,
    name: filter.name,
  }));
  const shared = teamsOf(state).flatMap((team) =>
    contentsOfTeam(state, team.id).views.map((filter) => ({
      filter,
      name: `${team.name} / ${filter.name}`,
    })),
  );
  return [...own, ...shared]
    .filter(({ filter }) => canTake(context, tasks, filter))
    .map(({ filter, name }) => ({ id: filter.id, name }));
}
