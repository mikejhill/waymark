/** @file The way back in for whoever runs the server: a link that sets a new password, made on the server itself. */

import { parseArgs } from "node:util";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import { PasswordResets, SHORT_LINK_MS } from "./password-resets.ts";
import { PasswordHasher } from "./password.ts";
import type { Place } from "./place.ts";
import { SecurityLog } from "./security-log.ts";
import { Sessions } from "./sessions.ts";

const HERE: Place = { address: "", device: "The server's own computer" };
const USAGE = `Usage: node dist/reset-password.js <name> [--turn-off-two-step]

Makes a link that sets a new password for an account, to use within 1 hour.
--turn-off-two-step  Using the link also turns two-step sign-in off, for when the app and the
                     recovery codes are lost
`;

/** What the command works with. */
export interface HostCommand {
  readonly store: SqliteStore;
  readonly clock: Clock;
  /** Where people reach this server, or null when nobody told it. */
  readonly address: string | null;
  readonly write: (text: string) => void;
}

/** What was asked for, or null when it makes no sense. */
function read(
  args: readonly string[],
): { name: string; endTwoStep: boolean } | null {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { "turn-off-two-step": { type: "boolean", default: false } },
    });
    const [name] = positionals;
    return name === undefined || positionals.length > 1
      ? null
      : { name, endTwoStep: values["turn-off-two-step"] };
  } catch {
    return null;
  }
}

/** Run the command; returns the exit code. */
export function resetFromHost(
  args: readonly string[],
  { store, clock, address, write }: HostCommand,
): number {
  const asked = read(args);
  if (asked === null) {
    write(USAGE);
    return 2;
  }
  const user = store.findUser({ name: asked.name });
  if (user === null) {
    const names = store.users().map(({ name }) => name);
    write(
      `Nobody here is called "${asked.name}". Accounts: ${names.join(", ")}\n`,
    );
    return 1;
  }
  // Alerts are sent by the server, once the link is used.
  const log = new SecurityLog(store, clock, () => undefined);
  const resets = new PasswordResets({
    store,
    clock,
    log,
    passwords: new PasswordHasher(),
    sessions: new Sessions(store, clock, false),
    mail: {
      available: false,
      code: async () => Promise.resolve(false),
      link: async () => Promise.resolve(false),
      replaced: async () => Promise.resolve(false),
    },
    onError: () => undefined,
  });
  const token = resets.make(user.id, HERE, {
    lasts: SHORT_LINK_MS,
    endsTwoStep: asked.endTwoStep,
  });
  const also = asked.endTwoStep ? " and turn two-step sign-in off" : "";
  // A guess would be wrong behind a proxy, or for someone who runs this from another computer.
  const how =
    address === null
      ? "add this to the address where you open Waymark, after its last /"
      : "open this link";
  write(
    `To set a new password for ${user.name}${also}, ${how}, within 1 hour:\n\n${address === null ? "" : `${address}/`}#/reset/${token}\n`,
  );
  return 0;
}
