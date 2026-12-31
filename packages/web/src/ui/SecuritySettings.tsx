/** @file The Security screen: the password, the devices that are signed in, and what happened lately. */

import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { Device, SecurityEvent, SecurityReport } from "../sync/index.ts";
import { CanceledError } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { EndButton, IntegrationSection } from "./IntegrationParts.tsx";
import { PASSWORD_HINT, PasswordField } from "./PasswordField.tsx";
import { RecoveryEmail } from "./RecoveryEmail.tsx";
import { TwoStepSettings } from "./TwoStepSettings.tsx";

/** What each event is called. */
const EVENTS: ReadonlyMap<string, string> = new Map([
  ["accountMade", "Account created"],
  ["signedIn", "Signed in"],
  ["guessed", "Wrong passwords tried"],
  ["passwordChanged", "Password changed"],
  ["resetSent", "Password link sent by email"],
  ["resetMade", "Password link made by the owner"],
  ["passwordReset", "Password set with a link"],
  ["recoveryEmailSet", "Recovery email changed"],
  ["recoveryEmailRemoved", "Recovery email removed"],
  ["codeWrong", "Right password, wrong code"],
  ["recoveryUsed", "Signed in with a recovery code"],
  ["twoStepOn", "Two-step sign-in turned on"],
  ["twoStepOff", "Two-step sign-in turned off"],
  ["codesMade", "New recovery codes made"],
  ["deviceEnded", "Device signed out"],
  ["othersEnded", "Signed out everywhere else"],
  ["tokenMade", "API token made"],
  ["feedMade", "Calendar link made"],
  ["webhookMade", "Webhook made"],
]);

/** How many events are listed before the rest are asked for. */
const SHOWN = 5;

/** Says which devices are signed in. */
class DeviceText {
  /** What to call a device. */
  static nameOf(device: string): string {
    return device === "" ? "Unknown device" : device;
  }

  /** How many other devices were signed out, in words. */
  static ended(ended: number): string {
    return ended === 1
      ? "signed out 1 other device"
      : `signed out ${String(ended)} other devices`;
  }
}

/** The form that changes the password. */
function ChangePassword(props: {
  readonly onDone: (ended: number) => void;
  readonly onCancel: () => void;
}): ReactElement {
  const { security, user } = useController();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    security
      .changePassword(current, next)
      .then(props.onDone, (error_: unknown) => {
        setError(CanceledError.textOf(error_));
        setBusy(false);
      });
  };
  return (
    <form aria-label="Change Password" onSubmit={submit}>
      <input hidden readOnly autoComplete="username" value={user.name} />
      <PasswordField
        label="Current Password"
        value={current}
        onChange={setCurrent}
        onCancel={props.onCancel}
        inputRef={input}
      />
      <PasswordField
        label="New Password"
        value={next}
        onChange={setNext}
        onCancel={props.onCancel}
        isNew
      />
      <p className="hint">
        {PASSWORD_HINT} Every other device is signed out. API tokens, webhooks,
        and your calendar link go on working.
      </p>
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          Save Password
        </button>
        <button type="button" className="quiet" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** One device that is signed in. */
function DeviceRow(props: {
  readonly device: Device;
  readonly onEnd: () => void;
}): ReactElement {
  const { device, address, lastSeenAt, current } = props.device;
  const dates = useDates();
  return (
    <li className="template">
      <div className="integration">
        <span className="template-name">{DeviceText.nameOf(device)}</span>
        <p className="hint">
          {current
            ? "This device"
            : `Last used ${dates.moment(new Date(lastSeenAt))}`}
          {address === "" ? "" : ` · ${address}`}
        </p>
      </div>
      {current ? null : (
        <div className="template-actions">
          <EndButton
            verb="Sign Out"
            name={DeviceText.nameOf(device)}
            onEnd={props.onEnd}
          />
        </div>
      )}
    </li>
  );
}

/** What happened lately, newest first. */
function Activity(props: {
  readonly events: readonly SecurityEvent[];
}): ReactElement {
  const { events } = props;
  const dates = useDates();
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, SHOWN);
  return (
    <>
      <ul className="templates" aria-label="Recent Activity">
        {shown.map(({ at, event, device, address }, index) => (
          <li key={events.length - index} className="template">
            <div className="integration">
              <span className="template-name">
                {EVENTS.get(event) ?? "Something else"}
              </span>
              <p className="hint">
                {dates.moment(new Date(at))} · {DeviceText.nameOf(device)}
                {address === "" ? "" : ` · ${address}`}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {shown.length === events.length ? null : (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAll(true);
          }}
        >
          Show All
        </button>
      )}
    </>
  );
}

/** What there is to say where Home Assistant signs people in: how, and what happened. */
function HomeAssistantSecurity(): ReactElement {
  const { security } = useController();
  const [events, setEvents] = useState<readonly SecurityEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    security.report().then(
      (report) => {
        setEvents(report.events);
      },
      (error_: unknown) => {
        setError(CanceledError.textOf(error_));
      },
    );
  }, [security]);
  return (
    <>
      <p className="hint">
        You sign in through Home Assistant. Change your password, turn on
        multi-factor authentication, and sign devices out in your Home Assistant
        profile, under Security.
      </p>
      <IntegrationSection
        title="Recent Activity"
        error={error}
        list={events === null ? null : <Activity events={events} />}
      >
        <p className="hint">The last 90 days.</p>
      </IntegrationSection>
    </>
  );
}

/** What keeps the account safe. */
export function SecuritySettings(): ReactElement {
  return AppAddress.inHomeAssistant ? (
    <HomeAssistantSecurity />
  ) : (
    <PasswordSecurity />
  );
}

/** What keeps the account safe: the password, the second step, and the devices signed in. */
function PasswordSecurity(): ReactElement {
  const { security, notify } = useController();
  const [report, setReport] = useState<SecurityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const fail = useCallback((problem: unknown) => {
    setError(CanceledError.textOf(problem));
  }, []);
  const load = useCallback(() => {
    security.report().then((next) => {
      setReport(next);
      setError(null);
    }, fail);
  }, [security, fail]);
  useEffect(load, [load]);
  const devices = report?.devices ?? [];
  return (
    <>
      <IntegrationSection title="Password" error={null} list={null}>
        {changing ? (
          <ChangePassword
            onCancel={() => {
              setChanging(false);
            }}
            onDone={(ended) => {
              setChanging(false);
              notify(
                ended === 0
                  ? "Changed your password"
                  : `Changed your password and ${DeviceText.ended(ended)}`,
              );
              load();
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setChanging(true);
            }}
          >
            Change Password
          </button>
        )}
      </IntegrationSection>
      {report === null ? null : (
        <>
          <TwoStepSettings
            status={report.twoStep}
            onChange={(twoStep) => {
              // Right also when the server cannot be asked just now.
              setReport({ ...report, twoStep });
              load();
            }}
          />
          <RecoveryEmail
            status={report.recoveryEmail}
            onChange={(recoveryEmail) => {
              setReport({ ...report, recoveryEmail });
              load();
            }}
          />
        </>
      )}
      <IntegrationSection
        title="Devices"
        error={error}
        list={
          report === null ? null : (
            <ul className="templates" aria-label="Devices">
              {devices.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  onEnd={() => {
                    security.endSession(device.id).then(() => {
                      notify(`Signed out ${DeviceText.nameOf(device.device)}`);
                      load();
                    }, fail);
                  }}
                />
              ))}
            </ul>
          )
        }
      >
        <p className="hint">
          Where you are signed in. A device that is signed out also drops the
          tasks it kept, the next time it reaches the server.
        </p>
        {devices.length < 2 ? null : (
          <EndButton
            verb="Sign Out"
            name="Everywhere Else"
            shown="Sign Out Everywhere Else"
            onEnd={() => {
              security.endOthers().then((ended) => {
                notify(
                  ended === 1
                    ? "Signed out 1 other device"
                    : `Signed out ${String(ended)} other devices`,
                );
                load();
              }, fail);
            }}
          />
        )}
      </IntegrationSection>
      {report === null ? null : (
        <IntegrationSection
          title="Recent Activity"
          error={null}
          list={<Activity events={report.events} />}
        >
          <p className="hint">
            The last 90 days. If something here was not you, change your
            password.
          </p>
        </IntegrationSection>
      )}
    </>
  );
}
