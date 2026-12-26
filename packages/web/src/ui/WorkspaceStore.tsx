/** @file React bindings for the sync engine: subscribe to state and status, and a ticking clock. */

import type { WorkspaceState } from "@waymark/sync";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";

import type { SyncEngine, SyncStatus } from "../sync/index.ts";

/** The engine for the signed-in user; provided by the app shell. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
export const EngineContext = createContext<SyncEngine | null>(null);

/** The engine from context. */
export function useEngine(): SyncEngine {
  const engine = useContext(EngineContext);
  if (engine === null) {
    throw new Error("useEngine needs an EngineContext provider");
  }
  return engine;
}

/** The workspace as the user sees it, re-rendering on every change. */
export function useWorkspaceState(): WorkspaceState {
  const engine = useEngine();
  return useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.state,
  );
}

/** The sync status, re-rendering when it changes. */
export function useSyncStatus(): SyncStatus {
  const engine = useEngine();
  return useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.status,
  );
}

/** The current time, refreshed every minute so "today" rolls over at midnight. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const handle = setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => {
      clearInterval(handle);
    };
  }, []);
  return now;
}
