/** @file Whether changes reach the server: silent while they do, a line in words when they do not (P3). */

import type { ReactElement } from "react";

import type { SyncStatus } from "../sync/index.ts";
import { ConnectionText } from "./connection-text.ts";
import { Icon } from "./Icons.tsx";

/** The state of the connection. There is nothing to see while all is well. */
export function Connection(props: {
  readonly status: SyncStatus;
}): ReactElement {
  const trouble = ConnectionText.troubleOf(props.status);
  return (
    <div
      role="status"
      className={trouble === null ? "visually-hidden" : "connection"}
    >
      {trouble === null ? (
        ConnectionText.quiet(props.status)
      ) : (
        <>
          <Icon name="offline" />
          <p>
            <strong>{trouble[0]}</strong> {trouble[1]}
          </p>
        </>
      )}
    </div>
  );
}
