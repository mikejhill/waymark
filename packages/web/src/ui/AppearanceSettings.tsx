/** @file Appearance settings: light or dark, a palette, and animations. Choices show at once and follow the account. */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  Looks,
  Palettes,
  Preferences,
  SettingActions,
  type Look,
  type Palette,
  type Theme,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { Logo } from "./Logo.tsx";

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
      <span style={{ background: colors["--hover"][props.side] }} />
      <span style={{ background: colors["--accent"][props.side] }} />
      <span style={{ background: colors["--ink-3"][props.side] }} />
    </span>
  );
}

/** How the app looks and moves. */
export function AppearanceSettings(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { state } = props;
  const look = Looks.of(state);
  const pace = new Preferences(state).motion();
  const choose = (changes: Partial<Look>): void => {
    controller.run(Looks.set(controller.context(), changes), "Changed theme", {
      silent: true,
    });
  };
  return (
    <>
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
        {Palettes.all.map((palette) => (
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
      <fieldset className="modes">
        <legend>Animations</legend>
        {Preferences.paces.map(({ value, label }) => (
          <label key={value} className="toggle">
            <input
              type="radio"
              name="motion"
              checked={pace === value}
              onChange={() => {
                controller.run(
                  new SettingActions(controller.context()).set("motion", value),
                  "Changed animations",
                  { silent: true },
                );
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <p className="hint">
        They always stay off on a device that is set to reduce motion.
      </p>
    </>
  );
}
