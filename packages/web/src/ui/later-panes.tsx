/** @file Stand-ins for the screens opened now and then, which draw them once their file is here. */

import {
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
  type ReactElement,
} from "react";

import type * as lesserPanes from "./lesser-panes.js";

/** The screens in the file that comes later. */
type Panes = typeof lesserPanes;

/** What shows when the file cannot be had, as after an update of the server. */
function Missing(): ReactElement {
  return (
    <main className="view">
      <p className="empty">This page could not be loaded.</p>
      <button
        type="button"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload Waymark
      </button>
    </main>
  );
}

/** A screen that is there once its file is; until then the page is empty, which is seldom seen. */
function later<P extends object>(
  pick: (panes: Panes) => ComponentType<P>,
): ComponentType<P> {
  const Pane: LazyExoticComponent<ComponentType<P>> = lazy(
    async (): Promise<{ default: ComponentType<P> }> => {
      try {
        return { default: pick(await import("./lesser-panes.js")) };
      } catch {
        return { default: Missing };
      }
    },
  );
  return function Later(props: P) {
    return (
      <Suspense fallback={<main className="view" aria-busy="true" />}>
        <Pane {...props} />
      </Suspense>
    );
  };
}

export const ChangesPane = later((panes) => panes.ChangesPane);
export const HelpPane = later((panes) => panes.HelpPane);
export const HistoryPane = later((panes) => panes.HistoryPane);
export const ManagePane = later((panes) => panes.ManagePane);
export const ProgressPane = later((panes) => panes.ProgressPane);
export const SettingsPane = later((panes) => panes.SettingsPane);
export const TemplatesPane = later((panes) => panes.TemplatesPane);
