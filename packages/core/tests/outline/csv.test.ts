/** @file Tests for CSV files: what is written reads back the same, and other apps' files work. */

import { describe, expect, it } from "vitest";

import {
  TaskLineParser,
  Dates,
  CsvReader,
  Templates,
  ValidationError,
  CsvWriter,
  type CsvTask,
  type LineContext,
  type OutlineRow,
} from "../../src/index.ts";

const CONTEXT: LineContext = {
  ...Templates.context(Dates.of(2026, 12, 18)),
  people: new Map([["", ["Sam"]]]),
};

/** Makes tasks to write, and reads files back. */
class Csv {
  /** A task to write, from a line. */
  static task(
    line: string,
    more: Partial<Extract<CsvTask, { kind: "task" }>> = {},
  ): CsvTask {
    const draft = TaskLineParser.parse(line, CONTEXT);
    return {
      kind: "task",
      depth: 0,
      description: "",
      fields: { ...draft, priority: draft.priority ?? 4 },
      ...more,
    };
  }

  /** The only task in a file. */
  static onlyTask(csv: string): Extract<OutlineRow, { kind: "task" }> {
    const [row] = CsvReader.read(csv, CONTEXT).rows;
    if (row?.kind !== "task") {
      throw new Error("The file has no task");
    }
    return row;
  }
}

describe("CSV files written", () => {
  it("writes a column for each part of a task", () => {
    const csv = CsvWriter.write([
      { kind: "section", name: "Before" },
      Csv.task(
        "Pack jan 5 2027 at 9am {jan 6 2027} for 45m !30m p1 @bag +Sam",
        {
          depth: 1,
          description: "Light",
        },
      ),
    ]);
    expect(csv.split("\r\n")).toStrictEqual([
      "\uFEFFType,Title,Description,Indent,Date,Deadline,Duration,Reminders,Priority,Labels,Assignee",
      "section,Before,,,,,,,,,",
      "task,Pack,Light,2,2027-01-05 09:00,2027-01-06,45m,30m,1,bag,Sam",
      "",
    ]);
  });

  it("never writes a cell that a spreadsheet would run", () => {
    const csv = CsvWriter.write([
      { kind: "section", name: '=HYPERLINK("http://x")' },
      { kind: "section", name: "'=1" },
    ]);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(CsvReader.read(csv, CONTEXT).rows).toStrictEqual([
      { kind: "section", name: '=HYPERLINK("http://x")' },
      { kind: "section", name: "'=1" },
    ]);
  });
});

describe("CSV files read", () => {
  it.each([
    "Pack jan 5 2027 at 9am {jan 6 2027} for 45m !30m p1 @bag @trip +Sam",
    "Call !jan 5 2027 at 9am !0m",
    "Water every mon at 9am starting jan 4 2027",
    "* Bring snacks",
  ])("reads back %j as it was written", (line) => {
    const draft = TaskLineParser.parse(line, CONTEXT);
    const read = Csv.onlyTask(CsvWriter.write([Csv.task(line)])).draft;
    expect({ ...read, priority: read.priority ?? 4 }).toMatchObject({
      title: draft.title,
      priority: draft.priority ?? 4,
      labels: draft.labels,
      assigneeName: draft.assigneeName,
      deadline: draft.deadline,
      durationMinutes: draft.durationMinutes,
      uncompletable: draft.uncompletable,
    });
    expect(read.due?.date).toBe(draft.due?.date);
    expect(read.due?.time).toBe(draft.due?.time);
    expect(read.due?.recurrence).toStrictEqual(draft.due?.recurrence);
    expect(read.reminders).toMatchObject(
      draft.reminders.map((reminder) =>
        reminder.kind === "before"
          ? reminder
          : {
              kind: "at",
              due: { date: reminder.due.date, time: reminder.due.time },
            },
      ),
    );
  });

  it.each([
    "Read monday's paper tomorrow p1 @home",
    "* starred by hand",
    'Say "hi", then\nleave; done',
    "-5 degrees",
    "\\tom",
  ])("keeps the title %j as it is", (title) => {
    const csv = CsvWriter.write([
      Csv.task("x", {
        fields: {
          ...TaskLineParser.parse("x", CONTEXT),
          priority: 4,
          title: title.replaceAll("\n", " "),
        },
        description: title,
      }),
    ]);
    const row = Csv.onlyTask(csv);
    expect(row.draft).toMatchObject({
      title: title.replaceAll("\n", " "),
      due: null,
      uncompletable: false,
    });
    expect(row.description).toBe(title);
  });

  it("reads a title as a task line when the file has no columns for its parts", () => {
    expect(
      Csv.onlyTask("Title\nPay rent tomorrow p1 @bills").draft,
    ).toMatchObject({
      title: "Pay rent",
      priority: 1,
      labels: ["bills"],
      due: { date: "2026-12-19" },
    });
  });

  it("reads other apps' columns, indents, and notes", () => {
    const csv = [
      "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE,AUTHOR",
      "section,Before,,,,,",
      "task,Pack @bag,Light,1,1,tomorrow,Sam (1)",
      "note,Ask about the weight limit,,,,,",
      "task,Socks,,4,2,,",
      ",,,,,,",
      "meta,view_style=board,,,,,",
      "widget,Something new,,,,,",
    ].join("\n");
    const { rows, skipped } = CsvReader.read(csv, CONTEXT);
    expect(skipped).toBe(1);
    expect(rows).toMatchObject([
      { kind: "section", name: "Before" },
      {
        depth: 0,
        description: "Light\nAsk about the weight limit",
        draft: {
          title: "Pack",
          labels: ["bag"],
          priority: 1,
          due: { date: "2026-12-19" },
        },
      },
      { depth: 1, draft: { title: "Socks", due: null } },
    ]);
  });

  it("keeps cells it cannot read in the description", () => {
    const row = Csv.onlyTask(
      "Title,Date,Priority,Assignee,Description\nPack,whenever,9,Pat,Light",
    );
    expect(row.draft).toMatchObject({
      title: "Pack",
      due: null,
      priority: null,
      assigneeName: null,
    });
    expect(row.description).toBe(
      "Light\nDate: whenever\nPriority: 9\nAssignee: Pat",
    );
  });

  it("keeps a cell that says something else than its column", () => {
    const row = Csv.onlyTask("Title,Date,Labels\nBook,p1,bag\n");
    expect(row.draft).toMatchObject({ priority: null, due: null });
    expect(row.draft.labels).toStrictEqual(["bag"]);
    expect(row.description).toBe("Date: p1");
    const mixed = Csv.onlyTask("Title,Date,Priority\nBook,2027-01-05 p1,3\n");
    expect(mixed.draft).toMatchObject({
      priority: 3,
      due: { date: "2027-01-05" },
    });
    expect(mixed.description).toBe("Date: 2027-01-05 p1");
    const long = Csv.onlyTask("Title,Date,Duration\nBook,for 2h,30m\n");
    expect(long.draft.durationMinutes).toBe(30);
    expect(long.description).toBe("Date: for 2h");
    const range = Csv.onlyTask("Title,Date\nBook,jan 5 2027 2pm-4pm\n");
    expect(range.draft.durationMinutes).toBe(120);
  });

  it("cuts a title that is too long and keeps all of it in the description", () => {
    const long = "word ".repeat(150).trim();
    const row = Csv.onlyTask(`Title\n${long}`);
    expect(row.draft.title).toHaveLength(500);
    expect(row.description).toBe(long);
  });

  it.each([";", "\t"])("reads files separated by %j", (delimiter) => {
    const csv = `Title${delimiter}Labels\r\nPack, then go${delimiter}bag`;
    expect(Csv.onlyTask(csv).draft).toMatchObject({
      title: "Pack, then go",
      labels: ["bag"],
    });
  });

  it.each(["", "Thing,Date\nPack,today"])(
    "says what is missing in %j",
    (csv) => {
      expect(() => CsvReader.read(csv, CONTEXT)).toThrow(ValidationError);
    },
  );
});
