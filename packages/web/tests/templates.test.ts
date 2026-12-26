/** @file Tests for templates and CSV files: rows out of a project, and back into one. */

import { TaskLineParser, type Template } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  TemplateActions,
  ProjectActions,
  ReadingContexts,
  TemplateText,
  TemplateLists,
  Starters,
  TaskActions,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Makes a template, and reads what comes of it. */
class Trips {
  /** Titles, depths, and sections of the open tasks in a project. */
  static outline(state: WorkspaceState, projectId: string): string[] {
    return new TemplateLists(state)
      .rowsOf(projectId)
      .map((row) =>
        row.kind === "section"
          ? `${row.name}:`
          : `${"  ".repeat(row.depth)}${row.fields.title}`,
      );
  }

  /** The only template in a workspace. */
  static onlyTemplate(space: Workspace): Template {
    const [template, ...rest] = new TemplateLists(space.state).all();
    if (template === undefined || rest.length > 0) {
      throw new Error("Expected one template");
    }
    return template;
  }

  /** A project with a section, sub-tasks, and dates. */
  static trip(): { space: Workspace; projectId: string } {
    const space = new Workspace();
    const rows = TemplateText.read(`Look at the map in 3 days
## Before
Pack in 5 days at 9am {in 6 days} p1 @bag
  Socks
Water the plants every mon
## After
Wash up in 10 days`);
    const { projectId, commands } = new TemplateActions(space.context()).start(
      rows,
      {
        name: "Trip",
        start: "2026-12-17",
        teamId: null,
      },
    );
    space.run(commands);
    return { space, projectId };
  }
}

describe("starting from a template", () => {
  it("creates the project with its sections, sub-tasks, and dates", () => {
    const { space, projectId } = Trips.trip();
    expect(space.state.project.get(projectId)?.name).toBe("Trip");
    expect(Trips.outline(space.state, projectId)).toStrictEqual([
      "Look at the map",
      "Before:",
      "Pack",
      "  Socks",
      "Water the plants",
      "After:",
      "Wash up",
    ]);
    expect(space.task("Pack")).toMatchObject({
      due: { date: "2026-12-22", time: "09:00" },
      deadline: "2026-12-23",
      priority: 1,
      labels: ["bag"],
    });
  });

  it("adds to a project under way, in the sections it already has", () => {
    const space = new Workspace();
    space.run(
      new ProjectActions(space.context()).addSection("inbox", "Before"),
    );
    const rows = TemplateText.read("## BEFORE\nPack\n## After\nRest tomorrow");
    space.run(
      new TemplateActions(space.context()).addTo("inbox", rows, "2027-01-31"),
    );
    expect(Trips.outline(space.state, "inbox")).toStrictEqual([
      "Before:",
      "Pack",
      "After:",
      "Rest",
    ]);
    expect(space.task("Rest").due?.date).toBe("2027-02-01");
  });

  it.each(Starters.all.map((starter) => [starter.name, starter] as const))(
    "reads every line of the starter %s",
    (_, { name, rows }) => {
      const space = new Workspace();
      const { projectId, commands } = new TemplateActions(
        space.context(),
      ).start(rows, {
        name,
        start: "2027-01-01",
        teamId: null,
      });
      expect(TemplateText.problemWith(commands)).toBeNull();
      space.run(commands);
      const written = new TemplateLists(space.state).rowsOf(projectId);
      expect(written).toHaveLength(rows.length);
      for (const row of written) {
        expect(
          row.kind === "section" || !/\b(days|today)\b/.test(row.fields.title),
        ).toBe(true);
      }
    },
  );
});

describe("saving a template", () => {
  it("counts dates from the first one, and leaves finished tasks out", () => {
    const { space, projectId } = Trips.trip();
    space.run(
      new TaskActions(space.context()).toggleComplete(space.task("Wash up")),
    );
    space.run(new TemplateActions(space.context()).save(projectId, "Trip"));
    expect(TemplateText.write(Trips.onlyTemplate(space).rows)).toBe(
      `Look at the map today
## Before
Pack in 2 days at 9am {in 3 days} p1 @bag
  Socks
Water the plants every mon
## After`,
    );
  });

  it("includes folded sub-tasks, and those whose parent is finished", () => {
    const { space, projectId } = Trips.trip();
    space.run(
      new TaskActions(space.context()).update(space.task("Pack"), {
        collapsed: true,
      }),
    );
    expect(Trips.outline(space.state, projectId)).toContain("  Socks");
    const pack = space.task("Pack");
    space.run(
      new TaskActions(space.context()).update(pack, {
        completedAt: "2026-12-17T10:00:00.000Z",
      }),
    );
    expect(Trips.outline(space.state, projectId)).toContain("Socks");
  });

  it("keeps descriptions through a change as text", () => {
    const { space, projectId } = Trips.trip();
    space.run(
      new TaskActions(space.context()).update(space.task("Pack"), {
        description: "Light",
      }),
    );
    space.run(new TemplateActions(space.context()).save(projectId, "Trip"));
    const template = Trips.onlyTemplate(space);
    const text = TemplateText.write(template.rows).replace("Pack", "Pack bags");
    space.run(
      new TemplateActions(space.context()).edit(template, `Buy maps\n${text}`),
    );
    const rows = Trips.onlyTemplate(space).rows;
    expect(rows[0]).toMatchObject({ line: "Buy maps", description: "" });
    expect(rows[3]).toMatchObject({
      line: "Pack bags in 2 days at 9am {in 3 days} p1 @bag",
      description: "Light",
    });
  });

  it("counts from a deadline when that is first, however far the rest is", () => {
    const space = new Workspace();
    const started = new TemplateActions(space.context()).start(
      TemplateText.read(
        "Pay in 5 days {today}\nWater every day {in 2 days}\nRenew in 1500 days",
      ),
      { name: "Plan", start: "2026-12-18", teamId: null },
    );
    space.run(started.commands);
    space.run(
      new TemplateActions(space.context()).save(started.projectId, "Again"),
    );
    expect(TemplateText.write(Trips.onlyTemplate(space).rows)).toBe(
      "Pay in 5 days {today}\nWater every day {in 2 days}\nRenew in 1500 days",
    );
  });

  it("says why a template cannot be saved", () => {
    const space = new Workspace();
    const long = new TemplateActions(space.context()).add(
      "Long",
      "Task\n".repeat(1001),
    );
    expect(TemplateText.problemWith(long)).not.toBeNull();
    expect(
      TemplateText.problemWith(
        new TemplateActions(space.context()).add("Short", ""),
      ),
    ).toBeNull();
  });
});

describe("CSV files", () => {
  it("copy a project into another", () => {
    const { space, projectId } = Trips.trip();
    const csv = new TemplateLists(space.state).csvOf(projectId);
    const result = new TemplateActions(space.context()).importCsv("inbox", csv);
    expect(result).toMatchObject({ tasks: 5, skipped: 0 });
    expect(TemplateText.problemWith(result.commands)).toBeNull();
    space.run(result.commands);
    expect(Trips.outline(space.state, "inbox")).toStrictEqual(
      Trips.outline(space.state, projectId),
    );
    const kept = new TemplateLists(space.state)
      .rowsOf("inbox")
      .map((row) =>
        row.kind === "section"
          ? null
          : [row.fields.due?.date, row.fields.labels],
      );
    expect(kept[2]).toStrictEqual(["2026-12-22", ["bag"]]);
  });

  it("keep sub-tasks as deep as they can be", () => {
    const space = new Workspace();
    const { commands, projectId } = new TemplateActions(space.context()).start(
      TemplateText.read("a\n  b\n    c\n      d\n        e\n          f"),
      { name: "Deep", start: "2026-12-18", teamId: null },
    );
    space.run(commands);
    expect(Trips.outline(space.state, projectId)).toStrictEqual([
      "a",
      "  b",
      "    c",
      "      d",
      "        e",
      "        f",
    ]);
  });

  it("put every task in the chosen project, whatever a title names", () => {
    const space = new Workspace();
    space.run(new ProjectActions(space.context()).add("Home", null));
    const { commands } = new TemplateActions(space.context()).importCsv(
      "inbox",
      "Title\nPaint #Home",
    );
    space.run(commands);
    expect(space.task("Paint #Home").projectId).toBe("inbox");
    const line = TaskLineParser.parse(
      "Paint #Home",
      new ReadingContexts(space.state).forLine(space.now),
    );
    expect(line.projectName).toBe("Home");
  });
});
