/** @file The app shell: find the session, show setup or sign in, then run the workspace for that user. */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from "react";

import type { Attachment } from "@waymark/core";

import { PushDevice } from "../push/index.js";
import {
  SyncEngine,
  type SessionUser,
  type SnapshotStorage,
  type Transport,
} from "../sync/index.js";
import { AuthScreen } from "./auth-screen.js";
import { WorkspaceScreen } from "./workspace-screen.js";
import { EngineContext, useSyncStatus } from "./workspace-store.js";

/** App settings: the collaborators the browser provides. */
export interface AppProps {
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
}

/** Where the app is between loading and the workspace. */
type Phase =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable"; readonly message: string }
  | { readonly kind: "setup" }
  | { readonly kind: "signIn" }
  | { readonly kind: "ready"; readonly user: SessionUser };

/** The message for a failed sign in or setup. */
function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

/** The root component. */
export function App(props: AppProps): ReactElement {
  const { transport, storage } = props;
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });

  const load = useCallback(() => {
    transport.session().then(
      (session) => {
        setPhase(
          session.user !== null
            ? { kind: "ready", user: session.user }
            : { kind: session.setupRequired ? "setup" : "signIn" },
        );
      },
      (error: unknown) => {
        setPhase({ kind: "unreachable", message: messageOf(error) });
      },
    );
  }, [transport]);

  useEffect(load, [load]);

  const authenticate = async (
    name: string,
    password: string,
  ): Promise<string | null> => {
    try {
      const user =
        phase.kind === "setup"
          ? await transport.setup(name, password)
          : await transport.signIn(name, password);
      setPhase({ kind: "ready", user });
      return null;
    } catch (error: unknown) {
      return messageOf(error);
    }
  };

  switch (phase.kind) {
    case "loading":
      return <p className="splash">Loading…</p>;
    case "unreachable":
      return (
        <main className="auth">
          <div className="auth-card">
            <h1>Can't Reach Waymark</h1>
            <p className="error">{phase.message}</p>
            <button type="button" className="primary" onClick={load}>
              Try Again
            </button>
          </div>
        </main>
      );
    case "setup":
    case "signIn":
      return <AuthScreen mode={phase.kind} onSubmit={authenticate} />;
    case "ready":
      return (
        <SignedIn
          user={phase.user}
          transport={transport}
          storage={storage}
          onSignedOut={() => {
            setPhase({ kind: "signIn" });
          }}
        />
      );
  }
}

/** Runs one engine for the signed-in user. */
function SignedIn(
  props: AppProps & {
    readonly user: SessionUser;
    readonly onSignedOut: () => void;
  },
): ReactElement {
  const { user, transport, storage, onSignedOut } = props;
  const engine = useMemo(
    () =>
      new SyncEngine({
        userId: user.id,
        transport,
        storage,
        newId: () => crypto.randomUUID(),
      }),
    [user.id, transport, storage],
  );
  useEffect(() => {
    void engine.start();
    const refresh = (): void => {
      void engine.sync();
    };
    const handle = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(handle);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      engine.stop();
    };
  }, [engine]);

  const upload = useCallback(
    (file: File): Promise<Attachment> => transport.upload(file, file.name),
    [transport],
  );

  const push = useMemo(() => new PushDevice(transport), [transport]);
  const mail = useMemo(
    () => ({
      configured: () => transport.mailConfigured(),
      test: () => transport.mailTest(),
    }),
    [transport],
  );
  const feed = useMemo(
    () => ({
      active: () => transport.feedActive(),
      create: () => transport.feedCreate(),
      remove: () => transport.feedRemove(),
    }),
    [transport],
  );

  const signOut = (): void => {
    engine.stop();
    // Turn push off first: the server only accepts that while signed in.
    void Promise.allSettled([push.turnOff()])
      .then(() => Promise.allSettled([transport.signOut(), storage.clear()]))
      .then(onSignedOut);
  };

  return (
    <EngineContext.Provider value={engine}>
      <SignedOutWatcher onSignedOut={onSignedOut} />
      <WorkspaceScreen
        userName={user.name}
        onSignOut={signOut}
        upload={upload}
        push={push}
        mail={mail}
        feed={feed}
      />
    </EngineContext.Provider>
  );
}

/** Return to sign in when the server says the session ended. */
function SignedOutWatcher(props: { readonly onSignedOut: () => void }): null {
  const status = useSyncStatus();
  const { onSignedOut } = props;
  useEffect(() => {
    if (status.state === "signedOut") {
      onSignedOut();
    }
  }, [status.state, onSignedOut]);
  return null;
}
