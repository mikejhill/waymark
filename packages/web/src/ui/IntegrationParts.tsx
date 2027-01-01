/** @file Pieces shared by the sections of the Integrations screen. */

import {
  useCallback,
  useEffect,
  useRef,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { CanceledError } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { useLookedAt } from "./LookedAt.tsx";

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
  const asked = useRef(0);
  const shown = useRef(0);
  /** Read it, and show it unless a newer answer is there, as an older one may come later. */
  const refresh = useCallback(async (): Promise<void> => {
    asked.current += 1;
    const turn = asked.current;
    const found = await read();
    if (turn > shown.current) {
      shown.current = turn;
      setItems(found);
    }
  }, [read]);
  useEffect(() => {
    refresh().catch((error_: unknown) => {
      if (shown.current === 0) {
        setError(CanceledError.textOf(error_));
      }
    });
  }, [refresh]);
  useLookedAt(() => {
    // Another device or a script may have changed it. What is here stays when that cannot be asked.
    refresh().catch(() => undefined);
  });
  const run = useCallback(
    async (work: () => Promise<void>): Promise<boolean> => {
      let worked = true;
      let problem: string | null = null;
      try {
        await work();
      } catch (error_: unknown) {
        worked = false;
        problem = CanceledError.textOf(error_);
      }
      setError(problem);
      // What was asked before this does not know of it.
      shown.current = asked.current;
      // Even after a failure: a failed test, say, may have changed something.
      await refresh().catch(() => undefined);
      return worked;
    },
    [refresh],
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

/** Copies where the browser has no clipboard for pages, as over HTTP in a home network. */
class OlderCopying {
  /** Copy a text through a field that is there for a moment; whether that worked. */
  static copy(text: string): boolean {
    const before = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.className = "visually-hidden";
    document.body.append(field);
    field.select();
    try {
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else copies without HTTPS
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      field.remove();
      if (before instanceof HTMLElement) {
        before.focus({ preventScroll: true });
      }
    }
  }
}

/** What puts a text on the clipboard, and says whether that worked. */
function useCopy(): (text: string, what: string) => void {
  const { notify } = useController();
  return (text, what) => {
    const refused = (): void => {
      notify(
        OlderCopying.copy(text)
          ? `Copied the ${what}`
          : `The browser did not allow copying. Select the ${what} instead.`,
      );
    };
    // Browsers offer the clipboard only over HTTPS or on localhost.
    if (!("clipboard" in navigator)) {
      refused();
      return;
    }
    navigator.clipboard.writeText(text).then(() => {
      notify(`Copied the ${what}`);
    }, refused);
  };
}

/** A secret that is shown once, ready to copy. */
export function SecretField(props: {
  readonly label: string;
  readonly value: string;
  readonly hint: string;
}): ReactElement {
  const { label, value } = props;
  const copy = useCopy();
  const id = useId();
  return (
    <div role="status">
      <div className="field secret">
        <label htmlFor={id}>
          <span>{label}</span>
        </label>
        <div className="secret-value">
          <input
            id={id}
            readOnly
            value={value}
            onFocus={(event) => {
              event.currentTarget.select();
            }}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={`Copy ${label}`}
            title="Copy"
            onClick={() => {
              copy(value, label.toLowerCase());
            }}
          >
            <Icon name="copy" />
          </button>
        </div>
      </div>
      <p className="hint">{props.hint}</p>
    </div>
  );
}

/** One command to run elsewhere, whole at any width, with a button that copies it. */
export function CommandField(props: {
  readonly label: string;
  readonly command: string;
  readonly hint: string;
}): ReactElement {
  const { label, command, hint } = props;
  const copy = useCopy();
  return (
    <div className="command" role="group" aria-label={label}>
      <div className="command-heading">
        <span>{label}</span>
        <button
          type="button"
          className="small"
          aria-label={`Copy ${label}`}
          onClick={() => {
            copy(command, "command");
          }}
        >
          Copy
        </button>
      </div>
      <code>{command}</code>
      <p className="hint">{hint}</p>
    </div>
  );
}

/** A button that asks first, naming what it is about to end. */
export function EndButton(props: {
  readonly verb: string;
  readonly name: string;
  /** What that does, for the question. */
  readonly effect?: string;
  /** What it says before it asks, where the verb is not enough. */
  readonly shown?: string;
  /** Drawn in place of the word, which is a tooltip then. */
  readonly icon?: IconName;
  /** Whether something else has to be over first. */
  readonly disabled?: boolean;
  readonly onEnd: () => void;
}): ReactElement {
  const { verb, name, effect, shown = verb, icon, disabled, onEnd } = props;
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        className={icon === undefined ? "small" : "icon-button"}
        aria-label={`${verb} ${name}`}
        title={icon === undefined ? undefined : verb}
        disabled={disabled}
        onClick={() => {
          setAsking(true);
        }}
      >
        {icon === undefined ? shown : <Icon name={icon} />}
      </button>
      {asking ? (
        <ConfirmDialog
          question={`${verb} ${name}?`}
          effect={effect ?? null}
          verb={verb}
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={() => {
            setAsking(false);
            onEnd();
          }}
        />
      ) : null}
    </>
  );
}
