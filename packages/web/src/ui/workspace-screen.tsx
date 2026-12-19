/** @file The signed-in screen: sidebar, view pane, task panel, palette, and the keyboard map (P5). */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";

import type { Attachment, Priority, Task } from "@waymark/core";
import {
  timeZoneNameOf,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { PushDevice } from "../push/index.js";
import type { SessionUser } from "../sync/index.js";
import {
  addTeam,
  actionFor,
  arrange,
  bulkComplete,
  bulkDelete,
  bulkPriority,
  completedFor,
  displayOf,
  hashOf,
  homeView,
  indent,
  moveByOne,
  isRecord,
  nextReminder,
  outdent,
  localDate,
  resolveView,
  setTimeZone,
  viewKey,
  viewOf,
  type ActionContext,
  type BulkResult,
  type ShortcutAction,
  type ViewRef,
} from "../workspace/index.js";
import { BulkBar } from "./bulk-bar.js";
import { CommandPalette, type PaletteItem } from "./command-palette.js";
import {
  ControllerContext,
  type Controller,
  type FeedActions,
  type ReadCompletions,
  type ReadHistory,
  type MailActions,
  type PeopleActions,
  type SharingActions,
  type RunOptions,
  type TokenActions,
  type MailInActions,
  type WebhookActions,
} from "./controller.js";
import { IntegrationsPane } from "./integrations-pane.js";
import { NotificationLayer } from "./notifications.js";
import { DataDialog, type DataActions } from "./data-dialog.js";
import { HelpPane } from "./help-pane.js";
import { HistoryPane } from "./history-pane.js";
import { ProgressPane } from "./progress-pane.js";
import { openTeam } from "./team-actions.js";
import { PeopleDialog } from "./people-dialog.js";
import {
  LostNotice,
  ShortcutsDialog,
  Toast,
  type ToastMessage,
} from "./overlays.js";
import { deviceTimeZone } from "./reminder-settings.js";
import { Sidebar } from "./sidebar.js";
import { TaskPanel } from "./task-panel.js";
import { TemplatesPane } from "./templates-pane.js";
import type { UnfinishedLine } from "./capture-line.js";
import { ThemeLayer } from "./theme-dialog.js";
import { useAccountLook } from "./theme.js";
import { ViewPane } from "./view-pane.js";
import {
  useEngine,
  useNow,
  useSyncStatus,
  useWorkspaceState,
} from "./workspace-store.js";

/** Workspace screen settings. */
export interface WorkspaceScreenProps {
  readonly user: SessionUser;
  /** The people on this server. */
  readonly people: PeopleActions;
  /** Taking everything out, and putting it back. */
  readonly data: DataActions;
  /** Who shares each project. */
  readonly sharing: SharingActions;
  /** Sign out; resolves to why not, or null when signed out. */
  readonly onSignOut: () => Promise<string | null>;
  /** Store a file to attach to a comment. */
  readonly upload: (file: File) => Promise<Attachment>;
  /** Push notifications on this device. */
  readonly push: PushDevice;
  /** Email from the server. */
  readonly mail: MailActions;
  /** The calendar feed link. */
  readonly feed: FeedActions;
  /** Tokens for other programs. */
  readonly tokens: TokenActions;
  /** Addresses that turn email into tasks. */
  readonly mailIn: MailInActions;
  /** Addresses that are told what happens. */
  readonly webhooks: WebhookActions;
  /** What happened, from the server. */
  readonly history: ReadHistory;
  /** What the user completed, from the server. */
  readonly completions: ReadCompletions;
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

/** The task a pressed notification named in the address, if any. */
function taskFromAddress(): string | null {
  return new URLSearchParams(window.location.search).get("task");
}

/** The task id in a service worker's message, or null for any other message. */
function taskInMessage(data: unknown): string | null {
  return typeof data === "object" &&
    data !== null &&
    "openTask" in data &&
    typeof data.openTask === "string"
    ? data.openTask
    : null;
}

/** Open the task of a notification pressed while the app is already open. */
function useOpenFromNotification(open: (taskId: string) => void): void {
  useEffect(() => {
    // Drop the task from the address so a reload does not open it again.
    if (window.location.search !== "") {
      window.history.replaceState(null, "", `/${window.location.hash}`);
    }
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent<unknown>): void => {
      const taskId = taskInMessage(event.data);
      if (taskId !== null) {
        open(taskId);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, [open]);
}

/** A copy of a set with one id added, or removed if it was there. */
function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) {
    next.add(id);
  }
  return next;
}

/** The middle of the workspace: history, templates, integrations, progress, or the task view given as its child. */
function Screen(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly children: ReactElement;
}): ReactElement {
  const { viewRef, state, now, children } = props;
  if (!isRecord(viewRef)) {
    return children;
  }
  switch (viewRef.kind) {
    case "history":
      return <HistoryPane viewRef={viewRef} state={state} now={now} />;
    case "templates":
      return <TemplatesPane state={state} />;
    case "integrations":
      return <IntegrationsPane state={state} />;
    case "help":
      return <HelpPane />;
    case "progress":
      return <ProgressPane state={state} now={now} />;
    case "trash":
    case "completed":
      return children;
  }
}

/** The signed-in screen. */
export function WorkspaceScreen(props: WorkspaceScreenProps): ReactElement {
  const engine = useEngine();
  const { onSignOut } = props;
  const state = useWorkspaceState();
  const status = useSyncStatus();
  const now = useNow();
  const [viewRef, navigate] = useViewRef();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [marks, setMarks] = useState<ReadonlySet<string>>(() => new Set());
  const [unfinished, setUnfinished] = useState<UnfinishedLine>({
    text: "",
    disabled: [],
  });
  const [openId, setOpenId] = useState(taskFromAddress);
  useOpenFromNotification(setOpenId);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [people, setPeople] = useState(false);
  const [data, setData] = useState(false);
  const [theme, setTheme] = useState(false);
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
    // A task can be in more than one group, such as one for each of its labels.
    () => [
      ...new Set(
        view.groups.flatMap((group) => group.nodes.map((node) => node.task)),
      ),
    ],
    [view],
  );
  const marked = useMemo(
    () => visible.filter((task) => marks.has(task.id)),
    [visible, marks],
  );
  const clearMarks = useCallback(() => {
    setMarks(new Set());
  }, []);

  const notify = useCallback((text: string, undo = false) => {
    setToast({ id: Date.now(), text, undo });
  }, []);
  // Stable, so drawing the screen again does not start the toast's time over.
  const dismissToast = useCallback(() => {
    setToast(null);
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
        } else {
          // Undo would now take back this instead of what the message says.
          setToast((shown) => (shown?.undo === true ? null : shown));
        }
        return true;
      },
      navigate: (ref) => {
        navigate(ref);
        setSelectedId(null);
        setMarks(new Set());
      },
      openTask: setOpenId,
      selectTask: setSelectedId,
      toggleMark: (taskId) => {
        setMarks((current) => toggled(current, taskId));
      },
      notify,
      upload: props.upload,
      push: props.push,
      mail: props.mail,
      feed: props.feed,
      tokens: props.tokens,
      webhooks: props.webhooks,
      mailIn: props.mailIn,
      history: props.history,
      completions: props.completions,
      user: props.user,
      people: props.people,
      sharing: props.sharing,
    }),
    [
      engine,
      navigate,
      notify,
      props.upload,
      props.push,
      props.mail,
      props.feed,
      props.tokens,
      props.webhooks,
      props.mailIn,
      props.history,
      props.completions,
      props.user,
      props.people,
      props.sharing,
    ],
  );

  const undo = useCallback(() => {
    const result = engine.undo();
    switch (result.kind) {
      case "nothing":
        notify("Nothing to undo.");
        return;
      case "undone":
        notify(`Undid: ${result.label}`);
        return;
      case "failed":
        notify(`Couldn't undo "${result.label}": ${result.reason}`);
    }
  }, [engine, notify]);

  const signOut = useCallback(() => {
    void onSignOut().then((problem) => {
      if (problem !== null) {
        notify(problem);
      }
    });
  }, [onSignOut, notify]);

  const selected = visible.find((task) => task.id === selectedId);
  const keyboard = useKeyboard({
    visible,
    selected,
    marked,
    clearMarks,
    controller,
    captureRef,
    undo,
    setPalette,
    setHelp,
    setNotifications,
    setOpenId,
  });
  useReminderClock(controller);
  useAccountLook(state, controller, status.state === "synced");

  const dialogOpen = [palette, help, notifications, people, data, theme].some(
    Boolean,
  );
  // The g prefix must survive re-renders between the two key presses.
  const afterG = useRef(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const press = {
        key: event.key,
        ctrl: event.ctrlKey || event.metaKey,
        alt: event.altKey,
      };
      if ((isTyping(event.target) && !press.ctrl) || dialogOpen) {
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
  }, [keyboard, dialogOpen]);

  const openTask = openId === null ? undefined : state.task.get(openId);
  const commands: PaletteItem[] = [
    { id: "add", title: "Add a Task", hint: "Command", run: keyboard.addTask },
    { id: "undo", title: "Undo", hint: "Command", run: undo },
    {
      id: "notifications",
      title: "Show Notifications",
      hint: "Command",
      run: keyboard.notifications,
    },
    {
      id: "help",
      title: "Show Keyboard Shortcuts",
      hint: "Command",
      run: keyboard.help,
    },
    {
      id: "people",
      title: "Show People",
      hint: "Command",
      run: () => {
        setPeople(true);
      },
    },
    {
      id: "data",
      title: "Export, Import, and Backups",
      hint: "Command",
      run: () => {
        setData(true);
      },
    },
    {
      id: "theme",
      title: "Change Theme",
      hint: "Command",
      run: () => {
        setTheme(true);
      },
    },
    {
      id: "team",
      title: "New Team",
      hint: "Command",
      run: () => {
        const commands = addTeam(controller.context(), "New Team");
        if (controller.run(commands, "Added a team; rename it above")) {
          openTeam(controller, commands);
        }
      },
    },
    { id: "signout", title: "Sign Out", hint: "Command", run: signOut },
  ];

  return (
    <ControllerContext.Provider value={controller}>
      <div className={`shell${openTask === undefined ? "" : " with-panel"}`}>
        <Sidebar
          state={state}
          status={status}
          current={viewRef}
          now={now}
          userName={props.user.name}
          onPeople={() => {
            setPeople(true);
          }}
          onData={() => {
            setData(true);
          }}
          onTheme={() => {
            setTheme(true);
          }}
          onSearch={() => {
            setPalette(true);
          }}
          onNotifications={keyboard.notifications}
          onSignOut={signOut}
        />
        <Screen viewRef={viewRef} state={state} now={now}>
          <ViewPane
            view={view}
            viewRef={viewRef}
            viewKey={key}
            display={display}
            state={state}
            now={now}
            selectedId={selectedId}
            marked={marks}
            captureRef={captureRef}
            unfinished={unfinished}
            onUnfinished={setUnfinished}
          />
        </Screen>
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
      {marked.length === 0 ? null : (
        <BulkBar
          marked={marked}
          state={state}
          onMarkAll={() => {
            setMarks(new Set(visible.map((task) => task.id)));
          }}
          onClear={clearMarks}
        />
      )}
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
      {people ? (
        <PeopleDialog
          user={props.user}
          people={props.people}
          onClose={() => {
            setPeople(false);
          }}
        />
      ) : null}
      {data ? (
        <DataDialog
          userId={props.user.id}
          owner={props.user.owner}
          data={props.data}
          onClose={() => {
            setData(false);
          }}
        />
      ) : null}
      <ThemeLayer
        state={state}
        open={theme}
        onClose={() => {
          setTheme(false);
        }}
      />
      <NotificationLayer
        state={state}
        open={notifications}
        onOpen={keyboard.notifications}
        onClose={() => {
          setNotifications(false);
        }}
      />
      {toast === null ? null : (
        <Toast
          toast={toast}
          onUndo={() => {
            setToast(null);
            undo();
          }}
          onDismiss={dismissToast}
        />
      )}
      <LostNotice
        lost={status.lost}
        onDismiss={() => {
          engine.dismissLost();
        }}
      />
    </ControllerContext.Provider>
  );
}

/** The server looks for reminders every few seconds; ask it just after that. */
const REMINDER_GRACE_MS = 6_000;

/** Keep the account's time zone set, and sync right after each reminder comes due. */
function useReminderClock(controller: Controller): void {
  const engine = useEngine();
  const state = useWorkspaceState();
  const synced = useSyncStatus().state === "synced";
  const now = useNow();
  const zoneMissing =
    synced && state.project.size > 0 && timeZoneNameOf(state) === null;
  useEffect(() => {
    if (zoneMissing) {
      controller.run(setTimeZone(controller.context(), deviceTimeZone()), null);
    }
  }, [zoneMissing, controller]);
  useEffect(() => {
    const current = new Date();
    // `now` ticks every minute, so looking a little further than that misses nothing.
    const next = nextReminder(state, current, 70_000);
    if (next === null) {
      return;
    }
    const handle = setTimeout(
      () => {
        void engine.sync();
      },
      next.getTime() - current.getTime() + REMINDER_GRACE_MS,
    );
    return () => {
      clearTimeout(handle);
    };
  }, [engine, state, now]);
}

/** What the keyboard handlers need. */
interface KeyboardDeps {
  readonly visible: readonly Task[];
  readonly selected: Task | undefined;
  readonly marked: readonly Task[];
  readonly clearMarks: () => void;
  readonly controller: Controller;
  readonly captureRef: { readonly current: HTMLInputElement | null };
  readonly undo: () => void;
  readonly setPalette: (open: boolean) => void;
  readonly setHelp: (open: boolean) => void;
  readonly setNotifications: (open: boolean) => void;
  readonly setOpenId: (id: string | null) => void;
}

/** One handler per shortcut action. */
function useKeyboard(deps: KeyboardDeps): Record<ShortcutAction, () => void> {
  const {
    visible,
    selected,
    marked,
    clearMarks,
    controller,
    captureRef,
    undo,
    setPalette,
    setHelp,
    setNotifications,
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
    // With tasks marked, a shortcut acts on all of them; otherwise on the selected task.
    const onTargets =
      (build: (context: ActionContext, tasks: readonly Task[]) => BulkResult) =>
      (): void => {
        const targets =
          marked.length > 0 ? marked : selected === undefined ? [] : [selected];
        const result = build(controller.context(), targets);
        if (targets.length === 0 || !result.ok) {
          return;
        }
        if (controller.run(result.commands, result.label)) {
          clearMarks();
        }
      };
    const priority = (value: Priority): (() => void) =>
      onTargets((context, tasks) => bulkPriority(context, tasks, value));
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
      complete: onTargets(bulkComplete),
      moveUp: withSelected((task) =>
        controller.run(
          moveByOne(controller.context(), task, -1),
          "Moved task",
          {
            silent: true,
          },
        ),
      ),
      moveDown: withSelected((task) =>
        controller.run(moveByOne(controller.context(), task, 1), "Moved task", {
          silent: true,
        }),
      ),
      indent: withSelected((task) =>
        controller.run(indent(controller.context(), task), "Made a sub-task"),
      ),
      outdent: withSelected((task) =>
        controller.run(
          outdent(controller.context(), task),
          "Lifted out a sub-task",
        ),
      ),
      mark: withSelected((task) => {
        controller.toggleMark(task.id);
      }),
      delete: onTargets(bulkDelete),
      priority1: priority(1),
      priority2: priority(2),
      priority3: priority(3),
      priority4: priority(4),
      undo,
      help: () => {
        setHelp(true);
      },
      notifications: () => {
        setNotifications(true);
      },
      close: () => {
        setOpenId(null);
        clearMarks();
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
    marked,
    clearMarks,
    controller,
    captureRef,
    undo,
    setPalette,
    setHelp,
    setNotifications,
    setOpenId,
  ]);
}
