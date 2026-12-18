/** @file Tests that every task line round-trips through the formatter (P8). */

import { describe, expect, it } from "vitest";

import {
  escapeTitle,
  formatDue,
  formatDuration,
  formatTaskLine,
  parseTaskLine,
  plainDate,
  type Due,
  type LineFields,
  type TaskDraft,
} from "../../src/index.js";
import { lineContext } from "../context.js";

/** Turn a draft into the fields the formatter writes. */
function fieldsOf(draft: TaskDraft): LineFields {
  return {
    title: draft.title,
    priority: draft.priority ?? 4,
    projectName: draft.projectName,
    sectionName: draft.sectionName,
    labels: draft.labels,
    assigneeName: draft.assigneeName,
    due: draft.due,
    deadline: draft.deadline,
    durationMinutes: draft.durationMinutes,
    reminders: draft.reminders,
    uncompletable: draft.uncompletable,
  };
}

/** A due date without its typed phrase and recurrence anchor. */
function comparableDue(due: Due): Record<string, unknown> {
  return {
    date: due.date,
    time: due.time,
    recurrence:
      due.recurrence === null ? null : { ...due.recurrence, anchor: "" },
  };
}

/** Compare everything except the typed phrase and the recurrence anchor, which may differ. */
function comparable(draft: TaskDraft): Record<string, unknown> {
  return {
    ...fieldsOf(draft),
    due: draft.due === null ? null : comparableDue(draft.due),
    reminders: draft.reminders.map((reminder) =>
      reminder.kind === "at" ? comparableDue(reminder.due) : reminder,
    ),
  };
}

const LINES = [
  "Buy milk tomorrow",
  "Call mom tomorrow at 5pm p1 #Work /Meetings @phone",
  "Pay rent every 1st at 9am #Home @bills",
  "Water plants every mon, fri",
  "Haircut every! 3 weeks",
  "Review every 2nd tue at 2:30pm",
  "Close books every last day",
  "Birthday every jan 27",
  "Stretch every day until dec 20",
  "Stand up every 2 hours",
  "Draft report {jan 30} for 1h30m p2 @deep",
  "* Groceries #Home Improvement",
  "Call tom about the may report",
  "Read next week's notes",
  "Plan 2027-03-04 at 08:15",
  "Ask about p1 tickets",
  "Call mom tomorrow at 5pm !1h !10m p1 #Work",
  "Pack bags friday !tomorrow 9am",
  "Drink water !every mon, fri at 9am",
  "Fix the \\!30m typo",
];

describe("round trips", () => {
  it.each(LINES)("parses the formatted form of %s to the same task", (line) => {
    const context = lineContext();
    const first = parseTaskLine(line, context);
    const formatted = formatTaskLine(fieldsOf(first), context);
    const second = parseTaskLine(formatted, context);
    expect(comparable(second)).toEqual(comparable(first));
  });
});

describe("formatting", () => {
  it("writes absolute dates for one-off dues", () => {
    expect(
      formatDue({
        date: "2026-12-18",
        time: "17:00",
        recurrence: null,
        text: "tomorrow",
      }),
    ).toBe("dec 18 2026 at 5pm");
  });

  it.each([
    [45, "for 45m"],
    [120, "for 2h"],
    [90, "for 1h30m"],
  ])("writes %i minutes as %s", (minutes, text) => {
    expect(formatDuration(minutes)).toBe(text);
  });

  it("escapes title words that would parse as tokens", () => {
    expect(escapeTitle("Call tom", lineContext())).toBe("Call \\tom");
    expect(escapeTitle("Plain title", lineContext())).toBe("Plain title");
  });

  it("formats without a context as plain text", () => {
    const line = formatTaskLine({
      title: "Call tom",
      priority: 4,
      projectName: null,
      sectionName: null,
      labels: [],
      due: null,
      deadline: null,
      durationMinutes: null,
      reminders: [],
      uncompletable: false,
    });
    expect(line).toBe("Call tom");
  });
});

describe("dueText", () => {
  it("keeps the typed phrase while it still means the same date", () => {
    const draft = parseTaskLine("Pay rent tomorrow 9am", lineContext());
    expect(formatTaskLine({ ...fieldsOf(draft) }, lineContext())).toBe(
      "Pay rent tomorrow 9am",
    );
  });

  it("writes the absolute date once the phrase would mean another day", () => {
    const draft = parseTaskLine("Pay rent tomorrow", lineContext());
    const later = lineContext({ today: plainDate(2026, 12, 20) });
    expect(formatTaskLine({ ...fieldsOf(draft) }, later)).toBe(
      "Pay rent dec 18 2026",
    );
  });
});

describe("assignee text", () => {
  const context = lineContext({ people: new Map([["", ["Sam Lee"]]]) });

  it("reads back as the same person, and a title keeps its plus sign", () => {
    const first = parseTaskLine("Ask \\+Sam Lee +Sam Lee", context);
    expect(first.title).toBe("Ask +Sam Lee");
    const again = parseTaskLine(
      formatTaskLine(fieldsOf(first), context),
      context,
    );
    expect(again.title).toBe("Ask +Sam Lee");
    expect(again.assigneeName).toBe("Sam Lee");
  });
});
