/** @file The marks behind a task line: each part it understands is underlined as it is typed (P1). */

import type { LineToken } from "@waymark/core";
import type { ReactElement } from "react";

/** Splits a line into plain text and what was recognized. */
class LineSegments {
  /** The line split into plain text and recognized tokens. */
  static of(
    text: string,
    tokens: readonly LineToken[],
  ): { text: string; kind: string | null }[] {
    const sorted = [...tokens].sort((a, b) => a.start - b.start);
    const parts: { text: string; kind: string | null }[] = [];
    let at = 0;
    for (const token of sorted) {
      parts.push(
        { text: text.slice(at, token.start), kind: null },
        { text: text.slice(token.start, token.end), kind: token.kind },
      );
      at = token.end;
    }
    parts.push({ text: text.slice(at), kind: null });
    return parts;
  }
}

/** The layer. The field over it holds the same text in the same place, and is as tall as the layer: a long line goes on in the next row. */
export function LineLayer({
  text,
  tokens,
  ghost = "",
}: {
  readonly text: string;
  readonly tokens: readonly LineToken[];
  /** What to write there, after the text, while it only says where the task goes. */
  readonly ghost?: string;
}): ReactElement {
  return (
    <div className="capture-layer" aria-hidden="true">
      {LineSegments.of(text, tokens).map((part, index) =>
        part.kind === null ? (
          <span key={index}>{part.text}</span>
        ) : (
          <mark key={index} className={`tok tok-${part.kind}`}>
            {part.text}
          </mark>
        ),
      )}
      {ghost === "" ? null : <span className="ghost">{ghost}</span>}
      {/* An empty line, or one that ends in a space, is as tall as any other. */}
      {"\u200B"}
    </div>
  );
}
