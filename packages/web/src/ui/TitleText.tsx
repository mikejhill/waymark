/** @file A task's title with its few marks drawn, such as bold words or code (P5). */

import { InlineText, type InlinePart } from "@waymark/core";
import type { ReactElement, ReactNode } from "react";

/** What draws each mark. */
const MARKS = {
  bold: "strong",
  italic: "em",
  underline: "u",
  strike: "s",
  code: "code",
} as const;

/** Draws marks as elements. */
class TitleParts {
  /** Parts one after another, each text with its place in the title, for the caret. */
  static draw(parts: readonly InlinePart[]): ReactNode {
    return parts.map((part, index) => {
      if ("text" in part) {
        return (
          <span key={index} data-at={part.at}>
            {part.text}
          </span>
        );
      }
      const Mark = MARKS[part.mark];
      return <Mark key={index}>{TitleParts.draw(part.parts)}</Mark>;
    });
  }
}

/** A title as it reads; one without marks is only its text. */
export function TitleText({ text }: { readonly text: string }): ReactElement {
  const parts = InlineText.parse(text);
  return (
    <>{parts.every((part) => "text" in part) ? text : TitleParts.draw(parts)}</>
  );
}
