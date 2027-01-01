/** @file The middle of the workspace: the task view, or a screen of its own kind. */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import type { SignOutFrom } from "../sync/index.ts";
import { Views, type RecordRef, type ViewRef } from "../workspace/index.ts";
import type { DataActions } from "./DataSettings.tsx";
import {
  ChangesPane,
  HelpPane,
  HistoryPane,
  ManagePane,
  NotificationsPane,
  ProgressPane,
  SettingsPane,
  TemplatesPane,
} from "./LaterPanes.tsx";

/** A screen about the app itself: where everything is, how to use it, or what is new. */
function AboutPane(props: {
  readonly viewRef: Extract<
    ViewRef,
    { readonly kind: "help" | "manage" | "changes" }
  >;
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

/** A screen of what happened: everything, what was completed, or what one was told. */
function PastPane(props: {
  readonly viewRef: Extract<
    ViewRef,
    { readonly kind: "history" | "progress" | "notifications" }
  >;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly onClose: (() => void) | undefined;
}): ReactElement {
  const { viewRef, state, now, onClose } = props;
  switch (viewRef.kind) {
    case "history":
      return (
        <HistoryPane
          viewRef={viewRef}
          state={state}
          now={now}
          onClose={onClose}
        />
      );
    case "progress":
      return <ProgressPane state={state} now={now} />;
    case "notifications":
      return <NotificationsPane state={state} />;
  }
}

/** What a screen of its own kind needs to know. */
interface PaneProps<Shown extends ViewRef> {
  readonly viewRef: Shown;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly data: DataActions;
  readonly onSignOut: (from: SignOutFrom) => void;
  /** Leads back to the task that an audit trail is in front of, if it is. */
  readonly onClose: (() => void) | undefined;
}

/** The screens that show no list of tasks. */
type OwnRef = Exclude<RecordRef, { readonly kind: "trash" | "completed" }>;

/** A screen of its own kind. */
function OwnPane(props: PaneProps<OwnRef>): ReactElement {
  const { viewRef, state, now } = props;
  switch (viewRef.kind) {
    case "help":
    case "manage":
    case "changes":
      return <AboutPane viewRef={viewRef} state={state} />;
    case "history":
    case "progress":
    case "notifications":
      return (
        <PastPane
          viewRef={viewRef}
          state={state}
          now={now}
          onClose={props.onClose}
        />
      );
    case "templates":
      return <TemplatesPane state={state} />;
    case "settings":
      return (
        <SettingsPane
          section={viewRef.section}
          state={state}
          data={props.data}
          onSignOut={props.onSignOut}
        />
      );
  }
}

/** What the middle of the workspace shows, or its child: the task view. */
export function MiddlePane(
  props: PaneProps<ViewRef> & { readonly children: ReactElement },
): ReactElement {
  const { viewRef, children, ...rest } = props;
  return !Views.isRecord(viewRef) ||
    viewRef.kind === "trash" ||
    viewRef.kind === "completed" ? (
    children
  ) : (
    <OwnPane viewRef={viewRef} {...rest} />
  );
}
