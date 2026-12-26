/** @file The workspace of the signed-in user, with one sync engine for it. */

import { useCallback, useEffect, useMemo, type ReactElement } from "react";

import { PushDevice } from "../push/index.ts";
import {
  Ids,
  SyncEngine,
  type SessionUser,
  type SnapshotStorage,
  type Transport,
} from "../sync/index.ts";
import { AccountServices } from "./account-services.ts";
import { SessionEnd } from "./session-end.ts";
import { WorkspaceScreen } from "./WorkspaceScreen.tsx";
import { EngineContext, useSyncStatus } from "./WorkspaceStore.tsx";

/** How often to ask the server for changes made elsewhere. */
const REFRESH_MS = 30_000;

/** Keep an engine running, and have it sync when the window or the connection comes back. */
function useRunning(engine: SyncEngine): void {
  useEffect(() => {
    void engine.start();
    const refresh = (): void => {
      void engine.sync();
    };
    const handle = setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(handle);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      engine.stop();
    };
  }, [engine]);
}

/** Runs one engine for the signed-in user. */
export function SignedIn(props: {
  readonly user: SessionUser;
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
  readonly onSignedOut: () => void;
}): ReactElement {
  const { user, transport, storage, onSignedOut } = props;
  const engine = useMemo(
    () =>
      new SyncEngine({
        userId: user.id,
        server: transport.sync,
        storage,
        newId: () => Ids.next(),
      }),
    [user.id, transport, storage],
  );
  useRunning(engine);
  const push = useMemo(
    () => new PushDevice(transport.push, user.id),
    [transport, user.id],
  );
  useEffect(() => {
    push.renew().catch(() => {
      // Without a connection there is another chance the next time Waymark opens.
    });
  }, [push]);
  const services = useMemo(
    () => new AccountServices({ transport, engine, push }),
    [transport, engine, push],
  );
  const end = useMemo(
    () => new SessionEnd({ userId: user.id, transport, storage, engine, push }),
    [user.id, transport, storage, engine, push],
  );

  const signOut = useCallback(async (): Promise<string | null> => {
    const problem = await end.signOut();
    if (problem === null) {
      onSignedOut();
    }
    return problem;
  }, [end, onSignedOut]);

  /** The server refused this device. */
  const refused = useCallback(() => {
    void end.isOver().then((isOver) => {
      if (isOver) {
        onSignedOut();
      }
    });
  }, [end, onSignedOut]);

  return (
    <EngineContext.Provider value={engine}>
      <SignedOutWatcher onRefused={refused} />
      <WorkspaceScreen
        user={user}
        services={services}
        data={services.data}
        onSignOut={signOut}
      />
    </EngineContext.Provider>
  );
}

/** Notices when the server says that the session ended. */
function SignedOutWatcher(props: { readonly onRefused: () => void }): null {
  const status = useSyncStatus();
  const { onRefused } = props;
  useEffect(() => {
    if (status.state === "signedOut") {
      onRefused();
    }
  }, [status.state, onRefused]);
  return null;
}
