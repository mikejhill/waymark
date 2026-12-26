/** @file JSON files: a Trello board with its cards, and the task lists of a Google account. */

import type { TimeZone } from "@waymark/core";
import type { z } from "zod";

import { DocumentSchemas } from "./document-schemas.ts";
import {
  ForeignTasks,
  type ForeignComment,
  type ForeignList,
  type ForeignTask,
} from "./list.ts";
import { DueReader } from "./when.ts";

/** A board. */
type Board = z.output<typeof DocumentSchemas.board>;

/** A card on a board. */
type Card = Board["cards"][number];

/** A task in a Google Tasks export. */
type GoogleTask = z.output<
  typeof DocumentSchemas.google
>["items"][number]["items"][number];

/** Reads other apps' JSON files as lists. */
export class DocumentReader {
  readonly #zone: TimeZone;

  constructor(zone: TimeZone) {
    this.#zone = zone;
  }

  /** The lists in a JSON file, or null when it is from no app Waymark knows. */
  read(json: string, name: string): ForeignList[] | null {
    const document = DocumentReader.#parse(json);
    const board = DocumentSchemas.board.safeParse(document);
    if (board.success) {
      return [this.#boardList(board.data, name)];
    }
    const google = DocumentSchemas.google.safeParse(document);
    return google.success
      ? google.data.items.map(({ title, items }) => ({
          name: DocumentReader.#or(title, name),
          folder: null,
          description: "",
          sections: [],
          tasks: items.map((item) => this.#googleTask(item)),
        }))
      : null;
  }

  /** Text, or something else when it is empty. */
  static #or(value: string, otherwise: string): string {
    return value === "" ? otherwise : value;
  }

  /** Things in the order their numbers say. */
  static #inPlace<T extends { readonly pos: number }>(
    items: readonly T[],
  ): T[] {
    return [...items].sort((a, b) => a.pos - b.pos);
  }

  /** The sub-tasks a card's checklists become. With several, each checklist is a sub-task itself. */
  #checklistTasks(board: Board, card: Card): ForeignTask[] {
    const lists = DocumentReader.#inPlace(
      board.checklists.filter(({ idCard }) => idCard === card.id),
    );
    const alone = lists.length === 1;
    return lists.flatMap((list) => {
      const heading: ForeignTask = {
        ...ForeignTasks.plain(
          list.id,
          DocumentReader.#or(list.name, "Checklist"),
        ),
        parentId: card.id,
        uncompletable: true,
      };
      const items = DocumentReader.#inPlace(list.checkItems).map(
        (item): ForeignTask => {
          const { due, unread } = DueReader.read(item.due, {
            zone: this.#zone,
          });
          return {
            ...ForeignTasks.plain(item.id, item.name),
            parentId: alone ? card.id : list.id,
            description: unread,
            due,
            completedAt: item.state === "complete" ? "" : null,
          };
        },
      );
      return alone ? items : [heading, ...items];
    });
  }

  /** A card's comments, oldest first, each with who wrote it. */
  static #commentsOn(board: Board, card: Card): ForeignComment[] {
    return board.actions
      .filter(
        ({ type, data }) => type === "commentCard" && data.card?.id === card.id,
      )
      .map(({ data, date, memberCreator }) => ({
        body: `**${DocumentReader.#or(memberCreator?.fullName ?? "", "Someone")}:** ${data.text}`,
        at: date,
      }))
      .reverse();
  }

  /** The tasks a card becomes: itself, then its checklists. */
  #cardTasks(board: Board, card: Card, section: string | null): ForeignTask[] {
    const { due, unread } = DueReader.read(card.due, { zone: this.#zone });
    const links = card.attachments
      .filter(({ url }) => url !== "")
      .map(
        ({ name, url }) => `${DocumentReader.#or(name, "Attachment")}: ${url}`,
      );
    const task: ForeignTask = {
      ...ForeignTasks.plain(card.id, card.name),
      description: ForeignTasks.below(card.desc, [unread, ...links]),
      section,
      labels: card.labels.map(({ name, color }) =>
        DocumentReader.#or(name, color),
      ),
      due,
      completedAt: card.dueComplete ? "" : null,
      comments: DocumentReader.#commentsOn(board, card),
    };
    return [task, ...this.#checklistTasks(board, card)];
  }

  /** A board as a list, with its lists as sections. What was archived stays behind. */
  #boardList(board: Board, name: string): ForeignList {
    const lists = DocumentReader.#inPlace(
      board.lists.filter(({ closed }) => !closed),
    );
    const cards = DocumentReader.#inPlace(
      board.cards.filter(({ closed }) => !closed),
    );
    return {
      name: DocumentReader.#or(board.name, name),
      folder: null,
      description: board.desc,
      sections: lists.map((list) => list.name),
      tasks: [
        // A card whose list the file leaves out is kept, in no section.
        ...cards
          .filter(({ idList }) => !board.lists.some(({ id }) => id === idList))
          .flatMap((card) => this.#cardTasks(board, card, null)),
        ...lists.flatMap((list) =>
          cards
            .filter(({ idList }) => idList === list.id)
            .flatMap((card) => this.#cardTasks(board, card, list.name)),
        ),
      ],
    };
  }

  /** A task from a Google account. */
  #googleTask(item: GoogleTask): ForeignTask {
    // Only the day is kept, written as midnight in UTC.
    const { due, unread } = DueReader.read(item.due.slice(0, 10), {
      zone: this.#zone,
    });
    return {
      ...ForeignTasks.plain(item.id, item.title),
      parentId: item.parent === "" ? null : item.parent,
      description: ForeignTasks.below(item.notes, [unread]),
      due,
      completedAt: item.status === "completed" ? item.completed : null,
    };
  }

  /** Parse JSON; undefined when it is damaged. */
  static #parse(json: string): unknown {
    try {
      return JSON.parse(json);
    } catch {
      return undefined;
    }
  }
}
