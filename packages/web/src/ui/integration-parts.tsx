/** @file Pieces shared by the sections of the Integrations screen. */

import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

/** A problem in words. */
function problemText(problem: unknown): string {
  return problem instanceof Error ? problem.message : "Try again.";
}

/** A day as the device writes it. */
export function dayText(at: string): string {
  return new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** A list kept on the server. */
export interface ServerList<T> {
  /** The items, or null until they arrive. */
  readonly items: readonly T[] | null;
  /** What went wrong last, or null. */
  readonly error: string | null;
  /** Do something to the list and read it again; resolves to whether it worked. */
  readonly run: (work: () => Promise<void>) => Promise<boolean>;
}

/** Read a list from the server, and again after every change to it. */
export function useServerList<T>(
  read: () => Promise<readonly T[]>,
): ServerList<T> {
  const [items, setItems] = useState<readonly T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    read().then(setItems, (problem: unknown) => {
      setError(problemText(problem));
    });
  }, [read]);
  const run = useCallback(
    async (work: () => Promise<void>): Promise<boolean> => {
      let problem: string | null = null;
      try {
        await work();
      } catch (thrown: unknown) {
        problem = problemText(thrown);
      }
      setError(problem);
      // Even after a failure: a failed test, say, may have changed something.
      await read().then(setItems, () => undefined);
      return problem === null;
    },
    [read],
  );
  return { items, error, run };
}

/** A titled section, with its problem below what it holds. */
export function IntegrationSection(props: {
  readonly title: string;
  readonly error: string | null;
  readonly children: ReactNode;
  /** The list under the rest, if there is anything to list. */
  readonly list: ReactNode;
}): ReactElement {
  return (
    <section className="group" aria-label={props.title}>
      <h2 className="group-heading">
        <span className="waypoint" aria-hidden="true" />
        <span>{props.title}</span>
      </h2>
      <div className="integration-body">
        {props.children}
        {props.error === null ? null : (
          <p className="error" role="alert">
            {props.error}
          </p>
        )}
      </div>
      {props.list}
    </section>
  );
}

/** A secret that is shown once, ready to copy. */
export function SecretField(props: {
  readonly label: string;
  readonly value: string;
  readonly hint: string;
}): ReactElement {
  return (
    <div role="status">
      <label className="field secret">
        <span>{props.label}</span>
        <input
          readOnly
          value={props.value}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
      </label>
      <p className="hint">{props.hint}</p>
    </div>
  );
}

/** A button that asks again, naming what it is about to end. */
export function EndButton(props: {
  readonly verb: string;
  readonly name: string;
  readonly onEnd: () => void;
}): ReactElement {
  const { verb, name, onEnd } = props;
  const [asking, setAsking] = useState(false);
  return asking ? (
    <>
      <button type="button" className="danger small" onClick={onEnd}>
        {verb} {name}
      </button>
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          setAsking(false);
        }}
      >
        Cancel
      </button>
    </>
  ) : (
    <button
      type="button"
      className="quiet small"
      aria-label={`${verb} ${name}`}
      onClick={() => {
        setAsking(true);
      }}
    >
      {verb}
    </button>
  );
}
