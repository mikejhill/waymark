/** @file Tests for CSV files: what is written reads back the same, and other apps' files work. */

import { describe, expect, it } from "vitest";

import {
  parseTaskLine,
  plainDate,
  readCsv,
  templateContext,
  ValidationError,
  writeCsv,
  type CsvTask,
  type LineContext,
  type OutlineRow,
} from "../../src/index.ts";

const CONTEXT: LineContext = {
  ...templateContext(plainDate(2026, 12, 18)),
  people: new Map([["", ["Sam"]]]),
};

/** A task to write, from a line. */
function task(line: string, more: Partial<CsvTask> = {}): CsvTask {
  const draft = parseTaskLine(line, CONTEXT);
  return {
    kind: "task",
    depth: 0,
    description: "",
    fields: { ...draft, priority: draft.priority ?? 4 },
    ...more,
  } as CsvTask;
}

/** The only task in a file. */
function onlyTask(csv: string): Extract<OutlineRow, { kind: "task" }> {
  const [row] = readCsv(csv, CONTEXT).rows;
  if (row?.kind !== "task") {
    throw new Error("The file has no task");
  }
  return row;
}

describe("writeCsv", () => {
  it("writes a column for each part of a task", () => {
    const csv = writeCsv([
      { kind: "section", name: "Before" },
      task("Pack jan 5 2027 at 9am {jan 6 2027} for 45m !30m p1 @bag +Sam", {
        depth: 1,
        description: "Light",
      }),
    ]);
    expect(csv.split("\r\n")).toStrictEqual([
      "\uFEFFType,Title,Description,Indent,Date,Deadline,Duration,Reminders,Priority,Labels,Assignee",
      "section,Before,,,,,,,,,",
      "task,Pack,Light,2,2027-01-05 09:00,2027-01-06,45m,30m,1,bag,Sam",
      "",
    ]);
  });

  it("never writes a cell that a spreadsheet would run", () => {
    const csv = writeCsv([
      { kind: "section", name: '=HYPERLINK("http://x")' },
      { kind: "section", name: "'=1" },
    ]);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(readCsv(csv, CONTEXT).rows).toStrictEqual([
      { kind: "section", name: '=HYPERLINK("http://x")' },
      { kind: "section", name: "'=1" },
    ]);
  });
});

describe("readCsv", () => {
  it.each([
    "Pack jan 5 2027 at 9am {jan 6 2027} for 45m !30m p1 @bag @trip +Sam",
    "Call !jan 5 2027 at 9am !0m",
    "Water every mon at 9am starting jan 4 2027",
    "* Bring snacks",
  ])("reads back %j as it was written", (line) => {
    const draft = parseTaskLine(line, CONTEXT);
    const read = onlyTask(writeCsv([task(line)])).draft;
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
    expect(read.reminders).toHaveLength(draft.reminders.length);
  });

  it.each([
    "Read monday's paper tomorrow p1 @home",
    "* starred by hand",
    'Say "hi", then\nleave; done',
    "-5 degrees",
    "\\tom",
  ])("keeps the title %j as it is", (title) => {
    const csv = writeCsv([
      task("x", {
        fields: {
          ...parseTaskLine("x", CONTEXT),
          priority: 4,
          title: title.replaceAll("\n", " "),
        },
        description: title,
      }),
    ]);
    const row = onlyTask(csv);
    expect(row.draft).toMatchObject({
      title: title.replaceAll("\n", " "),
      due: null,
      uncompletable: false,
    });
    expect(row.description).toBe(title);
  });

  it("reads a title as a task line when the file has no columns for its parts", () => {
    expect(onlyTask("Title\nPay rent tomorrow p1 @bills").draft).toMatchObject({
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
    const { rows, skipped } = readCsv(csv, CONTEXT);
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
    const row = onlyTask(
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
    const row = onlyTask("Title,Date,Labels\nBook,p1,bag\n");
    expect(row.draft).toMatchObject({ priority: null, due: null });
    expect(row.draft.labels).toStrictEqual(["bag"]);
    expect(row.description).toBe("Date: p1");
    const mixed = onlyTask("Title,Date,Priority\nBook,2027-01-05 p1,3\n");
    expect(mixed.draft).toMatchObject({
      priority: 3,
      due: { date: "2027-01-05" },
    });
    expect(mixed.description).toBe("Date: 2027-01-05 p1");
    const long = onlyTask("Title,Date,Duration\nBook,for 2h,30m\n");
    expect(long.draft.durationMinutes).toBe(30);
    expect(long.description).toBe("Date: for 2h");
    const range = onlyTask("Title,Date\nBook,jan 5 2027 2pm-4pm\n");
    expect(range.draft.durationMinutes).toBe(120);
  });

  it("cuts a title that is too long and keeps all of it in the description", () => {
    const long = "word ".repeat(150).trim();
    const row = onlyTask(`Title\n${long}`);
    expect(row.draft.title).toHaveLength(500);
    expect(row.description).toBe(long);
  });

  it.each([";", "\t"])("reads files separated by %j", (delimiter) => {
    const csv = `Title${delimiter}Labels\r\nPack, then go${delimiter}bag`;
    expect(onlyTask(csv).draft).toMatchObject({
      title: "Pack, then go",
      labels: ["bag"],
    });
  });

  it.each(["", "Thing,Date\nPack,today"])(
    "says what is missing in %j",
    (csv) => {
      expect(() => readCsv(csv, CONTEXT)).toThrow(ValidationError);
    },
  );
});
