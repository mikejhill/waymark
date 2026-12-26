/** @file Read the changelog, so the app can say what is new in each version. */

/** What changed of one kind, such as Features. */
interface ChangeGroup {
  readonly title: string;
  readonly changes: readonly string[];
}

/** One version and what is new in it. */
export interface Release {
  readonly version: string;
  /** The day it came out, as `2026-12-22`. */
  readonly date: string;
  readonly groups: readonly ChangeGroup[];
}

/** Reads what changed in each release. */
export class Changelog {
  /** Every version in the changelog, newest first. */
  static releasesOf(changelog: string): Release[] {
    return changelog
      .split(/^## /m)
      .slice(1)
      .flatMap((part) => {
        const found = /^\[?(\d+\.\d+\.\d+)\]?.*\((\d{4}-\d\d-\d\d)\)/.exec(
          part,
        );
        return found?.[1] === undefined || found[2] === undefined
          ? []
          : [
              {
                version: found[1],
                date: found[2],
                groups: Changelog.#groupsOf(part),
              },
            ];
      });
  }

  /** A line of a list without its links, as a sentence. */
  static #plainChange(line: string): string {
    const text = line
      .replace(/^\* /, "")
      .replace(/(,? closes)? ?\(?\[[^\]]+\]\([^)]*\)\)?/g, "")
      .replace(/\*\*/g, "")
      .trim();
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  }

  /** The groups in one version's part of the changelog. */
  static #groupsOf(part: string): ChangeGroup[] {
    return part
      .split(/^### /m)
      .slice(1)
      .map((group) => {
        const [title = "", ...lines] = group.split(/\r?\n/);
        return {
          title: title.trim(),
          changes: lines
            .filter((line) => line.startsWith("* "))
            .map((line) => Changelog.#plainChange(line)),
        };
      });
  }
}
