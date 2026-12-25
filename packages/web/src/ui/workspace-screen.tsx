/** @file The signed-in screen: sidebar, view pane, task panel, palette, and the keyboard map (P5). */

import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { flushSync } from "react-dom";

import {
  sameDate,
  type Attachment,
  type PlainDate,
  type Priority,
  type Task,
} from "@waymark/core";
import {
  dateFormatOf,
  timeZoneNameOf,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { PushDevice } from "../push/index.js";
import { newId, type SessionUser } from "../sync/index.js";
import {
  isFolded,
  acceptsTasks,
  addTeam,
  actionFor,
  arrange,
  bulkComplete,
  bulkDelete,
  bulkPriority,
  completedFor,
  dateTextOf,
  displayOf,
  hashOf,
  homeView,
  indent,
  moveByOne,
  isRecord,
  nextReminder,
  outdent,
  localDate,
  REGIONAL_FORMAT,
  resolveView,
  setSetting,
  setTimeZone,
  viewKey,
  viewOf,
  type ActionContext,
  type BulkResult,
  type DisplayOptions,
  type ResolvedView,
  type KeyedField,
  type ShortcutAction,
  calendarDates,
  calendarDays,
  calendarTray,
  type ViewRef,
  taskFindKey,
} from "../workspace/index.js";
import { ContextMenu } from "./context-menu.js";
import {
  ChangesPane,
  HelpPane,
  HistoryPane,
  ManagePane,
  ProgressPane,
  SettingsPane,
  TemplatesPane,
} from "./later-panes.js";
import { BulkBar } from "./bulk-bar.js";
import { CommandPalette, type Commands } from "./command-palette.js";
import {
  ControllerContext,
  type Controller,
  type FeedActions,
  type ReadCompletions,
  type ReadHistory,
  type MailActions,
  type PeopleActions,
  type SecurityActions,
  type SharingActions,
  type RunOptions,
  type TokenActions,
  type MailInActions,
  type WebhookActions,
} from "./controller.js";
import type { DataActions } from "./data-settings.js";
import { Drafts, isEmptyLine, taskLineKey } from "./drafts.js";
import { NotificationsPane, ReminderAlert } from "./notifications.js";
import { LeavingContext, useLeaving, withLeaving } from "./leaving.js";
import { usePointing, type Pointing } from "./pointing.js";
import { QuickAdd } from "./quick-add.js";
import { noteRecent, recentKeys } from "./recents.js";
import { scrollPage } from "./page-keys.js";
import { enterPanel } from "./panel-keys.js";
import {
  reachField,
  reachHeader,
  reachMenu,
  reachRow,
  whyAbsent,
} from "./reach-field.js";
import { ShortcutsList } from "./shortcuts-list.js";
import { deviceTimeZone } from "./time-zone.js";
import { openTeam } from "./team-actions.js";
import { LostNotice, Toast, type ToastMessage } from "./overlays.js";
import { Sidebar } from "./sidebar.js";
import { TaskPanel } from "./task-panel.js";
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
  /** What protects the account. */
  readonly security: SecurityActions;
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

/** True when a key press belongs to a text field, or to a list of choices, rather than the shortcut map. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest("input, textarea, select") !== null)
  );
}

/** True when the focus is on a button of a form, such as a line being edited. */
function isInForm(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("form") !== null;
}

/** True when the focus is in an open menu, or on the button that opened it. */
function isInMenu(target: EventTarget | null): boolean {
  const menu = target instanceof Element ? target.closest(".menu") : null;
  return (menu?.querySelector(".menu-card") ?? null) !== null;
}

/** True when a key press is for what has the focus, or for the browser. */
function isTaken(event: KeyboardEvent, pointing: Pointing): boolean {
  return (
    // As a month does with the arrows.
    event.defaultPrevented ||
    // On a Mac, Command with an arrow goes back and forward.
    (event.metaKey && event.key.startsWith("Arrow")) ||
    isInMenu(event.target) ||
    pressesControl(event, pointing)
  );
}

/** What a key press asks for, or null when it is for something else. */
function actionOf(
  event: KeyboardEvent,
  afterG: boolean,
  pointing: Pointing,
): ShortcutAction | null {
  if (isTaken(event, pointing)) {
    return null;
  }
  const ctrl = event.ctrlKey || event.metaKey;
  const action = actionFor({ key: event.key, ctrl, alt: event.altKey }, afterG);
  // In a field or a form only Search is at hand: every other key has a meaning of its own there.
  const isFree =
    !(isTyping(event.target) || isInForm(event.target)) ||
    (ctrl && action === "palette");
  return isFree ? action : null;
}

/** True when Enter is for the control that has the focus, which it presses. A task pointed at since comes before one pressed earlier. */
function pressesControl(event: KeyboardEvent, pointing: Pointing): boolean {
  if (event.key !== "Enter" || !(event.target instanceof Element)) {
    return false;
  }
  const inList = event.target.closest("[data-task-id]") !== null;
  return (
    event.target.closest("a, button, summary") !== null &&
    // Enter on a task's row is for the task: it opens it, and then goes into it.
    !event.target.matches(".task-body, .table-title") &&
    !(inList && pointing.taskId !== null)
  );
}

/** The selected task: one in the list, or the open one or a sub-task of it, which the list may not show. */
function selectedOf(
  id: string | null,
  visible: readonly Task[],
  openId: string | null,
  state: WorkspaceState,
): Task | undefined {
  if (id === null) {
    return undefined;
  }
  const task = state.task.get(id);
  const inPanel =
    openId !== null &&
    (id === openId || task?.parentId === openId) &&
    task?.deletedAt === null &&
    task.completedAt === null;
  return visible.find((each) => each.id === id) ?? (inPanel ? task : undefined);
}

/** Remember what is opened, and give what was opened before it while the search is open. */
function useRecent(
  userId: string,
  viewRef: ViewRef,
  openId: string | null,
  searching: boolean,
): readonly string[] {
  const place = hashOf(viewRef);
  const task = openId === null ? null : taskFindKey(openId);
  useEffect(() => {
    // What was searched for is not a place to go back to.
    if (viewRef.kind !== "query") {
      noteRecent(userId, place);
    }
  }, [userId, viewRef.kind, place]);
  useEffect(() => {
    if (task !== null) {
      noteRecent(userId, task);
    }
  }, [userId, task]);
  return useMemo(
    () =>
      searching
        ? recentKeys(userId).filter((key) => key !== place && key !== task)
        : [],
    [searching, userId, place, task],
  );
}

/**
 * The current view, kept in the URL hash.
 * @param onLeave - Told when another view comes, also through a link or the browser's history;
 * always the same function.
 */
function useViewRef(onLeave: () => void): [ViewRef, (ref: ViewRef) => void] {
  const [ref, setRef] = useState(() => viewOf(window.location.hash));
  const shown = useRef(hashOf(ref));
  const show = useCallback(
    (next: ViewRef) => {
      if (hashOf(next) !== shown.current) {
        shown.current = hashOf(next);
        onLeave();
      }
      setRef(next);
    },
    [onLeave],
  );
  useEffect(() => {
    const onHash = (): void => {
      show(viewOf(window.location.hash));
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
    };
  }, [show]);
  const navigate = useCallback(
    (next: ViewRef) => {
      window.location.hash = hashOf(next);
      show(next);
    },
    [show],
  );
  return [ref, navigate];
}

/** The key on a history entry that names the task open there. */
const TASK_ENTRY = "waymarkTask";

/** The key on a task's entry that says which opening of the details made it. */
const OPENING = "waymarkOpening";

/** The key on a history entry Waymark has seen, which a link just followed does not have yet. */
const SEEN_ENTRY = "waymarkSeen";

/** The task the current history entry was made for, and the opening that made it, if any. */
function taskOnEntry(): {
  readonly taskId: string;
  readonly opening: number;
} | null {
  const entry: unknown = window.history.state;
  if (typeof entry !== "object" || entry === null) {
    return null;
  }
  const taskId: unknown = Reflect.get(entry, TASK_ENTRY);
  const opening: unknown = Reflect.get(entry, OPENING);
  return typeof taskId === "string" && typeof opening === "number"
    ? { taskId, opening }
    : null;
}

/** Mark the current history entry as seen, so that coming back to it is told from a new link. */
function seeEntry(): void {
  if (window.history.state === null) {
    window.history.replaceState({ [SEEN_ENTRY]: true }, "");
  }
}

/**
 * Give open details an entry in the browser's history, so that Back closes them and goes no further.
 * Moving from one task to another keeps the one entry; a link followed with them open leaves them
 * open; and an entry of details closed since is passed over rather than opening them again.
 */
function useBackCloses(
  openId: string | null,
  setOpenId: (taskId: string | null) => void,
): void {
  // Which opening of the details is showing, counted up; null while they are closed.
  const live = useRef<number | null>(null);
  const openings = useRef(0);
  useEffect(() => {
    const onEntry = taskOnEntry();
    const current = onEntry?.opening === live.current;
    if (openId !== null) {
      if (live.current === null) {
        openings.current += 1;
        live.current = openings.current;
      }
      const entry = { [TASK_ENTRY]: openId, [OPENING]: live.current };
      if (onEntry === null) {
        seeEntry();
        window.history.pushState(entry, "");
      } else if (!current || onEntry.taskId !== openId) {
        window.history.replaceState(entry, "");
      }
    } else if (live.current !== null) {
      live.current = null;
      // Closed some other way: the entry goes too, so that Back is not pressed twice.
      if (current) {
        window.history.back();
      }
    }
  }, [openId]);
  useEffect(() => {
    const onPop = (): void => {
      // A link just followed makes an entry with nothing on it; Back or Forward finds one seen.
      if (window.history.state === null) {
        seeEntry();
        return;
      }
      const onEntry = taskOnEntry();
      if (onEntry?.opening !== live.current) {
        setOpenId(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, [setOpenId]);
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

/** The middle of the workspace: a screen of its own kind, or the task view given as its child. */
function Screen(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly data: DataActions;
  readonly onSignOut: () => void;
  readonly children: ReactElement;
}): ReactElement {
  const { viewRef, state, now, children } = props;
  if (!isRecord(viewRef)) {
    return children;
  }
  if (isAbout(viewRef)) {
    return <AboutScreen viewRef={viewRef} state={state} />;
  }
  switch (viewRef.kind) {
    case "history":
      return <HistoryPane viewRef={viewRef} state={state} now={now} />;
    case "templates":
      return <TemplatesPane state={state} />;
    case "notifications":
      return <NotificationsPane state={state} />;
    case "settings":
      return (
        <SettingsPane
          section={viewRef.section}
          state={state}
          data={props.data}
          onSignOut={props.onSignOut}
        />
      );
    case "progress":
      return <ProgressPane state={state} now={now} />;
    case "trash":
    case "completed":
      return children;
  }
}

/** A screen about the app itself: where everything is, how to use it, or what is new. */
type AboutRef = Extract<
  ViewRef,
  { readonly kind: "help" | "manage" | "changes" }
>;

/** True for screens about the app itself. */
function isAbout(ref: ViewRef): ref is AboutRef {
  return ["help", "manage", "changes"].includes(ref.kind);
}

/** One of the screens about the app itself. */
function AboutScreen(props: {
  readonly viewRef: AboutRef;
  readonly state: WorkspaceState;
}): ReactElement {
  const { viewRef, state } = props;
  switch (viewRef.kind) {
    case "help":
      return <HelpPane part={viewRef.part} />;
    case "manage":
      return <ManagePane viewRef={viewRef} state={state} />;
    case "changes":
      return <ChangesPane state={state} />;
  }
}

/** The tasks a view shows, each once though it can be in several groups, such as one per label. */
function tasksOnScreen(
  view: ResolvedView,
  viewRef: ViewRef,
  display: DisplayOptions,
  state: WorkspaceState,
  now: Date,
  anchor: PlainDate,
): Task[] {
  const { layout } = display;
  if (layout === "list" || layout === "board" || layout === "table") {
    const nodes = view.groups.flatMap((group) =>
      isFolded(state, group) ? [] : group.nodes,
    );
    // A board shows sub-tasks only as a number on their parent.
    const shown =
      layout === "board" ? nodes.filter(({ depth }) => depth === 0) : nodes;
    return [...new Set(shown.map(({ task }) => task))];
  }
  const { weekStart } = dateTextOf(state);
  const days = calendarDays(view, calendarDates(layout, anchor, weekStart));
  const { overdue, undated } = calendarTray(
    view,
    viewRef,
    state,
    localDate(state, now),
  );
  const planned = days.flatMap(({ allDay, blocks }) => [
    ...allDay,
    ...blocks.map(({ task }) => task),
  ]);
  return [...new Set([...overdue, ...undated, ...planned])];
}

/** The day whose page a calendar shows: today, until it is turned to another for this view. */
function useCalendarPage(
  state: WorkspaceState,
  viewRef: ViewRef,
  now: Date,
): { readonly anchor: PlainDate; readonly turn: (to: PlainDate) => void } {
  const [turned, setTurned] = useState<{
    readonly view: string;
    readonly date: PlainDate;
  } | null>(null);
  const here = hashOf(viewRef);
  const today = useMemo(() => localDate(state, now), [state, now]);
  const turn = (to: PlainDate): void => {
    // Following today again keeps the page right past midnight.
    setTurned(sameDate(to, today) ? null : { view: here, date: to });
  };
  return { anchor: turned?.view === here ? turned.date : today, turn };
}

/** Which list is shown, to start afresh with another; a query edited in place is still the same one. */
function listKey(ref: ViewRef): string {
  return ref.kind === "query" ? "query" : hashOf(ref);
}

/** The signed-in screen. */
export function WorkspaceScreen(props: WorkspaceScreenProps): ReactElement {
  const engine = useEngine();
  const { onSignOut } = props;
  const state = useWorkspaceState();
  const status = useSyncStatus();
  const now = useNow();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Drawn when there is time, so that a long list does not hold up the pointer.
  const point = useCallback((taskId: string) => {
    startTransition(() => {
      setSelectedId(taskId);
    });
  }, []);
  const pointing = usePointing(point);
  const [marks, setMarks] = useState<ReadonlySet<string>>(() => new Set());
  // What was chosen in one view is not meant in the next.
  const leaveView = useCallback(() => {
    pointing.clear();
    setSelectedId(null);
    setMarks(new Set());
  }, [pointing]);
  const [viewRef, navigate] = useViewRef(leaveView);
  const [drafts] = useState(() => new Drafts());
  const [openId, setOpenId] = useState(taskFromAddress);
  // The task that opens is the one the keys act on, wherever it was opened from.
  // The task being edited as one line, until another is opened.
  const [asTextId, setAsTextId] = useState<string | null>(null);
  const openTaskById = useCallback(
    (taskId: string | null) => {
      setOpenId(taskId);
      // One left with something typed in its line shows it again.
      const isWriting =
        taskId !== null && !isEmptyLine(drafts.of(taskLineKey(taskId)));
      setAsTextId((current) =>
        current === taskId || isWriting ? taskId : null,
      );
      if (taskId !== null) {
        setSelectedId(taskId);
        if (pointing.taskId !== taskId) {
          pointing.clear();
        }
      }
    },
    [pointing, drafts],
  );
  useOpenFromNotification(openTaskById);
  useBackCloses(openId, setOpenId);
  const [palette, setPalette] = useState(false);
  const [adding, setAdding] = useState(false);
  const [listingKeys, setListingKeys] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // Each message has its own, also right after another: its time and its swipe start afresh.
  const toastId = useRef(0);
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

  const { leaving, leave, stop } = useLeaving();
  const shown = useMemo(() => withLeaving(state, leaving), [state, leaving]);
  const key = viewKey(state, viewRef);
  const display = displayOf(state, key);
  const view = useMemo(
    () =>
      arrange(
        resolveView(shown, viewRef, now),
        display,
        display.showCompleted ? completedFor(shown, viewRef, now) : [],
        { state: shown, today: localDate(shown, now) },
      ),
    [shown, viewRef, now, display],
  );
  const { anchor, turn } = useCalendarPage(state, viewRef, now);
  const visible = useMemo(
    () =>
      tasksOnScreen(view, viewRef, display, state, now, anchor).filter(
        (task) => !leaving.has(task.id),
      ),
    [view, viewRef, display, state, now, anchor, leaving],
  );
  // A task shown in two groups, such as under each of its labels, is still marked once.
  const marked = useMemo(
    () => [
      ...new Map(
        visible
          .filter((task) => marks.has(task.id))
          .map((task) => [task.id, task]),
      ).values(),
    ],
    [visible, marks],
  );
  const markedIds = useMemo(
    () => new Set(marked.map((task) => task.id)),
    [marked],
  );
  const clearMarks = useCallback(() => {
    setMarks(new Set());
  }, []);
  // Read by a tap, which comes after the drawing that shows the marks.
  const inMarks = useRef<readonly Task[]>([]);
  useEffect(() => {
    inMarks.current = marked;
  }, [marked]);

  const notify = useCallback((text: string, undo = false) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, undo });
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
        newId: () => newId(),
      }),
      run: (
        commands: readonly Command[],
        label: string | null,
        options?: RunOptions,
      ) => {
        // Nothing to do is not something to undo.
        if (commands.length === 0) {
          return true;
        }
        const before = engine.state;
        const result = engine.dispatch(commands, label);
        if (!result.ok) {
          notify(result.error);
          return false;
        }
        leave(commands, before, engine.state);
        if (label !== null && options?.silent !== true) {
          notify(label, true);
        } else {
          // Undo would now take back this instead of what the message says.
          setToast((shown) => (shown?.undo === true ? null : shown));
        }
        return true;
      },
      navigate,
      openTask: openTaskById,
      selectTask: setSelectedId,
      toggleMark: (taskId) => {
        setMarks((current) => toggled(current, taskId));
      },
      marking: () => inMarks.current.length > 0,
      inHand: (taskId) => {
        if (inMarks.current.some((task) => task.id === taskId)) {
          return inMarks.current;
        }
        const task = engine.state.task.get(taskId);
        return task === undefined ? [] : [task];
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
      security: props.security,
      people: props.people,
      sharing: props.sharing,
      drafts,
    }),
    [
      engine,
      navigate,
      notify,
      leave,
      openTaskById,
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
      props.security,
      props.people,
      props.sharing,
      drafts,
    ],
  );

  const undo = useCallback(() => {
    const result = engine.undo();
    stop();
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
  }, [engine, notify, stop]);

  const signOut = useCallback(() => {
    void onSignOut().then((problem) => {
      if (problem !== null) {
        notify(problem);
      }
    });
  }, [onSignOut, notify]);

  const selected = selectedOf(selectedId, visible, openId, state);
  const keyboard = useKeyboard({
    pointing,
    visible,
    selected,
    marked,
    clearMarks,
    controller,
    undo,
    setPalette,
    setAdding,
    setListingKeys,
    openId,
    setOpenId: openTaskById,
    setAsText: setAsTextId,
  });
  useReminderClock(controller);
  useAccountLook(state, controller, status.state === "synced");

  const recent = useRecent(props.user.id, viewRef, openId, palette);

  const panelOpen = [palette, adding, listingKeys].includes(true);
  // The g prefix must survive re-renders between the two key presses.
  const afterG = useRef(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (panelOpen) {
        return;
      }
      scrollPage(event);
      const action = actionOf(event, afterG.current, pointing);
      afterG.current =
        event.key === "g" &&
        !afterG.current &&
        !(event.ctrlKey || event.metaKey || isTyping(event.target));
      if (action !== null) {
        event.preventDefault();
        keyboard[action]();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [keyboard, panelOpen, pointing]);

  const openTask = openId === null ? undefined : state.task.get(openId);
  const commands: Commands = {
    add: keyboard.addTask,
    undo,
    shortcuts: keyboard.help,
    team: () => {
      const added = addTeam(controller.context(), "New Team");
      if (controller.run(added, "Added a team; rename it above")) {
        openTeam(controller, added);
      }
    },
    signout: signOut,
  };

  return (
    <ControllerContext.Provider value={controller}>
      <div
        className={`shell${openTask === undefined ? "" : " with-panel"}`}
        inert={panelOpen}
      >
        <Sidebar
          state={state}
          status={status}
          current={viewRef}
          now={now}
          userName={props.user.name}
          onAdd={keyboard.addTask}
          onSearch={() => {
            setPalette(true);
          }}
          onShortcuts={keyboard.help}
          onSignOut={signOut}
        />
        <Screen
          viewRef={viewRef}
          state={state}
          now={now}
          data={props.data}
          onSignOut={signOut}
        >
          <LeavingContext.Provider value={leaving}>
            <ViewPane
              key={listKey(viewRef)}
              view={view}
              viewRef={viewRef}
              viewKey={key}
              display={display}
              state={state}
              now={now}
              selectedId={selectedId}
              marked={markedIds}
              anchor={anchor}
              onTurn={turn}
            />
          </LeavingContext.Provider>
        </Screen>
        {openTask === undefined ? null : (
          <div className="panel-frame">
            <TaskPanel
              key={openTask.id}
              task={openTask}
              state={state}
              now={now}
              selectedId={selectedId}
              asText={asTextId === openTask.id}
              onAsText={(asText) => {
                setAsTextId(asText ? openTask.id : null);
              }}
              onClose={() => {
                setOpenId(null);
                setAsTextId(null);
              }}
            />
          </div>
        )}
      </div>
      {marked.length === 0 ? null : (
        <BulkBar
          inert={panelOpen}
          marked={marked}
          state={state}
          onMarkAll={() => {
            setMarks(new Set(visible.map((task) => task.id)));
          }}
          onClear={clearMarks}
        />
      )}
      <ContextMenu state={state} />
      {palette ? (
        <CommandPalette
          state={state}
          commands={commands}
          recent={recent}
          navigate={controller.navigate}
          openTask={(id) => {
            // The keys act on the task just found, not on one chosen before.
            pointing.clear();
            openTaskById(id);
            clearMarks();
          }}
          onClose={() => {
            setPalette(false);
          }}
        />
      ) : null}
      {adding ? (
        <QuickAdd
          view={view}
          viewRef={viewRef}
          state={state}
          now={now}
          onClose={() => {
            setAdding(false);
          }}
        />
      ) : null}
      <ShortcutsList
        open={listingKeys}
        onClose={() => {
          setListingKeys(false);
        }}
      />
      {viewRef.kind === "notifications" ? null : (
        <ReminderAlert state={state} />
      )}
      {toast === null ? null : (
        <Toast
          key={toast.id}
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

/** Keep the account's time zone and date format set, and sync right after each reminder comes due. */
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
  // Set from the first device, so the server reads typed dates the way they are shown here.
  const formatMissing =
    synced && state.project.size > 0 && dateFormatOf(state) === null;
  useEffect(() => {
    if (formatMissing) {
      controller.run(
        setSetting(controller.context(), "dateFormat", REGIONAL_FORMAT),
        null,
      );
    }
  }, [formatMissing, controller]);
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
  readonly pointing: Pointing;
  readonly visible: readonly Task[];
  readonly selected: Task | undefined;
  readonly marked: readonly Task[];
  readonly clearMarks: () => void;
  readonly controller: Controller;
  readonly undo: () => void;
  readonly setPalette: (open: boolean) => void;
  readonly setAdding: (open: boolean) => void;
  readonly setListingKeys: (open: boolean) => void;
  readonly openId: string | null;
  readonly setOpenId: (id: string | null) => void;
  /** Edit the open task as one line. */
  readonly setAsText: (id: string) => void;
}

/** Take the focus from another task's row, pressed earlier, so that Enter is not for that one. */
function leaveFocusOf(taskId: string): void {
  const focused = document.activeElement;
  const row = focused?.closest<HTMLElement>("[data-task-id]");
  if (
    focused instanceof HTMLElement &&
    row?.dataset["taskId"] !== undefined &&
    row.dataset["taskId"] !== taskId
  ) {
    focused.blur();
  }
}

/** Whether a task is drawn: a list written as text, or another page, has none to act on. */
/** Whether a task has a row in the list itself, and not only in the open task's details. */
function isListed(task: Task): boolean {
  return (
    document.querySelector(`.view [data-task-id="${CSS.escape(task.id)}"]`) !==
    null
  );
}

/** Whether a task is shown, in the list or in the details. */
function isDrawn(task: Task): boolean {
  const id = CSS.escape(task.id);
  return (
    document.querySelector(
      `[data-task-id="${id}"], [data-open-task="${id}"]`,
    ) !== null
  );
}

/** One handler per shortcut action. */
function useKeyboard(deps: KeyboardDeps): Record<ShortcutAction, () => void> {
  const {
    pointing,
    visible,
    selected,
    marked,
    clearMarks,
    controller,
    undo,
    setPalette,
    setAdding,
    setListingKeys,
    openId,
    setOpenId,
    setAsText,
  } = deps;
  return useMemo(() => {
    // The task the pointer was last on, or else the selected one. Using a key on it selects it. A task
    // that is pointed at but cannot be changed, such as a deleted one, takes the key for nothing:
    // it was not meant for another.
    const take = (): Task | undefined => {
      const id = pointing.taskId;
      pointing.clear();
      if (id === null) {
        return selected !== undefined && isDrawn(selected)
          ? selected
          : undefined;
      }
      leaveFocusOf(id);
      const task = controller.context().state.task.get(id);
      const pointed =
        visible.find((each) => each.id === id) ??
        (task?.deletedAt === null && task.completedAt === null
          ? task
          : undefined);
      if (pointed !== undefined) {
        controller.selectTask(pointed.id);
      }
      return pointed;
    };
    // The task whose row Tab went to, unless the pointer has been on another since.
    const focusedTask = (): Task | undefined => {
      const row =
        document.activeElement?.closest<HTMLElement>("[data-task-id]");
      const id = row?.dataset["taskId"];
      if (id === undefined || pointing.taskId !== null) {
        return undefined;
      }
      controller.selectTask(id);
      return controller.context().state.task.get(id);
    };
    // The open task, for keys that change one of its fields when nothing is selected.
    const openToChange = (): Task | undefined => {
      const task =
        openId === null
          ? undefined
          : controller.context().state.task.get(openId);
      return task?.deletedAt === null && isDrawn(task) ? task : undefined;
    };
    // A field key goes to the open task only when no other task is pointed at or selected.
    const fieldTarget = (): Task | undefined => {
      const aimed = pointing.taskId !== null || selected !== undefined;
      return takeToChange() ?? (aimed ? undefined : openToChange());
    };
    // A deleted task can be opened, but only restoring it changes it.
    const takeToChange = (): Task | undefined => {
      const task = take();
      return task?.deletedAt === null ? task : undefined;
    };
    // Once tasks leave the list, the keys go on from the one after them.
    const goOnAfter = (gone: readonly Task[]): void => {
      const last = visible.findLastIndex((task) => gone.includes(task));
      if (last === -1) {
        controller.selectTask(selected?.id ?? null);
        return;
      }
      const stays = (task: Task): boolean => !gone.includes(task);
      const next =
        visible.slice(last + 1).find(stays) ??
        visible.slice(0, last).findLast(stays);
      controller.selectTask(next?.id ?? null);
    };
    const move = (step: number): void => {
      const taken = take();
      const from =
        taken !== undefined && visible.includes(taken) ? taken : selected;
      // The keys belong to the list from here on, not to the button pressed last.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      const index =
        from === undefined
          ? step > 0
            ? -1
            : visible.length
          : visible.indexOf(from);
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
      const task = takeToChange();
      if (task !== undefined) {
        work(task);
      }
    };
    // With several tasks selected, a shortcut acts on all of them; otherwise on one.
    const onTargets =
      (
        build: (context: ActionContext, tasks: readonly Task[]) => BulkResult,
        removes = false,
      ) =>
      (): void => {
        const taken = removes ? takeToChange() : fieldTarget();
        const one = marked.length > 0 ? undefined : taken;
        const targets = (one === undefined ? marked : [one]).filter(
          (task) => task.deletedAt === null && isDrawn(task),
        );
        const result = build(controller.context(), targets);
        if (targets.length === 0 || !result.ok) {
          return;
        }
        if (controller.run(result.commands, result.label)) {
          clearMarks();
          if (removes) {
            goOnAfter(targets);
          }
        }
      };
    // A field of the selected task, opened if need be; of several, what the bar can change.
    const toField = (field: KeyedField) => (): void => {
      if (marked.length > 0) {
        // A list being edited as text hides what is selected in it.
        if (marked.every(isListed)) {
          reachField(".bulk-bar", field);
        }
        return;
      }
      const task = fieldTarget();
      if (task === undefined) {
        return;
      }
      // Drawn at once, for its field to be there.
      flushSync(() => {
        setOpenId(task.id);
      });
      if (!reachField(".panel", field)) {
        controller.notify(whyAbsent(controller.context().state, task, field));
      }
    };
    const priority = (value: Priority): (() => void) =>
      onTargets((context, tasks) => bulkPriority(context, tasks, value));
    return {
      addTask: () => {
        setAdding(true);
      },
      palette: () => {
        setPalette(true);
      },
      next: () => {
        if (!reachRow(1)) {
          move(1);
        }
      },
      previous: () => {
        if (!reachRow(-1)) {
          move(-1);
        }
      },
      open: () => {
        const task = focusedTask() ?? take();
        if (task === undefined) {
          return;
        }
        if (task.id === openId) {
          enterPanel();
        } else {
          setOpenId(task.id);
        }
      },
      editTitle: () => {
        const task = focusedTask() ?? fieldTarget();
        if (task !== undefined) {
          flushSync(() => {
            setOpenId(task.id);
          });
          reachField(".panel", "title");
        }
      },
      complete: onTargets(bulkComplete, true),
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
      delete: onTargets(bulkDelete, true),
      priority1: priority(1),
      priority2: priority(2),
      priority3: priority(3),
      priority4: priority(4),
      project: toField("project"),
      section: toField("section"),
      assignee: toField("assignee"),
      labels: toField("labels"),
      due: toField("due"),
      deadline: toField("deadline"),
      reminders: toField("reminders"),
      asText: () => {
        const task = fieldTarget();
        if (task === undefined) {
          return;
        }
        if (!acceptsTasks(controller.context().state, task.projectId)) {
          controller.notify("This task cannot be changed here.");
          return;
        }
        flushSync(() => {
          setOpenId(task.id);
          setAsText(task.id);
        });
        // The line may have been open already, with the focus elsewhere.
        document.querySelector<HTMLElement>(".panel-line input")?.focus();
      },
      taskMenu: () => {
        const focused = document.activeElement;
        const at =
          focused?.closest<HTMLElement>(
            ".place-row, .team-heading, [data-section], [data-task-id]",
          ) ?? null;
        // The pointer has been on a task since the focus came to another.
        const place =
          at?.dataset["taskId"] !== undefined && pointing.taskId !== null
            ? null
            : at;
        // What has the focus comes first, whatever is selected elsewhere.
        const task = place === null ? (marked[0] ?? take()) : undefined;
        reachMenu(task?.id ?? null);
      },
      more: () => {
        reachHeader("more");
      },
      display: () => {
        reachHeader("display");
      },
      undo,
      help: () => {
        setListingKeys(true);
      },
      notifications: () => {
        controller.navigate({ kind: "notifications" });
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
      goEverything: () => {
        controller.navigate({ kind: "builtin", id: "everything" });
      },
      goManage: () => {
        controller.navigate({ kind: "manage" });
      },
    };
  }, [
    pointing,
    visible,
    selected,
    marked,
    clearMarks,
    controller,
    undo,
    setPalette,
    setAdding,
    setListingKeys,
    openId,
    setOpenId,
    setAsText,
  ]);
}
