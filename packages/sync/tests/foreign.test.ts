/** @file Tests for reading lists from other task managers. */

import { TimeZone, ValidationError } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  ArchiveBuilder,
  ForeignReader,
  type Archive,
  type ForeignContext,
} from "../src/index.ts";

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

/** Reads files of other apps. */
class Files {
  /** Read a file into an archive. */
  static read(name: string, source: string): Archive {
    const { lists } = ForeignReader.read(name, source, CONTEXT);
    return ArchiveBuilder.build(lists, NOW);
  }

  /** An archive's tasks as an outline: `Project / Section: > Title`. */
  static outline({ entities }: Archive): string[] {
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
  static only(name: string, source: string): Archive["entities"]["task"][0] {
    const [task, another] = Files.read(name, source).entities.task;
    if (task === undefined || another !== undefined) {
      throw new Error("The file does not have one task");
    }
    return task;
  }

  /** An iCalendar file with one to-do. */
  static todo(...lines: string[]): string {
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
}

describe("CSV outlines", () => {
  it("become a project named after the file, with sections and sub-tasks", () => {
    const archive = Files.read(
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
    expect(Files.outline(archive)).toStrictEqual([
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
    const { entities } = Files.read("inbox.csv", "Title\nCall Ana\n");
    expect(entities.project).toMatchObject([{ name: "Inbox", isInbox: true }]);
    expect(() => Files.read("x.csv", "a,b\n1,2\n")).toThrow(ValidationError);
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
    const { lists, skipped } = ForeignReader.read(
      "backup.csv",
      backup,
      CONTEXT,
    );
    const archive = ArchiveBuilder.build(lists, NOW);
    expect(skipped).toBe(1);
    expect(Files.outline(archive)).toStrictEqual([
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
      description: "All of them\nTime zone: Europe/Berlin",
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

  it("keep times and reminders they cannot read as text", () => {
    const row = (due: string, reminder: string): string =>
      `Title,List Name,Due Date,Reminder\nT,Home,${due},${reminder}\n`;
    expect(
      Files.only("x.csv", row("2027-01-15 09:75", "-PT30M")),
    ).toMatchObject({
      due: null,
      reminders: [],
      description: "Due: 2027-01-15 09:75\nReminders: -PT30M",
    });
    expect(
      Files.only("x.csv", row("2027-01-15 09:15", "-PT3600S -PT90S")),
    ).toMatchObject({
      due: { date: "2027-01-15", time: "09:15" },
      reminders: [{ kind: "before", minutes: 60 }],
      description: "Reminders: -PT90S",
    });
    expect(
      Files.only("x.csv", row("2027-01-15T09:15:00+99:99", "")),
    ).toMatchObject({
      due: null,
      description: "Due: 2027-01-15T09:15:00+99:99",
    });
  });

  it("move times from the time zone they name", () => {
    const task = Files.only(
      "x.csv",
      "Title,List Name,Due Date,Timezone\nT,Home,2027-03-04 15:00,Europe/Berlin\n",
    );
    expect(task.due).toMatchObject({ date: "2027-03-04", time: "09:00" });
  });

  it("find parents by title, and put their sub-tasks with them", () => {
    const archive = Files.read(
      "export.csv",
      [
        "Task ID,Completed At,Name,Section/Column,Assignee,Due Date,Tags,Notes,Projects,Parent task",
        '11,,Plan the party,Soon,Mika,2027-04-01,fun,"Big, loud","Summer, Work",',
        "12,2027-02-01,Book a band,,,,,,,Plan the party",
      ].join("\n"),
    );
    expect(Files.outline(archive)).toStrictEqual([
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
      { id: "c5", idList: "l9", name: "Stray", pos: 3 },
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
    const archive = Files.read("export.json", JSON.stringify(board));
    expect(Files.outline(archive)).toStrictEqual([
      "Boat / -: Stray",
      "Boat / Doing: Paint",
      "Boat / Doing: > Buy",
      "Boat / Doing: > > Paint pot",
      "Boat / Doing: > > Brush",
      "Boat / Doing: > Do",
      "Boat / Done: Sand",
      "Boat / Done: > Rough",
    ]);
    const [, paint, buy, pot, brush, , sand] = archive.entities.task;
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
    const archive = Files.read(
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
    expect(Files.outline(archive)).toStrictEqual([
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
    const task = Files.only(
      "reminders.ics",
      Files.todo(
        "UID:1",
        'DUE;TZID="Home: x":20270304T090000',
        "DESCRIPTION:Line one\\nline two\\, and a lo",
        " ng one",
        "CATEGORIES:home,a\\,b",
        "PRIORITY:5",
        "STATUS:COMPLETED",
        "COMPLETED:20270301T101500Z",
        "BEGIN:VALARM",
        "DESCRIPTION:Alarm",
        "URL:nope",
        "TRIGGER:-PT15M",
        "END:VALARM",
        "BEGIN:VALARM",
        "TRIGGER:PT5M",
        "END:VALARM",
        "LOCATION:Attic",
      ),
    );
    expect(task).toMatchObject({
      title: "It",
      description:
        "Line one\nline two, and a long one\nTime zone: Home: x\nReminders: PT5M\nLocation: Attic",
      reminders: [{ kind: "before", minutes: 15 }],
      labels: ["home", "a,b"],
      priority: 2,
      due: { date: "2027-03-04", time: "09:00" },
      completedAt: "2027-03-01T10:15:00.000Z",
    });
  });

  it("move times from their own time zone, and keep the days they leave out", () => {
    const task = Files.only(
      "x.ics",
      Files.todo(
        "DTSTART;TZID=Europe/Berlin:20270301T080000",
        "DUE;TZID=/example.org/Europe/Berlin:20270304T150000",
        "RRULE:FREQ=WEEKLY;BYDAY=TH",
        "EXDATE;TZID=Europe/Berlin:20270311T150000,20270318T150000",
        "EXDATE;VALUE=DATE:20270325",
        "RDATE;VALUE=DATE:20270326",
        "BEGIN:VALARM",
        "TRIGGER:-PT3600S",
        "END:VALARM",
        "BEGIN:VALARM",
        "TRIGGER;RELATED=END:-P1W",
        "END:VALARM",
      ),
    );
    expect(task.due).toMatchObject({ date: "2027-03-04", time: "09:00" });
    expect(task.due?.recurrence?.frequency).toBe("week");
    expect(task.description.split("\n")).toStrictEqual([
      "Time zone: Europe/Berlin",
      "Except: 2027-03-11 09:00, 2027-03-18 10:00, 2027-03-25",
      "Also: 2027-03-26",
      "Starts: 2027-03-01 02:00",
      "Alarms: -PT3600S",
    ]);
    expect(task.reminders).toStrictEqual([{ kind: "before", minutes: 10_080 }]);
  });

  it("say when a rule names a weekday that is another one here", () => {
    const task = Files.only(
      "x.ics",
      Files.todo(
        "DUE;TZID=Asia/Tokyo:20270305T080000",
        "RRULE:FREQ=WEEKLY;BYDAY=FR",
      ),
    );
    expect(task).toMatchObject({
      due: { date: "2027-03-04", time: "18:00", recurrence: null },
      description: "Repeats: FREQ=WEEKLY;BYDAY=FR\nTime zone: Asia/Tokyo",
    });
    const utc = Files.todo(
      "DUE:20270305T020000Z",
      "RRULE:FREQ=WEEKLY;BYDAY=FR",
    );
    expect(Files.only("x.ics", utc)).toMatchObject({
      due: { date: "2027-03-04", time: "21:00", recurrence: null },
      description: "Repeats: FREQ=WEEKLY;BYDAY=FR\nTime zone: UTC",
    });
    const long = Files.todo(`DUE;TZID=${"a".repeat(100_000)}:20270305T020000`);
    expect(Files.only("x.ics", long).due?.time).toBe("02:00");
  });

  it("say when they start at the same time of day in another time zone", () => {
    const task = Files.only(
      "x.ics",
      Files.todo(
        "DTSTART;TZID=Europe/Berlin:20270304T090000",
        "DUE;TZID=America/New_York:20270304T090000",
      ),
    );
    expect(task.description).toBe("Starts: 2027-03-04 03:00");
  });

  it("are inside their parents only, and events count as left out", () => {
    const source = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "SUMMARY:Party",
      "END:VEVENT",
      "BEGIN:VTODO",
      "UID:a",
      "SUMMARY:Plan",
      "RELATED-TO;RELTYPE=CHILD:b",
      "END:VTODO",
      "BEGIN:VTODO",
      "UID:b",
      "SUMMARY:Invite",
      "RELATED-TO;RELTYPE=SIBLING:c",
      "RELATED-TO:a",
      "END:VTODO",
      "END:VCALENDAR",
    ].join("\n");
    expect(Files.outline(Files.read("x.ics", source))).toStrictEqual([
      "x / -: Plan",
      "x / -: > Invite",
    ]);
    expect(ForeignReader.read("x.ics", source, CONTEXT).skipped).toBe(1);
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
    const task = Files.only(
      "x.ics",
      Files.todo("DUE;VALUE=DATE:20270304", `RRULE:${rule}`),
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
      const task = Files.only(
        "x.ics",
        Files.todo("DUE:20270304T250000Z", `RRULE:${rule}`),
      );
      expect(task.due).toBeNull();
      const dated = Files.only(
        "x.ics",
        Files.todo("DUE:20270304", `RRULE:${rule}`),
      );
      expect(dated).toMatchObject({
        description: `Repeats: ${rule}`,
        due: { date: "2027-03-04", recurrence: null },
      });
    },
  );

  it("need to be there", () => {
    expect(() => Files.read("x.ics", "BEGIN:VCALENDAR\nEND:VCALENDAR")).toThrow(
      "no to-dos",
    );
  });
});

describe("what does not fit", () => {
  it("is made to: deep or circular sub-tasks, long titles, and empty ones", () => {
    const line = (id: number, parent: number | string, title = "T"): string =>
      `${title},${String(id)},${String(parent)}`;
    const archive = Files.read(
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
    expect(
      Files.outline(archive).map((text) => text.split(">").length - 1),
    ).toStrictEqual([0, 1, 2, 3, 4, 4, 4, 0, 0, 0]);
    expect(archive.entities.task[0]?.title).toHaveLength(500);
    expect(archive.entities.task[0]?.description).toHaveLength(600);
    expect(
      Files.only("x.ics", Files.todo().replace("SUMMARY:It", "X:y")).title,
    ).toBe("Untitled");
  });

  it("goes on in comments when a description is too long", () => {
    const words = Array.from({ length: 6000 }, (_, n) => `n${String(n)}`).join(
      " ",
    );
    const { entities } = Files.read(
      "x.csv",
      `Title,List Name,Notes\nT,Home,${words}\n`,
    );
    const texts = [
      entities.task[0]?.description,
      ...entities.comment
        .toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
        .map(({ body }) => body),
    ];
    expect(texts.length).toBeGreaterThan(3);
    expect(new Set(entities.comment.map((c) => c.createdAt)).size).toBe(
      entities.comment.length,
    );
    expect(texts.join(" ")).toBe(words);
  });

  it("is named in the description when a task has more labels than it can hold", () => {
    const names = Array.from({ length: 52 }, (_, n) => `l${String(n)}`);
    const task = Files.only(
      "x.csv",
      `Title,List Name,Tags\nT,Home,"${names.join(",")}"\n`,
    );
    expect(task.labels).toHaveLength(50);
    expect(task.description).toBe("Labels: l50, l51");
  });

  it.each(["{", "[]", '{"kind":"other"}'])("is turned down: %s", (json) => {
    expect(() => Files.read("x.json", json)).toThrow("JSON file");
  });
});
