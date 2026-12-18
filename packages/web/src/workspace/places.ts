/** @file The places the legend lists beyond the built-in views: favorites and archived projects. */

import { compareKeys, type Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import type { ViewRef } from "./views.js";

/** A place in the legend: where it goes and what it is called. */
export interface Place {
  readonly key: string;
  readonly ref: ViewRef;
  readonly label: string;
}

/** Live entities sorted by their manual order. */
function ordered<
  T extends {
    readonly deletedAt: string | null;
    readonly order: string;
    readonly favorite: boolean;
  },
>(map: ReadonlyMap<string, T>): T[] {
  return [...map.values()]
    .filter((entity) => entity.deletedAt === null && entity.favorite)
    .sort((a, b) => compareKeys(a.order, b.order));
}

/** Favorite projects, labels, and saved views, in that order. */
export function favoritesOf(state: WorkspaceState): Place[] {
  const projects = ordered(state.project)
    .filter((project) => project.archivedAt === null)
    .map((project) => ({
      key: `project/${project.id}`,
      ref: { kind: "project", id: project.id } as const,
      label: project.name,
    }));
  const labels = ordered(state.label).map((label) => ({
    key: `label/${label.id}`,
    ref: { kind: "label", name: label.name } as const,
    label: `@${label.name}`,
  }));
  const views = ordered(state.view).map((view) => ({
    key: `view/${view.id}`,
    ref: { kind: "saved", id: view.id } as const,
    label: view.name,
  }));
  return [...projects, ...labels, ...views];
}

/** Archived projects, most recently archived first. */
export function archivedProjects(state: WorkspaceState): Project[] {
  return [...state.project.values()]
    .flatMap((project) =>
      project.deletedAt === null && project.archivedAt !== null
        ? [{ project, at: project.archivedAt }]
        : [],
    )
    .sort((a, b) => compareKeys(b.at, a.at))
    .map((entry) => entry.project);
}
