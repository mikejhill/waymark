/** @file The setting that sends reminders to this device even when Waymark is closed. */

import { useEffect, useState, type ReactElement } from "react";

import { PushDevice, type PushState } from "../push/index.ts";
import { AppAddress } from "../shared/app-address.ts";
import { PhoneApp } from "../shared/phone-app.ts";
import { useController } from "./Controller.tsx";

const EXPLANATIONS: Readonly<Record<PushState, string>> = {
  on: "Reminders reach this device even when Waymark is closed.",
  off: "Get reminders on this device even when Waymark is closed. They travel encrypted through your browser maker's push service.",
  blocked:
    "This browser blocks notifications from Waymark. Allow them in the browser's site settings first.",
  unsupported:
    "Notifications need HTTPS and a browser that supports them. On an iPhone or iPad, add Waymark to the Home Screen first.",
};

/** What to do instead inside Home Assistant, whose app shows the notifications there. */
const IN_HOME_ASSISTANT =
  "Home Assistant can send reminders to your phone. Add a webhook for Reminders in Settings under Integrations, and an automation that passes them on.";

/** Notifications on this device: the phone app's own, or the browser's. */
export function PushSettings(): ReactElement | null {
  return PhoneApp.isAround ? (
    <div className="field" role="group" aria-label="This Device">
      <span>This Device</span>
      <p className="hint">
        The Waymark app sets an alarm on this phone for each reminder, so they
        come on time without a connection too.
      </p>
      <div className="notification-actions">
        <button
          type="button"
          className="small"
          onClick={() => {
            PhoneApp.tell("settings");
          }}
        >
          App settings
        </button>
      </div>
    </div>
  ) : (
    <BrowserPush />
  );
}

/** Turn push notifications on or off here, and try them. */
function BrowserPush(): ReactElement | null {
  const { push, notify } = useController();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    PushDevice.state().then(setState, () => {
      setState("unsupported");
    });
  }, [push]);
  const run = (work: () => Promise<PushState>): void => {
    setBusy(true);
    work()
      .then(setState, (error: unknown) => {
        notify(
          `Couldn't do that: ${error instanceof Error ? error.message : "try again"}`,
        );
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const action = (
    label: string,
    className: string,
    work: () => Promise<PushState>,
  ): ReactElement => (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        run(work);
      }}
    >
      {label}
    </button>
  );
  if (state === null) {
    return null;
  }
  return (
    <div className="field" role="group" aria-label="This Device">
      <span>This Device</span>
      <p className="hint">
        {AppAddress.inHomeAssistant ? IN_HOME_ASSISTANT : EXPLANATIONS[state]}
      </p>
      <div className="notification-actions">
        {state === "off"
          ? action("Turn On Notifications", "small", async () => push.turnOn())
          : null}
        {state === "on" ? (
          <>
            {action("Send a Test", "small", async () => {
              await push.test();
              return "on";
            })}
            {action("Turn Off", "quiet small", async () => push.turnOff())}
          </>
        ) : null}
      </div>
    </div>
  );
}
