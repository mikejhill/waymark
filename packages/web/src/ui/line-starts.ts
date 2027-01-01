/** @file What a line to add starts as. */

import type { PickedLine } from "../workspace/index.ts";
import { Drafts } from "./drafts.ts";
import type { UnfinishedLine } from "./unfinished-line.ts";

/** A line as it begins: words that say what the view gives, and what no words can say. */
export type BegunLine = PickedLine;

/** An unfinished line with a value for everything. */
export type WholeLine = Required<Omit<UnfinishedLine, "opened" | "target">>;

/** What a line is given to start with. */
export interface GivenLine {
  /** What the line starts as; when it changes, a line nobody has touched follows. */
  readonly initial?: string;
  /** What the description starts as, for a task that has one. */
  readonly described?: string;
  /** A line left unfinished earlier, to go on with. */
  readonly unfinished?: UnfinishedLine;
}

/** What a line starts as. */
export class LineStarts {
  /** A line that starts empty. */
  static readonly fromNothing: BegunLine = {
    line: { text: "", disabled: [] },
    picks: {},
  };

  /** What a line starts as: what was left in it, or what it is given. */
  static of(props: GivenLine, begin: BegunLine | undefined): WholeLine {
    const { unfinished } = props;
    const fresh = LineStarts.#fresh(props, begin);
    if (unfinished === undefined) {
      return fresh;
    }
    return begin !== undefined && Drafts.isEmpty(unfinished)
      ? fresh
      : { ...fresh, written: [], picks: {}, ...unfinished };
  }

  /** What a line starts as when nothing was left in it: what it is given. */
  static #fresh(
    { initial = "", described = "" }: GivenLine,
    begin: BegunLine | undefined,
  ): WholeLine {
    return {
      text: initial,
      disabled: [],
      written: [],
      ...begin?.line,
      picks: begin?.picks ?? {},
      description: described,
      subTasks: [],
      files: [],
    };
  }
}
