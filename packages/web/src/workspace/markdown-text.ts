/** @file What can be told about a description's Markdown without reading all of it. */

/** Signs of Markdown: marks around words, a link, or a line that starts as a list, heading, or quote. */
const SIGNS =
  /[*_`]|~~|\]\(|https?:\/\/|www\.|^[ \t]*(?:#{1,6}|>|[-+]|\d+[.)])\s|^[ \t]*\||^-{3,}[ \t]*$/m;

/** How much of a line is read: more than a row has room for, and little enough that no line is slow. */
const MOST = 500;

/** Whether a text may hold Markdown; plain words, also over several lines, do not. */
export function mayHoldMarkdown(text: string): boolean {
  return SIGNS.test(text);
}

/** The first line that says something, without the marks that only shape it: for one line in a list. */
export function plainFirstLine(text: string): string {
  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      continue;
    }
    const plain = line
      .slice(0, MOST)
      .replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/!?\[([^\]]*)\]\([^()\s]*\)/g, "$1")
      .replace(/(\*\*|__|~~|`)(?=\S)(.*?\S)\1/g, "$2")
      .replace(/(?<![\w*])\*(?=\S)([^*]*[^\s*])\*(?![\w*])/g, "$1")
      .replace(/(?<![\w_])_(?=\S)([^_]*[^\s_])_(?![\w_])/g, "$1")
      .trim();
    if (/[^\s*_`~|-]/.test(plain)) {
      return plain;
    }
  }
  return "";
}
