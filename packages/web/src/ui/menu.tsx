/** @file A button that opens a card of choices under it, such as Display or More. */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import type { TaskField } from "../workspace/index.ts";
import { moveInCard } from "./arrows.ts";
import { useDismiss } from "./dismiss.ts";
import { Icon, type IconName } from "./icons.tsx";

/** Menu settings. */
export interface MenuProps {
  /** The button's text. */
  readonly label: string;
  /** What the open card is called. */
  readonly title: string;
  /** What the button is about, for a button that shows a value: "Deadline". */
  readonly about?: string;
  /** What the button's tooltip says, when its name is not enough. */
  readonly tip?: string;
  /** The task field the menu changes, for the key that goes to it. */
  readonly field?: TaskField;
  /** What a key that opens the menu knows it by. */
  readonly name?: string;
  /** An icon in front of the text. */
  readonly icon?: IconName;
  /** An example of what can be typed for the same, after the text. */
  readonly example?: string;
  /** Whether the button is only its icon. */
  readonly bare?: boolean;
  /** The button's look. */
  readonly className?: string;
  /** Whether the card holds more than short items. */
  readonly wide?: boolean;
  /** Where the card opens: under the button, or over it at the bottom of the screen. */
  readonly up?: boolean;
  /** Whether the card may leave what it is in, which can be a small panel or a narrow column. */
  readonly free?: boolean;
  /** The card's content; `close` shuts the menu. */
  readonly children: (close: () => void) => ReactElement;
}

/** What the button is called, when its text alone does not say. */
function buttonName(props: MenuProps): string | undefined {
  if (props.about !== undefined) {
    return `${props.about}: ${props.label}`;
  }
  return props.bare === true ? props.label : undefined;
}

/** The button's content: an icon, text, or both, and a mark that it opens something. */
function Face(props: MenuProps): ReactElement {
  return (
    <>
      {props.icon === undefined ? null : <Icon name={props.icon} />}
      {props.bare === true ? null : (
        <span className="menu-label">{props.label}</span>
      )}
      {props.example === undefined ? null : (
        <i className="example" aria-hidden="true">
          {props.example}
        </i>
      )}
      {(props.icon ?? props.about) === undefined ? (
        <span className="chevron" aria-hidden="true" />
      ) : null}
    </>
  );
}

/** The card's look: its width, and which way it opens. */
function cardClass({ wide, up, free }: MenuProps): string {
  return [
    "menu-card",
    ...(wide === true ? ["wide"] : []),
    ...(up === true ? ["up"] : []),
    ...(free === true ? ["free"] : []),
  ].join(" ");
}

/** The room a card keeps from the edges of the screen. */
const EDGE = 8;

/** Put a free card under its button, moved as far as it takes for all of it to be on the screen. */
function placeCard(menu: HTMLElement): void {
  const card = menu.querySelector<HTMLElement>(".menu-card.free");
  if (card === null) {
    return;
  }
  const { left, bottom } = menu.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = card;
  const x = Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE));
  const y = Math.max(
    EDGE,
    Math.min(bottom + EDGE / 2, window.innerHeight - height - EDGE),
  );
  card.style.setProperty("--x", `${String(x)}px`);
  card.style.setProperty("--y", `${String(y)}px`);
}

/** A menu that shuts with its button, Escape, or a press anywhere else. */
export function Menu(props: MenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => {
    setOpen(false);
  }, []);
  useDismiss(root, open, shut);
  useLayoutEffect(() => {
    if (open && root.current !== null) {
      placeCard(root.current);
    }
  }, [open]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const menu = root.current;
    return () => {
      // What had the focus went with the card, so it goes back to the button, once the key
      // that closed the card is done: otherwise Enter would press the button too.
      setTimeout(() => {
        if (document.activeElement === document.body) {
          menu?.querySelector("button")?.focus();
        }
      });
    };
  }, [open]);
  return (
    // The arrows go through what is in the open card; a press is for the buttons themselves.
    <div
      className="menu"
      role="presentation"
      ref={root}
      data-field={props.field}
      data-menu={props.name}
      onKeyDown={(event) => {
        moveInCard(
          event.nativeEvent,
          root.current?.querySelector(".menu-card"),
        );
      }}
    >
      <button
        type="button"
        className={props.className ?? "small"}
        aria-expanded={open}
        aria-label={buttonName(props)}
        title={props.tip ?? (props.bare === true ? props.label : undefined)}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Face {...props} />
      </button>
      {open ? (
        <div className={cardClass(props)} role="group" aria-label={props.title}>
          {props.children(shut)}
        </div>
      ) : null}
    </div>
  );
}
