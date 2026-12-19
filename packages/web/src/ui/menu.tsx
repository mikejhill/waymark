/** @file A button that opens a card of choices under it, such as Display or More. */

import { useEffect, useRef, useState, type ReactElement } from "react";

import { Icon, type IconName } from "./icons.js";

/** Menu settings. */
export interface MenuProps {
  /** The button's text. */
  readonly label: string;
  /** What the open card is called. */
  readonly title: string;
  /** What the button is about, for a button that shows a value: "Due Date". */
  readonly about?: string;
  /** An icon in front of the text. */
  readonly icon?: IconName;
  /** Whether the button is only its icon. */
  readonly bare?: boolean;
  /** The button's look. */
  readonly className?: string;
  /** Whether the card holds more than short items. */
  readonly wide?: boolean;
  /** Where the card opens: under the button, or over it at the bottom of the screen. */
  readonly up?: boolean;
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
      {props.bare === true ? null : props.label}
      {props.icon === undefined && props.about === undefined ? (
        <span className="chevron" aria-hidden="true" />
      ) : null}
    </>
  );
}

/** The card's look: its width, and which way it opens. */
function cardClass({ wide, up }: MenuProps): string {
  return `menu-card${wide === true ? " wide" : ""}${up === true ? " up" : ""}`;
}

/** A menu that shuts with its button, Escape, or a press anywhere else. */
export function Menu(props: MenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const shut = (): void => {
    setOpen(false);
  };
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPress = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        root.current?.contains(event.target) === false
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const menu = root.current;
    window.addEventListener("pointerdown", onPress);
    menu?.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPress);
      menu?.removeEventListener("keydown", onKeyDown);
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
    <div className="menu" ref={root}>
      <button
        type="button"
        className={props.className ?? "small"}
        aria-expanded={open}
        aria-label={buttonName(props)}
        title={props.bare === true ? props.label : undefined}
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
