/** @file The signed-in screen: sidebar, view pane, task panel, palette, and the keyboard map (P5). */

import type { Command, WorkspaceState } from "@waymark/sync";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { FullPage } from "../shared/full-page.ts";
import { QuickAddAddress } from "../shared/quick-add-address.ts";
import type { SessionUser, SignOutFrom } from "../sync/index.ts";
import {
  AddPlaces,
  Preferences,
  ReadingContexts,
  Routes,
  type AddSpot,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { ContextMenu } from "./ContextMenu.tsx";
import { ControllerContext, type Services } from "./Controller.tsx";
import type { DataActions } from "./DataSettings.tsx";
import { Departures } from "./departures.ts";
import { Drafts } from "./drafts.ts";
import { Headings } from "./headings.ts";
import { KeyTargets, type KeyScope } from "./key-targets.ts";
import { useKeyboard, useShortcutActions } from "./Keyboard.tsx";
import { BulkBar, CommandPalette, ShortcutsList } from "./LaterParts.tsx";
import { Speaking } from "./LaterSpeaking.tsx";
import { LeavingContext, useLeaving } from "./Leaving.tsx";
import { useMadeController } from "./MadeController.tsx";
import { MarkedTasks } from "./marked-tasks.ts";
import { useMarked, useMarks } from "./Marks.tsx";
import { MiddlePane } from "./MiddlePane.tsx";
import { useOpenTask, type OpenTask } from "./OpenTask.tsx";
import { LostNotice, Toast } from "./Overlays.tsx";
import type { GivenCommands } from "./PaletteRows.tsx";
import { usePasteToTask } from "./PasteToTask.tsx";
import { usePressedRow } from "./PressedRow.tsx";
import { QuickAdd } from "./QuickAdd.tsx";
import { useRecent } from "./RecentPlaces.tsx";
import { ReminderAlert } from "./ReminderAlert.tsx";
import { useReminderClock } from "./ReminderClock.tsx";
import { RowTyping } from "./row-work.ts";
import { RowField } from "./RowField.tsx";
import { RowWorkContext, type RowWork } from "./RowWork.tsx";
import { SheetDrags } from "./sheet-drags.ts";
import type { ShellActions } from "./shortcut-actions.ts";
import { useShownTasks } from "./ShownTasks.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { TaskPanel } from "./TaskPanel.tsx";
import { useAccountLook } from "./Theme.tsx";
import { useToasts } from "./Toasts.tsx";
import { useTypingInSight } from "./TypingInSight.tsx";
import { UnfinishedNotice } from "./UnfinishedNotice.tsx";
import { useViewRef } from "./ViewAddress.tsx";
import { ViewPane } from "./ViewPane.tsx";
import {
  useEngine,
  useNow,
  useSyncStatus,
  useWorkspaceState,
} from "./WorkspaceStore.tsx";

/** Workspace screen settings. */
export interface WorkspaceScreenProps {
  readonly user: SessionUser;
  /** What the server can do for the screens. */
  readonly services: Services;
  /** Taking everything out, and putting it back. */
  readonly data: DataActions;
  /** Sign out; resolves to why not, or null when signed out. */
  readonly onSignOut: (from: SignOutFrom) => Promise<string | null>;
}

/** What is open over the page, if anything. */
type Overlay = "search" | "add" | "speak" | "keys" | null;

/** Whom the keys are for. */
class Keys {
  /** Whether they are for something over the page: an overlay, or the field of a task in its card. */
  static areElsewhere(overlay: Overlay, work: RowWork | null): boolean {
    return overlay !== null || work?.kind === "field";
  }
}

/** Every key, over the page while they are asked for. */
function KeysOver(props: {
  readonly overlay: Overlay;
  readonly onClose: () => void;
}): ReactElement | null {
  return props.overlay === "keys" ? (
    <ShortcutsList onClose={props.onClose} />
  ) : null;
}

/** Adding tasks, typed or spoken, over the page. */
function AddingOver(props: {
  readonly overlay: Overlay;
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly spot: AddSpot;
  readonly shell: ShellActions;
  readonly onClose: () => void;
}): ReactElement | null {
  const { overlay, viewRef, state, now, spot, shell, onClose } = props;
  if (overlay !== "add" && overlay !== "speak") {
    return null;
  }
  const defaults = new AddPlaces(state).defaultsAt(
    viewRef,
    props.view,
    spot,
    new ReadingContexts(state).localDate(now),
  );
  return overlay === "add" ? (
    <QuickAdd
      defaults={defaults}
      state={state}
      now={now}
      onSpeak={() => {
        shell.speak(spot);
      }}
      onClose={onClose}
    />
  ) : (
    <Speaking
      defaults={defaults}
      onOne={() => {
        shell.addTask(spot);
      }}
      onClose={onClose}
    />
  );
}

/** Open the chosen home view when the app starts without a view in the address. */
function useHomeView(state: WorkspaceState): void {
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current || state.project.size === 0) {
      return;
    }
    applied.current = true;
    if (window.location.hash === "") {
      window.location.replace(new Preferences(state).homeView());
    }
  }, [state]);
}

/** What is open over the page: quick add at first, when the address asks for it. */
function useOverlay(
  state: WorkspaceState,
  userId: string,
): {
  readonly drafts: Drafts;
  readonly overlay: Overlay;
  readonly setOverlay: (overlay: Overlay) => void;
} {
  // Read once, as the address is tidied right after.
  const [asked] = useState(() => QuickAddAddress.read(window.location.search));
  const [drafts] = useState(() => Drafts.startedWith(userId, asked));
  const [overlay, setOverlay] = useState<Overlay>(null);
  // Quick add needs the Inbox. Only then does the page have its address, which goes under what is open.
  const isReady = state.project.size > 0;
  const isOwed = useRef(asked !== null);
  useEffect(() => {
    if (isReady && isOwed.current) {
      isOwed.current = false;
      setOverlay("add");
    }
  }, [isReady]);
  return { drafts, overlay, setOverlay };
}

/** The signed-in screen. */
export function WorkspaceScreen(props: WorkspaceScreenProps): ReactElement {
  const engine = useEngine();
  const { user, services, onSignOut } = props;
  const state = useWorkspaceState();
  const status = useSyncStatus();
  const now = useNow();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const press = useCallback((taskId: string | null) => {
    if (taskId !== null) {
      Headings.leave();
    }
    setSelectedId(taskId);
  }, []);
  const pressed = usePressedRow(press);
  const [work, setWork] = useState<RowWork | null>(null);
  const marks = useMarks();
  const { clear: clearMarks } = marks;
  // What was chosen in one view is not meant in the next.
  const details = useRef<OpenTask | null>(null);
  const leaveView = useCallback(
    (to: ViewRef) => {
      pressed.forget();
      RowTyping.leavePanel();
      setSelectedId(null);
      clearMarks();
      setWork(null);
      details.current?.turn(to);
    },
    [pressed, clearMarks],
  );
  const aimAt = useCallback(
    (taskId: string | null) => {
      clearMarks();
      setSelectedId(taskId);
    },
    [clearMarks],
  );
  const [viewRef, navigate] = useViewRef(leaveView);
  useHomeView(state);
  const { drafts, overlay, setOverlay } = useOverlay(state, user.id);
  const opened = useOpenTask(drafts, setSelectedId);
  const { openId, open: openDetails, setAsText } = opened;
  useEffect(() => {
    details.current = opened;
  });
  // The list as it was drawn last, for what is completed in it and for what is closed beside it.
  const scope = useRef<KeyScope | null>(null);
  const open = useCallback(
    (taskId: string | null) => {
      if (taskId === null && scope.current !== null) {
        new KeyTargets(scope.current).leaveDetails();
      }
      openDetails(taskId);
      // Its sub-tasks are typed in its details from here on, and not in two places.
      setWork((current) =>
        current?.kind === "subTask" && current.taskId === taskId
          ? null
          : current,
      );
    },
    [openDetails],
  );
  // Where the keys were when it was opened, as it takes the focus.
  const [spot, setSpot] = useState<AddSpot>({});
  const toasts = useToasts();

  const { leaving, leave, stop } = useLeaving();
  const leaveAndGoOn = useCallback(
    (
      commands: readonly Command[],
      before: WorkspaceState,
      after: WorkspaceState,
    ) => {
      leave(commands, before, after);
      // However the highlighted task is completed or deleted, the keys go on from one near it.
      if (scope.current !== null) {
        new KeyTargets(scope.current).goOnFrom([
          ...Departures.completedBy(commands, before, after),
          ...Departures.deleted(before, after),
        ]);
      }
    },
    [leave],
  );
  const shown = useShownTasks(viewRef, state, leaving, now);
  const { view, viewKey, display, stops, visible } = shown;
  const [marked, readMarked] = useMarked(visible, marks.ids);
  const markedIds = useMemo(
    () => new Set(marked.map((task) => task.id)),
    [marked],
  );

  const { controller, take } = useMadeController({
    user,
    services,
    drafts,
    toasts,
    leave: leaveAndGoOn,
    stopLeaving: stop,
    navigate,
    openTask: open,
    selectTask: setSelectedId,
    aimAt,
    toggleMark: marks.toggle,
    workOn: setWork,
    marked: readMarked,
  });
  const { notify } = toasts;
  const signOut = useCallback(
    (from: SignOutFrom = "here") => {
      void onSignOut(from).then((problem) => {
        if (problem !== null) {
          notify(problem);
        }
      });
    },
    [onSignOut, notify],
  );

  const shell = useMemo<ShellActions>(
    () => ({
      undo: () => {
        take("undo");
      },
      redo: () => {
        take("redo");
      },
      addTask: (at) => {
        setSpot(at);
        setOverlay("add");
      },
      speak: (at) => {
        setSpot(at);
        setOverlay("speak");
      },
      search: (at) => {
        setSpot(at);
        setOverlay("search");
      },
      listKeys: () => {
        setOverlay("keys");
      },
    }),
    [take, setOverlay],
  );
  const closeOverlay = useCallback(() => {
    setOverlay(null);
  }, [setOverlay]);
  const listed: KeyScope = {
    pressed,
    view,
    stops,
    visible,
    selected: MarkedTasks.selected(selectedId, visible, openId, state),
    marked,
    clearMarks,
    controller,
    openId,
    setAsText,
  };
  useEffect(() => {
    scope.current = listed;
  });
  const shortcuts = useShortcutActions(listed, shell);
  const covered = overlay !== null;
  // The focus can be gone with what was pressed in a card; the keys are still not for the list.
  useKeyboard(shortcuts, Keys.areElsewhere(overlay, work));
  usePasteToTask(controller, [selectedId, openId], covered);
  useEffect(() => drafts.follow(), [drafts]);
  useReminderClock(controller);
  useTypingInSight();
  useEffect(
    () =>
      SheetDrags.follow(() => {
        window.history.back();
      }),
    [],
  );
  useAccountLook(state, controller, status.state === "synced");
  const recent = useRecent(user.id, viewRef, openId, overlay === "search");

  // Another list starts afresh; a query edited in place is still the same one.
  const listKey = viewRef.kind === "query" ? "query" : Routes.hashOf(viewRef);
  const openTask = openId === null ? undefined : state.task.get(openId);
  const commands: GivenCommands = {
    add: () => {
      shell.addTask(spot);
    },
    speak: () => {
      shell.speak(spot);
    },
    undo: shell.undo,
    redo: shell.redo,
    shortcuts: shell.listKeys,
    signout: signOut,
    page: () => {
      const first = FullPage.toggle();
      if (first !== null) {
        controller.notify(first);
      }
    },
  };

  return (
    <ControllerContext.Provider value={controller}>
      <RowWorkContext.Provider value={work}>
        <div
          className={`shell${openTask === undefined ? "" : " with-panel"}`}
          inert={covered}
        >
          <Sidebar
            state={state}
            status={status}
            current={viewRef}
            now={now}
            userName={user.name}
            onAdd={() => {
              shell.addTask({});
            }}
            onSearch={() => {
              shell.search({});
            }}
            onShortcuts={shell.listKeys}
            onOther={commands.page}
            onSignOut={signOut}
          />
          <MiddlePane
            viewRef={viewRef}
            state={state}
            now={now}
            data={props.data}
            onSignOut={signOut}
            onClose={
              opened.isBehind
                ? () => {
                    window.history.back();
                  }
                : undefined
            }
          >
            <LeavingContext.Provider value={leaving}>
              <ViewPane
                key={listKey}
                view={view}
                viewRef={viewRef}
                viewKey={viewKey}
                display={display}
                state={state}
                now={now}
                selectedId={selectedId}
                marked={markedIds}
                anchor={shown.anchor}
                onTurn={shown.turn}
              />
            </LeavingContext.Provider>
          </MiddlePane>
          {openTask === undefined ? null : (
            <div className="panel-frame">
              <TaskPanel
                key={openTask.id}
                task={openTask}
                state={state}
                now={now}
                selectedId={selectedId}
                asText={opened.asTextId === openTask.id}
                onAsText={(asText) => {
                  setAsText(asText ? openTask.id : null);
                }}
                onClose={() => {
                  open(null);
                }}
              />
            </div>
          )}
        </div>
      </RowWorkContext.Provider>
      {marked.length === 0 ? null : (
        <BulkBar
          inert={covered}
          marked={marked}
          state={state}
          onMarkAll={() => {
            marks.set(shown.found().map((task) => task.id));
          }}
          onClear={clearMarks}
        />
      )}
      <ContextMenu state={state} />
      <RowField work={work} state={state} now={now} />
      {overlay === "search" ? (
        <CommandPalette
          state={state}
          commands={commands}
          recent={recent}
          navigate={navigate}
          openTask={(id) => {
            open(id);
            clearMarks();
          }}
          onClose={closeOverlay}
        />
      ) : null}
      <AddingOver
        overlay={overlay}
        view={view}
        viewRef={viewRef}
        state={state}
        now={now}
        spot={spot}
        shell={shell}
        onClose={closeOverlay}
      />
      <KeysOver overlay={overlay} onClose={closeOverlay} />
      {viewRef.kind === "notifications" ? null : (
        <ReminderAlert state={state} />
      )}
      <UnfinishedNotice
        covered={covered}
        marked={marked.length}
        onQuickAdd={() => {
          shell.addTask({});
        }}
        onSpeak={() => {
          shell.speak({});
        }}
      />
      {toasts.toast === null ? null : (
        <Toast
          key={toasts.toast.id}
          toast={toasts.toast}
          onTake={(offer) => {
            toasts.dismiss();
            take(offer);
          }}
          onDismiss={toasts.dismiss}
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
