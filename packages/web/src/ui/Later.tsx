/** @file What stands in for a screen or field whose file comes later, and draws it once the file is here. */

import {
  lazy,
  Suspense,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactElement,
} from "react";

import type * as lesserPanes from "./lesser-panes.ts";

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

/** Makes stand-ins for screens and fields whose file comes later. */
export class Later {
  /** A page is empty until its screen is there, which is seldom seen. */
  static readonly page: StandIn<object> = {
    waiting: () => <main className="view" aria-busy="true" />,
    missing: MissingPane,
  };
  /** A field keeps its room. What takes the focus at once cannot wait: the keys after it would be lost. */
  static readonly field: StandIn<object> = {
    waiting: () => <div className="picker-row waiting" aria-busy="true" />,
    missing: MissingField,
  };
  /** A layout of a page's tasks, under the page's own heading. */
  static readonly layout: StandIn<object> = {
    waiting: () => <div aria-busy="true" />,
    missing: () => <Unloaded what="view" />,
  };

  /**
   * A screen or field that is there once its file is.
   * @param load - Gets it from its file.
   * @param standIn - What shows until then.
   * @param isSoon - Get it as soon as the page is up, for what takes the focus when it opens: from
   * then on it is drawn at once, and no key is lost.
   */
  static part<P extends object>(
    load: () => Promise<ComponentType<P>>,
    standIn: StandIn<P>,
    isSoon = false,
  ): ComponentType<P> {
    const { waiting, missing } = standIn;
    let here: ComponentType<P> | null = null;
    const get = async (): Promise<{ default: ComponentType<P> }> => {
      try {
        here = await load();
        return { default: here };
      } catch {
        return { default: missing };
      }
    };
    const Pane: LazyExoticComponent<ComponentType<P>> = lazy(get);
    if (isSoon) {
      window.addEventListener("load", () => void get(), { once: true });
    }
    return function LaterPart(props: P) {
      // Stays the same while it is open, so that nothing in it starts over.
      const [Here] = useState(() => here);
      return Here !== null ? (
        <Here {...props} />
      ) : (
        <Suspense fallback={waiting(props)}>
          <Pane {...props} />
        </Suspense>
      );
    };
  }

  /** One of the parts in the file of what is used now and then. */
  static lesser<P extends object>(
    pick: (panes: typeof lesserPanes) => ComponentType<P>,
    standIn: StandIn<P> = Later.page,
    isSoon = false,
  ): ComponentType<P> {
    return Later.part(
      async () => pick(await import("./lesser-panes.ts")),
      standIn,
      isSoon,
    );
  }
}
