/**
 * @file A list as plain text, and text read as a list (P8). Every line says by itself what it is:
 * `##` begins a section, `>` a line of the description of the task above it, and anything else is
 * a task, as far in as it is indented. The `[3]` in front of what is already in the list names it,
 * so that what a line stands for is never guessed.
 */

/** One row of list text. */
export type ListLine =
  | {
      readonly kind: "task";
      readonly depth: number;
      readonly text: string;
      readonly description: string;
    }
  | { readonly kind: "section"; readonly name: string };

/** A row as it was read, with the number in front of it. */
export type NumberedLine = ListLine & {
  /** The line of the text it is on, from 1. */
  readonly at: number;
  /** What it stands for, or null for something new. */
  readonly number: number | null;
};

/** What is wrong with a line. */
export interface LineProblem {
  readonly at: number;
  readonly message: string;
}

/** A text as rows, and what could not be read in it. */
export interface ReadList {
  readonly lines: readonly NumberedLine[];
  readonly problems: readonly LineProblem[];
}

/** Collects the rows of a text. */
class ListReader {
  readonly lines: NumberedLine[] = [];
  readonly problems: LineProblem[] = [];
  /** The lines of the description of the last task. */
  readonly #about: string[][] = [];

  /** Read one line. */
  read(raw: string, at: number): void {
    if (raw.trim() === "") {
      return;
    }
    const section = ListMarkup.section.exec(raw);
    const about = ListMarkup.description.exec(raw);
    if (section !== null) {
      this.#section((section[1] ?? "").trim(), at);
    } else if (about !== null) {
      this.#describe(about[1] ?? about[2] ?? "", at);
    } else {
      this.#task(raw, at);
    }
  }

  /** The rows, each task with its description. */
  done(): ReadList {
    return {
      lines: this.lines.map((line, index) =>
        line.kind === "section"
          ? line
          : { ...line, description: (this.#about[index] ?? []).join("\n") },
      ),
      problems: this.problems,
    };
  }

  /** Read the line of a section. */
  #section(text: string, at: number): void {
    const { number, rest } = ListMarkup.numbered(text);
    const name = number === null ? rest.replace(/^\\(?=\[\d)/, "") : rest;
    if (name === "") {
      this.problems.push({ at, message: "This section has no name." });
    }
    this.lines.push({ kind: "section", name, at, number });
  }

  /** Read a line of a description. */
  #describe(text: string, at: number): void {
    const index = this.lines.length - 1;
    if (this.lines[index]?.kind !== "task") {
      this.problems.push({
        at,
        message: "A description goes under its task, and there is none above.",
      });
      return;
    }
    (this.#about[index] ??= []).push(text);
  }

  /** Read the line of a task. */
  #task(raw: string, at: number): void {
    const { number, rest } = ListMarkup.numbered(raw.trim());
    const above = this.lines.at(-1);
    const deepest = above?.kind === "task" ? above.depth + 1 : 0;
    this.lines.push({
      kind: "task",
      depth: Math.min(ListMarkup.indentOf(raw), deepest),
      text: number === null ? ListMarkup.withoutBullet(rest) : rest,
      description: "",
      at,
      number,
    });
  }
}

/** Reads and writes a list as text. */
export class ListMarkup {
  static readonly section = /^\s*#{1,6}(?:\s+(.*))?$/;
  static readonly description = /^\s*>(?: (.*)|(.*))$/;
  static readonly #number = /^\[(\d{1,6})\](?:\s+|$)/;
  static readonly #bullet = /^(?:[-+*] |\[[ xX]\] )+/;
  /** What a new line cannot begin with and still be that task. */
  static readonly #needsEscape =
    /^(?:#{1,6}(?:\s|$)|>|\[\d{1,6}\]|[-+] |\[[ xX]\] )/;

  /** Leading indentation in levels: a tab or two spaces is one level. */
  static indentOf(raw: string): number {
    const lead = /^[\t ]*/.exec(raw)?.[0] ?? "";
    const tabs = lead.length - lead.replaceAll("\t", "").length;
    return Math.floor((lead.length + tabs) / 2);
  }

  /** The number in front of a line, and the rest of it. */
  static numbered(text: string): {
    readonly number: number | null;
    readonly rest: string;
  } {
    const found = ListMarkup.#number.exec(text);
    return found === null
      ? { number: null, rest: text }
      : { number: Number(found[1]), rest: text.slice(found[0].length).trim() };
  }

  /** A new task's text without the bullet or box a pasted list has. */
  static withoutBullet(text: string): string {
    // A star makes a task that is only a note, so it is a bullet only in front of a box.
    const bullet = ListMarkup.#bullet.exec(text)?.[0] ?? "";
    return bullet === "* " ? text : text.slice(bullet.length).trim();
  }

  /** Read list text. Blank lines are skipped, and indentation never jumps a level. */
  static read(text: string): ReadList {
    const reader = new ListReader();
    text.split(/\r?\n/).forEach((raw, index) => {
      reader.read(raw, index + 1);
    });
    return reader.done();
  }

  /** Rows as text. Without numbers, what would read as something else gets a backslash. */
  static write(
    rows: readonly (ListLine & { readonly number?: number })[],
  ): string {
    return rows
      .flatMap((row) => {
        const text = row.kind === "section" ? row.name : row.text;
        const isPlain =
          row.number !== undefined ||
          !(row.kind === "section" ? /^\[\d/ : ListMarkup.#needsEscape).test(
            text,
          );
        const words = `${row.number === undefined ? "" : `[${String(row.number)}] `}${isPlain ? "" : "\\"}${text}`;
        return row.kind === "section"
          ? `## ${words}`
          : [
              `${"  ".repeat(row.depth)}${words}`,
              ...ListMarkup.#descriptionLines(row.description, row.depth),
            ];
      })
      .join("\n");
  }

  /** The lines of a description, under a task at some depth. */
  static #descriptionLines(description: string, depth: number): string[] {
    const lead = "  ".repeat(depth + 1);
    return description === ""
      ? []
      : description
          .split(/\r?\n/)
          .map((line) => (line === "" ? `${lead}>` : `${lead}> ${line}`));
  }
}
