/** @file The button that goes from typing a task to speaking it, for who has set that up. */

import { useEffect, useState, type ReactElement } from "react";

import { useController } from "./Controller.tsx";
import { Icon } from "./Icons.tsx";
import "./speaking.css";

/** The button, or nothing while speaking tasks is not turned on. */
export function SpeakButton(props: {
  readonly onSpeak: () => void;
}): ReactElement | null {
  const { assist } = useController();
  const [isOn, setOn] = useState(false);
  useEffect(() => {
    assist.settings().then(
      ({ keyEnd, voice }) => {
        setOn(keyEnd !== null && voice);
      },
      () => undefined,
    );
  }, [assist]);
  return isOn ? (
    <button
      type="button"
      className="icon-button speak-tasks"
      aria-label="Speak Tasks"
      title="Speak Tasks"
      onClick={props.onSpeak}
    >
      <Icon name="microphone" />
    </button>
  ) : null;
}
