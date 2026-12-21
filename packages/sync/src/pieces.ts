/** @file Text that is longer than one field may hold, as several. */

/** Where to end a piece: at the last space or line break in its second half, if there is one. */
function endOf(text: string, max: number): number {
  const space = Math.max(
    text.lastIndexOf(" ", max - 1),
    text.lastIndexOf("\n", max - 1),
  );
  if (space >= max / 2) {
    return space + 1;
  }
  // A character outside the basic plane takes two places; none is cut in half.
  return /[\uD800-\uDBFF]/.test(text.charAt(max - 1)) ? max - 1 : max;
}

/** Split text into pieces no longer than `max`, between words where possible; at least one. */
export function inPieces(text: string, max: number): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const end = endOf(rest, max);
    pieces.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end);
  }
  return [...pieces, rest];
}
