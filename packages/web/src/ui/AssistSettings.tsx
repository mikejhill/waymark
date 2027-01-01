/** @file The part of the Integrations screen for speaking tasks and searching by meaning, with one's own API key. */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type SubmitEvent,
} from "react";

import type {
  AssistChange,
  AssistSettings as Settings,
} from "../sync/index.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { EndButton, IntegrationSection } from "./IntegrationParts.tsx";
import { useLookedAt } from "./LookedAt.tsx";

/** The fields for another provider or model, and what each is called. */
const DETAILS = [
  ["address", "Address"],
  ["meaningModel", "Embeddings Model"],
  ["speechModel", "Model for Speech"],
  ["writingModel", "Model for Tidying Up Speech"],
] as const;

/** Makes a change; resolves to whether it worked. */
type Change = (change: AssistChange, done: string) => Promise<boolean>;

/** The field for a key. */
function KeyField(props: {
  readonly label: string;
  readonly required?: boolean;
}): ReactElement {
  return (
    <label className="field wide">
      <span>{props.label}</span>
      <input
        type="password"
        name="key"
        required={props.required}
        // It is no password of this site, so none is offered or kept.
        autoComplete="off"
        data-1p-ignore
        spellCheck={false}
      />
    </label>
  );
}

/** Reads the forms. */
class Forms {
  /** Whether something in a part of the page was typed and not saved yet. */
  static isTyping(part: HTMLElement | null): boolean {
    return [...(part?.querySelectorAll("input") ?? [])].some(
      ({ type, value, defaultValue }) =>
        type !== "checkbox" && value !== defaultValue,
    );
  }

  /** What a field of a form says. */
  static text(form: HTMLFormElement, name: string): string {
    const value = new FormData(form).get(name);
    return typeof value === "string" ? value.trim() : "";
  }
}

/** How to get a key, in as few steps as it takes. */
function KeySteps(): ReactElement {
  return (
    <ol className="steps">
      <li>
        Open{" "}
        <a
          href="https://platform.openai.com/api-keys"
          target="_blank"
          rel="noreferrer"
        >
          API keys at OpenAI
        </a>{" "}
        and press Create new secret key.
      </li>
      <li>
        Under Permissions, choose Restricted and open Model capabilities. Change
        Embeddings from None to the choice that allows it.
      </li>
      <li>
        To speak tasks with the same key, do that for audio and chat completions
        too. Leave everything else at None.
      </li>
      <li>
        Paste the key here. OpenAI needs{" "}
        <a
          href="https://platform.openai.com/settings/organization/billing"
          target="_blank"
          rel="noreferrer"
        >
          credit on your account
        </a>{" "}
        for it to work.
      </li>
    </ol>
  );
}

/** Give a key for the first time, which also turns the search on. */
function NewKey(props: {
  readonly settings: Settings;
  readonly onChange: Change;
}): ReactElement {
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const key = Forms.text(event.currentTarget, "key");
    // With the address on the screen, so that the key never goes to another one.
    const { address } = props.settings;
    void props.onChange(
      { key, address, meaning: true },
      "Semantic search is on",
    );
  };
  return (
    <>
      <form
        className="start-form"
        aria-label="OpenAI Embeddings Key"
        onSubmit={submit}
      >
        <KeyField label="OpenAI Embeddings Key" required />
        <button type="submit" className="primary">
          Save Key
        </button>
      </form>
      <KeySteps />
    </>
  );
}

/** Another provider, model, or key. */
function Details(props: {
  readonly settings: Settings;
  readonly onChange: Change;
}): ReactElement {
  const { settings, onChange } = props;
  const { user } = useController();
  const isNew = settings.keyEnd === null;
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const key = Forms.text(form, "key");
    const change = Object.fromEntries(
      DETAILS.map(([name]) => [name, Forms.text(form, name)] as const),
    );
    // Who cannot choose the address still says which one the key is for.
    const address = user.owner ? change["address"] : settings.address;
    void onChange(
      {
        ...change,
        ...(address === undefined ? {} : { address }),
        ...(key === "" ? {} : { key }),
        ...(isNew ? { meaning: true } : {}),
      },
      "Saved the provider and models",
    ).then((isDone) => {
      if (isDone) {
        // The key goes; the other fields start from what is saved now.
        form.reset();
      }
    });
  };
  return (
    <details>
      <summary>
        {user.owner ? "Use Another Provider or Model" : "Use Another Model"}
      </summary>
      {user.owner ? (
        <>
          <p className="hint">
            A provider fits if its documentation calls its embeddings API
            compatible with OpenAI: it then answers at its address followed by
            /embeddings. Enter that address, the name of one of its embeddings
            models, and its key. Press Save, and then Test.
          </p>
          <p className="hint">
            For example, Ollama is free and keeps your tasks at home. Run ollama
            pull embeddinggemma on a computer of yours. The address is http://
            followed by the name or IP address of that computer and :11434/v1,
            the model is embeddinggemma, and the key is any text.
          </p>
          <p className="hint">
            The address is opened by Waymark’s server, not by this browser. In
            Docker or Home Assistant, localhost is Waymark itself, so use the
            computer’s IP address, and have Ollama listen on it with
            OLLAMA_HOST=0.0.0.0.
          </p>
        </>
      ) : null}
      <form
        className="start-form"
        aria-label="Provider and Models"
        // What is saved is what the fields start from.
        key={JSON.stringify(DETAILS.map(([name]) => settings[name]))}
        onSubmit={submit}
      >
        {DETAILS.filter(([name]) => user.owner || name !== "address").map(
          ([name, label]) => (
            <label key={name} className="field">
              <span>{label}</span>
              <input
                name={name}
                type={name === "address" ? "url" : "text"}
                required={name !== "writingModel"}
                defaultValue={settings[name]}
                spellCheck={false}
              />
            </label>
          ),
        )}
        <KeyField label={isNew ? "Key" : "New Key"} required={isNew} />
        <button type="submit">Save</button>
      </form>
      <p className="hint">
        {isNew ? "" : "A new address needs its key again. "}Without a model for
        tidying up, spoken tasks are written exactly as you say them.
      </p>
    </details>
  );
}

/** Set up searching by meaning, and speaking tasks, which goes with the same key. */
export function AssistSettings(): ReactElement | null {
  const { assist, notify } = useController();
  const { confirmed, form } = useConfirmation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (problem: unknown): void => {
    setError(CanceledError.textOf(problem));
  };
  const root = useRef<HTMLDivElement>(null);
  const asked = useRef(0);
  const shown = useRef(0);
  /** Ask for the settings. What is typed stays, with the address it is for, and so does what is newer. */
  const refresh = useCallback(async (): Promise<void> => {
    asked.current += 1;
    const turn = asked.current;
    const now = await assist.settings("fresh");
    if (turn > shown.current && !Forms.isTyping(root.current)) {
      shown.current = turn;
      setSettings(now);
    }
  }, [assist]);
  useEffect(() => {
    refresh().catch((error_: unknown) => {
      if (shown.current === 0) {
        fail(error_);
      }
    });
  }, [refresh]);
  useLookedAt(() => {
    // What is here already is still shown when the server cannot be asked.
    refresh().catch(() => undefined);
  });
  const run = async (
    work: () => Promise<void>,
    done: string,
    isChange = true,
  ): Promise<boolean> => {
    if (isChange) {
      // What was asked before a change does not know of it.
      shown.current = asked.current;
    }
    try {
      await confirmed(work);
      if (isChange) {
        shown.current = asked.current;
        setSettings(await assist.settings());
      }
      setError(null);
      notify(done);
      return true;
    } catch (error_: unknown) {
      fail(error_);
      return false;
    }
  };
  const change: Change = async (what, done) =>
    run(async () => assist.change(what), done);
  const test = (): void => {
    void run(
      async () => assist.test(),
      "It works: the provider answered",
      false,
    );
  };
  const toggle = (name: "voice" | "meaning", label: string): ReactElement => (
    <label className="toggle">
      <input
        type="checkbox"
        checked={settings?.[name] === true}
        onChange={({ target: { checked } }) => {
          // It shows at once; what the server says comes after it.
          setSettings(
            settings === null ? null : { ...settings, [name]: checked },
          );
          void change(
            { [name]: checked },
            `Turned ${checked ? "on" : "off"}: ${label}`,
          ).then((isDone) => {
            if (!isDone) {
              setSettings(settings);
            }
          });
        }}
      />
      {label}
    </label>
  );
  return (
    <IntegrationSection title="Semantic Search" error={error} list={null}>
      <p className="hint">
        Search then also finds tasks by what they mean: “car” finds “Renew the
        parking permit”. For that, the text of your open tasks and of each
        search goes to the provider, OpenAI unless you choose another, which
        bills you for it.
      </p>
      {settings === null ? null : (
        <div ref={root}>
          {settings.keyEnd === null ? (
            <NewKey settings={settings} onChange={change} />
          ) : (
            <>
              <p className="saved-key">
                <span>
                  {settings.keyEnd === ""
                    ? "Your key is saved."
                    : `Your key ends in ${settings.keyEnd}.`}
                </span>
                <button type="button" className="small" onClick={test}>
                  Test
                </button>
                <EndButton
                  verb="Remove"
                  name="Key"
                  effect="Semantic search and speaking tasks stop until you give another key."
                  onEnd={() => {
                    void run(async () => assist.remove(), "Removed the key");
                  }}
                />
              </p>
              {toggle("meaning", "Semantic Search")}
              {toggle("voice", "Speak Tasks with the Same Key")}
              <p className="hint">
                Speaking sends your recording and the names of your projects and
                labels.
              </p>
            </>
          )}
          <Details settings={settings} onChange={change} />
        </div>
      )}
      {form}
    </IntegrationSection>
  );
}
