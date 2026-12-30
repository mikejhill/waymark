/** @file Tests for view resolution: built-in views, projects, labels, queries, and the trash (P2). */

import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  ViewContents,
  Routes,
  ViewResolver,
  Views,
  type ResolvedView,
  type ViewRef,
  FocusActions,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and reads its views. */
class Viewed {
  /** Group titles with their task titles. */
  static outline(view: ResolvedView): [string | null, string[]][] {
    return view.groups.map((group) => [
      group.title,
      group.nodes.map((node) => node.task.title),
    ]);
  }

  /** A workspace with tasks spread over dates and projects. */
  static with(...lines: readonly string[]): Workspace {
    const ws = new Workspace();
    for (const line of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }

  /** The groups of Today. */
  static today(ws: Workspace): [string | null, string[]][] {
    return Viewed.outline(
      new ViewResolver(ws.state).resolve(
        { kind: "builtin", id: "today" },
        ws.now,
      ),
    );
  }

  /** A workspace with tasks in two projects. */
  static seeded(): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(
      new ProjectActions(ws.context()).addSection(
        ws.projectId("Home"),
        "Garden",
      ),
    );
    for (const line of [
      "Pay bill yesterday",
      "Call bank p1 today",
      "Email boss today",
      "Buy paint friday #Home",
      "Someday idea",
      "Weed beds #Home /Garden @outside",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }
}

describe("resolveView", () => {
  it("shows Overdue then Today in the Today view, urgent first", () => {
    const ws = Viewed.seeded();
    const view = new ViewResolver(ws.state).resolve(
      { kind: "builtin", id: "today" },
      ws.now,
    );
    expect(Viewed.outline(view)).toStrictEqual([
      ["Overdue", ["Pay bill"]],
      ["Today · Thurs, Dec 17", ["Call bank", "Email boss"]],
    ]);
    expect(view.defaults.due).toBe("today");
    expect(new ViewResolver(ws.state).todayCount(ws.now)).toBe(3);
  });

  it("puts priority before how late a task is, and before its time", () => {
    const ws = Viewed.with(
      "Old p4 nov 17 2026",
      "Late p1 yesterday",
      "Timed today 5pm p4",
      "Urgent today p1",
    );
    expect(Viewed.today(ws)).toStrictEqual([
      ["Overdue", ["Late", "Old"]],
      ["Today · Thurs, Dec 17", ["Urgent", "Timed"]],
    ]);
  });

  it("shows deadlines of today and missed ones in Today", () => {
    const ws = Viewed.with(
      "Taxes {today}",
      "Form {yesterday}",
      "Later {tomorrow}",
      "Early friday {yesterday}",
    );
    expect(Viewed.today(ws)).toStrictEqual([
      ["Overdue", ["Early", "Form"]],
      ["Today · Thurs, Dec 17", ["Taxes"]],
    ]);
  });

  it("shows what has only a deadline on that day in Upcoming", () => {
    const ws = Viewed.with("Taxes {tomorrow}", "Pack tomorrow");
    const view = new ViewResolver(ws.state).resolve(
      { kind: "builtin", id: "upcoming" },
      ws.now,
    );
    const titles = Viewed.outline(view).find(
      ([title]) => title === "Tomorrow · Fri, Dec 18",
    )?.[1];
    expect(titles).toHaveLength(2);
    expect(titles).toContain("Taxes");
  });

  it("puts the focus of the day first, whatever its date", () => {
    const ws = Viewed.with("Someday idea", "Call today", "Bill yesterday");
    ws.run(
      new FocusActions(ws.context()).set(
        [ws.task("Someday idea"), ws.task("Bill")],
        true,
      ),
    );
    expect(Viewed.today(ws)).toStrictEqual([
      ["Focus", ["Bill", "Someday idea"]],
      ["Today · Thurs, Dec 17", ["Call"]],
    ]);
  });

  it("lists by priority what asks for no dates, and by date what does", () => {
    const ws = Viewed.with("Low today p4 @a", "High friday p1 @a");
    const titles = (query: string): string[] =>
      new ViewResolver(ws.state)
        .resolve({ kind: "query", query }, ws.now)
        .groups.flatMap(({ nodes }) => nodes.map(({ task }) => task.title));
    expect(titles("@a")).toStrictEqual(["High", "Low"]);
    expect(titles("@a & !no date")).toStrictEqual(["Low", "High"]);
  });

  it("leaves the Today group untitled when nothing is overdue", () => {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Now today"),
        Workspaces.noDefaults,
      ),
    );
    expect(
      Viewed.outline(
        new ViewResolver(ws.state).resolve(
          { kind: "builtin", id: "today" },
          ws.now,
        ),
      ),
    ).toStrictEqual([[null, ["Now"]]]);
  });

  it("groups Upcoming by day after an Overdue group", () => {
    const ws = Viewed.seeded();
    const view = new ViewResolver(ws.state).resolve(
      { kind: "builtin", id: "upcoming" },
      ws.now,
    );
    expect(Viewed.outline(view).map(([title]) => title)).toStrictEqual([
      "Overdue",
      "Today · Thurs, Dec 17",
      "Tomorrow · Fri, Dec 18",
    ]);
  });

  it("lists every open task under its project, the Inbox first", () => {
    const ws = Viewed.seeded();
    const ref = { kind: "builtin", id: "everything" } as const;
    const { groups, count } = new ViewResolver(ws.state).resolve(ref, ws.now);
    expect(groups.map(({ title }) => title)).toStrictEqual([
      "Inbox",
      "Home",
      "Garden",
    ]);
    expect(count).toBe(
      [...ws.state.task.values()].filter((task) => task.completedAt === null)
        .length,
    );
  });

  it("shows the Inbox as a project", () => {
    const ws = Viewed.seeded();
    const view = new ViewResolver(ws.state).resolve(
      { kind: "builtin", id: "inbox" },
      ws.now,
    );
    expect(view.title).toBe("Inbox");
    expect(view.count).toBe(4);
    expect(view.defaults.projectId).toBe("inbox");
  });

  it("groups a project by section, with sub-tasks under their parents", () => {
    const ws = Viewed.seeded();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Buy seeds"),
        Workspaces.noDefaults,
        {
          parentId: ws.task("Weed beds").id,
        },
      ),
    );
    const view = new ViewResolver(ws.state).resolve(
      { kind: "project", id: ws.projectId("Home") },
      ws.now,
    );
    expect(Viewed.outline(view)).toStrictEqual([
      [null, ["Buy paint"]],
      ["Garden", ["Weed beds", "Buy seeds"]],
    ]);
    expect(view.groups[1]?.nodes.map((node) => node.depth)).toStrictEqual([
      0, 1,
    ]);
    // A count is of tasks, not of the parts of one.
    expect(view.groups.map((item) => Views.topCount(item))).toStrictEqual([
      1, 1,
    ]);
    expect(view.count).toBe(2);
    expect(view.query).toBe("#Home");
  });

  it("names a missing project instead of failing", () => {
    const ws = Viewed.seeded();
    expect(
      new ViewResolver(ws.state).resolve(
        { kind: "project", id: "gone" },
        ws.now,
      ),
    ).toMatchObject({ title: "Missing Project", count: 0 });
  });

  it("filters a label view and adds new tasks with that label", () => {
    const ws = Viewed.seeded();
    const view = new ViewResolver(ws.state).resolve(
      { kind: "label", name: "outside" },
      ws.now,
    );
    expect(Viewed.outline(view)).toStrictEqual([[null, ["Weed beds"]]]);
    expect(view.defaults.labels).toStrictEqual(["outside"]);
  });

  it("runs saved and ad hoc queries, one group per comma-separated list", () => {
    const ws = Viewed.seeded();
    ws.run(new EntityActions(ws.context()).addView("Urgent", "p1"));
    const savedId = [...ws.state.view.values()][0]?.id ?? "";
    expect(
      Viewed.outline(
        new ViewResolver(ws.state).resolve(
          { kind: "saved", id: savedId },
          ws.now,
        ),
      ),
    ).toStrictEqual([[null, ["Call bank"]]]);
    const lists = new ViewResolver(ws.state).resolve(
      { kind: "query", query: "p1, #Home" },
      ws.now,
    );
    expect(Viewed.outline(lists)).toStrictEqual([
      ["p1", ["Call bank"]],
      ["#Home", ["Buy paint", "Weed beds"]],
    ]);
    expect(
      new ViewResolver(ws.state).resolve({ kind: "saved", id: "gone" }, ws.now)
        .title,
    ).toBe("Missing Filter");
  });

  it("reports query errors with their position", () => {
    const ws = Viewed.seeded();
    const view = new ViewResolver(ws.state).resolve(
      { kind: "query", query: "today & (" },
      ws.now,
    );
    expect(view.error).not.toBeNull();
    expect(view.count).toBe(0);
  });

  it("leaves completed and trashed tasks out of views and lists trash newest first", () => {
    const ws = Viewed.seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Call bank")));
    ws.run(
      new EntityActions(ws.context()).trash("task", ws.task("Email boss").id),
    );
    const today = new ViewResolver(ws.state).resolve(
      { kind: "builtin", id: "today" },
      ws.now,
    );
    expect(today.count).toBe(1);
    const trashView = new ViewResolver(ws.state).resolve(
      { kind: "trash" },
      ws.now,
    );
    expect(Viewed.outline(trashView)).toStrictEqual([[null, ["Email boss"]]]);
  });
});

describe("an archived project", () => {
  it("keeps its tasks on its own page, out of the others, and takes no new ones", () => {
    const ws = Viewed.seeded();
    const id = ws.projectId("Home");
    const ref: ViewRef = { kind: "project", id };
    const before = new ViewResolver(ws.state).resolve(ref, ws.now);
    expect(new ViewContents(ws.state).canAdd(ref, before)).toBe(true);
    ws.run(new ProjectActions(ws.context()).setArchived(id, true));
    const after = new ViewResolver(ws.state).resolve(ref, ws.now);
    expect(Viewed.outline(after)).toStrictEqual(Viewed.outline(before));
    expect(new ViewContents(ws.state).canAdd(ref, after)).toBe(false);
    const everywhere = new ViewResolver(ws.state).resolve(
      { kind: "query", query: "#Home" },
      ws.now,
    );
    expect(everywhere.count).toBe(0);
  });
});

describe("findTasks", () => {
  it("finds every word in any order, titles that start with them first", () => {
    const ws = new Workspace();
    for (const title of [
      "Unpaint the door",
      "Buy paint for the door",
      "Paint the door",
      "Paint the fence",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(title),
          Workspaces.noDefaults,
        ),
      );
    }
    const titles = (typed: string, limit = 8): string[] =>
      new ViewContents(ws.state).find(typed, limit).map((task) => task.title);
    expect(titles("paint the door")).toStrictEqual([
      "Paint the door",
      "Buy paint for the door",
      "Unpaint the door",
    ]);
    expect(titles("DOOR buy")).toStrictEqual(["Buy paint for the door"]);
    expect(titles("paint", 1)).toHaveLength(1);
    expect(titles("  ")).toStrictEqual([]);
  });
});

describe("addresses", () => {
  it("lead back to the screen they name, also from before Settings was a page", () => {
    const refs: readonly ViewRef[] = [
      { kind: "settings", section: "data" },
      { kind: "notifications" },
      { kind: "help" },
      { kind: "help", part: "keys" },
    ];
    for (const ref of refs) {
      expect(Routes.viewOf(Routes.hashOf(ref))).toStrictEqual(ref);
    }
    expect(Routes.viewOf("#/integrations")).toStrictEqual({
      kind: "settings",
      section: "integrations",
    });
    expect(Routes.viewOf("#/settings/nothing")).toStrictEqual({
      kind: "settings",
      section: "general",
    });
  });
});
