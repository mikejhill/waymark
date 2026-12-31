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
  Lookup,
  ReadingContexts,
  TaskActions,
  WorkspaceStates,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { BulkActions, type BulkResult } from "./bulk.ts";
import { DropActions } from "./drop-actions.ts";
import { FilterActions } from "./filters.ts";
import { MoveActions } from "./moves.ts";
import { Ordering } from "./ordering.ts";
import { Teams } from "./teams.ts";
import { ViewContents } from "./view-contents.ts";
import type { ViewRef } from "./views.ts";

/** A workspace after some commands, and the commands. */
interface Step {
  readonly state: WorkspaceState;
  readonly commands: readonly Command[];
}

/** What a filter looks for, ready to test tasks with. */
interface Sought {
  readonly lists: readonly QueryNode[];
  readonly query: QueryContext;
}

/** Changes tasks so that a view takes them in. */
export class Taking {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Whether tasks can be put in a view at all; what a filter can take depends on the filter. */
  static takesByHand(ref: ViewRef): boolean {
    return ref.kind === "builtin"
      ? ref.id === "inbox" || ref.id === "today"
      : ref.kind === "project" || ref.kind === "label" || ref.kind === "saved";
  }

  /** Put tasks in a place: what the place stands for becomes true of them. */
  putIn(tasks: readonly Task[], ref: ViewRef): BulkResult {
    if (ref.kind === "builtin") {
      return this.#inBuiltin(tasks, ref.id);
    }
    if (ref.kind === "project") {
      return this.#inProject(tasks, ref.id);
    }
    if (ref.kind === "label") {
      const result = new BulkActions(this.#context).label(tasks, ref.name);
      return result.ok && result.commands.length === 0
        ? Taking.#put([], 0, `@${ref.name}`)
        : result;
    }
    const filter =
      ref.kind === "saved" ? this.#context.state.view.get(ref.id) : undefined;
    return filter === undefined
      ? { ok: false, error: "Tasks cannot be moved there." }
      : this.#inFilter(tasks, filter);
  }

  /** The filters that some tasks can be put in, by name: the user's own first, then those of teams. */
  filtersTaking(
    tasks: readonly Task[],
  ): { readonly id: string; readonly name: string }[] {
    const { state } = this.#context;
    const own = new Ordering(state).ownFilters().map((filter) => ({
      filter,
      name: filter.name,
    }));
    const shared = new Teams(state).all().flatMap((team) =>
      new Teams(state).contentsOf(team.id).views.map((filter) => ({
        filter,
        name: `${team.name} / ${filter.name}`,
      })),
    );
    return [...own, ...shared]
      .filter(({ filter }) => this.#canTake(tasks, filter))
      .map(({ filter, name }) => ({ id: filter.id, name }));
  }

  /** The result for tasks that went to a place, or were there already. */
  static #put(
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
              : `Moved ${BulkActions.countOf(count)} to ${name}`,
        };
  }

  /** Put tasks in a project. */
  #inProject(tasks: readonly Task[], projectId: string): BulkResult {
    const name =
      this.#context.state.project.get(projectId)?.name ?? "that project";
    if (!new ViewContents(this.#context.state).areTakenBy(projectId)) {
      return { ok: false, error: `You cannot add tasks to ${name}.` };
    }
    const moving = MoveActions.topmost(this.#context.state, tasks);
    return Taking.#put(
      new MoveActions(this.#context).allToProject(moving, projectId),
      moving.length,
      name,
    );
  }

  /** Commands taking a label off a task, or every label with null. */
  #unlabel(task: Task, name: string | null): Command[] {
    const lower = name?.toLowerCase();
    const labels = task.labels.filter(
      (label) => lower !== undefined && label.toLowerCase() !== lower,
    );
    return new TaskActions(this.#context).update(task, { labels });
  }

  /** Commands moving a task to the one project with a name, or null when there is no such one to add to. */
  #toNamed(task: Task, name: string): Command[] | null {
    const lower = name.toLowerCase();
    const [project, another] = Lookup.live(this.#context.state.project).filter(
      (each) => each.name.toLowerCase() === lower,
    );
    // Of two with one name, archived or not, the wrong one could show the task to other people.
    return project === undefined ||
      another !== undefined ||
      !new ViewContents(this.#context.state).areTakenBy(project.id)
      ? null
      : new MoveActions(this.#context).allToProject([task], project.id);
  }

  /** Commands making one change a filter asks for, or null when it cannot be made. */
  #grant(task: Task, wish: Wish): readonly Command[] | null {
    switch (wish.kind) {
      case "due":
        return new DropActions(this.#context).dueOn(task, wish.date);
      case "deadline":
        return new TaskActions(this.#context).update(task, {
          deadline: wish.date,
        });
      case "priority":
        return new TaskActions(this.#context).update(task, {
          priority: wish.priority,
        });
      case "project":
        return this.#toNamed(task, wish.name);
      case "label": {
        const result = new BulkActions(this.#context).label([task], wish.name);
        return result.ok ? result.commands : null;
      }
      case "unlabel":
        return this.#unlabel(task, wish.name);
      case "unassign":
        return new TaskActions(this.#context).update(task, {
          assigneeId: null,
        });
    }
  }

  /** Make a list of changes to a task, or null when one of them cannot be made. */
  #grantAll(taskId: string, wishes: readonly Wish[]): Step | null {
    let step: Step = { state: this.#context.state, commands: [] };
    for (const wish of wishes) {
      const task = step.state.task.get(taskId);
      const granted =
        task === undefined
          ? null
          : new Taking({ ...this.#context, state: step.state }).#grant(
              task,
              wish,
            );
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

  /** Read a filter's query, or null when it cannot be read. */
  #soughtBy(filter: Pick<SavedView, "query">): Sought | null {
    return new FilterActions(this.#context).queryProblem(filter.query) !== null
      ? null
      : {
          query: new ReadingContexts(this.#context.state).forQuery(
            this.#context.now,
          ),
          lists: QueryParser.parse(
            filter.query.replace(/[\r\n]/g, " "),
            new ReadingContexts(this.#context.state).forLine(this.#context.now),
          ),
        };
  }

  /** What some changes cost a task: how many there are, and above all whether it loses every label. */
  static #costOf(wishes: readonly Wish[]): number {
    const clears = wishes.some(
      (wish) => wish.kind === "unlabel" && wish.name === null,
    );
    return wishes.length + (clears ? 1_000 : 0);
  }

  /** The ways a task can match any of a filter's lists, the one that changes the least first. */
  static #waysInto(task: Task, { lists, query }: Sought): (readonly Wish[])[] {
    return lists
      .flatMap((list) => Wishes.waysToMatch(task, list, query))
      .sort((a, b) => Taking.#costOf(a) - Taking.#costOf(b));
  }

  /** Make a task match a filter, or null when that cannot be done plainly. */
  #fit(task: Task, sought: Sought): Step | null {
    for (const wishes of Taking.#waysInto(task, sought)) {
      const step = this.#grantAll(task.id, wishes);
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
  #inFilter(tasks: readonly Task[], filter: SavedView): BulkResult {
    const sought = this.#soughtBy(filter);
    if (sought === null) {
      return {
        ok: false,
        error: `${filter.name} has an error in its query. Fix that first.`,
      };
    }
    let { state } = this.#context;
    const commands: Command[] = [];
    let changed = 0;
    for (const { id } of tasks) {
      // As it is by now: it may have moved along with the task it is under.
      const task = state.task.get(id);
      const step =
        task === undefined
          ? null
          : new Taking({ ...this.#context, state }).#fit(task, sought);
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
    return Taking.#put(commands, changed, filter.name);
  }

  /** Put tasks in the view with a built-in name. */
  #inBuiltin(tasks: readonly Task[], id: string): BulkResult {
    if (id === "today") {
      const own = this.#soughtBy({ query: "mine" });
      const isOwn = (task: Task): boolean =>
        own?.lists.some((list) =>
          QueryMatcher.matches(task, list, own.query),
        ) === true;
      if (!tasks.every(isOwn)) {
        return {
          ok: false,
          error: "Today does not show tasks assigned to others.",
        };
      }
      const today = Dates.format(
        new ReadingContexts(this.#context.state).localDate(this.#context.now),
      );
      const moving = tasks.filter((task) => task.due?.date !== today);
      return Taking.#put(
        moving.flatMap((task) =>
          new DropActions(this.#context).dueOn(task, today),
        ),
        moving.length,
        "Today",
      );
    }
    return this.#inProject(
      tasks,
      WorkspaceStates.inboxOf(this.#context.state)?.id ?? "",
    );
  }

  /** Whether a filter can take tasks: it says how for all of them, and one that is not in it yet fits. */
  #canTake(tasks: readonly Task[], filter: SavedView): boolean {
    const sought = this.#soughtBy(filter);
    if (sought === null) {
      return false;
    }
    const ways = tasks.map((task) => Taking.#waysInto(task, sought));
    const first = tasks[ways.findIndex((way) => way[0]?.length !== 0)];
    return (
      first !== undefined &&
      ways.every((way) => way.length > 0) &&
      this.#fit(first, sought) !== null
    );
  }
}
