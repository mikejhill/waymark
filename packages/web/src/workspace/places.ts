/** @file The places a person can go to or open the app in, and those the sidebar lists apart: favorites and archived projects. */

import { OrderKeys, type Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import type { ViewRef } from "./views.ts";

/** A place in the sidebar: where it goes and what it is called. */
export interface Place {
  readonly key: string;
  readonly ref: ViewRef;
  readonly label: string;
  /** The label it is, as a team and the user can both have one with its name. */
  readonly labelId?: string;
}

/** The projects, labels, and filters to go to. */
export class Places {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Everywhere the app can open: the built-in views, then projects, labels, and filters. */
  all(): Place[] {
    const live = <
      T extends { readonly deletedAt: string | null; readonly order: string },
    >(
      map: ReadonlyMap<string, T>,
    ): T[] =>
      [...map.values()]
        .filter((entity) => entity.deletedAt === null)
        .sort((a, b) => OrderKeys.compare(a.order, b.order));
    const builtins = [
      ["inbox", "Inbox"],
      ["today", "Today"],
      ["upcoming", "Upcoming"],
      ["everything", "Everything"],
    ] as const;
    return [
      ...builtins.map(([id, label]): Place => ({
        key: id,
        ref: { kind: "builtin", id },
        label,
      })),
      ...live(this.#state.project)
        .filter((project) => !project.isInbox && project.archivedAt === null)
        .map(({ id, name }): Place => ({
          key: id,
          ref: { kind: "project", id },
          label: name,
        })),
      ...live(this.#state.label).map(({ id, name }): Place => ({
        key: id,
        ref: { kind: "label", name },
        label: `@${name}`,
      })),
      ...live(this.#state.view).map(({ id, name }): Place => ({
        key: id,
        ref: { kind: "saved", id },
        label: name,
      })),
    ];
  }

  /** Favorite projects, labels, and filters, in that order. */
  favorites(): Place[] {
    const projects = Places.#ordered(this.#state.project)
      .filter((project) => project.archivedAt === null)
      .map((project) => ({
        key: `project/${project.id}`,
        ref: { kind: "project", id: project.id } as const,
        label: project.name,
      }));
    const labels = Places.#ordered(this.#state.label).map((label) => ({
      key: `label/${label.id}`,
      ref: { kind: "label", name: label.name } as const,
      label: `@${label.name}`,
      labelId: label.id,
    }));
    const views = Places.#ordered(this.#state.view).map((view) => ({
      key: `view/${view.id}`,
      ref: { kind: "saved", id: view.id } as const,
      label: view.name,
    }));
    return [...projects, ...labels, ...views];
  }

  /** Archived projects, most recently archived first. */
  archived(): Project[] {
    return [...this.#state.project.values()]
      .flatMap((project) =>
        project.deletedAt === null && project.archivedAt !== null
          ? [{ project, at: project.archivedAt }]
          : [],
      )
      .sort((a, b) => OrderKeys.compare(b.at, a.at))
      .map((entry) => entry.project);
  }

  /** Live entities sorted by their manual order. */
  static #ordered<
    T extends {
      readonly deletedAt: string | null;
      readonly order: string;
      readonly favorite: boolean;
    },
  >(map: ReadonlyMap<string, T>): T[] {
    return [...map.values()]
      .filter((entity) => entity.deletedAt === null && entity.favorite)
      .sort((a, b) => OrderKeys.compare(a.order, b.order));
  }
}
