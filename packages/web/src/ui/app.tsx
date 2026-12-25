/** @file The app shell: find the session, show setup or sign in, then run the workspace for that user. */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";

import type { Attachment, HistoryFilter, Role } from "@waymark/core";

import { PushDevice } from "../push/index.js";
import {
  findSession,
  newId,
  ServerError,
  SyncEngine,
  type CodeNeeded,
  type NewSession,
  type SessionUser,
  type SnapshotStorage,
  type Transport,
  type TokenAccess,
  type UserMemory,
  type WebhookAction,
} from "../sync/index.js";
import { AuthScreen } from "./auth-screen.js";
import { CodeScreen } from "./code-screen.js";
import { ForgotScreen, ResetScreen } from "./later-panes.js";
import { WorkspaceScreen } from "./workspace-screen.js";
import { forgetRecents } from "./recents.js";
import { EngineContext, useSyncStatus } from "./workspace-store.js";

/** App settings: the collaborators the browser provides. */
export interface AppProps {
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
  readonly memory: UserMemory;
}

/** Where the app is between loading and the workspace. */
type Phase =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable"; readonly message: string }
  | { readonly kind: "setup" }
  /** What went wrong or was done before, if anything was. */
  | {
      readonly kind: "signIn";
      readonly problem?: string;
      readonly notice?: string;
    }
  | { readonly kind: "forgot" }
  | { readonly kind: "reset"; readonly token: string }
  | { readonly kind: "code"; readonly challenge: string }
  | { readonly kind: "join"; readonly token: string }
  | { readonly kind: "ready"; readonly user: SessionUser };

/** The screen for someone who is not signed in, with what they did just now. */
function signedOutPhase(setupRequired: boolean, done: string | null): Phase {
  if (setupRequired) {
    return { kind: "setup" };
  }
  // The secret follows the #, so it never reaches the server's logs.
  const token = /^#\/join\/([\w-]+)$/.exec(window.location.hash)?.[1];
  return token === undefined
    ? { kind: "signIn", ...(done === null ? {} : { notice: done }) }
    : { kind: "join", token };
}

/** The secret of a link that sets a new password, when that is what was opened. */
function resetToken(): string | null {
  return /^#\/reset\/([\w-]+)$/.exec(window.location.hash)?.[1] ?? null;
}

/** The message for a failed sign in or setup. */
function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

/** Create the account or sign in, as the phase asks. */
async function enter(
  transport: Transport,
  phase: Phase,
  name: string,
  password: string,
): Promise<NewSession | CodeNeeded> {
  if (phase.kind === "setup") {
    return transport.setup(name, password);
  }
  if (phase.kind === "join") {
    const session = await transport.join(phase.token, name, password);
    window.history.replaceState(null, "", "/");
    return session;
  }
  return transport.signIn(name, password);
}

/** How often to look for a server that could not be reached. */
const RETRY_MS = 5_000;

/** The root component. */
export function App(props: AppProps): ReactElement {
  const { transport, storage, memory } = props;
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [resetsByEmail, setResetsByEmail] = useState(false);
  /** What was done just now, for the sign-in screen to say. */
  const done = useRef<string | null>(null);

  const finding = useRef(false);

  const load = useCallback(() => {
    // An answer that came after someone's workspace opened would change whose it is.
    if (finding.current) {
      return;
    }
    finding.current = true;
    const found = findSession(transport, memory).finally(() => {
      finding.current = false;
    });
    found.then(
      (session) => {
        if (session.user === null) {
          // Signed out from elsewhere, or a session that ended, while Waymark was closed.
          storage.clear(null).catch(() => {
            // There is nothing to clear where the browser keeps nothing.
          });
          forgetRecents(null);
        }
        setResetsByEmail(session.resetsByEmail);
        const token = resetToken();
        if (token !== null) {
          setPhase({ kind: "reset", token });
          return;
        }
        setPhase(
          session.user !== null
            ? { kind: "ready", user: session.user }
            : signedOutPhase(session.setupRequired, done.current),
        );
        done.current = null;
      },
      (error: unknown) => {
        setPhase({ kind: "unreachable", message: messageOf(error) });
      },
    );
  }, [transport, storage, memory]);

  useEffect(load, [load]);

  const unreachable = phase.kind === "unreachable";
  useEffect(() => {
    if (!unreachable) {
      return;
    }
    // The first request after the connection returns can still fail, and a server can come back
    // without the browser noticing.
    const handle = setInterval(load, RETRY_MS);
    window.addEventListener("online", load);
    return () => {
      clearInterval(handle);
      window.removeEventListener("online", load);
    };
  }, [unreachable, load]);

  const isReset = phase.kind === "reset";
  useEffect(() => {
    // A link that is opened in a tab that shows Waymark already, and going back from it.
    const onLink = (): void => {
      const token = resetToken();
      if (token !== null) {
        setPhase({ kind: "reset", token });
      } else if (isReset) {
        load();
      }
    };
    window.addEventListener("hashchange", onLink);
    return () => {
      window.removeEventListener("hashchange", onLink);
    };
  }, [isReset, load]);

  const begin = (session: NewSession): void => {
    memory.keep(session);
    setPhase({ kind: "ready", user: session.user });
  };

  /** Finish signing in with a code. */
  const answer = async (
    challenge: string,
    code: string,
  ): Promise<string | null> => {
    try {
      begin(await transport.signInWithCode(challenge, code));
      return null;
    } catch (error: unknown) {
      if (error instanceof ServerError && error.code === "signInAgain") {
        setPhase({ kind: "signIn", problem: error.message });
      }
      return messageOf(error);
    }
  };

  const authenticate = async (
    name: string,
    password: string,
  ): Promise<string | null> => {
    try {
      const next = await enter(transport, phase, name, password);
      if ("challenge" in next) {
        setPhase({ kind: "code", challenge: next.challenge });
      } else {
        begin(next);
      }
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
    case "join":
      return <AuthScreen mode={phase.kind} onSubmit={authenticate} />;
    case "signIn":
      return (
        <AuthScreen
          mode="signIn"
          problem={phase.problem}
          notice={phase.notice}
          onForgot={() => {
            setPhase({ kind: "forgot" });
          }}
          onSubmit={authenticate}
        />
      );
    case "forgot":
      return (
        <ForgotScreen
          byEmail={resetsByEmail}
          ask={(name) => transport.askForReset(name)}
          onBack={() => {
            setPhase({ kind: "signIn" });
          }}
        />
      );
    case "reset":
      return (
        <ResetScreen
          key={phase.token}
          token={phase.token}
          transport={transport}
          onLeave={(notice) => {
            window.history.replaceState(null, "", "/");
            // Someone else may be signed in here, who goes on.
            done.current = notice;
            load();
          }}
        />
      );
    case "code":
      return (
        <CodeScreen
          onSubmit={(code) => answer(phase.challenge, code)}
          onBack={() => {
            setPhase({ kind: "signIn" });
          }}
        />
      );
    case "ready":
      return (
        <SignedIn
          user={phase.user}
          transport={transport}
          storage={storage}
          onSignedOut={() => {
            memory.forget(phase.user);
            setPhase({ kind: "signIn" });
          }}
        />
      );
  }
}

/** Runs one engine for the signed-in user. */
function SignedIn(
  props: Omit<AppProps, "memory"> & {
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
        newId: () => newId(),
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

  const push = useMemo(
    () => new PushDevice(transport, user.id),
    [transport, user.id],
  );
  useEffect(() => {
    push.renew().catch(() => {
      // Without a connection there is another chance the next time Waymark opens.
    });
  }, [push]);

  const upload = useCallback(
    (file: File): Promise<Attachment> => transport.upload(file, file.name),
    [transport],
  );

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

  const tokens = useMemo(
    () => ({
      list: () => transport.tokens(),
      create: (name: string, access: TokenAccess, days: number | null) =>
        transport.createToken(name, access, days),
      revoke: (id: string) => transport.revokeToken(id),
    }),
    [transport],
  );

  const mailIn = useMemo(
    () => ({
      list: () => transport.mailAddresses(),
      create: (projectId: string) => transport.createMailAddress(projectId),
      remove: (address: string) => transport.removeMailAddress(address),
      check: async () => {
        await transport.checkMail();
        await engine.sync();
      },
    }),
    [transport, engine],
  );
  const webhooks = useMemo(
    () => ({
      list: () => transport.webhooks(),
      create: (url: string, topics: readonly string[]) =>
        transport.createWebhook(url, topics),
      act: (id: string, action: WebhookAction) =>
        transport.webhookAction(id, action),
    }),
    [transport],
  );

  const history = useCallback(
    (filter: HistoryFilter) => transport.history(filter),
    [transport],
  );

  const completions = useCallback(() => transport.completions(), [transport]);

  const security = useMemo(
    () => ({
      report: () => transport.security(),
      confirm: (password: string) => transport.confirmPassword(password),
      changePassword: (current: string, next: string) =>
        transport.changePassword(current, next),
      startTwoStep: () => transport.startTwoStep(),
      turnOnTwoStep: (code: string) => transport.turnOnTwoStep(code),
      renewRecoveryCodes: () => transport.renewRecoveryCodes(),
      turnOffTwoStep: () => transport.turnOffTwoStep(),
      proposeRecoveryEmail: (address: string) =>
        transport.proposeRecoveryEmail(address),
      acceptRecoveryEmail: (code: string) =>
        transport.acceptRecoveryEmail(code),
      removeRecoveryEmail: () => transport.removeRecoveryEmail(),
      endSession: (id: string) => transport.endSession(id),
      endOthers: () => transport.endOtherSessions(),
    }),
    [transport],
  );

  const people = useMemo(
    () => ({
      list: () => transport.people(),
      invite: () => transport.invite(),
      turnOffTwoStep: (id: string) => transport.turnOffTwoStepFor(id),
      makeReset: (id: string) => transport.makeReset(id),
      remove: (id: string) => transport.removePerson(id),
    }),
    [transport],
  );

  const sharing = useMemo(() => {
    // A sync already running may have read the server before the change, so run one more.
    const synced = async (change: Promise<void>): Promise<void> => {
      await change;
      await engine.sync();
      await engine.sync();
    };
    return {
      add: (projectId: string, userId: string, role: Role) =>
        synced(transport.addMember(projectId, userId, role)),
      setRole: (projectId: string, userId: string, role: Role) =>
        synced(transport.setRole(projectId, userId, role)),
      remove: (projectId: string, userId: string) =>
        synced(transport.removeMember(projectId, userId)),
    };
  }, [transport, engine]);

  const data = useMemo(
    () => ({
      import: async (file: File) => {
        const added = await transport.importArchive(file);
        // As with sharing, one sync may already have read the server.
        await engine.sync();
        await engine.sync();
        return added;
      },
      backups: () => transport.backups(),
      makeBackup: () => transport.makeBackup(),
    }),
    [transport, engine],
  );

  const signOut = useCallback(async (): Promise<string | null> => {
    await engine.sync();
    if (engine.status.state === "offline") {
      return "Can't sign out while the server is out of reach. Try again when it is back.";
    }
    engine.stop();
    // Turn push off first: the server only accepts that while signed in.
    await Promise.allSettled([push.turnOff()]);
    try {
      await transport.signOut();
    } catch (error: unknown) {
      void engine.start();
      return `Couldn't sign out: ${messageOf(error)}`;
    }
    await Promise.allSettled([storage.clear(user.id)]);
    forgetRecents(user.id);
    // The address can say what was searched for.
    window.history.replaceState(null, "", "/");
    onSignedOut();
    return null;
  }, [engine, push, transport, storage, user.id, onSignedOut]);

  /** The server refused this device: find out whether it is signed out, and then keep nothing. */
  const refused = useCallback(() => {
    void transport
      .isSignedIn()
      // Out of reach, the next sync finds out.
      .catch(() => true)
      .then(async (still) => {
        if (still) {
          // Another tab got a new session while a request with the old one was on its way.
          await engine.sync();
          return;
        }
        engine.stop();
        // Changes that never reached the server stay for when the account signs in again.
        await Promise.allSettled([storage.clear(user.id)]);
        forgetRecents(user.id);
        window.history.replaceState(null, "", "/");
        onSignedOut();
      });
  }, [transport, engine, storage, user.id, onSignedOut]);

  return (
    <EngineContext.Provider value={engine}>
      <SignedOutWatcher onRefused={refused} />
      <WorkspaceScreen
        user={user}
        security={security}
        people={people}
        data={data}
        sharing={sharing}
        onSignOut={signOut}
        upload={upload}
        push={push}
        mail={mail}
        feed={feed}
        tokens={tokens}
        webhooks={webhooks}
        mailIn={mailIn}
        history={history}
        completions={completions}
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
