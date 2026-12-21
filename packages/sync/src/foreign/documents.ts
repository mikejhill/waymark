/** @file JSON files: a Trello board with its cards, and the task lists of a Google account. */

import type { TimeZone } from "@waymark/core";
import { z } from "zod";

import {
  below,
  plainTask,
  type ForeignComment,
  type ForeignList,
  type ForeignTask,
} from "./list.js";
import { readDue } from "./when.js";

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");
const flag = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false);
const place = z.number().catch(0);

/** The parts of a board's export that are kept. */
const boardSchema = z.object({
  name: text,
  desc: text,
  lists: z.array(
    z.object({ id: z.string(), name: text, closed: flag, pos: place }),
  ),
  cards: z.array(
    z.object({
      id: z.string(),
      idList: text,
      name: text,
      desc: text,
      closed: flag,
      pos: place,
      due: text,
      dueComplete: flag,
      labels: z.array(z.object({ name: text, color: text })).default([]),
      attachments: z.array(z.object({ name: text, url: text })).default([]),
    }),
  ),
  checklists: z
    .array(
      z.object({
        id: z.string(),
        idCard: text,
        name: text,
        pos: place,
        checkItems: z
          .array(
            z.object({
              id: z.string(),
              name: text,
              state: text,
              pos: place,
              due: text,
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  actions: z
    .array(
      z.object({
        type: text,
        date: text,
        data: z.object({
          text: z.string().catch(""),
          card: z.object({ id: z.string() }).optional().catch(undefined),
        }),
        memberCreator: z.object({ fullName: text }).optional().catch(undefined),
      }),
    )
    .catch([]),
});

/** A board. */
type Board = z.output<typeof boardSchema>;

/** A card on a board. */
type Card = Board["cards"][number];

/** The parts of a Google Tasks export that are kept. */
const googleSchema = z.object({
  kind: z.literal("tasks#taskLists"),
  items: z.array(
    z.object({
      title: text,
      items: z
        .array(
          z.object({
            id: z.string(),
            title: text,
            notes: text,
            status: text,
            completed: text,
            due: text,
            parent: text,
          }),
        )
        .default([]),
    }),
  ),
});

/** A task in a Google Tasks export. */
type GoogleTask = z.output<
  typeof googleSchema
>["items"][number]["items"][number];

/** Text, or something else when it is empty. */
function or(value: string, otherwise: string): string {
  return value === "" ? otherwise : value;
}

/** Things in the order their numbers say. */
function inPlace<T extends { readonly pos: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.pos - b.pos);
}

/** The sub-tasks a card's checklists become. With several, each checklist is a sub-task itself. */
function checklistTasks(
  board: Board,
  card: Card,
  zone: TimeZone,
): ForeignTask[] {
  const lists = inPlace(
    board.checklists.filter(({ idCard }) => idCard === card.id),
  );
  const alone = lists.length === 1;
  return lists.flatMap((list) => {
    const heading: ForeignTask = {
      ...plainTask(list.id, or(list.name, "Checklist")),
      parentId: card.id,
      uncompletable: true,
    };
    const items = inPlace(list.checkItems).map((item): ForeignTask => {
      const { due, unread } = readDue(item.due, { zone });
      return {
        ...plainTask(item.id, item.name),
        parentId: alone ? card.id : list.id,
        description: unread,
        due,
        completedAt: item.state === "complete" ? "" : null,
      };
    });
    return alone ? items : [heading, ...items];
  });
}

/** A card's comments, oldest first, each with who wrote it. */
function commentsOn(board: Board, card: Card): ForeignComment[] {
  return board.actions
    .filter(
      ({ type, data }) => type === "commentCard" && data.card?.id === card.id,
    )
    .map(({ data, date, memberCreator }) => ({
      body: `**${or(memberCreator?.fullName ?? "", "Someone")}:** ${data.text}`,
      at: date,
    }))
    .reverse();
}

/** The tasks a card becomes: itself, then its checklists. */
function cardTasks(
  board: Board,
  card: Card,
  section: string | null,
  zone: TimeZone,
): ForeignTask[] {
  const { due, unread } = readDue(card.due, { zone });
  const links = card.attachments
    .filter(({ url }) => url !== "")
    .map(({ name, url }) => `${or(name, "Attachment")}: ${url}`);
  const task: ForeignTask = {
    ...plainTask(card.id, card.name),
    description: below(card.desc, [unread, ...links]),
    section,
    labels: card.labels.map(({ name, color }) => or(name, color)),
    due,
    completedAt: card.dueComplete ? "" : null,
    comments: commentsOn(board, card),
  };
  return [task, ...checklistTasks(board, card, zone)];
}

/** A board as a list, with its lists as sections. What was archived stays behind. */
function boardList(board: Board, name: string, zone: TimeZone): ForeignList {
  const lists = inPlace(board.lists.filter(({ closed }) => !closed));
  const cards = inPlace(board.cards.filter(({ closed }) => !closed));
  return {
    name: or(board.name, name),
    folder: null,
    description: board.desc,
    sections: lists.map((list) => list.name),
    tasks: [
      // A card whose list the file leaves out is kept, in no section.
      ...cards
        .filter(({ idList }) => !board.lists.some(({ id }) => id === idList))
        .flatMap((card) => cardTasks(board, card, null, zone)),
      ...lists.flatMap((list) =>
        cards
          .filter(({ idList }) => idList === list.id)
          .flatMap((card) => cardTasks(board, card, list.name, zone)),
      ),
    ],
  };
}

/** A task from a Google account. */
function googleTask(item: GoogleTask, zone: TimeZone): ForeignTask {
  // Only the day is kept, written as midnight in UTC.
  const { due, unread } = readDue(item.due.slice(0, 10), { zone });
  return {
    ...plainTask(item.id, item.title),
    parentId: item.parent === "" ? null : item.parent,
    description: below(item.notes, [unread]),
    due,
    completedAt: item.status === "completed" ? item.completed : null,
  };
}

/** Parse JSON; undefined when it is damaged. */
function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

/** The lists in a JSON file, or null when it is from no app Waymark knows. */
export function readDocument(
  json: string,
  name: string,
  zone: TimeZone,
): ForeignList[] | null {
  const document = parse(json);
  const board = boardSchema.safeParse(document);
  if (board.success) {
    return [boardList(board.data, name, zone)];
  }
  const google = googleSchema.safeParse(document);
  return google.success
    ? google.data.items.map(({ title, items }) => ({
        name: or(title, name),
        folder: null,
        description: "",
        sections: [],
        tasks: items.map((item) => googleTask(item, zone)),
      }))
    : null;
}
