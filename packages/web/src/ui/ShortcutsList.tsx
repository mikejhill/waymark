/** @file Every key and what it does: as a part of Help, and over the page while someone looks one up (P5). */

import type { ReactElement } from "react";

import { Shortcuts } from "../workspace/index.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { Icon } from "./Icons.tsx";
import { Overlay } from "./Overlays.tsx";

/** The keys, by what they are for. */
export function ShortcutTables(): ReactElement {
  return (
    <div className="shortcuts">
      {Shortcuts.groups.map(({ title, shortcuts }) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <dl>
            {shortcuts.map(({ keys, description }) => (
              <div key={keys}>
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{description}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

/** The keys over the page while they are asked for; the page stays as it was. */
export function ShortcutsList(props: {
  readonly open: boolean;
  readonly onClose: () => void;
}): ReactElement | null {
  return props.open ? <Card onClose={props.onClose} /> : null;
}

/** The card. Escape, the same key again, or a press outside closes it. */
function Card(props: { readonly onClose: () => void }): ReactElement {
  const close = useFocusOnMount<HTMLButtonElement>();
  return (
    <Overlay onClose={props.onClose}>
      <div
        className="shortcuts-card"
        role="dialog"
        aria-label="Keyboard Shortcuts"
      >
        <header>
          <h2>Keyboard Shortcuts</h2>
          <button
            ref={close}
            type="button"
            className="icon-button"
            aria-label="Close"
            title="Close"
            onClick={props.onClose}
            onKeyDown={(event) => {
              if (event.key === "?") {
                event.preventDefault();
                props.onClose();
              }
            }}
          >
            <Icon name="close" />
          </button>
        </header>
        <ShortcutTables />
      </div>
    </Overlay>
  );
}
