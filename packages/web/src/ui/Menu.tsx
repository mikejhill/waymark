/** @file A button that opens a card of choices under it, such as Display or More. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import type { TaskField } from "../workspace/index.ts";
import { useBackToClose } from "./BackCloses.tsx";
import { CardArrows } from "./card-arrows.ts";
import { useDismiss } from "./Dismiss.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { Icon, type IconName } from "./Icons.tsx";
import { Phone } from "./phone.ts";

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
  /** An icon that stands for the text where there is little room, as on a phone. */
  readonly sign?: IconName;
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

/** What shows a menu by itself, open from the start and gone once it is shut. */
export interface LoneMenu {
  /** A selector for what holds it: a press in there does not shut it. */
  readonly within: string;
  readonly onShut: () => void;
}

/** Set around a menu that is shown by itself; null for one behind its button. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
export const LoneMenuContext = createContext<LoneMenu | null>(null);

/** The button's content: an icon, text, or both, and a mark that it opens something. */
function Face(props: MenuProps): ReactElement {
  return (
    <>
      {props.icon === undefined ? null : <Icon name={props.icon} />}
      {props.sign === undefined ? null : (
        <span className="menu-sign">
          <Icon name={props.sign} />
        </span>
      )}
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

/** Names menus, and puts their cards where there is room. */
class MenuCards {
  /** The room a card keeps from the edges of the screen. */
  static readonly #edge = 8;

  /** What the button is called, when its text alone does not say. */
  static buttonName(props: MenuProps): string | undefined {
    if (props.about !== undefined) {
      return `${props.about}: ${props.label}`;
    }
    return props.bare === true ? props.label : undefined;
  }

  /** The card's look: its width, and which way it opens. */
  static classOf({ wide, up, free }: MenuProps): string {
    return [
      "menu-card",
      ...(wide === true ? ["wide"] : []),
      ...(up === true ? ["up"] : []),
      ...(free === true ? ["free"] : []),
    ].join(" ");
  }

  /** Put a free card under its button, moved as far as it takes for all of it to be on the screen. */
  static place(menu: HTMLElement): void {
    const card = menu.querySelector<HTMLElement>(".menu-card.free");
    if (card === null) {
      return;
    }
    const { left, bottom } = menu.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = card;
    const x = Math.max(
      MenuCards.#edge,
      Math.min(left, window.innerWidth - width - MenuCards.#edge),
    );
    const y = Math.max(
      MenuCards.#edge,
      Math.min(
        bottom + MenuCards.#edge / 2,
        window.innerHeight - height - MenuCards.#edge,
      ),
    );
    card.style.setProperty("--x", `${String(x)}px`);
    card.style.setProperty("--y", `${String(y)}px`);
  }
}

/** A menu that shuts with its button, Escape, or a press anywhere else. */
export function Menu(props: MenuProps): ReactElement {
  const lone = useContext(LoneMenuContext);
  const [open, setOpen] = useState(lone !== null);
  const root = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => {
    setOpen(false);
    lone?.onShut();
  }, [lone]);
  useDismiss(root, open, shut, lone?.within);
  // On a phone the card lies over the page, and Back closes that first.
  useBackToClose(open && lone === null && Phone.isNarrow(), shut);
  // It belongs to the layout it opened in: only a card on a phone has a place in the history.
  useEffect(() => (open ? Phone.onTurn(shut) : undefined), [open, shut]);
  useLayoutEffect(() => {
    if (open && root.current !== null) {
      MenuCards.place(root.current);
    }
  }, [open]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const placeAgain = (): void => {
      if (root.current !== null) {
        MenuCards.place(root.current);
      }
    };
    window.addEventListener("resize", placeAgain);
    return () => {
      window.removeEventListener("resize", placeAgain);
    };
  }, [open]);
  useEffect(() => {
    if (!open || lone !== null) {
      return;
    }
    const menu = root.current;
    return () => {
      // What had the focus went with the card, so it goes back to the button.
      FocusReturns.soon(() => {
        menu?.querySelector("button")?.focus();
      });
    };
  }, [open, lone]);
  return (
    // The arrows go through what is in the open card; a press is for the buttons themselves.
    <div
      className="menu"
      role="presentation"
      ref={root}
      data-field={props.field}
      data-menu={props.name}
      onKeyDown={(event) => {
        CardArrows.move(
          event.nativeEvent,
          root.current?.querySelector(".menu-card"),
        );
      }}
    >
      <button
        type="button"
        className={props.className ?? "small"}
        aria-expanded={open}
        aria-label={MenuCards.buttonName(props)}
        title={props.tip ?? (props.bare === true ? props.label : undefined)}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Face {...props} />
      </button>
      {open ? (
        <div
          className={MenuCards.classOf(props)}
          role="group"
          aria-label={props.title}
        >
          {props.children(shut)}
        </div>
      ) : null}
    </div>
  );
}
