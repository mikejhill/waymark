/** @file Tests for mentions in comments and the words for what others did. */

import { describe, expect, it } from "vitest";

import { Mentions, NewsText, type Notification } from "../../src/index.ts";

const PEOPLE = ["Ana", "Ana Lu", "Bo"];

describe("mentions", () => {
  it.each<[string, string[]]>([
    ["+Bo can you look?", ["Bo"]],
    ["Ask +ana lu, then +BO.", ["Ana Lu", "Bo"]],
    ["+Ana Luther", ["Ana"]],
    ["+Bob and +Cy", []],
    ["1+Bo, a+Bo, ++Bo", []],
    ["No one", []],
  ])("finds the people in %j", (text, names) => {
    expect(Mentions.find(text, PEOPLE).map(({ name }) => name)).toStrictEqual(
      names,
    );
  });

  it("says where each name is, with its plus sign", () => {
    expect(Mentions.find("Hi +Bo!", PEOPLE)).toStrictEqual([
      { name: "Bo", start: 3, end: 6 },
    ]);
  });

  it("finds nobody by an empty name", () => {
    expect(Mentions.find("a + b", [""])).toStrictEqual([]);
  });
});

describe("news in words", () => {
  const base: Notification = {
    id: "n",
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
    taskId: "t",
    title: "Plant the bulbs",
    at: "",
    readAt: null,
    snoozedUntil: null,
  };

  it.each<[Notification["event"], string | null]>([
    [undefined, null],
    ["assigned", "Bo gave you this task"],
    ["completed", "Bo completed this task"],
    ["commented", "Bo commented: Done?"],
    ["mentioned", "Bo mentioned you: Done?"],
    ["shared", "Bo shared this project with you"],
  ])("for %s", (event, words) => {
    expect(NewsText.of({ ...base, event, actor: "Bo", text: "Done?" })).toBe(
      words,
    );
  });

  it("tells a team from a project", () => {
    const joined = {
      ...base,
      event: "shared",
      teamId: "x",
      actor: "Bo",
    } as const;
    expect(NewsText.of(joined)).toBe("Bo added you to this team");
  });

  it("works without a name", () => {
    expect(NewsText.of({ ...base, event: "assigned" })).toBe(
      "Someone gave you this task",
    );
  });
});
