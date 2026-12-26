/** @file Labels of an archive that is being made. */

import type { Archive } from "../archive.ts";
import type { Fresh } from "./fresh.ts";

/** A label as an archive holds it. */
type Label = Archive["entities"]["label"][number];

/** Collects labels by name. */
export class ArchiveLabels {
  static readonly #maxLabel = 60;
  static readonly #maxLabels = 50;

  readonly #fresh: Fresh;
  readonly #all = new Map<string, Label>();

  constructor(fresh: Fresh) {
    this.#fresh = fresh;
  }

  /** Every label so far. */
  get all(): readonly Label[] {
    return [...this.#all.values()];
  }

  /** Names as labels, and those that are too many for one task. */
  labelled(names: readonly string[]): {
    readonly labels: readonly string[];
    readonly more: readonly string[];
  } {
    const labels = [
      ...new Set(
        names
          .map((name) => ArchiveLabels.#labelName(name))
          .filter((name) => name !== "")
          .map((name) => this.#label(name)),
      ),
    ];
    return {
      labels: labels.slice(0, ArchiveLabels.#maxLabels),
      more: labels.slice(ArchiveLabels.#maxLabels),
    };
  }

  /** The label for a name, made the first time. */
  #label(name: string): string {
    const key = name.toLowerCase();
    const label = this.#all.get(key) ?? {
      ...this.#fresh.base(),
      name,
      color: "slate",
      order: this.#fresh.next(),
      favorite: false,
    };
    this.#all.set(key, label);
    return label.name;
  }

  /** A label's name without what a task line could not hold; empty when nothing is left. */
  static #labelName(name: string): string {
    return name
      .trim()
      .replace(/[\s@#{}]+/g, "-")
      .replace(/^-/, "")
      .slice(0, ArchiveLabels.#maxLabel);
  }
}
