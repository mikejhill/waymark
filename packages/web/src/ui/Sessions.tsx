/** @file Where an account is signed in: every session, with what is known of it, and ways to end them. */

import type { ReactElement, ReactNode } from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { Device } from "../sync/index.ts";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import { EndButton, IntegrationSection } from "./IntegrationParts.tsx";

/** What the list says of each session. */
const COLUMNS = [
  "Device",
  "Signed In",
  "Last Used",
  "Signed In From",
  "Last Used From",
  "Ends",
  "Actions",
] as const;

/** Says which devices are signed in, and where they are. */
export class DeviceText {
  /** Addresses that only mean something inside one network, which is usually the owner's own. */
  static readonly #private =
    /^(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i;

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

  /** Whether an address is inside a private network, rather than one on the internet. */
  static isPrivate(address: string): boolean {
    return DeviceText.#private.test(address);
  }
}

/** An address, and whether it is on a private network. */
function Address({ address }: { readonly address: string }): ReactElement {
  return address === "" || address === "unknown" ? (
    <>Not known</>
  ) : (
    <span
      title={
        DeviceText.isPrivate(address)
          ? "On a private network, such as the one at home"
          : "On the internet"
      }
    >
      {address}
    </span>
  );
}

/** One session, with a button that ends it. */
function SessionRow(props: {
  readonly device: Device;
  readonly onEnd: () => void;
}): ReactElement {
  const { device } = props;
  const dates = useDates();
  const name = DeviceText.nameOf(device.device);
  const facts: readonly ReactNode[] = [
    dates.moment(new Date(device.createdAt)),
    device.current ? "Now" : dates.moment(new Date(device.lastSeenAt)),
    <Address key="first" address={device.firstAddress} />,
    <Address key="last" address={device.address} />,
    dates.day(new Date(device.expiresAt)),
  ];
  return (
    <tr>
      <th scope="row">
        {name}
        {device.current ? <span className="hint"> This device</span> : null}
      </th>
      {facts.map((fact, index) => (
        <td key={COLUMNS[index + 1]} data-name={COLUMNS[index + 1]}>
          {fact}
        </td>
      ))}
      <td>
        {device.current ? null : (
          <div className="template-actions">
            <EndButton
              verb="Sign Out"
              name={name}
              effect={
                AppAddress.inHomeAssistant
                  ? "Its notifications stop until it opens Waymark again."
                  : "It also loses its offline copy of your tasks the next time it connects."
              }
              icon="out"
              onEnd={props.onEnd}
            />
          </div>
        )}
      </td>
    </tr>
  );
}

/** Every session of the account, and the buttons that end one, all others, or all. */
export function Sessions(props: {
  /** Null until they are known. */
  readonly devices: readonly Device[] | null;
  readonly error: string | null;
  readonly onChange: () => void;
  readonly onError: (problem: unknown) => void;
  /** Signs this device out; left out where Home Assistant signs people in. */
  readonly onSignOut?: () => void;
}): ReactElement {
  const { security, notify } = useController();
  const { devices, onChange, onError, onSignOut } = props;
  const list =
    devices === null ? null : (
      <table className="fact-table" aria-label="Sessions">
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <SessionRow
              key={device.id}
              device={device}
              onEnd={() => {
                security.endSession(device.id).then(() => {
                  notify(`Signed out ${DeviceText.nameOf(device.device)}`);
                  onChange();
                }, onError);
              }}
            />
          ))}
        </tbody>
      </table>
    );
  return (
    <IntegrationSection title="Sessions" error={props.error} list={list}>
      <p className="hint">
        {AppAddress.inHomeAssistant
          ? "Every device that has Waymark open through Home Assistant, or had it lately. Signing one out here stops its notifications and takes it off this list, but Home Assistant lets it back in when it opens Waymark again. To keep a device out, sign it out in your Home Assistant profile."
          : "Everywhere you are signed in now. A session ends by itself 30 days after it began."}
      </p>
      <div className="start-actions">
        {(devices ?? []).length < 2 ? null : (
          <EndButton
            verb="Sign Out"
            name="Everywhere Else"
            shown="Sign Out Everywhere Else"
            effect="Only this device stays signed in."
            onEnd={() => {
              security.endOthers().then((ended) => {
                const [first = "", ...rest] = DeviceText.ended(ended);
                notify(`${first.toUpperCase()}${rest.join("")}`);
                onChange();
              }, onError);
            }}
          />
        )}
        {onSignOut === undefined ? null : (
          <EndButton
            verb="Sign Out"
            name="Everywhere"
            shown="Sign Out Everywhere"
            effect="This device is signed out too."
            onEnd={() => {
              security.endOthers().then(() => {
                // This one goes last, and may have to wait for a connection.
                onChange();
                onSignOut();
              }, onError);
            }}
          />
        )}
      </div>
    </IntegrationSection>
  );
}
