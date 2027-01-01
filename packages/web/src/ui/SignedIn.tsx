/** @file The workspace of the signed-in user, with one sync engine for it. */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { PushDevice } from "../push/index.ts";
import { AppAddress } from "../shared/app-address.ts";
import { QuickAddAddress } from "../shared/quick-add-address.ts";
import {
  Ids,
  type SessionUser,
  type SignOutFrom,
  type SnapshotStorage,
  SyncEngine,
  type Transport,
} from "../sync/index.ts";
import { AccountServices } from "./account-services.ts";
import { QuickAddScreen } from "./LaterParts.tsx";
import { useLookedAt } from "./LookedAt.tsx";
import { SessionEnd } from "./session-end.ts";
import { ToHomeAssistant } from "./ToHomeAssistant.tsx";
import { ViewerCover } from "./viewer-cover.ts";
import { WorkspaceScreen } from "./WorkspaceScreen.tsx";
import { EngineContext, useSyncStatus } from "./WorkspaceStore.tsx";

/** How often to ask the server for changes made elsewhere. */
const REFRESH_MS = 30_000;
/** How long to wait before asking the server again who is signed in. */
const ASK_AGAIN_MS = 5_000;
/** How long the server may take to say so. */
const PATIENCE_MS = 10_000;

/** How many tries may find no server before the page says so. */
class Patience {
  /** As many as take a few seconds, such as a network needs to come back after sleep. */
  static readonly #tries = 2;
  /** As many as take a minute, such as a server needs to start again, in a window that is only in sight. */
  static readonly #triesBeside = 6;

  /** No limit while nobody looks at the page; none at all for who works in it while the device has no network. */
  static readonly now = (): number => {
    // A frame that the page around it does not show has no width.
    if (document.hidden || window.innerWidth === 0) {
      return Number.POSITIVE_INFINITY;
    }
    if (!document.hasFocus()) {
      return Patience.#triesBeside;
    }
    return navigator.onLine ? Patience.#tries : 0;
  };
}

/** Keep an engine running, and have it sync when the window or the connection comes back. */
function useRunning(engine: SyncEngine): void {
  useEffect(() => {
    void engine.start();
    const refresh = (): void => {
      void engine.sync();
    };
    const handle = setInterval(refresh, REFRESH_MS);
    const resume = (): void => {
      void engine.resume();
    };
    window.addEventListener("online", resume);
    return () => {
      clearInterval(handle);
      window.removeEventListener("online", resume);
      engine.stop();
    };
  }, [engine]);
  // Not only the focus: a window in sight of another one that has it is looked at too.
  useLookedAt(() => {
    void engine.resume();
  });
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
        patience: Patience.now,
      }),
    [user.id, transport, storage],
  );
  const [asked] = useState(() => QuickAddAddress.read(window.location.search));
  const isAlone = asked?.alone === true;
  // Before the panel's file is here, as nothing of the page is to cover what is behind the window.
  useLayoutEffect(() => {
    if (isAlone) {
      document.documentElement.dataset["alone"] = "";
    }
  }, [isAlone]);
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
    () =>
      new SessionEnd({
        userId: user.id,
        transport,
        storage,
        engine,
        push,
        askAgainMs: ASK_AGAIN_MS,
        patienceMs: PATIENCE_MS,
      }),
    [user.id, transport, storage, engine, push],
  );

  const signOut = useCallback(
    async (from: SignOutFrom): Promise<string | null> => {
      const problem = await end.signOut(from);
      if (problem === null) {
        onSignedOut();
      }
      return problem;
    },
    [end, onSignedOut],
  );

  /** Someone else may be in front of the screen, so it shows nothing until that is known. */
  const [isInDoubt, setInDoubt] = useState(false);
  const asking = useRef(false);
  /** The server refused this device. */
  const refused = useCallback(() => {
    if (asking.current) {
      return;
    }
    asking.current = true;
    setInDoubt(AppAddress.inHomeAssistant);
    void end
      .isOver()
      .then((isOver) => {
        if (isOver) {
          onSignedOut();
        } else {
          setInDoubt(false);
        }
      })
      .finally(() => {
        asking.current = false;
      });
  }, [end, onSignedOut]);

  // The screens listen for keys on the window, hidden or not. A layout effect listens before them.
  const inDoubt = useRef(false);
  useLayoutEffect(() => {
    inDoubt.current = isInDoubt;
    // An open file is over the page and not in it, so it is hidden by itself.
    document.documentElement.toggleAttribute("data-in-doubt", isInDoubt);
    ViewerCover.hide(isInDoubt);
  }, [isInDoubt]);
  useLayoutEffect(() => {
    const holdBack = (event: Event): void => {
      if (inDoubt.current) {
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", holdBack, true);
    window.addEventListener("paste", holdBack, true);
    return () => {
      window.removeEventListener("paste", holdBack, true);
      window.removeEventListener("keydown", holdBack, true);
    };
  }, []);

  return (
    <EngineContext.Provider value={engine}>
      <SignedOutWatcher onRefused={refused} />
      {isInDoubt ? (
        <main className="auth">
          <div className="auth-card">
            <p role="status">Asking Home Assistant who is signed in…</p>
            <ToHomeAssistant />
          </div>
        </main>
      ) : null}
      {/* Kept as it is, unfinished words included, for when it is still the same person. */}
      <div className="workspace" hidden={isInDoubt}>
        {isAlone ? (
          <QuickAddScreen user={user} services={services} asked={asked} />
        ) : (
          <WorkspaceScreen
            user={user}
            services={services}
            data={services.data}
            onSignOut={signOut}
          />
        )}
      </div>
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
