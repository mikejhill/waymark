/** @file The app shell: find the session, show setup or sign in, then run the workspace for that user. */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { AppAddress } from "../shared/app-address.ts";
import {
  ServerError,
  SessionStart,
  type CodeNeeded,
  type NewSession,
  type SessionUser,
  type SnapshotStorage,
  type Transport,
  type UserMemory,
} from "../sync/index.ts";
import { KeptLines } from "./kept-lines.ts";
import {
  AuthScreen,
  CodeScreen,
  ForgotScreen,
  JoinScreen,
  ResetScreen,
} from "./LaterPanes.tsx";
import { Recents } from "./recents.ts";
import { SignedIn } from "./SignedIn.tsx";
import { ToHomeAssistant } from "./ToHomeAssistant.tsx";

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

/** Signing in, setting up, and what is said when that fails. */
class Entrance {
  /** The screen for someone who is not signed in, with what they did just now. */
  static phase(setupRequired: boolean, done: string | null): Phase {
    if (setupRequired) {
      return { kind: "setup" };
    }
    // The secret follows the #, so it never reaches the server's logs.
    const token = Entrance.joinToken();
    return token === null
      ? { kind: "signIn", ...(done === null ? {} : { notice: done }) }
      : { kind: "join", token };
  }

  /** The secret of an invite, when that is what was opened. */
  static joinToken(): string | null {
    return /^#\/join\/([\w-]+)$/.exec(window.location.hash)?.[1] ?? null;
  }

  /** The secret of a link that sets a new password, when that is what was opened. */
  static resetToken(): string | null {
    return /^#\/reset\/([\w-]+)$/.exec(window.location.hash)?.[1] ?? null;
  }

  /** Where the link that was opened leads, or null when it is no link for someone outside. */
  static linked(canJoin: boolean): Phase | null {
    const reset = Entrance.resetToken();
    const invite = canJoin ? Entrance.joinToken() : null;
    if (reset !== null) {
      return { kind: "reset", token: reset };
    }
    return invite === null ? null : { kind: "join", token: invite };
  }

  /** The message for a failed sign in or setup. */
  static messageOf(error: unknown): string {
    return error instanceof Error
      ? error.message
      : "Something went wrong. Try again.";
  }

  /** Create the account or sign in, as the phase asks. */
  static async enter(
    transport: Transport,
    phase: Phase,
    name: string,
    password: string,
  ): Promise<NewSession | CodeNeeded> {
    if (phase.kind === "setup") {
      return transport.signIn.setup(name, password);
    }
    if (phase.kind === "join") {
      const session = await transport.signIn.join(phase.token, name, password);
      window.history.replaceState(null, "", AppAddress.of("/"));
      return session;
    }
    return transport.signIn.signIn(name, password);
  }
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
    const before = memory.read();
    const found = SessionStart.find(
      transport.signIn,
      memory,
      !AppAddress.inHomeAssistant,
    ).finally(() => {
      finding.current = false;
    });
    found.then(
      (session) => {
        if (session.user === null) {
          // Signed out from elsewhere, or a session that ended, while Waymark was closed.
          storage.clear(null).catch(() => {
            // There is nothing to clear where the browser keeps nothing.
          });
          Recents.forget(null);
          KeptLines.forget(null);
        }
        if (
          AppAddress.inHomeAssistant &&
          session.user !== null &&
          before !== null &&
          before.id !== session.user.id
        ) {
          // Nobody signs out of Waymark there, so what the last one left goes now.
          storage.clear(before.id).catch(() => {
            // There is nothing to clear where the browser keeps nothing.
          });
          Recents.forget(before.id);
          KeptLines.forget(before.id);
        }
        setResetsByEmail(session.resetsByEmail);
        const token = Entrance.resetToken();
        if (token !== null) {
          setPhase({ kind: "reset", token });
          return;
        }
        setPhase(
          session.user !== null
            ? { kind: "ready", user: session.user }
            : Entrance.phase(session.setupRequired, done.current),
        );
        done.current = null;
      },
      (error: unknown) => {
        setPhase({ kind: "unreachable", message: Entrance.messageOf(error) });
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

  const isLink = ["join", "reset"].includes(phase.kind);
  const canJoin = ["join", "signIn"].includes(phase.kind);
  useEffect(() => {
    // A link that is opened in a tab that shows Waymark already, and going back from it.
    const onLink = (): void => {
      const next = Entrance.linked(canJoin);
      if (next !== null) {
        setPhase(next);
      } else if (isLink) {
        load();
      }
    };
    window.addEventListener("hashchange", onLink);
    return () => {
      window.removeEventListener("hashchange", onLink);
    };
  }, [isLink, canJoin, load]);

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
      begin(await transport.signIn.signInWithCode(challenge, code));
      return null;
    } catch (error: unknown) {
      if (error instanceof ServerError && error.code === "signInAgain") {
        setPhase({ kind: "signIn", problem: error.message });
      }
      return Entrance.messageOf(error);
    }
  };

  const authenticate = async (
    name: string,
    password: string,
  ): Promise<string | null> => {
    try {
      const next = await Entrance.enter(transport, phase, name, password);
      if ("challenge" in next) {
        setPhase({ kind: "code", challenge: next.challenge });
      } else {
        begin(next);
      }
      return null;
    } catch (error: unknown) {
      return Entrance.messageOf(error);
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
            <ToHomeAssistant />
          </div>
        </main>
      );
    case "setup":
      return <AuthScreen mode="setup" onSubmit={authenticate} />;
    case "join":
      return (
        <JoinScreen
          key={phase.token}
          token={phase.token}
          server={transport.signIn}
          onSubmit={authenticate}
          onLeave={() => {
            window.history.replaceState(null, "", AppAddress.of("/"));
            setPhase({ kind: "signIn" });
          }}
        />
      );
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
          ask={async (name) => transport.signIn.askForReset(name)}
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
          server={transport.signIn}
          onLeave={(notice) => {
            window.history.replaceState(null, "", AppAddress.of("/"));
            // Someone else may be signed in here, who goes on.
            done.current = notice;
            load();
          }}
        />
      );
    case "code":
      return (
        <CodeScreen
          onSubmit={async (code) => answer(phase.challenge, code)}
          onBack={() => {
            setPhase({ kind: "signIn" });
          }}
        />
      );
    case "ready":
      return (
        <SignedIn
          // Nothing on the screen of one person stays for the next.
          key={phase.user.id}
          user={phase.user}
          transport={transport}
          storage={storage}
          onSignedOut={() => {
            memory.forget(phase.user);
            if (AppAddress.inHomeAssistant) {
              // Someone else signed in to Home Assistant, which is all there is to signing in.
              setPhase({ kind: "loading" });
              load();
            } else {
              setPhase({ kind: "signIn" });
            }
          }}
        />
      );
  }
}
