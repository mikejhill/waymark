/** @file Tests for reading lists from other task managers. */

import { TimeZone, ValidationError } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  foreignArchive,
  readForeign,
  type Archive,
  type ForeignContext,
} from "../src/index.js";

const NOW = new Date("2027-03-01T12:00:00.000Z");
const CONTEXT: ForeignContext = {
  zone: new TimeZone("America/New_York"),
  line: {
    today: { year: 2027, month: 3, day: 1 },
    nowMinutes: 420,
    dateOrder: "mdy",
    weekStart: 1,
    projects: [],
    sections: new Map(),
  },
};

/** Read a file into an archive. */
function read(name: string, source: string): Archive {
  const { lists } = readForeign(name, source, CONTEXT);
  return foreignArchive(lists, NOW);
}

/** An archive's tasks as an outline: `Project / Section: > Title`. */
function outline({ entities }: Archive): string[] {
  const nameOf = (
    items: readonly { readonly id: string; readonly name: string }[],
    id: string | null,
  ): string => items.find((item) => item.id === id)?.name ?? "-";
  const depth = (id: string | null): string => {
    const parent = entities.task.find((task) => task.id === id);
    return parent === undefined ? "" : `> ${depth(parent.parentId)}`;
  };
  return entities.task.map(
    (task) =>
      `${nameOf(entities.project, task.projectId)} / ${nameOf(entities.section, task.sectionId)}: ${depth(task.parentId)}${task.title}`,
  );
}

/** The only task in a file. */
function only(name: string, source: string): Archive["entities"]["task"][0] {
  const [task] = read(name, source).entities.task;
  if (task === undefined) {
    throw new Error("The file has no task");
  }
  return task;
}

/** An iCalendar file with one to-do. */
function todo(...lines: string[]): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VTODO",
    "SUMMARY:It",
    ...lines,
    "END:VTODO",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

describe("CSV outlines", () => {
  it("become a project named after the file, with sections and sub-tasks", () => {
    const archive = read(
      "backup/Garden [2203306141].csv",
      [
        "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE",
        "meta,view_style=list,,,,",
        "task,Order seeds @shop,Two packs,1,1,2027-03-05",
        "task,Compare prices,,4,2,",
        "section,Beds,,,,",
        "task,Dig,,4,1,every monday",
      ].join("\n"),
    );
    expect(outline(archive)).toEqual([
      "Garden / -: Order seeds",
      "Garden / -: > Compare prices",
      "Garden / Beds: Dig",
    ]);
    expect(archive.entities.task[0]).toMatchObject({
      description: "Two packs",
      priority: 1,
      labels: ["shop"],
      due: { date: "2027-03-05" },
    });
    expect(archive.entities.label).toMatchObject([{ name: "shop" }]);
    expect(archive.entities.task[2]?.due?.recurrence?.frequency).toBe("week");
  });

  it("go to the Inbox when the file is called that, and need a title column", () => {
    const { entities } = read("inbox.csv", "Title\nCall Ana\n");
    expect(entities.project).toMatchObject([{ name: "Inbox", isInbox: true }]);
    expect(() => read("x.csv", "a,b\n1,2\n")).toThrow(ValidationError);
  });
});

describe("CSV tables", () => {
  const backup = [
    '"Date: 2027-03-01+0000"',
    '"Version: 7.1"',
    '"Status: \n0 Normal\n1 Completed\n2 Archived"',
    '"Folder Name","List Name","Title","Tags","Content","Is All Day","Start Date","Due Date","Reminder","Repeat","Priority","Status","Completed Time","Timezone","taskId","parentId"',
    '"Home","Chores","Water plants","green, daily job","All of them","false","","2027-03-02T14:00:00+0000","-PT30M","FREQ=DAILY;INTERVAL=2","5","0","","Europe/Berlin","1",""',
    '"Home","Chores","Fill the can","","","true","2027-03-01T23:00:00+0000","","","","1","2","2027-03-01T08:00:00+0000","Europe/Berlin","2","1"',
    '"","Inbox","Think","","","","","soon","","","0","0","","","3",""',
    '"","","","","lost","","","","","","","","","","4",""',
  ].join("\n");

  it("keep every list, folder, sub-task, and date", () => {
    const { lists, skipped } = readForeign("backup.csv", backup, CONTEXT);
    const archive = foreignArchive(lists, NOW);
    expect(skipped).toBe(1);
    expect(outline(archive)).toEqual([
      "Chores / -: Water plants",
      "Chores / -: > Fill the can",
      "Inbox / -: Think",
    ]);
    const [folder, chores] = archive.entities.project;
    expect(folder?.name).toBe("Home");
    expect(chores?.parentId).toBe(folder?.id);
    const [water, fill, think] = archive.entities.task;
    expect(water).toMatchObject({
      priority: 1,
      labels: ["green", "daily-job"],
      description: "All of them",
      due: { date: "2027-03-02", time: "09:00", recurrence: { interval: 2 } },
      reminders: [{ kind: "before", minutes: 30 }],
      completedAt: null,
    });
    // A whole day is the one it was in Berlin, though it was still the day before in New York.
    expect(fill).toMatchObject({
      priority: 3,
      due: { date: "2027-03-02", time: null },
      completedAt: "2027-03-01T08:00:00.000Z",
    });
    expect(think).toMatchObject({ due: null, description: "Due: soon" });
  });

  it("find parents by title, and put their sub-tasks with them", () => {
    const archive = read(
      "export.csv",
      [
        "Task ID,Completed At,Name,Section/Column,Assignee,Due Date,Tags,Notes,Projects,Parent task",
        '11,,Plan the party,Soon,Mika,2027-04-01,fun,"Big, loud","Summer, Work",',
        "12,2027-02-01,Book a band,,,,,,,Plan the party",
      ].join("\n"),
    );
    expect(outline(archive)).toEqual([
      "Summer / Soon: Plan the party",
      "Summer / Soon: > Book a band",
    ]);
    expect(archive.entities.task).toMatchObject([
      { description: "Big, loud\nAssignee: Mika", labels: ["fun"] },
      { completedAt: "2027-02-01T00:00:00.000Z" },
    ]);
  });
});

describe("a Trello board", () => {
  const board = {
    name: "Boat",
    desc: "Ours",
    lists: [
      { id: "l2", name: "Done", closed: false, pos: 2 },
      { id: "l1", name: "Doing", closed: false, pos: 1 },
      { id: "l3", name: "Old", closed: true, pos: 3 },
    ],
    cards: [
      { id: "c2", idList: "l2", name: "Sand", pos: 1, dueComplete: true },
      {
        id: "c1",
        idList: "l1",
        name: "Paint",
        desc: "Blue",
        pos: 1,
        due: "2027-03-04T17:00:00.000Z",
        labels: [
          { name: "", color: "red" },
          { name: "Big job", color: "sky" },
        ],
        attachments: [{ name: "shade", url: "https://example.com/blue" }],
      },
      { id: "c3", idList: "l1", name: "Gone", closed: true, pos: 2 },
      { id: "c4", idList: "l3", name: "Also gone", pos: 2 },
    ],
    checklists: [
      {
        id: "k1",
        idCard: "c1",
        name: "Buy",
        pos: 1,
        checkItems: [
          { id: "i2", name: "Brush", state: "incomplete", pos: 2 },
          { id: "i1", name: "Paint pot", state: "complete", pos: 1 },
        ],
      },
      { id: "k2", idCard: "c1", name: "Do", pos: 2, checkItems: [] },
      {
        id: "k3",
        idCard: "c2",
        name: "Steps",
        checkItems: [{ id: "i3", name: "Rough" }],
      },
    ],
    actions: [
      {
        type: "commentCard",
        date: "2027-02-02T10:00:00.000Z",
        data: { text: "Second", card: { id: "c1" } },
        memberCreator: { fullName: "Mika" },
      },
      {
        type: "commentCard",
        date: "2027-02-01T10:00:00.000Z",
        data: { text: "First", card: { id: "c1" } },
      },
      { type: "createCard", data: {} },
    ],
  };

  it("keeps its lists, cards, checklists, and comments, but nothing archived", () => {
    const archive = read("export.json", JSON.stringify(board));
    expect(outline(archive)).toEqual([
      "Boat / Doing: Paint",
      "Boat / Doing: > Buy",
      "Boat / Doing: > > Paint pot",
      "Boat / Doing: > > Brush",
      "Boat / Doing: > Do",
      "Boat / Done: Sand",
      "Boat / Done: > Rough",
    ]);
    const [paint, buy, pot, brush, , sand] = archive.entities.task;
    expect(paint).toMatchObject({
      description: "Blue\nshade: https://example.com/blue",
      labels: ["red", "Big-job"],
      due: { date: "2027-03-04", time: "12:00" },
    });
    expect(buy?.uncompletable).toBe(true);
    expect(pot?.completedAt).toBe(NOW.toISOString());
    expect(brush?.completedAt).toBeNull();
    expect(sand?.completedAt).toBe(NOW.toISOString());
    expect(archive.entities.comment).toMatchObject([
      { body: "**Someone:** First", createdAt: "2027-02-01T10:00:00.000Z" },
      { body: "**Mika:** Second", taskId: paint?.id },
    ]);
  });
});

describe("Google Tasks", () => {
  it("keeps each list, sub-tasks, and the day whatever the time zone", () => {
    const archive = read(
      "Takeout/Tasks/Tasks.json",
      JSON.stringify({
        kind: "tasks#taskLists",
        items: [
          {
            title: "Errands",
            items: [
              {
                id: "b",
                title: "Stamps",
                parent: "a",
                status: "completed",
                completed: "2027-02-01T10:00:00.000Z",
              },
              {
                id: "a",
                title: "Post office",
                notes: "Closes at 5",
                status: "needsAction",
                due: "2027-03-03T00:00:00Z",
              },
            ],
          },
          { title: "Empty" },
        ],
      }),
    );
    expect(outline(archive)).toEqual([
      "Errands / -: > Stamps",
      "Errands / -: Post office",
    ]);
    expect(archive.entities.project).toHaveLength(2);
    expect(archive.entities.task).toMatchObject([
      { completedAt: "2027-02-01T10:00:00.000Z" },
      { description: "Closes at 5", due: { date: "2027-03-03", time: null } },
    ]);
  });
});

describe("iCalendar to-dos", () => {
  it("keep their text, labels, priority, and state", () => {
    const task = only(
      "reminders.ics",
      todo(
        "UID:1",
        'DUE;TZID="Europe/Berlin:x":20270304T090000',
        "DESCRIPTION:Line one\\nline two\\, and a lo",
        " ng one",
        "CATEGORIES:home,a\\,b",
        "PRIORITY:5",
        "STATUS:COMPLETED",
        "COMPLETED:20270301T101500Z",
        "BEGIN:VALARM",
        "DESCRIPTION:Alarm",
        "URL:nope",
        "END:VALARM",
      ),
    );
    expect(task).toMatchObject({
      title: "It",
      description: "Line one\nline two, and a long one",
      labels: ["home", "a,b"],
      priority: 2,
      due: { date: "2027-03-04", time: "09:00" },
      completedAt: "2027-03-01T10:15:00.000Z",
    });
  });

  it.each([
    ["FREQ=WEEKLY;BYDAY=MO,WE", "every mon, wed"],
    ["FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", "every 2 weeks"],
    ["FREQ=MONTHLY;BYDAY=2TU", "every 2nd tue"],
    ["FREQ=MONTHLY;BYDAY=-1FR", "every last fri"],
    ["FREQ=MONTHLY;BYMONTHDAY=1,-1", "every 1st, last day"],
    ["FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=4", "every mar 4"],
    ["RRULE:FREQ=DAILY;UNTIL=20270401", "every day"],
  ])("repeat as before: %s", (rule, phrase) => {
    const task = only(
      "x.ics",
      todo("DUE;VALUE=DATE:20270304", `RRULE:${rule}`),
    );
    expect(task.due?.text.startsWith(phrase)).toBe(true);
    expect(task.description).toBe("");
  });

  it.each([
    "FREQ=DAILY;COUNT=3",
    "FREQ=SECONDLY",
    "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
    "FREQ=MONTHLY;BYDAY=MO",
    "FREQ=MONTHLY;BYMONTHDAY=-2",
    "FREQ=YEARLY;INTERVAL=2",
    "FREQ=DAILY;BYDAY=MO",
    "FREQ=DAILY;BYMONTH=2",
    "FREQ=DAILY;UNTIL=never",
  ])(
    "say so in the description when Waymark cannot repeat that way: %s",
    (rule) => {
      const task = only("x.ics", todo("DUE:20270304T250000Z", `RRULE:${rule}`));
      expect(task.due).toBeNull();
      const dated = only("x.ics", todo("DUE:20270304", `RRULE:${rule}`));
      expect(dated).toMatchObject({
        description: `Repeats: ${rule}`,
        due: { date: "2027-03-04", recurrence: null },
      });
    },
  );

  it("need to be there", () => {
    expect(() => read("x.ics", "BEGIN:VCALENDAR\nEND:VCALENDAR")).toThrow(
      "no to-dos",
    );
  });
});

describe("what does not fit", () => {
  it("is made to: deep or circular sub-tasks, long titles, and empty ones", () => {
    const line = (id: number, parent: number | string, title = "T"): string =>
      `${title},${String(id)},${String(parent)}`;
    const archive = read(
      "x.csv",
      [
        "Title,taskId,parentId",
        line(1, "", "a".repeat(600)),
        ...[2, 3, 4, 5, 6, 7].map((id) => line(id, id - 1)),
        line(8, 9),
        line(9, 8),
        line(10, 99),
      ].join("\n"),
    );
    expect(outline(archive).map((text) => text.split(">").length - 1)).toEqual([
      0, 1, 2, 3, 4, 4, 4, 0, 0, 0,
    ]);
    expect(archive.entities.task[0]?.title).toHaveLength(500);
    expect(archive.entities.task[0]?.description).toHaveLength(600);
    expect(only("x.ics", todo().replace("SUMMARY:It", "X:y")).title).toBe(
      "Untitled",
    );
  });

  it.each(["{", "[]", '{"kind":"other"}'])("is turned down: %s", (json) => {
    expect(() => read("x.json", json)).toThrow("JSON file");
  });
});
