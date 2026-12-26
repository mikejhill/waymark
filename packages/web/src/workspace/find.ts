/** @file What a search finds, in groups with the best fit first: tasks, places, settings, and commands (P5). */

import { Comparison } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { FindText } from "./find-text.ts";
import { Findables, type Findable } from "./findables.ts";
import { WordFit } from "./fit.ts";
import { Places } from "./places.ts";
import { Routes } from "./routes.ts";
import { ViewContents } from "./view-contents.ts";

/** Results of one kind under a heading. */
export interface FoundGroup {
  readonly title: string;
  readonly items: readonly Findable[];
  /** How many there are in all, with those that are left out. */
  readonly total: number;
}

/** What a search is asked. */
export interface FindRequest {
  readonly state: WorkspaceState;
  readonly typed: string;
  /** What was opened before, the latest first, by its key. */
  readonly recent: readonly string[];
  /** The headings whose results all show. */
  readonly whole: ReadonlySet<string>;
}

/** Results with how well they fit. */
interface Fitting {
  readonly title: string;
  readonly items: readonly Findable[];
  /** The best fit among them; lower is better. */
  readonly best: number;
}

/** Finds what fits the words typed. */
export class Finder {
  /** How many results a heading shows at first. */
  static readonly #shown = 5;

  readonly #request: FindRequest;

  constructor(request: FindRequest) {
    this.#request = request;
  }

  /** Find what fits what is typed, or what is of use before anything is. */
  find(): FoundGroup[] {
    const { state, whole } = this.#request;
    const { scope, text } = FindText.scopeOf(this.#request.typed);
    if (scope === null && text === "") {
      return this.#atFirst();
    }
    const words = FindText.wordsOf(text);
    const all = new Findables(state).all();
    if (scope !== null) {
      const items = all.get(scope.title) ?? [];
      return words.length === 0
        ? Finder.#cut(scope.title, items, true)
        : Finder.#cut(
            scope.title,
            this.#fitting(scope.title, items, words).items,
            true,
          );
    }
    const tasks = this.#fitting(
      "Tasks",
      new ViewContents(state)
        .find(text, Number.POSITIVE_INFINITY)
        .flatMap(({ id }) => new Findables(state).taskResult(id) ?? []),
      words,
    );
    // The heading with the closest fit is first; among equals, tasks are, as there are most of them.
    return [
      tasks,
      ...[...all].map(([title, items]) => this.#fitting(title, items, words)),
    ]
      .sort((a, b) => a.best - b.best)
      .flatMap(({ title, items }) =>
        Finder.#cut(title, items, whole.has(title)),
      );
  }

  /** The first results of a heading, or all of them once they were asked for. */
  static #cut(
    title: string,
    items: readonly Findable[],
    whole: boolean,
  ): FoundGroup[] {
    // One more fits where the row that shows the rest would be.
    const limit =
      whole || items.length === Finder.#shown + 1
        ? items.length
        : Finder.#shown;
    return items.length === 0
      ? []
      : [{ title, items: items.slice(0, limit), total: items.length }];
  }

  /** Before anything is typed: what was open lately, and the ways to go on. */
  #atFirst(): FoundGroup[] {
    const { state, recent, whole } = this.#request;

    const all = new Findables(state).all();
    const known = new Map(
      [...all.values()].flat().map((each) => [each.key, each]),
    );
    const pages = Findables.mainPages();
    const main = new Set(pages.map(({ key }) => key));
    const lately = recent
      .filter((key) => !main.has(key))
      .flatMap(
        (key) =>
          known.get(key) ??
          (key.startsWith("task/")
            ? (new Findables(state).taskResult(key.slice("task/".length)) ?? [])
            : []),
      )
      .slice(0, Finder.#shown);
    const favorites = new Places(state)
      .favorites()
      .flatMap(({ ref }) => known.get(Routes.hashOf(ref)) ?? []);
    return [
      ...Finder.#cut("Recent", lately, true),
      ...Finder.#cut("Go To", pages, true),
      ...Finder.#cut("Favorites", favorites, whole.has("Favorites")),
      ...Finder.#cut(
        "Commands",
        all.get("Commands") ?? [],
        whole.has("Commands"),
      ),
    ];
  }

  /** The results that hold every word, best first, and among equals what was open lately. */
  #fitting(
    title: string,
    items: readonly Findable[],
    words: readonly string[],
  ): Fitting {
    const { recent } = this.#request;

    const age = (key: string): number => {
      const at = recent.indexOf(key);
      return at === -1 ? recent.length : at;
    };
    const found = items
      .flatMap((item) => {
        // "settings data" finds what is called Your Data and stands in Settings.
        const fit =
          WordFit.of(item.title, words) ??
          (WordFit.of(`${item.title} ${item.context ?? ""}`, words) === null
            ? null
            : 4);
        return fit === null ? [] : [{ item, fit }];
      })
      .sort((a, b) =>
        Comparison.first(a.fit - b.fit, age(a.item.key) - age(b.item.key)),
      );
    return {
      title,
      items: found.map(({ item }) => item),
      best: found[0]?.fit ?? Number.POSITIVE_INFINITY,
    };
  }
}
