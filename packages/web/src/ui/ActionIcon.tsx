/** @file A button for what is done to one thing, as an icon with its name for a tooltip and a screen reader. */

import type { ReactElement } from "react";

import { Icon, type IconName } from "./Icons.tsx";

/** The button. */
export function ActionIcon(props: {
  readonly icon: IconName;
  /** What it does, in a word or two. */
  readonly label: string;
  /** What it does to what, where the word alone does not say it. */
  readonly of?: string;
  /** Whether it takes something away. */
  readonly danger?: boolean;
  readonly onPress: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className={`icon-button${props.danger === true ? " danger" : ""}`}
      aria-label={props.of ?? props.label}
      title={props.label}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
    </button>
  );
}
