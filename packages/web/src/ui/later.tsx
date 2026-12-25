/** @file What stands in for a screen or field whose file comes later, and draws it once the file is here. */

import {
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
  type ReactElement,
} from "react";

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
export interface StandIn<P> {
  readonly waiting: (props: P) => ReactElement;
  readonly missing: (props: P) => ReactElement;
}

/** A page is empty until its screen is there, which is seldom seen. */
export const PAGE: StandIn<object> = {
  waiting: () => <main className="view" aria-busy="true" />,
  missing: MissingPane,
};

/** A field keeps its room. What takes the focus at once cannot wait: the keys after it would be lost. */
export const FIELD: StandIn<object> = {
  waiting: () => <div className="picker-row waiting" aria-busy="true" />,
  missing: MissingField,
};

/** A layout of a page's tasks, under the page's own heading. */
export const LAYOUT: StandIn<object> = {
  waiting: () => <div aria-busy="true" />,
  missing: () => <Unloaded what="view" />,
};

/** A screen or field that is there once its file is. */
export function later<P extends object>(
  load: () => Promise<ComponentType<P>>,
  { waiting, missing }: StandIn<P>,
): ComponentType<P> {
  const Pane: LazyExoticComponent<ComponentType<P>> = lazy(
    async (): Promise<{ default: ComponentType<P> }> => {
      try {
        return { default: await load() };
      } catch {
        return { default: missing };
      }
    },
  );
  return function Later(props: P) {
    return (
      <Suspense fallback={waiting(props)}>
        <Pane {...props} />
      </Suspense>
    );
  };
}
