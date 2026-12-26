/** @file Splits CSV text into lines of cells. */

/** Text a spreadsheet would run as a formula, or that was marked as text before. */
export const CSV_FORMULA = /^'*[=+\-@\t]/;

/** Reads the cells of CSV text. */
export class CsvCells {
  /** Split a CSV file into lines of cells. Quoted cells may hold delimiters and line breaks. */
  static cells(source: string): string[][] {
    const text = source.replace(/^\uFEFF/, "");
    const delimiter = CsvCells.#delimiterOf(text);
    const lines: string[][] = [];
    let line: string[] = [];
    let at = 0;
    while (at < text.length) {
      const { cell, end } = CsvCells.#cellAt(text, at, delimiter);
      line.push(cell);
      at = end + (text.startsWith("\r\n", end) ? 2 : 1);
      if (text[end] !== delimiter) {
        lines.push(line);
        line = [];
      }
    }
    return line.length === 0 ? lines : [...lines, line];
  }

  /** The delimiter a file uses: the one its first line has most of. */
  static #delimiterOf(text: string): string {
    const first = /^[^\r\n]*/.exec(text)?.[0] ?? "";
    const count = (delimiter: string): number => first.split(delimiter).length;
    return [";", "\t"].reduce(
      (best, other) => (count(other) > count(best) ? other : best),
      ",",
    );
  }

  /** The cell that starts at an offset, and where it ends. */
  static #cellAt(
    text: string,
    start: number,
    delimiter: string,
  ): { readonly cell: string; readonly end: number } {
    const quoted = /"([^"]*(?:""[^"]*)*)"?/y;
    quoted.lastIndex = start;
    const match = quoted.exec(text);
    const inside = (match?.[1] ?? "").replaceAll('""', '"');
    let end = start + (match?.[0].length ?? 0);
    const from = end;
    while (end < text.length && !`${delimiter}\r\n`.includes(text[end] ?? "")) {
      end++;
    }
    return { cell: inside + text.slice(from, end), end };
  }
}
