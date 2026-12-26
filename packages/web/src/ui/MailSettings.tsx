/** @file The setting that sends reminders and the daily plan by email. */

import { AccountSettings, type WorkspaceState } from "@waymark/sync";
import { useEffect, useState, type ReactElement } from "react";

import { NotificationChanges } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { InlineInput } from "./InlineInput.tsx";

/** Choose an address, try it, or turn email off; explains itself when the server has no mail set up. */
export function MailSettings(props: {
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { mail, notify } = controller;
  const [configured, setConfigured] = useState<boolean | null>(null);
  const address = new AccountSettings(props.state).email();
  useEffect(() => {
    mail.configured().then(setConfigured, () => {
      setConfigured(null);
    });
  }, [mail]);
  const save = (value: string, label: string): void => {
    controller.run(
      new NotificationChanges(controller.context()).setEmail(value),
      label,
    );
  };
  const test = (): void => {
    mail.test().then(
      () => {
        notify(`Sent a test to ${address ?? "your address"}.`);
      },
      (error: unknown) => {
        notify(error instanceof Error ? error.message : "Couldn't send it.");
      },
    );
  };
  if (configured === null) {
    return null;
  }
  return (
    <div className="field" role="group" aria-label="Email">
      <span>Email</span>
      {configured ? (
        <div className="notification-actions">
          <InlineInput
            key={address ?? ""}
            label={address ?? "Set Address"}
            initial={address ?? ""}
            className="small"
            placeholder="you@example.com"
            onSubmit={(value) => {
              if (NotificationChanges.isEmailAddress(value)) {
                save(value, "Changed the email address");
              } else {
                notify(`"${value}" is not an email address.`);
              }
            }}
          />
          {address === null ? null : (
            <>
              <button type="button" className="small" onClick={test}>
                Send a Test
              </button>
              <button
                type="button"
                className="quiet small"
                onClick={() => {
                  save("", "Turned off email");
                }}
              >
                Turn Off
              </button>
            </>
          )}
        </div>
      ) : (
        <p className="hint">
          To get reminders by email, set a mail server in the Waymark server's
          settings.
        </p>
      )}
    </div>
  );
}
