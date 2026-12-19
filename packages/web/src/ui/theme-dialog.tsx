/** @file The Theme dialog: light or dark, and a palette. Choices show at once and follow the account. */

import { useEffect, type ReactElement } from "react";

import type { WorkspaceState } from "@waymark/sync";

import {
  lookOf,
  PALETTES,
  setLook,
  type Look,
  type Palette,
  type Theme,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { Logo } from "./logo.js";
import { Backdrop } from "./overlays.js";

const THEMES: readonly (readonly [Theme, string])[] = [
  ["system", "System"],
  ["light", "Light"],
  ["dark", "Dark"],
];

/** A palette's paper, sidebar, and accent on one side. */
function Sample(props: {
  readonly palette: Palette;
  readonly side: 0 | 1;
}): ReactElement {
  const { colors } = props.palette;
  return (
    <span
      className="sample"
      aria-hidden="true"
      style={{ background: colors["--paper"][props.side] }}
    >
      <span style={{ background: colors["--legend"][props.side] }} />
      <span style={{ background: colors["--accent"][props.side] }} />
      <span style={{ background: colors["--ink-3"][props.side] }} />
    </span>
  );
}

/** The Theme dialog while it is open. */
export function ThemeLayer(
  props: ThemeDialogProps & { readonly open: boolean },
): ReactElement | null {
  return props.open ? (
    <ThemeDialog state={props.state} onClose={props.onClose} />
  ) : null;
}

/** Theme dialog settings. */
interface ThemeDialogProps {
  readonly state: WorkspaceState;
  readonly onClose: () => void;
}

/** The dialog itself. */
function ThemeDialog(props: ThemeDialogProps): ReactElement {
  const controller = useController();
  const { state, onClose } = props;
  const close = useFocusOnMount<HTMLButtonElement>();
  const look = lookOf(state);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  const choose = (changes: Partial<Look>): void => {
    controller.run(setLook(controller.context(), changes), "Changed theme", {
      silent: true,
    });
  };
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Theme"
      >
        <h2>Theme</h2>
        <fieldset className="modes">
          <legend>Brightness</legend>
          {THEMES.map(([theme, name]) => (
            <label key={theme} className="toggle">
              <input
                type="radio"
                name="theme"
                checked={look.theme === theme}
                onChange={() => {
                  choose({ theme });
                }}
              />
              {name}
            </label>
          ))}
        </fieldset>
        <fieldset className="palettes">
          <legend>Colors</legend>
          {PALETTES.map((palette) => (
            <label key={palette.id} className="palette-choice">
              <input
                type="radio"
                name="palette"
                className="visually-hidden"
                checked={look.palette === palette.id}
                onChange={() => {
                  choose({ palette: palette.id });
                }}
              />
              <Logo palette={palette} size={28} />
              <span className="palette-name">
                {palette.name}
                <span className="hint">{palette.note}</span>
              </span>
              <Sample palette={palette} side={0} />
              <Sample palette={palette} side={1} />
            </label>
          ))}
        </fieldset>
        <p className="hint">
          Your theme follows your account to every device you sign in on.
        </p>
        <div className="dialog-actions">
          <button ref={close} type="button" className="plain" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
