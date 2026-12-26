/** @file Reactions to a comment: who chose what, and the emoji to choose from. */

import { REACTIONS, type Comment, type Reaction } from "@waymark/core";
import { useState, type ReactElement } from "react";

import { ReactionActions } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";

/** What each emoji is called. */
const NAMES: Readonly<Record<Reaction["emoji"], string>> = {
  "👍": "Thumbs Up",
  "❤️": "Heart",
  "🎉": "Celebrate",
  "😄": "Laugh",
  "👀": "Looking",
  "✅": "Done",
};

/** A comment's reactions, each a button that adds or takes back the reader's own. */
export function Reactions(props: {
  readonly comment: Comment;
  /** The names of people in the project, by user id. */
  readonly people: ReadonlyMap<string, string>;
  readonly editable: boolean;
}): ReactElement | null {
  const controller = useController();
  const [choosing, setChoosing] = useState(false);
  const { comment, people } = props;
  const reactions = comment.reactions ?? [];
  const canReact = props.editable && people.size > 0;
  if (!canReact && reactions.length === 0) {
    return null;
  }
  const toggle = (emoji: Reaction["emoji"]): void => {
    controller.run(
      new ReactionActions(controller.context()).toggle(comment, emoji),
      null,
    );
    setChoosing(false);
  };
  return (
    <div className="reactions" role="group" aria-label="Reactions">
      {reactions.map(({ emoji, userIds }) => {
        const who = userIds
          .map((id) => people.get(id) ?? "Former member")
          .join(", ");
        return (
          <button
            key={emoji}
            type="button"
            className="reaction"
            aria-pressed={userIds.includes(controller.user.id)}
            aria-label={`${NAMES[emoji]}: ${who}`}
            title={who}
            disabled={!canReact}
            onClick={() => {
              toggle(emoji);
            }}
          >
            {emoji} {String(userIds.length)}
          </button>
        );
      })}
      {canReact ? (
        <button
          type="button"
          className="quiet small"
          aria-expanded={choosing}
          onClick={() => {
            setChoosing(!choosing);
          }}
        >
          React
        </button>
      ) : null}
      {choosing
        ? REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="reaction"
              aria-label={`React with ${NAMES[emoji]}`}
              onClick={() => {
                toggle(emoji);
              }}
            >
              {emoji}
            </button>
          ))
        : null}
    </div>
  );
}
