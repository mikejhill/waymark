/** @file The signed-in screen: sidebar, view pane, task panel, palette, and the keyboard map (P5). */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";

import type { Priority, Task } from "@waymark/core";
import type { Command } from "@waymark/sync";

import {
  actionFor,
  arrange,
  completedFor,
  displayOf,
  hashOf,
  homeView,
  localDate,
  resolveView,
  setPriority,
  toggleComplete,
  trash,
  viewKey,
  viewOf,
  type ShortcutAction,
  type ViewRef,
} from "../workspace/index.js";
import { CommandPalette, type PaletteItem } from "./command-palette.js";
import {
  ControllerContext,
  type Controller,
  type RunOptions,
} from "./controller.js";
import { ShortcutsDialog, Toast, type ToastMessage } from "./overlays.js";
import { Sidebar } from "./sidebar.js";
import { TaskPanel } from "./task-panel.js";
import { ViewPane } from "./view-pane.js";
import {
  useEngine,
  useNow,
  useSyncStatus,
  useWorkspaceState,
} from "./workspace-store.js";

/** Workspace screen settings. */
export interface WorkspaceScreenProps {
  readonly userName: string;
  readonly onSignOut: () => void;
}

/** True when a key press belongs to a text field rather than the shortcut map. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** The current view, kept in the URL hash. */
function useViewRef(): [ViewRef, (ref: ViewRef) => void] {
  const [ref, setRef] = useState(() => viewOf(window.location.hash));
  useEffect(() => {
    const onHash = (): void => {
      setRef(viewOf(window.location.hash));
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
    };
  }, []);
  const navigate = useCallback((next: ViewRef) => {
    window.location.hash = hashOf(next);
    setRef(next);
  }, []);
  return [ref, navigate];
}

/** The signed-in screen. */
export function WorkspaceScreen(props: WorkspaceScreenProps): ReactElement {
  const engine = useEngine();
  const state = useWorkspaceState();
  const status = useSyncStatus();
  const now = useNow();
  const [viewRef, navigate] = useViewRef();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  // Open the chosen home view when the app starts without a view in the address.
  const homeApplied = useRef(false);
  useEffect(() => {
    if (homeApplied.current || state.project.size === 0) {
      return;
    }
    homeApplied.current = true;
    if (window.location.hash === "") {
      window.location.replace(homeView(state));
    }
  }, [state]);

  const key = viewKey(state, viewRef);
  const display = displayOf(state, key);
  const view = useMemo(
    () =>
      arrange(
        resolveView(state, viewRef, now),
        display,
        display.showCompleted ? completedFor(state, viewRef, now) : [],
        { state, today: localDate(now) },
      ),
    [state, viewRef, now, display],
  );
  const visible = useMemo(
    () => view.groups.flatMap((group) => group.nodes.map((node) => node.task)),
    [view],
  );

  const notify = useCallback((text: string, undo = false) => {
    setToast({ id: Date.now(), text, undo });
  }, []);

  const controller = useMemo<Controller>(
    () => ({
      context: () => ({
        state: engine.state,
        now: new Date(),
        newId: () => crypto.randomUUID(),
      }),
      run: (
        commands: readonly Command[],
        label: string | null,
        options?: RunOptions,
      ) => {
        const result = engine.dispatch(commands, label);
        if (!result.ok) {
          notify(result.error);
          return false;
        }
        if (label !== null && options?.silent !== true) {
          notify(label, true);
        }
        return true;
      },
      navigate: (ref) => {
        navigate(ref);
        setSelectedId(null);
      },
      openTask: setOpenId,
      selectTask: setSelectedId,
      notify,
    }),
    [engine, navigate, notify],
  );

  const undo = useCallback(() => {
    const label = engine.undo();
    notify(label === null ? "Nothing to undo." : `Undid: ${label}`);
  }, [engine, notify]);

  const selected = visible.find((task) => task.id === selectedId);
  const keyboard = useKeyboard({
    visible,
    selected,
    controller,
    captureRef,
    undo,
    setPalette,
    setHelp,
    setOpenId,
  });

  // The g prefix must survive re-renders between the two key presses.
  const afterG = useRef(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const press = {
        key: event.key,
        ctrl: event.ctrlKey || event.metaKey,
        alt: event.altKey,
      };
      if ((isTyping(event.target) && !press.ctrl) || palette || help) {
        return;
      }
      const action = actionFor(press, afterG.current);
      afterG.current = !press.ctrl && event.key === "g" && !afterG.current;
      if (action !== null) {
        event.preventDefault();
        keyboard[action]();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [keyboard, palette, help]);

  const openTask = openId === null ? undefined : state.task.get(openId);
  const commands: PaletteItem[] = [
    { id: "add", title: "Add a Task", hint: "Command", run: keyboard.addTask },
    { id: "undo", title: "Undo", hint: "Command", run: undo },
    {
      id: "help",
      title: "Show Keyboard Shortcuts",
      hint: "Command",
      run: keyboard.help,
    },
    { id: "signout", title: "Sign Out", hint: "Command", run: props.onSignOut },
  ];

  return (
    <ControllerContext.Provider value={controller}>
      <div className={`shell${openTask === undefined ? "" : " with-panel"}`}>
        <Sidebar
          state={state}
          status={status}
          current={viewRef}
          now={now}
          userName={props.userName}
          onSearch={() => {
            setPalette(true);
          }}
          onSignOut={props.onSignOut}
        />
        <ViewPane
          view={view}
          viewRef={viewRef}
          viewKey={key}
          display={display}
          state={state}
          now={now}
          selectedId={selectedId}
          captureRef={captureRef}
        />
        {openTask === undefined ? null : (
          <TaskPanel
            task={openTask}
            state={state}
            now={now}
            onClose={() => {
              setOpenId(null);
            }}
          />
        )}
      </div>
      {palette ? (
        <CommandPalette
          state={state}
          commands={commands}
          navigate={controller.navigate}
          onClose={() => {
            setPalette(false);
          }}
        />
      ) : null}
      {help ? (
        <ShortcutsDialog
          onClose={() => {
            setHelp(false);
          }}
        />
      ) : null}
      {toast === null ? null : (
        <Toast
          toast={toast}
          onUndo={() => {
            setToast(null);
            undo();
          }}
          onDismiss={() => {
            setToast(null);
          }}
        />
      )}
    </ControllerContext.Provider>
  );
}

/** What the keyboard handlers need. */
interface KeyboardDeps {
  readonly visible: readonly Task[];
  readonly selected: Task | undefined;
  readonly controller: Controller;
  readonly captureRef: { readonly current: HTMLInputElement | null };
  readonly undo: () => void;
  readonly setPalette: (open: boolean) => void;
  readonly setHelp: (open: boolean) => void;
  readonly setOpenId: (id: string | null) => void;
}

/** One handler per shortcut action. */
function useKeyboard(deps: KeyboardDeps): Record<ShortcutAction, () => void> {
  const {
    visible,
    selected,
    controller,
    captureRef,
    undo,
    setPalette,
    setHelp,
    setOpenId,
  } = deps;
  return useMemo(() => {
    const move = (step: number): void => {
      const index =
        selected === undefined
          ? step > 0
            ? -1
            : visible.length
          : visible.indexOf(selected);
      const next =
        visible[Math.min(Math.max(index + step, 0), visible.length - 1)];
      controller.selectTask(next?.id ?? null);
      if (next !== undefined) {
        document
          .querySelector(`[data-task-id="${next.id}"]`)
          ?.scrollIntoView({ block: "nearest" });
      }
    };
    const withSelected = (work: (task: Task) => void) => (): void => {
      if (selected !== undefined) {
        work(selected);
      }
    };
    const priority = (value: Priority): (() => void) =>
      withSelected((task) =>
        controller.run(
          setPriority(controller.context(), task, value),
          `Set priority ${String(value)}`,
        ),
      );
    return {
      addTask: () => captureRef.current?.focus(),
      palette: () => {
        setPalette(true);
      },
      next: () => {
        move(1);
      },
      previous: () => {
        move(-1);
      },
      open: withSelected((task) => {
        setOpenId(task.id);
      }),
      complete: withSelected((task) =>
        controller.run(
          toggleComplete(controller.context(), task),
          "Completed task",
        ),
      ),
      delete: withSelected((task) =>
        controller.run(
          trash(controller.context(), "task", task.id),
          "Deleted task",
        ),
      ),
      priority1: priority(1),
      priority2: priority(2),
      priority3: priority(3),
      priority4: priority(4),
      undo,
      help: () => {
        setHelp(true);
      },
      close: () => {
        setOpenId(null);
      },
      goInbox: () => {
        controller.navigate({ kind: "builtin", id: "inbox" });
      },
      goToday: () => {
        controller.navigate({ kind: "builtin", id: "today" });
      },
      goUpcoming: () => {
        controller.navigate({ kind: "builtin", id: "upcoming" });
      },
    };
  }, [
    visible,
    selected,
    controller,
    captureRef,
    undo,
    setPalette,
    setHelp,
    setOpenId,
  ]);
}
