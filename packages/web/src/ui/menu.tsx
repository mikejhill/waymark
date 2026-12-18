/** @file A button that opens a card of choices under it, such as Display or More. */

import { useEffect, useRef, useState, type ReactElement } from "react";

/** Menu settings. */
export interface MenuProps {
  /** The button's text. */
  readonly label: string;
  /** What the open card is called. */
  readonly title: string;
  /** The card's content; `close` shuts the menu. */
  readonly children: (close: () => void) => ReactElement;
}

/** A menu that shuts with its button, Escape, or a press anywhere else. */
export function Menu(props: MenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = (): void => {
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
        root.current?.querySelector("button")?.focus();
      }
    };
    const menu = root.current;
    window.addEventListener("pointerdown", onPress);
    menu?.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPress);
      menu?.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
  return (
    <div className="menu" ref={root}>
      <button
        type="button"
        className="small"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {props.label}
        <span className="chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div className="menu-card" role="group" aria-label={props.title}>
          {props.children(close)}
        </div>
      ) : null}
    </div>
  );
}
