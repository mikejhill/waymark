/** @file What there is to do with a view: known before its menu opens, while the menu's items come later. */

import type { Label, Project } from "@waymark/core";
import { Lookup, type WorkspaceState } from "@waymark/sync";

import {
  Ordering,
  Preferences,
  Routes,
  type ViewRef,
} from "../workspace/index.ts";

/** What the menu is about. */
export interface MoreProps {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  /** The project the view lists: a project of its own, or the Inbox. */
  readonly project: Project | null;
  /** The label meant, where several have the view's name. */
  readonly labelId?: string | undefined;
  /** Edit the project as text; left out where the project is not on screen. */
  readonly onEditText?: () => void;
  /** Add from a template; left out where the project is not on screen. */
  readonly onTemplate?: () => void;
}

/** Something a view can mark as a favorite. */
interface FavoriteTarget {
  readonly kind: "project" | "label" | "view";
  readonly id: string;
  readonly favorite: boolean;
}

/** What else can be done with a view. */
export class MoreChoices {
  /** The label a view is of: the one meant, else the user's own with the name, else a team's. */
  static labelOf(
    state: WorkspaceState,
    name: string,
    id?: string,
  ): Label | undefined {
    const meant = id === undefined ? undefined : state.label.get(id);
    return (
      meant ??
      Lookup.live(state.label)
        .filter((label) => label.name === name)
        .sort(
          (a, b) =>
            Number(!Ordering.isPersonal(a)) - Number(!Ordering.isPersonal(b)),
        )[0]
    );
  }

  /** The entity a view can mark as a favorite, if any. */
  static favoriteTarget({
    state,
    viewRef: ref,
    labelId,
  }: MoreProps): FavoriteTarget | null {
    if (ref.kind === "project") {
      const project = state.project.get(ref.id);
      return project === undefined || project.isInbox
        ? null
        : { kind: "project", id: project.id, favorite: project.favorite };
    }
    if (ref.kind === "saved") {
      const view = state.view.get(ref.id);
      return view === undefined
        ? null
        : { kind: "view", id: view.id, favorite: view.favorite };
    }
    if (ref.kind === "label") {
      const label = MoreChoices.labelOf(state, ref.name, labelId);
      return label === undefined
        ? null
        : { kind: "label", id: label.id, favorite: label.favorite };
    }
    return null;
  }

  /** Whether a view can become the home view and is not it yet. */
  static canBeHome(state: WorkspaceState, ref: ViewRef): boolean {
    return (
      ref.kind !== "query" &&
      ref.kind !== "trash" &&
      new Preferences(state).homeView() !== Routes.hashOf(ref)
    );
  }

  /** Whether there is anything to do with a view besides reading it. */
  static hasAny(props: MoreProps): boolean {
    return (
      MoreChoices.favoriteTarget(props) !== null ||
      MoreChoices.canBeHome(props.state, props.viewRef) ||
      props.project !== null ||
      props.viewRef.kind === "team"
    );
  }
}
