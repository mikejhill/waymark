/** @file Stand-ins for the screens and fields used now and then, which draw them once their file is here. */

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
function Unloaded(props: { readonly what: string }): ReactElement {
  return (
    <>
      <p className="empty">This {props.what} could not be loaded.</p>
      <button
        type="button"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload Waymark
      </button>
    </>
  );
}

/** A screen that cannot be had. */
function MissingPane(): ReactElement {
  return (
    <main className="view">
      <Unloaded what="page" />
    </main>
  );
}

/** A field that cannot be had. */
function MissingField(): ReactElement {
  return <Unloaded what="field" />;
}

/** What stands in for a part of the later file: while it is on its way, and when it cannot be had. */
interface StandIn {
  readonly waiting: ReactElement;
  readonly missing: () => ReactElement;
}

/** A page is empty until its screen is there, which is seldom seen. */
const PAGE: StandIn = {
  waiting: <main className="view" aria-busy="true" />,
  missing: MissingPane,
};

/** A field keeps its room. What takes the focus at once cannot wait: the keys after it would be lost. */
const FIELD: StandIn = {
  waiting: <div className="picker-row waiting" aria-busy="true" />,
  missing: MissingField,
};

/** A screen or field that is there once its file is. */
function later<P extends object>(
  pick: (panes: Panes) => ComponentType<P>,
  { waiting, missing }: StandIn = PAGE,
): ComponentType<P> {
  const Pane: LazyExoticComponent<ComponentType<P>> = lazy(
    async (): Promise<{ default: ComponentType<P> }> => {
      try {
        return { default: pick(await import("./lesser-panes.js")) };
      } catch {
        return { default: missing };
      }
    },
  );
  return function Later(props: P) {
    return (
      <Suspense fallback={waiting}>
        <Pane {...props} />
      </Suspense>
    );
  };
}

export const ChangesPane = later((panes) => panes.ChangesPane);
export const FeedSettings = later((panes) => panes.FeedSettings, FIELD);
export const ForgotScreen = later((panes) => panes.ForgotScreen);
export const HelpPane = later((panes) => panes.HelpPane);
export const HistoryPane = later((panes) => panes.HistoryPane);
export const ManagePane = later((panes) => panes.ManagePane);
export const ProgressPane = later((panes) => panes.ProgressPane);
export const RepeatField = later((panes) => panes.RepeatField, FIELD);
export const ResetScreen = later((panes) => panes.ResetScreen);
export const SettingsPane = later((panes) => panes.SettingsPane);
export const TemplatesPane = later((panes) => panes.TemplatesPane);
